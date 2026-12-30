import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, CalendarRange, Download, FileSpreadsheet, LoaderCircle, RefreshCw } from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import './ReportsPage.css'

type Territory = { id: string; number: number; description: string | null }
type Person = { id: string; name: string }
type Completion = { id: string; territory_id: string; person_id: string; completed_at: string; week_start: string; whatsapp_message_id: string | null; original_message: string | null }
type ReportRow = Completion & { territory?: Territory; person?: Person }

function formatDate(value: string) {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
}

function ReportsPage({ congregationId }: { congregationId: string }) {
  const [rows, setRows] = useState<ReportRow[]>([])
  const [loading, setLoading] = useState(true)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')

  const loadReport = useCallback(async () => {
    if (!supabase || !congregationId) { setLoading(false); return }
    setLoading(true)
    setError('')
    const [completionResult, territoryResult, personResult] = await Promise.all([
      supabase.from('completions').select('id, territory_id, person_id, completed_at, week_start, whatsapp_message_id, original_message').eq('congregation_id', congregationId).order('completed_at', { ascending: false }),
      supabase.from('territories').select('id, number, description').eq('congregation_id', congregationId),
      supabase.from('people').select('id, name').eq('congregation_id', congregationId),
    ])
    const failures = [completionResult.error, territoryResult.error, personResult.error].filter(Boolean)
    if (failures.length) setError(failures.map((item) => item?.message).join(' · '))
    const territories = new Map(((territoryResult.data ?? []) as Territory[]).map((item) => [item.id, item]))
    const people = new Map(((personResult.data ?? []) as Person[]).map((item) => [item.id, item]))
    setRows(((completionResult.data ?? []) as Completion[]).map((item) => ({ ...item, territory: territories.get(item.territory_id), person: people.get(item.person_id) })))
    setLoading(false)
  }, [congregationId])

  useEffect(() => { void loadReport() }, [loadReport])

  const completedTerritories = useMemo(() => new Set(rows.map((row) => row.territory_id)).size, [rows])

  async function downloadExcel() {
    if (!rows.length) return
    setDownloading(true)
    const ExcelJS = await import('exceljs')
    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'Gestão de Territórios'
    workbook.created = new Date()
    const sheet = workbook.addWorksheet('Territórios concluídos', { views: [{ state: 'frozen', ySplit: 1 }] })
    sheet.columns = [
      { header: 'Território', key: 'territory', width: 16 },
      { header: 'Descrição', key: 'description', width: 36 },
      { header: 'Concluído por', key: 'person', width: 28 },
      { header: 'Data da conclusão', key: 'completedAt', width: 23 },
      { header: 'Início da semana', key: 'weekStart', width: 18 },
      { header: 'Origem', key: 'source', width: 16 },
      { header: 'Mensagem registrada', key: 'message', width: 48 },
    ]
    for (const row of rows) {
      const completedDate = new Date(row.completed_at)
      const [year, month, day] = row.week_start.split('-').map(Number)
      sheet.addRow({
        territory: row.territory ? `Nº ${row.territory.number}` : 'Território não encontrado',
        description: row.territory?.description ?? '',
        person: row.person?.name ?? 'Contato não encontrado',
        completedAt: completedDate,
        weekStart: new Date(Date.UTC(year, month - 1, day, 12)),
        source: row.whatsapp_message_id ? 'WhatsApp' : 'Site',
        message: row.original_message ?? '',
      })
    }
    const header = sheet.getRow(1)
    header.height = 25
    header.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6656B5' } }
      cell.alignment = { vertical: 'middle', horizontal: 'left' }
    })
    sheet.getColumn('completedAt').numFmt = 'dd/mm/yyyy hh:mm'
    sheet.getColumn('weekStart').numFmt = 'dd/mm/yyyy'
    sheet.autoFilter = { from: 'A1', to: 'G1' }
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber > 1 && rowNumber % 2 === 0) row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F3FB' } } })
      row.eachCell((cell) => { cell.alignment = { ...cell.alignment, vertical: 'middle', wrapText: true } })
    })
    const buffer = await workbook.xlsx.writeBuffer()
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `relatorio-territorios-concluidos-${new Date().toISOString().slice(0, 10)}.xlsx`
    link.click()
    URL.revokeObjectURL(url)
    setDownloading(false)
  }

  return <div className="reports-page"><section className="reports-intro"><div><div className="reports-eyebrow"><FileSpreadsheet size={14} /> RELATÓRIOS DA COMUNIDADE</div><h1>Territórios concluídos</h1><p>Consulte os registros e baixe um arquivo Excel para compartilhar ou arquivar.</p></div><div className="report-actions"><button className="report-refresh" aria-label="Atualizar relatório" onClick={() => void loadReport()} disabled={loading || !isSupabaseConfigured}><RefreshCw size={16} className={loading ? 'report-spin' : ''} /></button><button className="primary-button" onClick={() => void downloadExcel()} disabled={loading || downloading || rows.length === 0}><Download size={16} />{downloading ? 'Preparando...' : 'Baixar Excel'}</button></div></section>
    {!isSupabaseConfigured && <div className="reports-message"><AlertCircle size={17} /> Configure o Supabase para consultar os registros reais.</div>}
    {error && <div className="reports-message"><AlertCircle size={17} />Falha ao consultar o relatório: {error}</div>}
    <section className="report-summary"><article><span className="report-summary-icon"><FileSpreadsheet size={18} /></span><div><b>{rows.length}</b><small>conclusões registradas</small></div></article><article><span className="report-summary-icon report-green"><CalendarRange size={18} /></span><div><b>{completedTerritories}</b><small>territórios com conclusão</small></div></article></section>
    <section className="panel report-table-panel"><div className="report-table-heading"><div><h2>Registros</h2><p>O arquivo inclui território, pessoa, data e origem do registro.</p></div></div>{loading ? <div className="report-empty"><LoaderCircle className="report-spin" size={18} /> Carregando...</div> : rows.length === 0 ? <div className="report-empty">Ainda não há conclusões para exportar.</div> : <div className="report-table-wrap"><table className="report-table"><thead><tr><th>TERRITÓRIO</th><th>CONCLUÍDO POR</th><th>DATA DA CONCLUSÃO</th><th>SEMANA</th><th>ORIGEM</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td><b>{row.territory ? `Nº ${row.territory.number}` : '—'}</b>{row.territory?.description && <small>{row.territory.description}</small>}</td><td>{row.person?.name ?? 'Contato não encontrado'}</td><td>{formatDate(row.completed_at)}</td><td>{row.week_start}</td><td><span className={row.whatsapp_message_id ? 'source-pill source-whatsapp' : 'source-pill'}>{row.whatsapp_message_id ? 'WhatsApp' : 'Site'}</span></td></tr>)}</tbody></table></div>}</section>
  </div>
}

export default ReportsPage
