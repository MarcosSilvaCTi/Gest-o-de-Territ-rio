import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { AlertCircle, CalendarDays, Check, ClipboardList, Download, LoaderCircle, Map as MapIcon, MessageCircle, Pencil, Plus, RefreshCw, Search, Trash2, Users, X } from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import './AssignmentsPage.css'

type Assignment = { id: string; territory_id: string; person_id: string; assigned_at: string; departure: string | null }
type Territory = { id: string; number: number; description: string | null; archived_at: string | null }
type Person = { id: string; name: string; active: boolean }
type Completion = { territory_id: string; completed_at: string }

function localDateTime(value = new Date()) {
  const offset = value.getTimezoneOffset() * 60_000
  return new Date(value.getTime() - offset).toISOString().slice(0, 16)
}

function weekBounds(value: string) {
  const monday = new Date(`${value}T12:00:00`)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  const nextMonday = new Date(monday)
  nextMonday.setDate(nextMonday.getDate() + 7)
  return { start: localDateTime(monday).slice(0, 10), end: localDateTime(nextMonday).slice(0, 10) }
}

function AssignmentsPage({ congregationId, defaultDeparture = '' }: { congregationId: string; defaultDeparture?: string }) {
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [territories, setTerritories] = useState<Territory[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [completions, setCompletions] = useState<Completion[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [personId, setPersonId] = useState('')
  const [territoryId, setTerritoryId] = useState('')
  const [assignedAt, setAssignedAt] = useState(localDateTime)
  const [departure, setDeparture] = useState(defaultDeparture)
  const [search, setSearch] = useState('')
  const [exportWeek, setExportWeek] = useState(() => localDateTime().slice(0, 10))
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadAssignments = useCallback(async () => {
    if (!supabase || !congregationId) { setLoading(false); return }
    setLoading(true)
    setError('')
    const [assignmentResult, territoryResult, personResult, completionResult] = await Promise.all([
      supabase.from('assignments').select('id, territory_id, person_id, assigned_at, departure').eq('congregation_id', congregationId).order('assigned_at', { ascending: false }),
      supabase.from('territories').select('id, number, description, archived_at').eq('congregation_id', congregationId),
      supabase.from('people').select('id, name, active').eq('congregation_id', congregationId).order('name'),
      supabase.from('completions').select('territory_id, completed_at').eq('congregation_id', congregationId),
    ])
    const failures = [assignmentResult.error, territoryResult.error, personResult.error, completionResult.error].filter(Boolean)
    if (failures.length) setError(failures.map((item) => item?.message).join(' · '))
    setAssignments((assignmentResult.data ?? []) as Assignment[])
    setTerritories((territoryResult.data ?? []) as Territory[])
    setPeople((personResult.data ?? []) as Person[])
    setCompletions((completionResult.data ?? []) as Completion[])
    setLoading(false)
  }, [congregationId])

  useEffect(() => { void loadAssignments() }, [loadAssignments])
  useEffect(() => { if (!formOpen || !editingId) setDeparture(defaultDeparture) }, [defaultDeparture, formOpen, editingId])
  const territoryById = new Map(territories.map((item) => [item.id, item]))
  const personById = new Map(people.map((item) => [item.id, item]))
  const openAssignments = useMemo(() => {
    const latestByTerritory = new Map<string, Assignment>()
    for (const assignment of assignments) {
      const latest = latestByTerritory.get(assignment.territory_id)
      if (!latest || assignment.assigned_at > latest.assigned_at) latestByTerritory.set(assignment.territory_id, assignment)
    }
    return [...latestByTerritory.values()].filter((assignment) => !completions.some((completion) => completion.territory_id === assignment.territory_id && completion.completed_at >= assignment.assigned_at))
  }, [assignments, completions])
  const activeAssignmentForTerritory = openAssignments.find((assignment) => assignment.territory_id === territoryId && assignment.id !== editingId)
  const territoryConflict = Boolean(activeAssignmentForTerritory && personId && activeAssignmentForTerritory.person_id !== personId)
  const selectedWeekBounds = weekBounds(exportWeek)
  const exportAssignments = assignments.filter((assignment) => {
    const localDate = localDateTime(new Date(assignment.assigned_at)).slice(0, 10)
    return localDate >= selectedWeekBounds.start && localDate < selectedWeekBounds.end
  })
  const filteredAssignments = useMemo(() => assignments.filter((item) => {
    const territory = territoryById.get(item.territory_id)
    const person = personById.get(item.person_id)
    return ` ${person?.name ?? ''} ${territory?.number ?? ''} território ${territory?.description ?? ''} ${item.departure ?? ''}`.toLowerCase().includes(search.toLowerCase())
  }), [assignments, territoryById, personById, search])

  async function createAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    if (territoryConflict && activeAssignmentForTerritory) {
      const number = territoryById.get(activeAssignmentForTerritory.territory_id)?.number
      const person = personById.get(activeAssignmentForTerritory.person_id)?.name ?? 'outro dirigente'
      setError(`O território nº ${number ?? '—'} continua designado a ${person}. Registre a conclusão antes de passá-lo para outra pessoa.`)
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    const payload = {
      congregation_id: congregationId,
      territory_id: territoryId,
      person_id: personId,
      assigned_at: new Date(assignedAt).toISOString(),
      departure: departure.trim(),
    }
    const { error: saveError } = editingId
      ? await supabase.from('assignments').update(payload).eq('congregation_id', congregationId).eq('id', editingId)
      : await supabase.from('assignments').insert(payload)
    if (saveError) setError(`Não foi possível ${editingId ? 'alterar' : 'salvar'} a designação: ${saveError.message}`)
    else {
      setFormOpen(false)
      setEditingId(null)
      setPersonId('')
      setTerritoryId('')
      setDeparture(defaultDeparture)
      setAssignedAt(localDateTime())
      setNotice(editingId ? 'Designação atualizada.' : 'Designação salva.')
      await loadAssignments()
    }
    setSaving(false)
  }

  function editAssignment(item: Assignment) {
    setEditingId(item.id)
    setPersonId(item.person_id)
    setTerritoryId(item.territory_id)
    setAssignedAt(localDateTime(new Date(item.assigned_at)))
    setDeparture(item.departure ?? '')
    setFormOpen(true)
    setNotice('')
    setError('')
    window.requestAnimationFrame(() => document.querySelector('.assignment-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
  }

  async function deleteAssignment(item: Assignment) {
    if (!supabase) return
    const territory = territoryById.get(item.territory_id)
    const territoryLabel = territory ? `território nº ${territory.number}` : 'esta designação'
    if (!window.confirm(`Excluir a designação de ${personById.get(item.person_id)?.name ?? 'Pessoa'} para o ${territoryLabel}? Esta ação não pode ser desfeita.`)) return
    setSaving(true)
    setError('')
    setNotice('')
    const { error: deleteError } = await supabase.from('assignments').delete().eq('congregation_id', congregationId).eq('id', item.id)
    if (deleteError) setError(`Não foi possível excluir a designação: ${deleteError.message}`)
    else {
      if (editingId === item.id) { setEditingId(null); setFormOpen(false) }
      setNotice(`Designação do ${territoryLabel} excluída.`)
      await loadAssignments()
    }
    setSaving(false)
  }

  function shareAssignment(item: Assignment) {
    const territory = territoryById.get(item.territory_id)
    const message = [
      '📋 *Designação de campo*',
      '',
      `📅 Data e horário: ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.assigned_at))}`,
      `👤 Dirigente: ${personById.get(item.person_id)?.name ?? 'Pessoa não encontrada'}`,
      `📍 Saída: ${item.departure || 'Não informada'}`,
      `🗺️ Território: ${territory ? `Nº ${territory.number}${territory.description ? ` — ${territory.description}` : ''}` : 'Não encontrado'}`,
      ...(territory && import.meta.env.VITE_TERRITORY_MAP_URL ? ['', `Consulte seu território: ${String(import.meta.env.VITE_TERRITORY_MAP_URL).replace(/\/$/, "")}/?territorio=${territory.number}`] : []),
    ].join('\n')
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer')
  }

  async function downloadSchedule() {
    if (!exportAssignments.length) return
    setDownloading(true)
    const ExcelJS = await import('exceljs')
    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'Gestão de Territórios'
    const sheet = workbook.addWorksheet('Saídas de campo', { views: [{ state: 'frozen', ySplit: 1 }] })
    sheet.mergeCells('A1:B1')
    sheet.getCell('A1').value = 'Data'
    sheet.getCell('C1').value = 'Horário'
    sheet.getCell('D1').value = 'Dirigente'
    sheet.getCell('E1').value = 'Saída'
    sheet.getCell('F1').value = 'Território'
    sheet.columns = [{ width: 18 }, { width: 12 }, { width: 14 }, { width: 28 }, { width: 23 }, { width: 18 }]
    const ordered = [...exportAssignments].sort((left, right) => left.assigned_at.localeCompare(right.assigned_at))
    for (const assignment of ordered) {
      const scheduled = new Date(assignment.assigned_at)
      const territory = territoryById.get(assignment.territory_id)
      const row = sheet.addRow([
        new Intl.DateTimeFormat('pt-BR', { weekday: 'long' }).format(scheduled),
        scheduled,
        scheduled,
        personById.get(assignment.person_id)?.name ?? 'Pessoa não encontrada',
        assignment.departure ?? '',
        territory ? `${territory.number}${territory.description ? ` · ${territory.description}` : ''}` : 'Território não encontrado',
      ])
      row.getCell(2).numFmt = 'dd/mm'
      row.getCell(3).numFmt = 'hh:mm'
    }
    const lastRow = sheet.rowCount
    for (let rowNumber = 2; rowNumber <= lastRow;) {
      let end = rowNumber
      const dateKey = new Date(ordered[rowNumber - 2].assigned_at).toDateString()
      while (end < lastRow && new Date(ordered[end - 1].assigned_at).toDateString() === dateKey) end++
      if (end > rowNumber) { sheet.mergeCells(rowNumber, 1, end, 1); sheet.mergeCells(rowNumber, 2, end, 2) }
      rowNumber = end + 1
    }
    sheet.eachRow((row, rowNumber) => {
      row.height = rowNumber === 1 ? 30 : 27
      row.eachCell({ includeEmpty: true }, (cell) => {
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        cell.border = { top: { style: 'thin', color: { argb: 'FF242424' } }, left: { style: 'thin', color: { argb: 'FF242424' } }, bottom: { style: 'thin', color: { argb: 'FF242424' } }, right: { style: 'thin', color: { argb: 'FF242424' } } }
        if (rowNumber === 1) { cell.font = { bold: true, italic: true, size: 14, color: { argb: 'FF171717' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFC6C6' } } }
        else { cell.font = { bold: true, italic: true, size: 12 }; if (rowNumber % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF7F7' } } }
      })
    })
    const buffer = await workbook.xlsx.writeBuffer()
    const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `saidas-de-campo-${selectedWeekBounds.start}.xlsx`
    link.click()
    URL.revokeObjectURL(url)
    setDownloading(false)
  }

  return <div className="assignments-page"><section className="assignments-intro"><div><div className="assignments-eyebrow"><ClipboardList size={14} /> SAÍDAS DE CAMPO</div><h1>Designações</h1><p>Planeje as saídas de campo e baixe a programação no formato da sua planilha.</p></div><div className="assignment-actions"><label className="assignment-export-week"><span>Semana do Excel</span><input type="date" value={exportWeek} onChange={(event) => setExportWeek(event.target.value)} aria-label="Escolher uma data da semana para exportar" /></label><button className="assignment-secondary" onClick={() => void downloadSchedule()} disabled={downloading || exportAssignments.length === 0} title={`${exportAssignments.length} saída(s) na semana selecionada`}><Download size={15} />{downloading ? 'Preparando...' : `Baixar Excel (${exportAssignments.length})`}</button><button className="assignment-primary" onClick={() => { if (formOpen) { setFormOpen(false); setEditingId(null) } else { setFormOpen(true); setEditingId(null); setPersonId(''); setTerritoryId(''); setAssignedAt(localDateTime()); setDeparture(defaultDeparture) }; setNotice(''); setError('') }} disabled={!isSupabaseConfigured}><Plus size={16} />Nova designação</button><button className="assignment-refresh" onClick={() => void loadAssignments()} disabled={loading || !isSupabaseConfigured} aria-label="Atualizar designações"><RefreshCw size={16} className={loading ? 'assignment-spin' : ''} /></button></div></section>
    <div className="assignment-callout"><AlertCircle size={18} /><div><b>Modelo de saída</b><p>Cada registro guarda data e horário, dirigente, local da saída e território. A migração aditiva adiciona somente o campo necessário à tabela existente.</p></div></div>
    {notice && <div className="assignment-success"><Check size={16} />{notice}</div>}
    {formOpen && <form className="assignment-form" onSubmit={createAssignment}>
      <div className="assignment-form-heading"><div><h2>{editingId ? 'Editar designação' : 'Nova designação'}</h2><p>Informe os dados da saída de campo.</p></div><button type="button" className="assignment-close" aria-label="Fechar formulário" onClick={() => { setFormOpen(false); setEditingId(null) }}><X size={17} /></button></div>
      <div className="assignment-fields">
        <label>Data<input type="date" required value={assignedAt.slice(0, 10)} onChange={(event) => setAssignedAt(`${event.target.value}T${assignedAt.slice(11, 16)}`)} /></label>
        <label>Horário<input type="time" required value={assignedAt.slice(11, 16)} onChange={(event) => setAssignedAt(`${assignedAt.slice(0, 10)}T${event.target.value}`)} /></label>
        <label>Dirigente<select required value={personId} onChange={(event) => { setPersonId(event.target.value); setError('') }}><option value="">Selecione uma pessoa</option>{people.filter((person) => person.active || (editingId && person.id === personId)).map((person) => <option key={person.id} value={person.id}>{person.name}{person.active ? '' : ' (inativo)'}</option>)}</select></label>
        <label>Saída / local<input required maxLength={120} value={departure} onChange={(event) => setDeparture(event.target.value)} placeholder="Ex.: Salão, Zoom, nome do ponto" /></label>
        <label>Território<select required value={territoryId} onChange={(event) => { setTerritoryId(event.target.value); setError('') }}><option value="">Selecione um território</option>{territories.filter((territory) => !territory.archived_at).map((territory) => <option key={territory.id} value={territory.id}>Nº {territory.number}{territory.description ? ` · ${territory.description}` : ''}</option>)}</select>
          {activeAssignmentForTerritory && <span className="assignment-conflict-note">Este território continua designado a {personById.get(activeAssignmentForTerritory.person_id)?.name ?? 'outro dirigente'} e ainda não foi concluído. Ele pode receber outros territórios, mas este não pode ser passado a outra pessoa antes da conclusão.</span>}
        </label>
      </div>
      <div className="assignment-form-footer"><button type="button" className="assignment-cancel" onClick={() => { setFormOpen(false); setEditingId(null) }}>Cancelar</button><button className="assignment-primary" type="submit" disabled={saving || !people.some((person) => person.active || (editingId && person.id === personId)) || !territories.some((territory) => !territory.archived_at) || territoryConflict}>{saving ? 'Salvando...' : editingId ? 'Salvar alterações' : 'Salvar designação'}</button></div>
    </form>}
    {!isSupabaseConfigured && <div className="assignment-callout assignment-error"><AlertCircle size={17} /> Configure o Supabase para consultar designações reais.</div>}
    {error && <div className="assignment-callout assignment-error"><AlertCircle size={17} /> Falha ao carregar designações: {error}</div>}
    <section className="assignment-summary"><article><span><ClipboardList size={18} /></span><div><b>{assignments.length}</b><small>registros atuais</small></div></article><article><span><Users size={18} /></span><div><b>{new Set(assignments.map((item) => item.person_id)).size}</b><small>pessoas designadas</small></div></article></section>
    <section className="panel assignment-list"><div className="assignment-list-heading"><div><h2>Designações atuais</h2><p>Saídas cadastradas no sistema.</p></div><label className="assignment-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar dirigente ou território" /></label></div>{loading ? <div className="assignment-empty"><LoaderCircle size={18} className="assignment-spin" /> Carregando...</div> : !filteredAssignments.length ? <div className="assignment-empty">{assignments.length ? 'Nenhuma designação corresponde à busca.' : 'Ainda não há designações cadastradas.'}</div> : <div className="assignment-table-wrap"><table className="assignment-table"><thead><tr><th>DATA E HORÁRIO</th><th>DIRIGENTE</th><th>SAÍDA</th><th>TERRITÓRIO</th><th>AÇÕES</th></tr></thead><tbody>{filteredAssignments.map((item) => { const territory = territoryById.get(item.territory_id); const personName = personById.get(item.person_id)?.name ?? 'Pessoa não encontrada'; return <tr key={item.id}><td><span className="assignment-date"><CalendarDays size={15} />{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.assigned_at))}</span></td><td>{personName}</td><td>{item.departure || '—'}</td><td><span className="assignment-territory"><MapIcon size={15} />{territory ? `Nº ${territory.number}` : 'Território não encontrado'}{territory?.description ? ` · ${territory.description}` : ''}</span></td><td><div className="assignment-row-actions"><button type="button" title="Compartilhar no WhatsApp" aria-label={`Compartilhar designação de ${personName} no WhatsApp`} onClick={() => shareAssignment(item)}><MessageCircle size={15} /></button><button type="button" title="Editar designação" aria-label={`Editar designação de ${personName}`} onClick={() => editAssignment(item)} disabled={saving}><Pencil size={15} /></button><button type="button" title="Excluir designação" aria-label={`Excluir designação de ${personName}`} onClick={() => void deleteAssignment(item)} disabled={saving}><Trash2 size={15} /></button></div></td></tr> })}</tbody></table></div>}</section>
  </div>
}

export default AssignmentsPage
