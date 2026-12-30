import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Check, CircleAlert, LoaderCircle, Plus, RefreshCw, Search, ShieldCheck, ShieldOff, Users, X } from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import './PeoplePage.css'

type Person = {
  id: string
  name: string
  phone: string
  active: boolean
  created_at: string
}

function PeoplePage({ congregationId }: { congregationId: string }) {
  const [people, setPeople] = useState<Person[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [changingId, setChangingId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadPeople = useCallback(async () => {
    if (!supabase || !congregationId) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    const { data, error: queryError } = await supabase
      .from('people')
      .select('id, name, phone, active, created_at')
      .eq('congregation_id', congregationId)
      .order('name', { ascending: true })
    if (queryError) setError(`Não foi possível carregar os contatos: ${queryError.message}`)
    else setPeople((data ?? []) as Person[])
    setLoading(false)
  }, [congregationId])

  useEffect(() => { void loadPeople() }, [loadPeople])

  async function addPerson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setSaving(true)
    setError('')
    setNotice('')
    const { error: insertError } = await supabase.from('people').insert({
      congregation_id: congregationId,
      name: name.trim(),
      phone: phone.trim(),
      active: true,
      created_at: new Date().toISOString(),
    })
    if (insertError) setError(`Não foi possível cadastrar o contato: ${insertError.message}`)
    else {
      setName('')
      setPhone('')
      setFormOpen(false)
      setNotice('Contato cadastrado e autorizado a informar territórios.')
      await loadPeople()
    }
    setSaving(false)
  }

  async function toggleAuthorization(person: Person) {
    if (!supabase) return
    setChangingId(person.id)
    setError('')
    setNotice('')
    const { error: updateError } = await supabase.from('people').update({ active: !person.active }).eq('congregation_id', congregationId).eq('id', person.id)
    if (updateError) setError(`Não foi possível alterar a autorização: ${updateError.message}`)
    else {
      setNotice(person.active ? 'A autorização do contato foi desativada.' : 'O contato foi autorizado a informar territórios.')
      await loadPeople()
    }
    setChangingId(null)
  }

  const filteredPeople = people.filter((person) => `${person.name} ${person.phone}`.toLowerCase().includes(search.toLowerCase()))
  const authorizedCount = people.filter((person) => person.active).length

  return <div className="people-page">
    <section className="people-intro">
      <div>
        <div className="people-eyebrow"><Users size={14} /> ACESSO AO REGISTRO DE TERRITÓRIOS</div>
        <h1>Pessoas autorizadas</h1>
        <p>Cadastre os contatos que podem informar o andamento dos territórios.</p>
      </div>
      <button className="primary-button" onClick={() => { setFormOpen((open) => !open); setError(''); setNotice('') }}>
        {formOpen ? <X size={17} /> : <Plus size={17} />}{formOpen ? 'Fechar cadastro' : 'Adicionar contato'}
      </button>
    </section>

    {!isSupabaseConfigured && <div className="people-message people-error"><CircleAlert size={17} /><span>Configure a URL e a chave pública do Supabase no arquivo <code>.env.local</code> para carregar e salvar contatos.</span></div>}
    {error && <div className="people-message people-error"><CircleAlert size={17} /><span>{error} Se persistir, verifique se as políticas de acesso da tabela <code>people</code> permitem a operação.</span></div>}
    {notice && <div className="people-message people-success"><Check size={17} /><span>{notice}</span></div>}

    {formOpen && <form className="person-form" onSubmit={addPerson}>
      <div className="form-heading"><div><h2>Novo contato</h2><p>O contato ficará autorizado assim que for cadastrado.</p></div><span className="form-authorized"><ShieldCheck size={15} /> Autorizado</span></div>
      <div className="form-fields"><label>Nome completo<input autoFocus required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Maria da Silva" /></label><label>Número de telefone<input required type="tel" maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Ex.: +55 11 99999-9999" /></label><button className="primary-button" type="submit" disabled={saving || !isSupabaseConfigured}>{saving ? <LoaderCircle className="spinning" size={16} /> : <Plus size={16} />}{saving ? 'Salvando...' : 'Salvar contato'}</button></div>
      <p className="form-note">Informe o número com o código do país. Esta tela apenas cadastra a autorização; não envia mensagens.</p>
    </form>}

    <section className="people-summary">
      <div className="summary-card"><span className="summary-icon"><Users size={18} /></span><div><b>{people.length}</b><span>contatos cadastrados</span></div></div>
      <div className="summary-card"><span className="summary-icon authorized-icon"><ShieldCheck size={18} /></span><div><b>{authorizedCount}</b><span>com autorização ativa</span></div></div>
      <div className="summary-hint"><ShieldOff size={16} /><span>Desativar remove a permissão sem apagar o contato.</span></div>
    </section>

    <section className="panel people-list-panel">
      <div className="people-list-heading"><div><h2>Lista de contatos</h2><p>O status ativo define quem pode informar territórios.</p></div><button className="people-refresh" onClick={() => void loadPeople()} disabled={loading || !isSupabaseConfigured} aria-label="Atualizar lista"><RefreshCw size={16} className={loading ? 'spinning' : ''} /></button></div>
      <label className="people-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nome ou telefone" /></label>
      {loading ? <div className="people-empty"><LoaderCircle className="spinning" size={19} /> Carregando contatos...</div> : !isSupabaseConfigured ? <div className="people-empty">Aguardando configuração do Supabase.</div> : filteredPeople.length === 0 ? <div className="people-empty">{people.length === 0 ? 'Nenhum contato cadastrado ainda.' : 'Nenhum contato encontrado.'}</div> : <div className="people-table-wrap"><table className="people-table"><thead><tr><th>CONTATO</th><th>TELEFONE</th><th>AUTORIZAÇÃO</th><th /></tr></thead><tbody>{filteredPeople.map((person) => <tr key={person.id}><td><div className="people-name"><span className="people-avatar">{person.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span><b>{person.name}</b></div></td><td>{person.phone}</td><td><span className={person.active ? 'authorization-pill is-authorized' : 'authorization-pill is-inactive'}><i />{person.active ? 'Autorizado' : 'Desativado'}</span></td><td><button className={person.active ? 'authorization-action revoke' : 'authorization-action allow'} disabled={changingId === person.id} onClick={() => void toggleAuthorization(person)}>{changingId === person.id ? <LoaderCircle className="spinning" size={14} /> : person.active ? <ShieldOff size={14} /> : <ShieldCheck size={14} />}{person.active ? 'Desativar' : 'Autorizar'}</button></td></tr>)}</tbody></table></div>}
    </section>
  </div>
}

export default PeoplePage
