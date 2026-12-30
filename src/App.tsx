import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Activity, ArrowRight, Bell, CalendarDays, CheckCircle2, ChevronDown, CircleHelp, ClipboardList, Compass, Download, LayoutDashboard, Map as MapIcon, Menu, MoreHorizontal, Plus, Search, Settings2, ShieldCheck, Users } from 'lucide-react'
import './App.css'
import './metrics.css'
import PeoplePage from './PeoplePage'
import TerritoriesPage from './TerritoriesPage'
import ReportsPage from './ReportsPage'
import AssignmentsPage from './AssignmentsPage'
import SettingsPage from './SettingsPage'
import { AdminNameContext, CongregationContext, PlatformAdminContext } from './AdminGate'
import { supabase } from './lib/supabase'

type Territory = { id: string; number: number; description: string | null; created_at: string }
type Assignment = { id: string; territory_id: string; person_id: string; assigned_at: string }
type Completion = { id: string; territory_id: string; person_id: string; completed_at: string; week_start: string; whatsapp_message_id: string | null; original_message: string | null }
type Person = { id: string; name: string; active: boolean }
type DashboardTerritory = { id: string; number: number; description: string | null; person: string; date: string; status: 'Em andamento' | 'Aguardando' | 'Concluído'; activityAt: number }
type NotificationItem = { id: string; title: string; detail: string; timestamp: number; page: 'Territórios' | 'Saídas de campo' }

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function mondayKey(date: Date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  return dateKey(monday)
}

function shortDate(value: string) {
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(new Date(value)).replace('.', '')
}

function readSavedPage() {
  try {
    const saved = sessionStorage.getItem('territory-active-page')
    return ['Visão geral', 'Territórios', 'Pessoas', 'Saídas de campo', 'Relatórios', 'Configurações'].includes(saved ?? '') ? saved! : 'Visão geral'
  } catch { return 'Visão geral' }
}

function readPreference(key: string, fallback: string) {
  try { return localStorage.getItem(key) ?? fallback } catch { return fallback }
}

