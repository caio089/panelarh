import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Alert, Button } from '@/components/ui'
import { todayInFortaleza } from '@/features/dirceu/day'
import { loadMonthlyRhReport, monthlyRhReportCsv, occurrenceColumns, type MonthlyRhReport } from '@/lib/monthlyRhReport'

export function MonthlyRhOccurrences({ summary = false, unitId }: { summary?: boolean; unitId?: string }) {
  const currentMonth = todayInFortaleza().slice(0, 7)
  const [month, setMonth] = useState(currentMonth)
  return <section className="space-y-4 rounded-2xl bg-[var(--pv-surface)] p-5 text-[var(--pv-ink)] shadow-xl">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="font-display text-xl">{summary ? 'Pessoas com ocorrências por unidade' : 'Ocorrências por unidade e colaborador'}</h2>
        <p className="mt-1 text-sm text-[var(--pv-muted)]">
          {summary ? 'Cada colaborador conta uma vez por tipo de ocorrência em cada unidade.' : 'Totais de registros pela data da ocorrência.'}
        </p>
      </div>
      <label className="text-sm font-semibold">Mês de referência
        <input
          aria-label="Mês de referência"
          type="month"
          value={month}
          onChange={(event) => { if (event.target.value) setMonth(event.target.value) }}
          className="mt-1 block min-h-10 rounded-xl border border-[var(--pv-line-strong)] bg-white px-3"
        />
      </label>
    </div>
    <MonthlyTables key={`${month}-${unitId ?? ""}`} month={month} summary={summary} unitId={unitId} />
  </section>
}

function MonthlyTables({ month, summary, unitId }: { month: string; summary: boolean; unitId?: string }) {
  const [report, setReport] = useState<MonthlyRhReport | null>(null)
  const [error, setError] = useState('')
  const [request, setRequest] = useState(0)

  useEffect(() => {
    let active = true
    void loadMonthlyRhReport(month).then((result) => {
      if (active) setReport(result)
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as ocorrências.')
    })
    return () => { active = false }
  }, [month, request])

  if (error) return <Alert tone="error">
    <p>{error}</p>
    <button type="button" className="mt-2 font-bold underline" onClick={() => {
      setError('')
      setRequest((value) => value + 1)
    }}>Tentar novamente</button>
  </Alert>

  if (!report) return <p role="status" className="text-sm text-[var(--pv-muted)]">Carregando ocorrências…</p>

  if (summary) return <>
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm" aria-label="Contagem de colaboradores por unidade">
        <thead><ReportHeaders first="Unidade" /></thead>
        <tbody>{report.units.filter((unit) => !unitId || unit.id === unitId).map((unit) => <tr key={unit.id} className="border-t border-[var(--pv-line)]">
          <th scope="row" className="p-2">{unit.name}</th>
          {occurrenceColumns.map(({ key }) => <td key={key} className="p-2 text-right tabular-nums">{unit.distinctPeople[key]}</td>)}
        </tr>)}</tbody>
      </table>
      {report.units.length ? null : <p className="p-2 text-sm text-[var(--pv-muted)]">Nenhuma unidade cadastrada.</p>}
    </div>
    <Link to="/admin/relatorios-rh" className="inline-flex font-semibold text-[var(--pv-navy)] hover:underline">Abrir relatório mensal</Link>
  </>

  function exportReport(data: MonthlyRhReport) {
    const blob = new Blob([monthlyRhReportCsv(month, data)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `ocorrencias-rh-${month}.csv`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <dl className="flex flex-wrap gap-3" aria-label="Totais gerais">
        {occurrenceColumns.map(({ key, label }) => <div key={key} className="rounded-xl bg-white px-4 py-2">
          <dt className="text-xs font-semibold text-[var(--pv-muted)]">{label}</dt>
          <dd className="font-display text-2xl tabular-nums">{report.totals[key]}</dd>
        </div>)}
      </dl>
      <Button variant="navy" onClick={() => exportReport(report)}><Download size={16} /> Exportar CSV</Button>
    </div>
    {report.units.map((unit) => <article key={unit.id} className="overflow-x-auto rounded-xl border border-[var(--pv-line)] bg-white p-3">
      <h3 className="px-2 pb-2 font-display text-lg">{unit.name}</h3>
      <table className="w-full text-left text-sm" aria-label={`Ocorrências em ${unit.name}`}>
        <thead><ReportHeaders first="Colaborador" /></thead>
        <tbody>{unit.people.length ? unit.people.map((person) => <tr key={person.id} className="border-t border-[var(--pv-line)]">
          <th scope="row" className="p-2 font-medium">{person.name}</th>
          {occurrenceColumns.map(({ key }) => <td key={key} className="p-2 text-right tabular-nums">{person[key]}</td>)}
        </tr>) : <tr><td colSpan={4} className="p-2 text-[var(--pv-muted)]">Nenhuma ocorrência nesta unidade.</td></tr>}</tbody>
        <tfoot><tr className="border-t border-[var(--pv-line)] font-bold">
          <th scope="row" className="p-2">Total da unidade</th>
          {occurrenceColumns.map(({ key }) => <td key={key} className="p-2 text-right tabular-nums">{unit.totals[key]}</td>)}
        </tr></tfoot>
      </table>
    </article>)}
  </>
}

function ReportHeaders({ first }: { first: string }) {
  return <tr className="bg-[var(--pv-surface)] text-[var(--pv-muted)]">
    <th scope="col" className="p-2">{first}</th>
    {occurrenceColumns.map(({ key, label }) => <th key={key} scope="col" className="p-2 text-right">{label}</th>)}
  </tr>
}
