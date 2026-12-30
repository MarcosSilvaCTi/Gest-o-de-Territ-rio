import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

type WhatsAppMessage = {
  id?: string
  from?: string
  type?: string
  text?: { body?: string }
  audio?: { id?: string; mime_type?: string }
}
type WhatsAppPayload = {
  entry?: Array<{ changes?: Array<{ value?: { messages?: WhatsAppMessage[] } }> }>
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
const env = (name: string) => Deno.env.get(name)?.trim() ?? ''

function normalizePhone(value: string) { return value.replace(/\D/g, '') }

function startOfWeek(date: Date) {
  const day = date.getUTCDay()
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - (day === 0 ? 6 : day - 1)))
  return monday.toISOString().slice(0, 10)
}

async function verifyMetaSignature(raw: string, signature: string | null, appSecret: string) {
  if (!signature?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))
  const expected = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  const received = signature.slice(7).toLowerCase()
  if (received.length !== expected.length) return false
  let difference = 0
  for (let index = 0; index < expected.length; index++) difference |= expected.charCodeAt(index) ^ received.charCodeAt(index)
  return difference === 0
}

async function transcribeAudio(mediaId: string, accessToken: string) {
  const graphVersion = env('WHATSAPP_GRAPH_API_VERSION') || 'v27.0'
  const metadataResponse = await fetch(`https://graph.facebook.com/${graphVersion}/${mediaId}`, { headers: { Authorization: `Bearer ${accessToken}` } })
  if (!metadataResponse.ok) throw new Error(`Não foi possível obter o áudio no WhatsApp (HTTP ${metadataResponse.status}).`)
  const metadata = await metadataResponse.json() as { url?: string; mime_type?: string; file_size?: number }
  if (!metadata.url) throw new Error('O WhatsApp não retornou o endereço do áudio.')
  if (metadata.file_size && metadata.file_size > 25 * 1024 * 1024) throw new Error('O áudio passa do limite de 25 MB para transcrição.')
  const audioResponse = await fetch(metadata.url, { headers: { Authorization: `Bearer ${accessToken}` } })
  if (!audioResponse.ok) throw new Error(`Não foi possível baixar o áudio (HTTP ${audioResponse.status}).`)
  const audio = new Uint8Array(await audioResponse.arrayBuffer())
  if (audio.byteLength > 25 * 1024 * 1024) throw new Error('O áudio passa do limite de 25 MB para transcrição.')
  const mime = metadata.mime_type || 'audio/ogg'
  const ext = mime.includes('mpeg') ? 'mp3' : mime.includes('mp4') ? 'm4a' : mime.includes('wav') ? 'wav' : 'ogg'
  const form = new FormData()
  form.set('file', new File([audio], `whatsapp-audio.${ext}`, { type: mime }))
  form.set('model', env('OPENAI_TRANSCRIPTION_MODEL') || 'gpt-transcribe')
  form.set('prompt', 'Áudio em português sobre conclusão de territórios. Preserve claramente números de territórios e palavras como concluído, finalizado e terminado.')
  form.set('language', 'pt')
  const response = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${env('OPENAI_API_KEY')}` }, body: form })
  if (!response.ok) throw new Error(`A transcrição falhou (HTTP ${response.status}).`)
  const result = await response.json() as { text?: string }
  if (!result.text?.trim()) throw new Error('A transcrição não retornou texto.')
  return result.text.trim()
}

async function readCompletionIntent(text: string) {
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('OPENAI_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: env('OPENAI_PARSE_MODEL') || 'gpt-6-luna',
      instructions: 'Leia mensagens em português de um grupo que informa conclusões de territórios. Extraia somente um número explicitamente associado a território e se a mensagem afirma que ele foi concluído. Se houver negação, dúvida, previsão futura, vários números candidatos ou faltar o número, marque is_completion=false e territory_number=null. Não complete informação ausente.',
      input: text.slice(0, 4000),
      text: { format: { type: 'json_schema', name: 'territory_completion', strict: true, schema: {
        type: 'object',
        properties: { is_completion: { type: 'boolean' }, territory_number: { anyOf: [{ type: 'integer' }, { type: 'null' }] } },
        required: ['is_completion', 'territory_number'],
        additionalProperties: false,
      } } },
      max_output_tokens: 100,
    }),
  })
  if (!response.ok) throw new Error(`A leitura da mensagem pela IA falhou (HTTP ${response.status}).`)
  const result = await response.json() as { output?: Array<{ content?: Array<{ type?: string; text?: string }> }> }
  const outputText = result.output?.flatMap((item) => item.content ?? []).find((item) => item.type === 'output_text')?.text
  if (!outputText) throw new Error('A IA não retornou um resultado estruturado.')
  return JSON.parse(outputText) as { is_completion: boolean; territory_number: number | null }
}

async function processMessage(message: WhatsAppMessage, accessToken: string, admin: ReturnType<typeof createClient>) {
  if (!message.id || !message.from) return

  const { data: existing, error: duplicateError } = await admin.from('completions').select('id').eq('whatsapp_message_id', message.id).maybeSingle()
  if (duplicateError) throw duplicateError
  if (existing) return

  const { data: people, error: peopleError } = await admin.from('people').select('id, name, phone, active, congregation_id').eq('active', true)
  if (peopleError) throw peopleError
  const senders = (people ?? []).filter((person) => normalizePhone(person.phone) === normalizePhone(message.from!))
  // Telefone ausente ou repetido (inclusive em duas congregações): não adivinha.
  if (senders.length !== 1) {
    if (senders.length > 1) console.warn('Telefone cadastrado mais de uma vez; conclusão não registrada.')
    return
  }
  const sender = senders[0]

  let originalMessage = message.text?.body?.trim() ?? ''
  if (message.type === 'audio' && message.audio?.id) originalMessage = await transcribeAudio(message.audio.id, accessToken)
  if (!originalMessage) return

  const intent = await readCompletionIntent(originalMessage)
  if (!intent.is_completion || !Number.isInteger(intent.territory_number)) return

  const { data: territory, error: territoryError } = await admin.from('territories').select('id, number').eq('congregation_id', sender.congregation_id).eq('number', intent.territory_number).is('archived_at', null).maybeSingle()
  if (territoryError) throw territoryError
  if (!territory) return

  const completedAt = new Date()
  const { error: insertError } = await admin.from('completions').insert({
    congregation_id: sender.congregation_id,
    territory_id: territory.id,
    person_id: sender.id,
    completed_at: completedAt.toISOString(),
    week_start: startOfWeek(completedAt),
    whatsapp_message_id: message.id,
    original_message: originalMessage,
  })
  if (insertError) throw insertError

}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const verifyToken = env('WHATSAPP_VERIFY_TOKEN')
  if (request.method === 'GET') {
    const url = new URL(request.url)
    const mode = url.searchParams.get('hub.mode')
    const token = url.searchParams.get('hub.verify_token')
    const challenge = url.searchParams.get('hub.challenge')
    return mode === 'subscribe' && token === verifyToken && challenge
      ? new Response(challenge, { status: 200 })
      : new Response('Verificação recusada', { status: 403 })
  }

  if (request.method !== 'POST') return json({ error: 'Método não permitido.' }, 405)
  const required = ['WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_ACCESS_TOKEN', 'META_APP_SECRET', 'OPENAI_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']
  const missing = required.filter((key) => !env(key))
  if (missing.length) return json({ error: `Configuração incompleta: ${missing.join(', ')}` }, 500)

  const rawBody = await request.text()
  if (!await verifyMetaSignature(rawBody, request.headers.get('x-hub-signature-256'), env('META_APP_SECRET'))) return json({ error: 'Assinatura de webhook inválida.' }, 401)

  try {
    const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } })
    const payload = JSON.parse(rawBody) as WhatsAppPayload
    const messages = payload.entry?.flatMap((entry) => entry.changes?.flatMap((change) => change.value?.messages ?? []) ?? []) ?? []
    EdgeRuntime.waitUntil((async () => {
      for (const message of messages) {
        try { await processMessage(message, env('WHATSAPP_ACCESS_TOKEN'), admin) }
        catch (error) { console.error('Falha ao processar mensagem:', error instanceof Error ? error.message : 'erro desconhecido') }
      }
    })())
    return json({ received: true })
  } catch (error) {
    console.error('Falha ao processar webhook do WhatsApp:', error instanceof Error ? error.message : 'erro desconhecido')
    return json({ error: 'Não foi possível processar este webhook.' }, 500)
  }
})
