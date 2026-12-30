import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AlertCircle, Building2, Check, Compass, LoaderCircle, Save, ShieldCheck, UserRound, X } from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import './SettingsPage.css'

type SettingsPageProps = {
  congregationId: string
  congregationName: string
  congregationCity: string
  defaultDeparture: string
  adminName: string
  isPlatformAdmin: boolean
  onSave: (organizationName: string, defaultDeparture: string) => void
}
type MembershipRequest = { id: string; user_id: string; name: string; phone: string; created_at: string }
type Congregation = { id: string; name: string; city: string; state: string; territory_count: number; default_departure: string }

function SettingsPage({ congregationId, congregationName, congregationCity, defaultDeparture, adminName, isPlatformAdmin, onSave }: SettingsPageProps) {
  const [name, setName] = useState(congregationName)
  const [departure, setDeparture] = useState(defaultDeparture)
  const [territoryCount, setTerritoryCount] = useState(0)
  const [requests, setRequests] = useState<MembershipRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [workingRequest, setWorkingRequest] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [cities, setCities] = useState<string[]>([])
  const [newCongregationName, setNewCongregationName] = useState('')
  const [newCity, setNewCity] = useState('')

  const loadSettings = useCallback(async () => {
    if (!supabase || !congregationId) { setLoading(false); return }
    setLoading(true)
    const [congregationResult, requestsResult] = await Promise.all([
      supabase.from('congregations').select('id, name, city, state, territory_count, default_departure').eq('id', congregationId).maybeSingle(),
      supabase.from('congregation_memberships').select('id, user_id, name, phone, created_at').eq('congregation_id', congregationId).eq('status', 'pending').order('created_at'),
    ])
    if (congregationResult.error) setError(`Não foi possível carregar as configurações: ${congregationResult.error.message}`)
    else if (congregationResult.data) {
      const row = congregationResult.data as Congregation
      setName(row.name)
      setTerritoryCount(row.territory_count)
      setDeparture(row.default_departure ?? '')
    }
    if (requestsResult.error) setError(`Não foi possível carregar os pedidos de acesso: ${requestsResult.error.message}`)
    else setRequests((requestsResult.data ?? []) as MembershipRequest[])
    setLoading(false)
  }, [congregationId])

  useEffect(() => { void loadSettings() }, [loadSettings])
  useEffect(() => { setName(congregationName); setDeparture(defaultDeparture) }, [congregationName, defaultDeparture])
  useEffect(() => {
    void fetch('https://servicodados.ibge.gov.br/api/v1/localidades/estados/23/municipios')
      .then((response) => response.ok ? response.json() as Promise<Array<{ nome: string }>> : Promise.reject(new Error('IBGE unavailable')))
      .then((rows) => setCities(rows.map((item) => item.nome).sort((left, right) => left.localeCompare(right, 'pt-BR'))))
      .catch(() => setCities(congregationCity ? [congregationCity] : []))
  }, [congregationCity])

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setSaving(true)
    setNotice('')
    setError('')
    const { error: territoryError } = await supabase.rpc('set_congregation_territory_count', { p_congregation_id: congregationId, p_count: territoryCount })
    if (territoryError) {
      setError(`Não foi possível ajustar os territórios: ${territoryError.message}`)
      setSaving(false)
      return
    }
    const { error: nameError } = await supabase.rpc('update_congregation_settings', { p_congregation_id: congregationId, p_name: name.trim(), p_default_departure: departure.trim() })
    if (nameError) setError(`O número de territórios foi salvo, mas o nome não: ${nameError.message}`)
    else {
      onSave(name.trim(), departure.trim())
      setNotice('Configurações da congregação salvas para todos os administradores.')
    }
    setSaving(false)
    await loadSettings()
  }

  async function decideRequest(request: MembershipRequest, approve: boolean) {
    if (!supabase) return
    setWorkingRequest(request.id)
    setError('')
    setNotice('')
    const { data: authResult } = await supabase.auth.getUser()
    const { error: decisionError } = await supabase.from('congregation_memberships').update({
      status: approve ? 'approved' : 'denied',
      role: approve ? 'admin' : 'requester',
      decided_at: new Date().toISOString(),
      decided_by: authResult.user?.id ?? null,
    }).eq('id', request.id).eq('congregation_id', congregationId)
    if (decisionError) setError(`Não foi possível atualizar o pedido: ${decisionError.message}`)
    else {
      if (approve) {
        const { data: linkedPerson } = await supabase.from('people').select('id').eq('congregation_id', congregationId).eq('auth_user_id', request.user_id).maybeSingle()
        const personSave = linkedPerson
          ? await supabase.from('people').update({ name: request.name, phone: request.phone, active: true, role: 'admin' }).eq('congregation_id', congregationId).eq('id', linkedPerson.id)
          : await supabase.from('people').insert({ congregation_id: congregationId, auth_user_id: request.user_id, name: request.name, phone: request.phone, active: true, role: 'admin' })
        if (personSave.error) setError(`Acesso aprovado, mas não foi possível vincular o contato: ${personSave.error.message}`)
        else setNotice(`${request.name} recebeu acesso de administrador nesta congregação.`)
      } else setNotice(`O pedido de ${request.name} foi negado.`)
      await loadSettings()
    }
    setWorkingRequest(null)
  }

  async function createCongregation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setSaving(true)
    setError('')
    setNotice('')
    const { error: createError } = await supabase.rpc('create_congregation', {
      p_name: newCongregationName.trim(),
      p_city: newCity.trim(),
    })
    if (createError) {
      setError(`Não foi possível cadastrar a congregação: ${createError.message}`)
      setSaving(false)
      return
    }
    setNewCongregationName('')
    setNewCity('')
    setNotice('Congregação cadastrada. Ela já pode ser escolhida na entrada; depois, aprove o primeiro pedido em Configurações.')
    setSaving(false)
  }

  return <div className="settings-page">
    <section className="settings-intro"><div><div className="settings-eyebrow"><Compass size={14} /> PREFERÊNCIAS DA CONGREGAÇÃO</div><h1>Configurações</h1><p>{congregationName} · {congregationCity}</p></div></section>
    {notice && <div className="settings-notice"><Check size={16} />{notice}</div>}
    {error && <div className="settings-error"><AlertCircle size={16} />{error}</div>}
    <form className="settings-card" onSubmit={saveSettings}>
      <div className="settings-card-heading"><div><h2>Organização e territórios</h2><p>Nome exibido no site, local sugerido e quantidade de territórios.</p></div></div>
      <label>Nome da congregação<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>Quantidade de territórios<input required type="number" min={0} max={10000} value={territoryCount} onChange={(event) => setTerritoryCount(Number(event.target.value))} /><small>Ao reduzir, territórios sem conclusão em andamento são arquivados. O histórico permanece no Supabase.</small></label>
      <label>Local de saída padrão<input maxLength={120} value={departure} onChange={(event) => setDeparture(event.target.value)} placeholder="Ex.: Salão, Zoom ou ponto de encontro" /><small>Esta preferência é compartilhada com os administradores desta congregação.</small></label>
      <div className="settings-card-footer"><span>Os territórios arquivados continuam no histórico e podem ser reativados aumentando a quantidade.</span><button className="settings-save" type="submit" disabled={saving || loading}>{saving ? <LoaderCircle size={15} className="gate-spin" /> : <Save size={15} />}{saving ? 'Salvando...' : 'Salvar configurações'}</button></div>
    </form>

    <section className="settings-card"><div className="settings-card-heading"><div><h2>Pedidos de acesso</h2><p>Aprove uma conta para dar acesso administrador a esta congregação.</p></div><span className="settings-count">{requests.length} pendentes</span></div>
      {loading ? <div className="settings-empty"><LoaderCircle size={17} className="gate-spin" /> Carregando pedidos...</div> : requests.length ? <div className="settings-requests">{requests.map((request) => <article className="settings-request" key={request.id}><span className="settings-request-icon"><UserRound size={17} /></span><div className="settings-request-info"><b>{request.name}</b><small>{request.phone} · {request.user_id}</small><time>{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(new Date(request.created_at))}</time></div><div className="settings-request-actions"><button type="button" className="settings-approve" disabled={workingRequest === request.id} onClick={() => void decideRequest(request, true)}>{workingRequest === request.id ? <LoaderCircle size={14} className="gate-spin" /> : <ShieldCheck size={14} />} Aprovar como administrador</button><button type="button" className="settings-deny" disabled={workingRequest === request.id} onClick={() => void decideRequest(request, false)}><X size={14} /> Negar</button></div></article>)}</div> : <div className="settings-empty">Não há pedidos pendentes para esta congregação.</div>}
    </section>

    {isPlatformAdmin && <section className="settings-card"><div className="settings-card-heading"><div><h2>Administração geral</h2><p>Cadastre a congregação antes de a pessoa criar a conta. Ela poderá selecioná-la na entrada e pedir acesso depois.</p></div><span className="settings-root-tag"><Building2 size={14} /> Geral</span></div>
      <form className="settings-global-form" onSubmit={createCongregation}><label>Nome da congregação<input required maxLength={100} value={newCongregationName} onChange={(event) => setNewCongregationName(event.target.value)} placeholder="Ex.: Congregação Centro" /></label><label>Cidade do Ceará<input required list="ceara-cities" value={newCity} onChange={(event) => setNewCity(event.target.value)} placeholder="Digite ou escolha a cidade" /><datalist id="ceara-cities">{cities.map((item) => <option key={item} value={item} />)}</datalist></label><button className="settings-save" type="submit" disabled={saving || !isSupabaseConfigured}>{saving ? 'Cadastrando...' : 'Cadastrar congregação'}</button></form>
    </section>}

    <section className="settings-card settings-account"><div className="settings-card-heading"><div><h2>Conta conectada</h2><p>Administrador desta congregação.</p></div></div><div className="settings-account-user"><span><UserRound size={17} /></span><div><b>{adminName}</b><small>{isPlatformAdmin ? 'Administradora geral' : 'Administradora da congregação'}</small></div></div></section>
  </div>
}

export default SettingsPage
