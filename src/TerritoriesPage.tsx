import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { AlertCircle, Check, CheckCircle2, Clock3, LoaderCircle, Map as MapIcon, Pencil, Plus, RefreshCw, Search, ShieldCheck, Trash2, X } from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import './TerritoriesPage.css'

type Territory = { id: string; number: number; description: string | null; current_person_id: string | null; current_assigned_at: string | null; archived_at: string | null }
type Person = { id: string; name: string; phone: string; active: boolean }
type Assignment = { id: string; territory_id: string; person_id: string; assigned_at: string }
type Completion = { id: string; territory_id: string; person_id: string; completed_at: string; week_start: string; created_at: string }

function localDateTime(value = new Date()) {
  const offset = value.getTimezoneOffset() * 60_000
  return new Date(value.getTime() - offset).toISOString().slice(0, 16)
}

function mondayFor(value: Date) {
  const day = value.getDay()
  const monday = new Date(value.getFullYear(), value.getMonth(), value.getDate() - (day === 0 ? 6 : day - 1))
  return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function TerritoriesPage({ congregationId }: { congregationId: string }) {
  const [territories, setTerritories] = useState<Territory[]>([])
  const [allTerritories, setAllTerritories] = useState<Territory[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [completions, setCompletions] = useState<Completion[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [territoryId, setTerritoryId] = useState('')
  const [personId, setPersonId] = useState('')
  const [completedAt, setCompletedAt] = useState(localDateTime)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadData = useCallback(async () => {
    if (!supabase || !congregationId) { setLoading(false); return }
    setLoading(true)
    setError('')
    const [territoryResult, peopleResult, completionResult, assignmentResult] = await Promise.all([
      supabase.from('territories').select('id, number, description, current_person_id, current_assigned_at, archived_at').eq('congregation_id', congregationId).order('number'),
      supabase.from('people').select('id, name, phone, active').eq('congregation_id', congregationId).order('name'),
      supabase.from('completions').select('id, territory_id, person_id, completed_at, week_start, created_at').eq('congregation_id', congregationId).order('completed_at', { ascending: false }),
      supabase.from('assignments').select('id, territory_id, person_id, assigned_at').eq('congregation_id', congregationId).order('assigned_at', { ascending: false }),
    ])
    const failures = [territoryResult.error, peopleResult.error, completionResult.error, assignmentResult.error].filter(Boolean)
    if (failures.length) setError(`Não foi possível carregar todos os dados: ${failures.map((item) => item?.message).join(' · ')}`)
    const loadedTerritories = (territoryResult.data ?? []) as Territory[]
    setAllTerritories(loadedTerritories)
    setTerritories(loadedTerritories.filter((territory) => !territory.archived_at))
    setPeople((peopleResult.data ?? []) as Person[])
    setCompletions((completionResult.data ?? []) as Completion[])
    setAssignments((assignmentResult.data ?? []) as Assignment[])
    setLoading(false)
  }, [congregationId])

  useEffect(() => { void loadData() }, [loadData])

  const personById = useMemo(() => new Map(people.map((person) => [person.id, person])), [people])
  const territoryById = useMemo(() => new Map(allTerritories.map((territory) => [territory.id, territory])), [allTerritories])
  const authorizedPeople = people.filter((person) => person.active)
  const filteredCompletions = completions.filter((completion) => {
    const territory = territoryById.get(completion.territory_id)
    const person = personById.get(completion.person_id)
    return `território ${territory?.number ?? ''} ${territory?.description ?? ''} ${person?.name ?? ''}`.toLowerCase().includes(search.toLowerCase())
  })

  function selectCompletionPerson(nextPersonId: string) {
    setPersonId(nextPersonId)
    setNotice('')
    if (!nextPersonId) { setTerritoryId(''); return }
    const latestAssignmentByTerritory = new Map<string, Assignment>()
    for (const assignment of assignments) {
      const current = latestAssignmentByTerritory.get(assignment.territory_id)
      if (!current || assignment.assigned_at > current.assigned_at) latestAssignmentByTerritory.set(assignment.territory_id, assignment)
    }
    const assigned = [...latestAssignmentByTerritory.values()]
      .filter((assignment) => assignment.person_id === nextPersonId)
      .filter((assignment) => !completions.some((completion) => completion.territory_id === assignment.territory_id && completion.completed_at >= assignment.assigned_at))
      .sort((left, right) => right.assigned_at.localeCompare(left.assigned_at))[0]
    if (assigned) {
      setTerritoryId(assigned.territory_id)
      const territory = territoryById.get(assigned.territory_id)
      setNotice(`Território ${territory ? `nº ${territory.number}` : ''} preenchido pela designação mais recente de ${personById.get(nextPersonId)?.name ?? 'contato'}.`)
    } else {
      setTerritoryId('')
      setNotice('Este contato não tem uma designação em andamento. Selecione o território manualmente.')
    }
  }

  async function submitCompletion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const chosenDate = new Date(completedAt)
    if (Number.isNaN(chosenDate.getTime())) { setError('Informe uma data e hora válidas.'); return }
    setSaving(true)
    setError('')
    setNotice('')
    const payload = {
      congregation_id: congregationId,
      territory_id: territoryId,
      person_id: personId,
      completed_at: chosenDate.toISOString(),
      week_start: mondayFor(chosenDate),
    }
    const { error: saveError } = editingId
      ? await supabase.from('completions').update(payload).eq('congregation_id', congregationId).eq('id', editingId)
      : await supabase.from('completions').insert(payload)
    if (saveError) setError(`Não foi possível ${editingId ? 'corrigir' : 'registrar'} a conclusão: ${saveError.message}`)
    else {
      const territory = territoryById.get(territoryId)
      setNotice(editingId
        ? `Conclusão do território ${territory ? `nº ${territory.number}` : ''} corrigida.`
        : `Conclusão do território ${territory ? `nº ${territory.number}` : ''} registrada e publicada no histórico.`)
      setFormOpen(false)
      setEditingId(null)
      setTerritoryId('')
      setPersonId('')
      setCompletedAt(localDateTime())
      await loadData()
    }
    setSaving(false)
  }

  function editCompletion(completion: Completion) {
    setEditingId(completion.id)
    setTerritoryId(completion.territory_id)
    setPersonId(completion.person_id)
    setCompletedAt(localDateTime(new Date(completion.completed_at)))
    setFormOpen(true)
    setError('')
    setNotice('')
    window.requestAnimationFrame(() => document.querySelector('.completion-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
  }

  async function deleteCompletion(completion: Completion) {
    if (!supabase) return
    const territory = territoryById.get(completion.territory_id)
    const territoryLabel = territory ? `território nº ${territory.number}` : 'esta conclusão'
    if (!window.confirm(`Excluir o registro de conclusão do ${territoryLabel}? Esta ação não pode ser desfeita.`)) return
    setDeletingId(completion.id)
    setError('')
    setNotice('')
    const { error: deleteError } = await supabase.from('completions').delete().eq('congregation_id', congregationId).eq('id', completion.id)
    if (deleteError) setError(`Não foi possível excluir a conclusão: ${deleteError.message}`)
    else {
      if (editingId === completion.id) {
        setEditingId(null)
        setFormOpen(false)
      }
      setNotice(`Conclusão do ${territoryLabel} excluída.`)
      await loadData()
    }
    setDeletingId(null)
  }

  return <div className="territories-page">
    <section className="territories-intro"><div><div className="territories-eyebrow"><MapIcon size={14} /> ACOMPANHAMENTO DA COMUNIDADE</div><h1>Territórios</h1><p>Consulte os territórios e registre quando um trabalho for concluído.</p></div><div className="territories-intro-actions"><button className="primary-button" onClick={() => { if (formOpen) { setFormOpen(false); setEditingId(null) } else { setFormOpen(true); setEditingId(null); setTerritoryId(''); setPersonId(''); setCompletedAt(localDateTime()) }; setError(''); setNotice('') }}>{formOpen ? <X size={17} /> : <Plus size={17} />}{formOpen ? 'Fechar' : 'Registrar conclusão'}</button></div></section>

    {!isSupabaseConfigured && <div className="territories-message territories-error"><AlertCircle size={17} />Configure o Supabase em <code>.env.local</code> para carregar territórios e gravar conclusões.</div>}
    {error && <div className="territories-message territories-error"><AlertCircle size={17} /><span>{error} Confira também as políticas de acesso (RLS) das tabelas usadas.</span></div>}
    {notice && <div className="territories-message territories-success"><Check size={17} /><span>{notice}</span></div>}

    {formOpen && <form className="completion-form" onSubmit={submitCompletion}><div className="completion-form-heading"><div><h2>{editingId ? 'Corrigir conclusão' : 'Registrar território concluído'}</h2><p>{editingId ? 'Atualize os dados do registro selecionado.' : 'O registro aparecerá no histórico assim que o Supabase confirmar a gravação.'}</p></div><span><ShieldCheck size={14} /> Contatos ativos</span></div><div className="completion-fields"><label>Território<select required value={territoryId} onChange={(event) => setTerritoryId(event.target.value)}><option value="">Selecione o território</option>{territories.map((territory) => <option key={territory.id} value={territory.id}>Nº {territory.number}{territory.description ? ` — ${territory.description}` : ''}</option>)}</select></label><label>Contato que concluiu<select required value={personId} onChange={(event) => editingId ? selectCompletionPerson(event.target.value) : selectCompletionPerson(event.target.value)}><option value="">Selecione a pessoa</option>{(editingId ? people : authorizedPeople).map((person) => <option key={person.id} value={person.id}>{person.name} · {person.phone}{!person.active ? ' (inativo)' : ''}</option>)}</select></label><label>Data e hora da conclusão<input required type="datetime-local" value={completedAt} onChange={(event) => setCompletedAt(event.target.value)} /></label><button className="primary-button" type="submit" disabled={saving || !isSupabaseConfigured || territories.length === 0 || (editingId ? people.length === 0 : authorizedPeople.length === 0)}>{saving ? <LoaderCircle className="territory-spin" size={16} /> : <CheckCircle2 size={16} />}{saving ? 'Salvando...' : editingId ? 'Salvar correção' : 'Salvar conclusão'}</button></div>{!editingId && authorizedPeople.length === 0 && <p className="completion-note">Cadastre e autorize pelo menos um contato em Pessoas antes de registrar uma conclusão.</p>}</form>}

    <section className="territory-overview"><div className="territory-overview-card"><span className="territory-overview-icon"><MapIcon size={18} /></span><div><b>{territories.length}</b><span>territórios cadastrados</span></div></div><div className="territory-overview-card"><span className="territory-overview-icon completion-icon"><CheckCircle2 size={18} /></span><div><b>{completions.length}</b><span>conclusões registradas</span></div></div><div className="territory-overview-hint"><Clock3 size={16} /><span>Novos registros entram no histórico por data de conclusão.</span></div></section>

    <section className="panel completion-history"><div className="completion-history-heading"><div><h2>Histórico de conclusões</h2><p>Registros enviados ao site e armazenados no Supabase.</p></div><button className="territory-refresh" onClick={() => void loadData()} disabled={loading || !isSupabaseConfigured} aria-label="Atualizar dados"><RefreshCw size={16} className={loading ? 'territory-spin' : ''} /></button></div><label className="completion-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar território ou pessoa" /></label>{loading ? <div className="completion-empty"><LoaderCircle size={18} className="territory-spin" /> Carregando dados...</div> : !isSupabaseConfigured ? <div className="completion-empty">Aguardando configuração do Supabase.</div> : filteredCompletions.length === 0 ? <div className="completion-empty">{completions.length === 0 ? 'Ainda não há conclusões registradas.' : 'Nenhum resultado encontrado.'}</div> : <div className="completion-table-wrap"><table className="completion-table"><thead><tr><th>TERRITÓRIO</th><th>CONCLUÍDO POR</th><th>DATA DA CONCLUSÃO</th><th>SEMANA</th><th>AÇÕES</th></tr></thead><tbody>{filteredCompletions.map((completion) => { const territory = territoryById.get(completion.territory_id); const person = personById.get(completion.person_id); const territoryLabel = `território nº ${territory?.number ?? 'desconhecido'}`; return <tr key={completion.id}><td><div className="completion-territory"><span><MapIcon size={16} /></span><div><b>Território nº {territory?.number ?? '—'}</b><small>{territory?.description || 'Sem descrição'}</small></div></div></td><td>{person?.name ?? 'Contato não encontrado'}</td><td>{formatDate(completion.completed_at)}</td><td>{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${completion.week_start}T12:00:00Z`))}</td><td><div className="completion-row-actions"><button type="button" aria-label={`Editar conclusão do ${territoryLabel}`} title="Editar conclusão" onClick={() => editCompletion(completion)} disabled={saving || deletingId !== null}><Pencil size={15} /></button><button type="button" aria-label={`Excluir conclusão do ${territoryLabel}`} title="Excluir conclusão" onClick={() => void deleteCompletion(completion)} disabled={saving || deletingId !== null}>{deletingId === completion.id ? <LoaderCircle size={15} className="territory-spin" /> : <Trash2 size={15} />}</button></div></td></tr> })}</tbody></table></div>}</section>
  </div>
}

export default TerritoriesPage

