import { createContext, useEffect, useMemo, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AlertCircle, Compass, LoaderCircle, LockKeyhole, LogOut } from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import './AdminGate.css'

export type CongregationInfo = { id: string; name: string; city: string; state: string; default_departure: string }
export const AdminNameContext = createContext('Administrador')
export const CongregationContext = createContext<CongregationInfo | null>(null)
export const PlatformAdminContext = createContext(false)

function readStoredCongregation() {
  try { return localStorage.getItem('territory-active-congregation') ?? '' } catch { return '' }
}

function AdminGate({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false)
  const [adminName, setAdminName] = useState('Administrador')
  const [congregations, setCongregations] = useState<CongregationInfo[]>([])
  const [cities, setCities] = useState<string[]>([])
  const [city, setCity] = useState('')
  const [selectedCongregationId, setSelectedCongregationId] = useState(readStoredCongregation)
  const [membershipStatus, setMembershipStatus] = useState<'none' | 'pending' | 'denied' | 'approved' | 'error'>('none')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [view, setView] = useState<'login' | 'recover' | 'update' | 'signup'>('login')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const selectedCongregation = useMemo(() => congregations.find((item) => item.id === selectedCongregationId) ?? null, [congregations, selectedCongregationId])
  const cityCongregations = useMemo(() => congregations.filter((item) => item.city === city), [congregations, city])

  useEffect(() => {
    let current = true
    if (supabase) {
      void fetch('https://servicodados.ibge.gov.br/api/v1/localidades/estados/23/municipios')
        .then((response) => response.ok ? response.json() as Promise<Array<{ nome: string }>> : Promise.reject(new Error('IBGE unavailable')))
        .then((rows) => { if (current) setCities(rows.map((item) => item.nome).sort((left, right) => left.localeCompare(right, 'pt-BR'))) })
        .catch(() => { /* The registered congregation cities remain available if IBGE cannot be reached. */ })
      void supabase.from('congregations').select('id, name, city, state, default_departure').eq('active', true).order('city').order('name').then(({ data, error: loadError }) => {
        if (!current) return
        if (loadError) { setError('Não foi possível carregar a lista de congregações. Aplique a migração multi-congregação no Supabase.'); return }
        const rows = (data ?? []) as CongregationInfo[]
        setCongregations(rows)
        const storedId = readStoredCongregation()
        const initial = rows.find((item) => item.id === storedId) ?? rows[0]
        if (initial) {
          if (!rows.some((item) => item.id === storedId)) setSelectedCongregationId(initial.id)
          setCity(initial.city)
        }
      })
      void supabase.auth.getSession().then(({ data }) => {
        if (!current) return
        setSession(data.session)
        if (window.location.hash.includes('type=recovery')) setView('update')
        setLoading(false)
      })
      const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
        setSession(nextSession)
        if (!nextSession) { setAdminName('Administrador'); setIsPlatformAdmin(false); setMembershipStatus('none') }
        if (event === 'PASSWORD_RECOVERY') setView('update')
        setIsAdmin(null)
        setError('')
        setLoading(false)
      })
      return () => { current = false; listener.subscription.unsubscribe() }
    }
    setLoading(false)
    return () => { current = false }
  }, [])

  useEffect(() => {
    if (!supabase || !session || !selectedCongregationId) {
      if (session) { setIsAdmin(false); setMembershipStatus('none') }
      return
    }
    let current = true
    setIsAdmin(null)
    void Promise.all([
      supabase.from('platform_admins').select('user_id').eq('user_id', session.user.id).maybeSingle(),
      supabase.from('congregation_memberships').select('name, role, status').eq('user_id', session.user.id).eq('congregation_id', selectedCongregationId).maybeSingle(),
    ]).then(([platformResult, membershipResult]) => {
      if (!current) return
      if (platformResult.error || membershipResult.error) {
        setIsPlatformAdmin(false)
        setIsAdmin(false)
        setMembershipStatus('error')
        setError('Não foi possível verificar o acesso. Confira se a migração multi-congregação foi executada no Supabase.')
        return
      }
      const platform = Boolean(platformResult.data)
      const membership = membershipResult.data
      const allowed = platform || (membership?.status === 'approved' && membership?.role === 'admin')
      setIsPlatformAdmin(platform)
      setIsAdmin(allowed)
      setMembershipStatus(membership?.status ?? 'none')
      if (allowed) setAdminName(membership?.name?.trim() || session.user.user_metadata?.full_name || session.user.email?.split('@')[0] || 'Administrador')
      else if (membership?.status === 'denied') setError('O administrador desta congregação negou a solicitação de acesso.')
      else setError('Esta conta ainda não está autorizada nesta congregação.')
    })
    return () => { current = false }
  }, [session, selectedCongregationId])

  function selectCity(nextCity: string) {
    setCity(nextCity)
    setSelectedCongregationId('')
    try { localStorage.removeItem('territory-active-congregation') } catch { /* The current selection is still cleared in memory. */ }
    setError('')
    setNotice('')
  }

  function selectCongregation(nextId: string) {
    setSelectedCongregationId(nextId)
    try { localStorage.setItem('territory-active-congregation', nextId) } catch { /* A seleção permanece ativa durante esta sessão. */ }
    setError('')
    setNotice('')
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    if (!selectedCongregationId) { setError('Escolha a cidade e a congregação antes de entrar.'); return }
    setSubmitting(true)
    setError('')
    selectCongregation(selectedCongregationId)
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (signInError) {
      const message = signInError.message.toLowerCase()
      setError(message.includes('email not confirmed')
        ? 'Confirme seu e-mail pelo link enviado pelo Supabase antes de entrar.'
        : message.includes('invalid login credentials')
          ? 'A conta não tem uma senha válida ou o e-mail/senha não correspondem. Use “Esqueci minha senha” para definir uma senha.'
          : signInError.message)
    }
    setSubmitting(false)
  }

  async function signUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    if (!selectedCongregationId) { setError('Escolha primeiro sua congregação.'); return }
    if (password.length < 8) { setError('Use uma senha com pelo menos 8 caracteres.'); return }
    setSubmitting(true)
    setError('')
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: name.trim(), phone: phone.trim(), congregation_id: selectedCongregationId }, emailRedirectTo: window.location.origin },
    })
    if (signUpError) setError(signUpError.message)
    else {
      setNotice(data.session ? 'Conta criada. Envie agora uma solicitação de acesso à congregação.' : 'Conta criada. Confirme o e-mail e depois entre para solicitar acesso à congregação.')
      setView('login')
      if (data.session) setSession(data.session)
    }
    setSubmitting(false)
  }

  async function requestAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !session || !selectedCongregationId) return
    setSubmitting(true)
    setError('')
    const { error: requestError } = await supabase.from('congregation_memberships').insert({
      congregation_id: selectedCongregationId,
      user_id: session.user.id,
      name: name.trim() || String(session.user.user_metadata?.full_name ?? session.user.email?.split('@')[0] ?? 'Novo administrador'),
      phone: phone.trim() || String(session.user.user_metadata?.phone ?? ''),
      role: 'requester',
      status: 'pending',
    })
    if (requestError) setError(requestError.code === '23505' ? 'Já existe uma solicitação ou vínculo para esta conta e congregação.' : `Não foi possível enviar a solicitação: ${requestError.message}`)
    else {
      setMembershipStatus('pending')
      setNotice('Solicitação enviada. Um administrador da congregação precisa aprová-la antes do acesso.')
    }
    setSubmitting(false)
  }

  async function requestPasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setSubmitting(true)
    setError('')
    setNotice('')
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
    if (resetError) setError(resetError.message)
    else setNotice('Se houver uma conta para esse e-mail, o Supabase enviará um link para definir a senha. Confira também o spam.')
    setSubmitting(false)
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    if (password.length < 8) { setError('Use uma senha com pelo menos 8 caracteres.'); return }
    if (password !== confirmPassword) { setError('As senhas não são iguais.'); return }
    setSubmitting(true)
    setError('')
    const { error: updateError } = await supabase.auth.updateUser({ password })
    if (updateError) setError(updateError.message)
    else {
      await supabase.auth.signOut()
      setSession(null)
      setIsAdmin(null)
      setPassword('')
      setConfirmPassword('')
      setView('login')
      setNotice('Senha definida. Agora entre com seu e-mail e a nova senha.')
      window.history.replaceState({}, document.title, window.location.pathname)
    }
    setSubmitting(false)
  }

  async function signOut() {
    if (!supabase) return
    await supabase.auth.signOut()
    setIsAdmin(null)
    setPassword('')
  }

  if (loading || (session && isAdmin === null && view !== 'update')) return <main className="gate-loading"><LoaderCircle size={22} className="gate-spin" /> Verificando acesso...</main>
  if (isSupabaseConfigured && session && isAdmin && selectedCongregation && view !== 'update') return <PlatformAdminContext.Provider value={isPlatformAdmin}><CongregationContext.Provider value={selectedCongregation}><AdminNameContext.Provider value={adminName}><button className="gate-signout" onClick={() => void signOut()}><LogOut size={15} /> Sair</button>{children}</AdminNameContext.Provider></CongregationContext.Provider></PlatformAdminContext.Provider>

  const availableCities = [...new Set([...cities, ...congregations.map((item) => item.city)])].sort((left, right) => left.localeCompare(right, 'pt-BR'))
  const currentUserNeedsAccess = Boolean(session && !isAdmin && view !== 'update')
  const hasPendingRequest = membershipStatus === 'pending'
  const hasDeniedRequest = membershipStatus === 'denied'

  return <main className="gate-page"><section className="gate-card gate-card-wide">
    <div className="gate-brand"><span><Compass size={22} /></span><b>Gestão de Territórios</b></div>
    <div className="gate-lock"><LockKeyhole size={21} /></div>
    <h1>{view === 'update' ? 'Defina sua senha' : currentUserNeedsAccess ? 'Acesso à congregação' : view === 'recover' ? 'Recuperar acesso' : view === 'signup' ? 'Criar conta' : 'Acesso de administrador'}</h1>
    <p>{view === 'update' ? 'Escolha uma senha para acessar sua conta.' : currentUserNeedsAccess ? 'Escolha sua congregação e solicite acesso. O administrador local analisará o pedido.' : view === 'recover' ? 'Enviaremos um link seguro para você definir sua senha.' : view === 'signup' ? 'Crie sua conta e depois solicite acesso à congregação escolhida.' : 'Escolha sua cidade e congregação, depois entre com e-mail e senha.'}</p>
    {error && <div className="gate-error"><AlertCircle size={16} />{error}</div>}
    {notice && <div className="gate-notice">{notice}</div>}
    {currentUserNeedsAccess && hasPendingRequest ? <><div className="gate-notice">Sua solicitação está aguardando aprovação do administrador da congregação.</div><button className="gate-secondary" onClick={() => void signOut()}><LogOut size={15} />Sair</button></>
      : currentUserNeedsAccess && hasDeniedRequest ? <><div className="gate-error"><AlertCircle size={16} />O administrador da congregação negou este pedido. Se precisar, entre em contato com ele.</div><button className="gate-secondary" onClick={() => void signOut()}><LogOut size={15} />Sair</button></>
      : view === 'update' ? <form onSubmit={updatePassword}><label>Nova senha<input autoComplete="new-password" type="password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /></label><label>Confirme sua senha<input autoComplete="new-password" type="password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label><button type="submit" disabled={submitting || !isSupabaseConfigured}>{submitting ? 'Salvando...' : 'Definir senha'}</button></form>
      : view === 'recover' ? <form onSubmit={requestPasswordReset}><label>E-mail<input autoComplete="username" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label><button type="submit" disabled={submitting || !isSupabaseConfigured}>{submitting ? 'Enviando...' : 'Enviar link de recuperação'}</button><button type="button" className="gate-link" onClick={() => { setView('login'); setError(''); setNotice('') }}>Voltar para entrar</button></form>
      : <>
        <div className="gate-location-fields"><label>Cidade<select required value={city} onChange={(event) => selectCity(event.target.value)}><option value="">Selecione uma cidade</option>{availableCities.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label>Congregação<select required value={selectedCongregationId} onChange={(event) => selectCongregation(event.target.value)}><option value="">Selecione sua congregação</option>{cityCongregations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
        {currentUserNeedsAccess ? <form onSubmit={requestAccess}><label>Seu nome<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label><label>Telefone<input type="tel" required maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+55 DDD número" /></label><button type="submit" disabled={submitting || !selectedCongregationId}>{submitting ? 'Enviando...' : 'Solicitar acesso'}</button></form>
          : view === 'signup' ? <form onSubmit={signUp}><label>Seu nome<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label><label>Telefone<input type="tel" required maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+55 DDD número" /></label><label>E-mail<input autoComplete="username" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label><label>Senha<input autoComplete="new-password" type="password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /></label><button type="submit" disabled={submitting || !isSupabaseConfigured || !selectedCongregationId}>{submitting ? 'Criando conta...' : 'Criar conta'}</button><button type="button" className="gate-link" onClick={() => { setView('login'); setError(''); setNotice('') }}>Já tenho conta · voltar</button></form>
            : <form onSubmit={signIn}><label>E-mail<input autoComplete="username" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label><label>Senha<input autoComplete="current-password" type="password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label><button type="submit" disabled={submitting || !isSupabaseConfigured || !selectedCongregationId}>{submitting ? <><LoaderCircle size={16} className="gate-spin" /> Entrando...</> : 'Entrar'}</button><button type="button" className="gate-link" onClick={() => { setView('signup'); setError(''); setNotice('') }}>Primeiro acesso? Criar conta e solicitar aprovação</button><button type="button" className="gate-link" onClick={() => { setView('recover'); setError(''); setNotice('') }}>Esqueci minha senha</button></form>}
      </>}
    {!isSupabaseConfigured && <div className="gate-error"><AlertCircle size={16} />Configure as variáveis do Supabase para liberar o acesso.</div>}
  </section></main>
}

export default AdminGate
