import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Button } from '@/components/ui'
import { todayInFortaleza } from '@/features/dirceu/day'
import { loadMonthlyRhReport, monthlyRhReportCsv, occurrenceColumns, type MonthlyRhReport } from '@/lib/monthlyRhReport'

export function MonthlyRhOccurrences({ summary = false, unitId }: { summary?: boolean; unitId?: string }) {
  const [params] = useSearchParams()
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
    <MonthlyTables key={`${month}-${unitId ?? ""}`} month={month} summary={summary} unitId={unitId} initialType={params.get('tipo') || ''} />
  </section>
}

function MonthlyTables({ month, summary, unitId, initialType }: { month: string; summary: boolean; unitId?: string; initialType: string }) {
  const [selectedType, setSelectedType] = useState(initialType)
  const [selectedUnit, setSelectedUnit] = useState('')
  const [selectedPerson, setSelectedPerson] = useState('')
  const detailsRef = useRef<HTMLElement>(null)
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

  useEffect(() => {
    if (!selectedType || !report) return
    const frame = window.requestAnimationFrame(() => detailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
    return () => window.cancelAnimationFrame(frame)
  }, [selectedType, selectedUnit, selectedPerson, report])

  if (error) return <Alert tone="error">
    <p>{error}</p>
    <button type="button" className="mt-2 font-bold underline" onClick={() => {
      setError('')
      setRequest((value) => value + 1)
    }}>Tentar novamente</button>
  </Alert>

  if (!report) return <p role="status" className="text-sm text-[var(--pv-muted)]">Carregando ocorrências…</p>

  const type = occurrenceColumns.find((column) => column.key === selectedType)
  const detailUnits = report.units.filter((unit) => (!unitId || unit.id === unitId) && (!selectedUnit || unit.id === selectedUnit))
  const detailPeople = type ? detailUnits.flatMap((unit) => unit.people.filter((person) => person[type.key] > 0 && (!selectedPerson || person.id === selectedPerson)).map((person) => ({ ...person, unitName: unit.name }))) : []
  const details = type ? <section ref={detailsRef} className="scroll-mt-20 rounded-xl border border-[var(--pv-line-strong)] bg-white p-4" aria-live="polite">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-display text-xl">{type.label} · {month.split('-').reverse().join('/')}</h3><p className="text-sm text-[var(--pv-muted)]">{detailPeople.length} pessoas com registros neste mês</p></div><button type="button" onClick={() => { setSelectedType(''); setSelectedUnit(''); setSelectedPerson('') }} className="rounded-lg px-3 py-2 text-sm font-semibold text-[var(--pv-navy)] hover:bg-[var(--pv-surface)]">Fechar detalhes</button></div>
    {detailPeople.length ? <ul className="mt-3 divide-y divide-[var(--pv-line)]">{detailPeople.map((person) => <li key={`${person.unitName}-${person.id}`} className="flex justify-between gap-3 py-3 text-sm"><span><strong>{person.name}</strong><span className="ml-2 text-[var(--pv-muted)]">{person.unitName}</span></span><span className="shrink-0 font-bold">{person[type.key]} {person[type.key] === 1 ? 'registro' : 'registros'}</span></li>)}</ul> : <p className="mt-3 text-sm text-[var(--pv-muted)]">Nenhum registro desse tipo no mês selecionado.</p>}
  </section> : null

  if (summary) return <>
    <div className="grid gap-2 sm:hidden" aria-label="Pessoas com ocorrências por unidade">
      {report.units.filter((unit) => !unitId || unit.id === unitId).map((unit) => <article key={unit.id} className="border border-[var(--pv-line)] bg-white p-3">
        <h3 className="font-display text-lg">{unit.name}</h3>
        <div className="mt-2 grid grid-cols-3 gap-2">{occurrenceColumns.map(({ key, label }) => <button type="button" key={key} onClick={() => { setSelectedType(key); setSelectedUnit(unit.id); setSelectedPerson('') }} aria-label={`Ver pessoas com ${label.toLowerCase()} em ${unit.name}`} className="min-h-14 rounded-lg bg-[var(--pv-surface)] px-1 py-2 text-center text-[var(--pv-navy)]"><span className="block font-display text-xl">{unit.distinctPeople[key]}</span><span className="block text-[10px] font-bold">{label}</span></button>)}</div>
      </article>)}
    </div>
    <div className="hidden overflow-x-auto sm:block">
      <table className="w-full text-left text-sm" aria-label="Contagem de colaboradores por unidade">
        <thead><ReportHeaders first="Unidade" /></thead>
        <tbody>{report.units.filter((unit) => !unitId || unit.id === unitId).map((unit) => <tr key={unit.id} className="border-t border-[var(--pv-line)]">
          <th scope="row" className="p-2">{unit.name}</th>
          {occurrenceColumns.map(({ key, label }) => <td key={key} className="p-2 text-right tabular-nums"><button type="button" aria-label={`Ver pessoas com ${label.toLowerCase()} em ${unit.name}`} onClick={() => { setSelectedType(key); setSelectedUnit(unit.id); setSelectedPerson('') }} className="min-h-10 min-w-10 rounded-lg font-semibold text-[var(--pv-navy)] hover:bg-[var(--pv-surface)] focus-visible:outline-2">{unit.distinctPeople[key]}</button></td>)}
        </tr>)}</tbody>
      </table>
      {report.units.length ? null : <p className="p-2 text-sm text-[var(--pv-muted)]">Nenhuma unidade cadastrada.</p>}
    </div>
    {details}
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
        {occurrenceColumns.map(({ key, label }) => <button type="button" key={key} onClick={() => { setSelectedType(key); setSelectedUnit(''); setSelectedPerson('') }} className="rounded-xl bg-white px-4 py-2 text-left transition hover:bg-[#F1EDE0] focus-visible:outline-2">
          <span className="block text-xs font-semibold text-[var(--pv-muted)]">{label}</span>
          <span className="block font-display text-2xl tabular-nums">{report.totals[key]}</span>
        </button>)}
      </dl>
      <Button variant="navy" onClick={() => exportReport(report)}><Download size={16} /> Exportar CSV</Button>
    </div>
    {report.units.map((unit) => <article key={unit.id} className="rounded-xl border border-[var(--pv-line)] bg-white p-3">
      <h3 className="px-2 pb-2 font-display text-lg">{unit.name}</h3>
      <div className="grid gap-2 sm:hidden">{unit.people.length ? unit.people.map((person) => <div key={person.id} className="border-t border-[var(--pv-line)] py-3">
        <h4 className="font-semibold">{person.name}</h4>
        <div className="mt-2 grid grid-cols-3 gap-2">{occurrenceColumns.map(({ key, label }) => <button type="button" key={key} onClick={() => { setSelectedType(key); setSelectedUnit(unit.id); setSelectedPerson(person.id) }} aria-label={`Ver ${label.toLowerCase()} de ${person.name}`} className="min-h-14 rounded-lg bg-[var(--pv-surface)] px-1 py-2 text-center text-[var(--pv-navy)]"><span className="block font-display text-xl">{person[key]}</span><span className="block text-[10px] font-bold">{label}</span></button>)}</div>
      </div>) : <p className="py-3 text-sm text-[var(--pv-muted)]">Nenhuma ocorrência nesta unidade.</p>}</div>
      <div className="hidden overflow-x-auto sm:block">
      <table className="w-full text-left text-sm" aria-label={`Ocorrências em ${unit.name}`}>
        <thead><ReportHeaders first="Colaborador" /></thead>
        <tbody>{unit.people.length ? unit.people.map((person) => <tr key={person.id} className="border-t border-[var(--pv-line)]">
          <th scope="row" className="p-2 font-medium">{person.name}</th>
          {occurrenceColumns.map(({ key, label }) => <td key={key} className="p-2 text-right tabular-nums"><button type="button" aria-label={`Ver ${label.toLowerCase()} de ${person.name}`} onClick={() => { setSelectedType(key); setSelectedUnit(unit.id); setSelectedPerson(person.id) }} className="min-h-10 min-w-10 rounded-lg text-[var(--pv-navy)] hover:bg-[var(--pv-surface)]">{person[key]}</button></td>)}
        </tr>) : <tr><td colSpan={4} className="p-2 text-[var(--pv-muted)]">Nenhuma ocorrência nesta unidade.</td></tr>}</tbody>
        <tfoot><tr className="border-t border-[var(--pv-line)] font-bold">
          <th scope="row" className="p-2">Total da unidade</th>
          {occurrenceColumns.map(({ key }) => <td key={key} className="p-2 text-right tabular-nums">{unit.totals[key]}</td>)}
        </tr></tfoot>
      </table>
      </div>
    </article>)}
    {details}
  </>
}

function ReportHeaders({ first }: { first: string }) {
  return <tr className="bg-[var(--pv-surface)] text-[var(--pv-muted)]">
    <th scope="col" className="p-2">{first}</th>
    {occurrenceColumns.map(({ key, label }) => <th key={key} scope="col" className="p-2 text-right">{label}</th>)}
  </tr>
}