function App() {
  const adminName = useContext(AdminNameContext)
  const congregation = useContext(CongregationContext)
  const isPlatformAdmin = useContext(PlatformAdminContext)
  const congregationId = congregation?.id ?? ''
  const [organizationName, setOrganizationName] = useState(congregation?.name ?? 'Gestão de Territórios')
  const adminInitials = adminName.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('') || 'AD'
  const [active, setActive] = useState(readSavedPage)
  const [menuOpen, setMenuOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [notificationsSeenAt, setNotificationsSeenAt] = useState(() => Number(readPreference('territory-notifications-seen-at', '0')) || 0)
  const [defaultDeparture, setDefaultDeparture] = useState(congregation?.default_departure ?? '')
  const [search, setSearch] = useState('')
  const [activityStart, setActivityStart] = useState(() => { const date = new Date(); date.setDate(date.getDate() - 6); return dateKey(date) })
  const [activityEnd, setActivityEnd] = useState(() => dateKey(new Date()))
  const [territoryCount, setTerritoryCount] = useState(0)
  const [assignedPeopleCount, setAssignedPeopleCount] = useState(0)
  const [ongoingCount, setOngoingCount] = useState(0)
  const [completedCount, setCompletedCount] = useState(0)
  const [recentTerritories, setRecentTerritories] = useState<DashboardTerritory[]>([])
  const [dashboardCompletions, setDashboardCompletions] = useState<Completion[]>([])
  const [dashboardTerritories, setDashboardTerritories] = useState<Territory[]>([])
  const [dashboardPeople, setDashboardPeople] = useState<Person[]>([])
  const [dashboardError, setDashboardError] = useState('')
  const [dashboardLoading, setDashboardLoading] = useState(true)
  const completionPercent = territoryCount ? Math.round((completedCount / territoryCount) * 100) : 0
  const pendingCount = Math.max(0, territoryCount - ongoingCount - completedCount)
  const hasValidActivityRange = Boolean(activityStart && activityEnd && activityStart <= activityEnd)
  const activityCompletions = useMemo(() => dashboardCompletions.filter((item) => {
    const completedDate = dateKey(new Date(item.completed_at))
    return hasValidActivityRange && completedDate >= activityStart && completedDate <= activityEnd
  }), [dashboardCompletions, activityStart, activityEnd, hasValidActivityRange])
  const activityDays = useMemo(() => {
    if (!hasValidActivityRange) return []
    const start = new Date(`${activityStart}T12:00:00`)
    const end = new Date(`${activityEnd}T12:00:00`)
    const dayCount = Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1
    if (dayCount <= 14) {
      const counts = new Map<string, number>()
      for (const item of activityCompletions) {
        const key = dateKey(new Date(item.completed_at))
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
      return Array.from({ length: dayCount }, (_, index) => {
        const date = new Date(start)
        date.setDate(date.getDate() + index)
        return { day: new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(date).replace('.', ''), count: counts.get(dateKey(date)) ?? 0 }
      })
    }
    if (dayCount <= 62) {
      const counts = new Map<string, number>()
      for (const item of activityCompletions) {
        const key = mondayKey(new Date(item.completed_at))
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
      const weeks: Array<{ day: string; count: number }> = []
      const cursor = new Date(start)
      while (cursor <= end) {
        const key = mondayKey(cursor)
        const monday = new Date(`${key}T12:00:00`)
        weeks.push({ day: new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(monday), count: counts.get(key) ?? 0 })
        cursor.setDate(cursor.getDate() + 7)
      }
      return weeks
    }
    const counts = new Map<string, number>()
    for (const item of activityCompletions) {
      const date = new Date(item.completed_at)
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const month = new Date(start.getFullYear(), start.getMonth(), 1, 12)
    const lastMonth = new Date(end.getFullYear(), end.getMonth(), 1, 12)
    const months: Array<{ day: string; count: number }> = []
    while (month <= lastMonth) {
      const key = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`
      months.push({ day: new Intl.DateTimeFormat('pt-BR', { month: 'short', year: '2-digit' }).format(month).replace('.', ''), count: counts.get(key) ?? 0 })
      month.setMonth(month.getMonth() + 1)
    }
    return months
  }, [activityCompletions, activityStart, activityEnd, hasValidActivityRange])
  const periodCompletionCount = activityCompletions.length
  const maxActivity = Math.max(1, ...activityDays.map((item) => item.count))
  const filtered = useMemo(() => recentTerritories.filter((item) => `território ${item.number} ${item.description ?? ''} ${item.person}`.toLowerCase().includes(search.toLowerCase())), [recentTerritories, search])
  const now = new Date()
  const formattedDate = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(now)
  const formattedDateUpper = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now).toLocaleUpperCase('pt-BR')
  const loadDashboard = useCallback(async () => {
    if (!supabase || !congregationId) { setDashboardLoading(false); return }
    setDashboardLoading(true)
    setDashboardError('')
    const [territoryResult, assignmentResult, completionResult, peopleResult] = await Promise.all([
      supabase.from('territories').select('id, number, description, created_at').eq('congregation_id', congregationId).is('archived_at', null).order('number'),
      supabase.from('assignments').select('id, territory_id, person_id, assigned_at').eq('congregation_id', congregationId).order('assigned_at', { ascending: false }),
      supabase.from('completions').select('id, territory_id, person_id, completed_at, week_start, whatsapp_message_id, original_message').eq('congregation_id', congregationId).order('completed_at', { ascending: false }),
      supabase.from('people').select('id, name, active').eq('congregation_id', congregationId),
    ])
    const failures = [territoryResult.error, assignmentResult.error, completionResult.error, peopleResult.error].filter(Boolean)
    if (failures.length) {
      setDashboardError('Não foi possível atualizar o painel com os dados do Supabase. Confira as políticas de acesso das tabelas.')
      setDashboardLoading(false)
      return
    }
    const territories = (territoryResult.data ?? []) as Territory[]
    const assignments = (assignmentResult.data ?? []) as Assignment[]
    const completions = (completionResult.data ?? []) as Completion[]
    const people = (peopleResult.data ?? []) as Person[]
    const personById = new Map(people.map((person) => [person.id, person]))
    const territoryById = new Map(territories.map((territory) => [territory.id, territory]))
    const latestActivities: NotificationItem[] = [
      ...assignments.map((item) => ({
        id: `assignment-${item.id}`,
        title: 'Nova designação',
        detail: `Território nº ${territoryById.get(item.territory_id)?.number ?? '—'} · ${personById.get(item.person_id)?.name ?? 'Pessoa não encontrada'}`,
        timestamp: new Date(item.assigned_at).getTime(),
        page: 'Saídas de campo' as const,
      })),
      ...completions.map((item) => ({
        id: `completion-${item.id}`,
        title: 'Território concluído',
        detail: `Território nº ${territoryById.get(item.territory_id)?.number ?? '—'} · ${personById.get(item.person_id)?.name ?? 'Pessoa não encontrada'}`,
        timestamp: new Date(item.completed_at).getTime(),
        page: 'Territórios' as const,
      })),
    ].filter((item) => Number.isFinite(item.timestamp)).sort((left, right) => right.timestamp - left.timestamp).slice(0, 8)
    setNotifications(latestActivities)
    const latestAssignment = new Map<string, Assignment>()
    for (const assignment of assignments) {
      const current = latestAssignment.get(assignment.territory_id)
      if (!current || assignment.assigned_at > current.assigned_at) latestAssignment.set(assignment.territory_id, assignment)
    }
    const latestCompletion = new Map<string, Completion>()
    for (const completion of completions) {
      const current = latestCompletion.get(completion.territory_id)
      if (!current || completion.completed_at > current.completed_at) latestCompletion.set(completion.territory_id, completion)
    }
    const ongoingIds = new Set<string>()
    for (const [territoryId, assignment] of latestAssignment) {
      const completion = latestCompletion.get(territoryId)
      if (!completion || completion.completed_at < assignment.assigned_at) ongoingIds.add(territoryId)
    }
    const completedIds = new Set([...latestCompletion.keys()].filter((id) => !ongoingIds.has(id)))
    const thirtyDaysAgo = new Date()
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
    const completedRecentIds = new Set(completions.filter((item) => new Date(item.completed_at) >= thirtyDaysAgo).map((item) => item.territory_id))
    for (const id of ongoingIds) completedRecentIds.delete(id)
    const recent = territories.map((territory) => {
      const assignment = latestAssignment.get(territory.id)
      const completion = latestCompletion.get(territory.id)
      const isOngoing = ongoingIds.has(territory.id)
      const isRecentlyCompleted = completedIds.has(territory.id)
      const activityAt = Math.max(new Date(territory.created_at).getTime(), assignment ? new Date(assignment.assigned_at).getTime() : 0, completion ? new Date(completion.completed_at).getTime() : 0)
      return {
        id: territory.id,
        number: territory.number,
        description: territory.description,
        person: assignment ? personById.get(assignment.person_id)?.name ?? 'Pessoa não encontrada' : 'Sem responsável',
        date: shortDate(assignment?.assigned_at ?? territory.created_at),
        status: isOngoing ? 'Em andamento' as const : isRecentlyCompleted ? 'Concluído' as const : 'Aguardando' as const,
        activityAt,
      }
    }).sort((left, right) => right.activityAt - left.activityAt).slice(0, 5)
    setTerritoryCount(territories.length)
    setAssignedPeopleCount(new Set([...ongoingIds].map((id) => latestAssignment.get(id)?.person_id).filter((id): id is string => Boolean(id))).size)
    setOngoingCount(ongoingIds.size)
    setCompletedCount(completedRecentIds.size)
    setRecentTerritories(recent)
    setDashboardCompletions(completions)
    setDashboardTerritories(territories)
    setDashboardPeople(people)
    setDashboardLoading(false)
  }, [congregationId])

  useEffect(() => { void loadDashboard() }, [loadDashboard])
  useEffect(() => {
    try { sessionStorage.setItem('territory-active-page', active) } catch { /* A navegação continua disponível sem armazenamento local. */ }
    const scrollKey = `territory-scroll-${active}`
    try { window.requestAnimationFrame(() => window.scrollTo(0, Number(sessionStorage.getItem(scrollKey) ?? 0))) } catch { /* A página permanece utilizável sem armazenamento local. */ }
    const saveScroll = () => { try { sessionStorage.setItem(scrollKey, String(window.scrollY)) } catch { /* Ignore storage restrictions. */ } }
    window.addEventListener('scroll', saveScroll, { passive: true })
    window.addEventListener('pagehide', saveScroll)
    return () => { saveScroll(); window.removeEventListener('scroll', saveScroll); window.removeEventListener('pagehide', saveScroll) }
  }, [active])
  useEffect(() => {
    setOrganizationName(congregation?.name ?? 'Gestão de Territórios')
    setDefaultDeparture(congregation?.default_departure ?? '')
  }, [congregation?.id, congregation?.name, congregation?.default_departure])

  function saveSettings(nextOrganizationName: string, nextDefaultDeparture: string) {
    setOrganizationName(nextOrganizationName)
    setDefaultDeparture(nextDefaultDeparture)
  }
  async function downloadActivityReport() {
    if (!activityCompletions.length || !hasValidActivityRange) return
    const ExcelJS = await import('exceljs')
    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'Gestão de Territórios'
    workbook.created = new Date()
    const sheet = workbook.addWorksheet('Atividade de campo', { views: [{ state: 'frozen', ySplit: 1 }] })
    sheet.columns = [
      { header: 'Data da conclusão', key: 'completedAt', width: 23 },
      { header: 'Território', key: 'territory', width: 16 },
      { header: 'Descrição', key: 'description', width: 32 },
      { header: 'Concluído por', key: 'person', width: 28 },
      { header: 'Início da semana', key: 'weekStart', width: 18 },
      { header: 'Origem', key: 'source', width: 15 },
      { header: 'Mensagem registrada', key: 'message', width: 42 },
    ]
    const territoryById = new Map(dashboardTerritories.map((item) => [item.id, item]))
    const personById = new Map(dashboardPeople.map((item) => [item.id, item]))
    for (const completion of activityCompletions) {
      const territory = territoryById.get(completion.territory_id)
      sheet.addRow({
        completedAt: new Date(completion.completed_at),
        territory: territory ? `Nº ${territory.number}` : 'Território não encontrado',
        description: territory?.description ?? '',
        person: personById.get(completion.person_id)?.name ?? 'Contato não encontrado',
        weekStart: new Date(`${completion.week_start}T12:00:00`),
        source: completion.whatsapp_message_id ? 'WhatsApp' : 'Site',
        message: completion.original_message ?? '',
      })
    }
    sheet.getColumn('completedAt').numFmt = 'dd/mm/yyyy hh:mm'
    sheet.getColumn('weekStart').numFmt = 'dd/mm/yyyy'
    sheet.autoFilter = { from: 'A1', to: 'G1' }
    const header = sheet.getRow(1)
    header.height = 25
    header.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF5795C0' } }
      cell.alignment = { vertical: 'middle', horizontal: 'left' }
    })
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber > 1 && rowNumber % 2 === 0) row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F8FC' } } })
      row.eachCell((cell) => { cell.alignment = { ...cell.alignment, vertical: 'middle', wrapText: true } })
    })
    const buffer = await workbook.xlsx.writeBuffer()
    const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `atividade-de-campo-${activityStart}-${activityEnd}.xlsx`
    link.click()
    URL.revokeObjectURL(url)
  }
  function toggleNotifications() {
    const willOpen = !notificationsOpen
    setNotificationsOpen(willOpen)
    if (willOpen) {
      const seenAt = Date.now()
      setNotificationsSeenAt(seenAt)
      try { localStorage.setItem('territory-notifications-seen-at', String(seenAt)) } catch { /* O painel de notificações segue disponível sem armazenamento local. */ }
    }
  }
  const unreadNotifications = notifications.filter((item) => item.timestamp > notificationsSeenAt).length
  const nav: Array<{ label: string; icon: typeof LayoutDashboard; count?: string }> = [{ label: 'Visão geral', icon: LayoutDashboard }, { label: 'Territórios', icon: MapIcon }, { label: 'Pessoas', icon: Users }, { label: 'Saídas de campo', icon: ClipboardList }]

  return <div className="app-shell">
    <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
      <a className="brand" href="#"><span className="brand-mark"><Compass size={21} /></span><span>território<span className="brand-dot">.</span></span></a>
      <div className="workspace-switch"><span className="workspace-icon">{organizationName.trim().charAt(0).toUpperCase() || 'B'}</span><span className="workspace-copy"><b>{organizationName}</b><small>Organização de campo</small></span><ChevronDown size={15} /></div>
      <div className="nav-caption">ESPAÇO DE TRABALHO</div>
      <nav>{nav.map(({ label, icon: Icon, count }) => <button key={label} onClick={() => { setActive(label); setMenuOpen(false) }} className={active === label ? 'nav-item active' : 'nav-item'}><Icon size={18} /><span>{label}</span>{count && <span className="nav-count">{count}</span>}</button>)}</nav>
      <div className="nav-caption manage-caption">GERENCIAR</div>
      <button className="nav-item" onClick={() => setActive('Relatórios')}><Activity size={18} /><span>Relatórios</span></button>
      <button className="nav-item" onClick={() => setActive('Configurações')}><Settings2 size={18} /><span>Configurações</span></button>
      <div className="sidebar-bottom"><div className="help-card"><span className="help-icon"><CircleHelp size={17} /></span><b>Precisa de ajuda?</b><p>Veja como aproveitar melhor seu painel.</p><button onClick={() => setActive('Configurações')}>Acessar central <ArrowRight size={14} /></button></div><button className="profile"><span className="profile-avatar">{adminInitials}</span><span className="profile-copy"><b>{adminName}</b><small>Administrador</small></span><MoreHorizontal size={18} /></button></div>
    </aside>
    {menuOpen && <button aria-label="Fechar menu" className="mobile-overlay" onClick={() => setMenuOpen(false)} />}
    <main className="main-area">
      <header className="topbar"><button className="mobile-menu" aria-label="Abrir menu" onClick={() => setMenuOpen(true)}><Menu size={21} /></button><div className="breadcrumbs"><span>Espaço de trabalho</span><span className="crumb-slash">/</span><b>{active}</b></div><div className="topbar-right"><div className="notification-wrap"><button type="button" className="icon-button notification" aria-label={unreadNotifications ? `Notificações, ${unreadNotifications} não lidas` : 'Notificações'} aria-expanded={notificationsOpen} onClick={toggleNotifications}><Bell size={19} />{unreadNotifications > 0 && <i />}</button>{notificationsOpen && <section className="notification-panel" aria-label="Atividades recentes"><div className="notification-heading"><div><b>Atividades recentes</b><small>{notifications.length ? `${notifications.length} registros` : 'Atualizado pelo Supabase'}</small></div><button type="button" aria-label="Fechar notificações" onClick={() => setNotificationsOpen(false)}>×</button></div>{notifications.length ? <ul>{notifications.map((item) => <li key={item.id}><button type="button" onClick={() => { setActive(item.page); setNotificationsOpen(false) }}><span className="notification-symbol">{item.page === 'Territórios' ? <CheckCircle2 size={15} /> : <ClipboardList size={15} />}</span><span className="notification-copy"><b>{item.title}</b><small>{item.detail}</small><time>{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.timestamp))}</time></span></button></li>)}</ul> : <p className="notification-empty">Ainda não há designações ou conclusões registradas.</p>}</section>}</div><span className="topbar-divider" /><span className="top-date"><CalendarDays size={16} /> {formattedDate}</span></div></header>
      <div hidden={active !== 'Visão geral'}><div className="page-content">
        <section className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-dot" /> {formattedDateUpper}</div><h1>Bom dia, {adminName} <span className="wave">✳</span></h1><p className="welcome-subtitle">Aqui está o resumo da gestão de territórios da sua comunidade.</p></div><button className="primary-button" onClick={() => setActive('Saídas de campo')}><Plus size={17} /> Nova designação</button></section>
        {dashboardError && <div className="dashboard-message">{dashboardError}</div>}
        <section className="stats-grid">
          <button type="button" className="stat-card stat-card-button" onClick={() => setActive('Territórios')}><div className="stat-top"><span className="stat-icon icon-purple"><MapIcon size={19} /></span></div><div className="stat-value">{territoryCount}</div><div className="stat-label">Territórios cadastrados</div><div className="stat-foot">no Supabase</div></button>
          <button type="button" className="stat-card stat-card-button" onClick={() => setActive('Pessoas')}><div className="stat-top"><span className="stat-icon icon-blue"><Users size={19} /></span></div><div className="stat-value">{assignedPeopleCount}</div><div className="stat-label">Pessoas designadas</div><div className="stat-foot">com designações em curso</div></button>
          <button type="button" className="stat-card stat-card-button" onClick={() => setActive('Saídas de campo')}><div className="stat-top"><span className="stat-icon icon-orange"><ClipboardList size={19} /></span><span className="trend neutral"><Activity size={13} /> ativas</span></div><div className="stat-value">{ongoingCount}</div><div className="stat-label">Designações em curso</div><div className="stat-foot">aguardando: {pendingCount}</div></button>
          <button type="button" className="stat-card stat-card-button" onClick={() => setActive('Relatórios')}><div className="stat-top"><span className="stat-icon icon-green"><CheckCircle2 size={19} /></span></div><div className="stat-value">{completionPercent}<span className="stat-unit">%</span></div><div className="stat-label">Territórios concluídos</div><div className="stat-foot">nos últimos 30 dias · {completedCount}</div></button>
        </section>
        <section className="content-grid">
          <article className="panel activity-panel"><div className="panel-heading activity-heading"><div><h2>Atividade de campo</h2><p>Conclusões registradas no período escolhido</p></div><div className="activity-period-controls"><label>De<input type="date" value={activityStart} max={activityEnd || undefined} onChange={(event) => setActivityStart(event.target.value)} /></label><label>Até<input type="date" value={activityEnd} min={activityStart || undefined} onChange={(event) => setActivityEnd(event.target.value)} /></label><button className="activity-export" type="button" onClick={() => void downloadActivityReport()} disabled={!hasValidActivityRange || periodCompletionCount === 0}><Download size={14} />Excel ({periodCompletionCount})</button></div></div><div className="activity-summary"><strong>{periodCompletionCount}</strong><span>conclusões registradas no período</span></div>{!hasValidActivityRange ? <div className="activity-range-message">Escolha uma data inicial anterior ou igual à data final.</div> : !activityDays.length ? <div className="activity-range-message">Não há dias neste período.</div> : <div className="chart"><div className="chart-grid"><span>{maxActivity}</span><span>{Math.ceil(maxActivity * .66)}</span><span>{Math.ceil(maxActivity * .33)}</span><span>0</span></div><div className="chart-bars">{activityDays.map((item, index) => <div className="bar-column" key={`${item.day}-${index}`} style={{ width: `${Math.max(3, 100 / activityDays.length)}%` }}><div className={item.count ? 'bar active-bar' : 'bar'} style={{ height: `${item.count ? Math.max(8, (item.count / maxActivity) * 82) : 0}%` }} />{item.count > 0 && <span className="bar-tooltip">{item.count} {item.count === 1 ? 'conclusão' : 'conclusões'}</span>}<span className="bar-label">{item.day}</span></div>)}</div></div>}</article>
          <article className="panel completion-panel"><div className="panel-heading"><div><h2>Progresso geral</h2><p>Resumo dos territórios</p></div><button className="more-button" aria-label="Mais opções"><MoreHorizontal size={20} /></button></div><div className="progress-wrap"><div className="progress-ring" style={{ background: `conic-gradient(#5b9ac7 0 ${completionPercent}%,#f0eff5 ${completionPercent}% 100%)` }}><div className="ring-inner"><strong>{completionPercent}<span>%</span></strong><small>concluído</small></div></div></div><div className="progress-legend"><div><span className="legend-dot done-dot" /><span>Concluídos</span><b>{completedCount}</b></div><div><span className="legend-dot ongoing-dot" /><span>Em andamento</span><b>{ongoingCount}</b></div><div><span className="legend-dot pending-dot" /><span>Aguardando</span><b>{pendingCount}</b></div></div></article>
        </section>
        <section className="panel territories-panel"><div className="panel-heading territories-heading"><div><h2>Territórios recentes</h2><p>Últimos territórios cadastrados ou atualizados</p></div><button className="text-button" onClick={() => setActive('Territórios')}>Ver todos <ArrowRight size={15} /></button></div><div className="table-toolbar"><div className="table-tabs"><button className="table-tab selected">Todos <span>{territoryCount}</span></button></div><label className="search-box"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar território..." /></label></div><div className="table-scroll"><table><thead><tr><th>TERRITÓRIO</th><th>RESPONSÁVEL</th><th>DATA</th><th>STATUS</th></tr></thead><tbody>{filtered.map((territory) => <tr key={territory.id}><td><div className="territory-cell"><span className="territory-symbol sky"><MapIcon size={17} /></span><span><b>Território {territory.number}</b><small>{territory.description || 'Sem descrição'}</small></span></div></td><td><div className="person-cell"><span className="person-avatar sky">{territory.person.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('') || '—'}</span>{territory.person}</div></td><td>{territory.date}</td><td><span className={`status-pill ${territory.status === 'Concluído' ? 'status-done' : territory.status === 'Aguardando' ? 'status-wait' : 'status-progress'}`}><i />{territory.status}</span></td></tr>)}</tbody></table>{!filtered.length && <div className="empty-state">{dashboardLoading ? 'Carregando territórios...' : 'Nenhum território cadastrado ainda.'}</div>}</div><div className="table-footer"><span>Mostrando <b>{filtered.length}</b> de <b>{territoryCount}</b> territórios</span><button onClick={() => setActive('Territórios')}>Ver todos os territórios <ArrowRight size={14} /></button></div></section>
        <footer className="page-footer"><span><ShieldCheck size={15} /> Seus dados estão protegidos</span><span>Gestão de Territórios <span className="footer-dot">·</span> Feito para cuidar melhor</span></footer>
      </div></div>
      <div hidden={active !== 'Pessoas'}><PeoplePage congregationId={congregationId} /></div>
      <div hidden={active !== 'Territórios'}><TerritoriesPage congregationId={congregationId} /></div>
      <div hidden={active !== 'Relatórios'}><ReportsPage congregationId={congregationId} /></div>
      <div hidden={active !== 'Saídas de campo' && active !== 'Designações'}><AssignmentsPage congregationId={congregationId} defaultDeparture={defaultDeparture} /></div>
      <div hidden={active !== 'Configurações'}><SettingsPage congregationId={congregationId} congregationName={organizationName} congregationCity={congregation?.city ?? ''} defaultDeparture={defaultDeparture} adminName={adminName} isPlatformAdmin={isPlatformAdmin} onSave={saveSettings} /></div>
    </main>
  </div>
}
export default App

