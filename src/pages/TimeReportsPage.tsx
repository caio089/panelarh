import { useCallback, useEffect, useMemo, useState } from 'react'
import { Upload } from 'lucide-react'
import { Modal, PageHeader } from '@/components/ui'
import type { RhUnit } from '@/lib/collaboratorsDb'
import { DEFAULT_LATENESS_TOLERANCE, formatMinutes, lateness, normalizeName, parseTimeReport, recordedExit, type ParsedReport } from '@/lib/timeReports'
import { listTimeCollaborators, listTimeReports, listTimeUnits, saveTimeReport, type SavedTimeReport, type TimeCollaborator } from '@/lib/timeReportsDb'
import { listTimeOff, type TimeOffEntry } from '@/lib/timeOffDb'

const brDate = (date: string) => date ? date.split('-').reverse().join('/') : '—'
const periodLabel = (from: string, to: string) => `${brDate(from)} a ${brDate(to)}`
export function TimeReportsPage() {
  const [units, setUnits] = useState<RhUnit[]>([])
  const [collaborators, setCollaborators] = useState<TimeCollaborator[]>([])
  const [unitId, setUnitId] = useState('')
  const [reports, setReports] = useState<SavedTimeReport[]>([])
  const [timeOff, setTimeOff] = useState<TimeOffEntry[]>([])
  const [preview, setPreview] = useState<ParsedReport | null>(null)
  const [fileName, setFileName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [tolerance, setTolerance] = useState(DEFAULT_LATENESS_TOLERANCE)
  const [weekId, setWeekId] = useState('')
  const [date, setDate] = useState('')
  useEffect(() => {
    void Promise.all([listTimeUnits(), listTimeCollaborators()]).then(([nextUnits, nextPeople]) => {
      setUnits(nextUnits || []); setCollaborators(nextPeople || [])
      setUnitId((current) => current || nextUnits?.[0]?.id || '')
    }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível abrir o ponto.'))
  }, [])
  useEffect(() => {
    let active = true
    void listTimeOff().then((entries) => { if (active) setTimeOff(entries) })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as folgas.') })
    return () => { active = false }
  }, [])
  const reload = useCallback(async () => {
    if (!unitId) return
    try { setReports(await listTimeReports(unitId)) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível carregar os relatórios.') }
  }, [unitId])
  useEffect(() => { void reload() }, [reload])
  const unitPeople = useMemo(() => collaborators.filter((person) => person.unit_id === unitId), [collaborators, unitId])
  const weeks = reports.filter((report) => report.kind === 'espelho')
  const week = weeks.find((report) => report.id === weekId) ?? weeks[0]
  const unitTimeOff = timeOff.filter((entry) => entry.unit_id === unitId && !entry.is_purchased)
  const dates = [...new Set([
    ...(week?.people.flatMap((person) => person.days.map((day) => day.date)) ?? []),
    ...unitTimeOff.filter((entry) => !week || (entry.off_date >= week.period_from && entry.off_date <= week.period_to)).map((entry) => entry.off_date),
  ])].sort()
  const selectedDate = dates.includes(date) ? date : dates.at(-1) ?? ''
  const offPeople = new Set(unitTimeOff.filter((entry) => entry.off_date === selectedDate).map((entry) => entry.collaborator_id))
  const banks = reports.filter((report) => report.kind === 'banco')
  const balances = new Map<string, { balance: number; period: string }>()
  for (const bank of banks) for (const person of bank.people) {
    if (person.collaboratorId && person.balanceMinutes !== null && !balances.has(person.collaboratorId))
      balances.set(person.collaboratorId, { balance: person.balanceMinutes, period: periodLabel(bank.period_from, bank.period_to) })
  }
  const rows = unitPeople.map((collaborator) => {
    const person = week?.people.find((item) => item.collaboratorId === collaborator.id)
    const day = person?.days.find((item) => item.date === selectedDate)
    const isDayOff = day?.isDayOff || offPeople.has(collaborator.id)
    return { collaborator, day, isDayOff, bank: balances.get(collaborator.id) }
  }).filter((row) => row.day || row.bank || row.isDayOff)
  const unmatched = week?.people.filter((person) => !person.collaboratorId) ?? []
  const previewLinked = preview?.people.filter((person) => person.collaboratorId).length ?? 0
  const previewExisting = preview && reports.some((report) =>
    report.kind === preview.kind && report.period_from === preview.from && report.period_to === preview.to,
  )
  async function openFile(file?: File) {
    if (!file) return
    if (!unitId) { setError('Selecione a unidade antes de importar.'); return }
    setBusy(true); setError(''); setNotice(''); setPreview(null)
    try {
      const parsed = await parseTimeReport(file)
      const used = new Set<string>()
      parsed.people = parsed.people.map((person) => {
        const matches = unitPeople.filter((candidate) => normalizeName(candidate.full_name) === normalizeName(person.sourceName))
        const match = matches.length === 1 && !used.has(matches[0].id) ? matches[0] : null
        if (match) used.add(match.id)
        return { ...person, collaboratorId: match?.id ?? null }
      })
      setPreview(parsed); setFileName(file.name)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'PDF inválido.') }
    finally { setBusy(false) }
  }
  function linkPerson(index: number, id: string) {
    setPreview((current) => current ? {
      ...current,
      people: current.people.map((person, personIndex) => personIndex === index ? { ...person, collaboratorId: id || null } : person),
    } : null)
  }
  async function save() {
    if (!preview || !unitId) return
    const linked = preview.people.map((person) => person.collaboratorId).filter(Boolean)
    if (new Set(linked).size !== linked.length) { setError('Há duas pessoas do relatório vinculadas ao mesmo colaborador.'); return }
    setBusy(true); setError('')
    try {
      await saveTimeReport(unitId, fileName, preview)
      await reload()
      setNotice(`${preview.kind === 'espelho' ? 'Espelho' : 'Banco de horas'} salvo para ${periodLabel(preview.from, preview.to)}.`)
      setPreview(null)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível salvar o relatório.') }
    finally { setBusy(false) }
  }
  return <div className="px-5 py-6 sm:px-8 sm:py-8">
    <PageHeader eyebrow="Departamento Pessoal" title="Ponto e banco de horas" description="Consulte entradas, saídas, atrasos, folgas e o saldo do banco de horas por colaborador." />
    <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_1fr]">
      <section className="rounded-2xl bg-[var(--pv-surface)] p-5 shadow-xl">
        <h2 className="font-display text-xl text-[var(--pv-ink)]">Importar relatório</h2>
        <p className="mt-1 text-xs text-[var(--pv-muted)]">Escolha a unidade do PDF. Envie um espelho semanal ou extrato mensal em PDF.</p>
        <label className="mt-4 block text-xs font-bold text-[var(--pv-ink)]">Unidade
          <select className="mt-1 w-full rounded-xl border border-[var(--pv-line)] bg-white p-2.5 text-sm" value={unitId} disabled={busy} onChange={(event) => { setUnitId(event.target.value); setPreview(null); setError(''); setWeekId('') }}>
            {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
          </select>
        </label>
        <label className="mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--pv-terracotta)] bg-[#FFF6F2] p-5 text-sm font-bold text-[var(--pv-terracotta)]">
          <Upload size={18} /> {busy ? 'Lendo relatório…' : 'Selecionar PDF'}
          <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={busy} onChange={(event) => { void openFile(event.target.files?.[0]); event.target.value = '' }} />
        </label>
        <p className="mt-3 text-xs text-[var(--pv-muted)]">Um novo envio para a mesma unidade, tipo e período substitui a importação anterior.</p>
      </section>
      <section className="rounded-2xl bg-[var(--pv-surface)] p-5 shadow-xl">
        <h2 className="font-display text-xl text-[var(--pv-ink)]">Atrasos</h2>
        <label className="mt-4 block text-xs font-bold text-[var(--pv-ink)]">Tolerância em minutos
          <input type="number" min="0" max="60" value={tolerance} onChange={(event) => setTolerance(Math.max(0, Math.min(60, Number(event.target.value) || 0)))} className="mt-1 w-28 rounded-xl border border-[var(--pv-line)] bg-white p-2.5 text-sm" />
        </label>
        <p className="mt-4 text-xs leading-relaxed text-[var(--pv-muted)]">A entrada é comparada com o horário previsto no espelho. Com a tolerância padrão, quem tem entrada às 16:10 fica dentro do horário até 16:20. O banco de horas mostra o saldo do último extrato enviado.</p>
      </section>
    </div>
    {error && <p role="alert" className="mt-4 rounded-xl bg-red-100 p-3 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="mt-4 rounded-xl bg-green-100 p-3 text-sm text-green-800">{notice}</p>}
    <Modal open={Boolean(preview)} title="PDF reconhecido — salvar no banco?" onClose={() => { if (!busy) setPreview(null) }} wide>
      {preview && <>
        <p className="text-sm font-bold text-[var(--pv-ink)]">{preview.kind === 'espelho' ? 'Espelho de ponto semanal' : 'Extrato do banco de horas'}</p>
        <p className="mt-1 text-sm text-[var(--pv-muted)]">{fileName} · {periodLabel(preview.from, preview.to)}</p>
        <p className="mt-1 text-sm text-[var(--pv-muted)]">Unidade: {units.find((unit) => unit.id === unitId)?.name} · {previewLinked} de {preview.people.length} pessoas vinculadas</p>
        {previewExisting && <p className="mt-3 rounded-xl bg-amber-100 p-3 text-xs text-amber-900">Já existe um relatório deste tipo e período. Salvar substituirá a importação anterior.</p>}
        {previewLinked < preview.people.length && <p className="mt-3 rounded-xl bg-amber-100 p-3 text-xs text-amber-900">Revise os nomes sem vínculo abaixo. Eles serão guardados no relatório, mas não aparecerão na tabela por colaborador.</p>}
        {error && <p role="alert" className="mt-3 rounded-xl bg-red-100 p-3 text-sm text-red-800">{error}</p>}
        <div className="sticky top-0 z-10 mt-4 flex flex-wrap gap-2 bg-[var(--pv-surface)] py-2">
          <button type="button" disabled={busy} onClick={() => void save()} className="rounded-xl bg-[var(--pv-terracotta)] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Salvando…' : 'Salvar no banco de dados'}</button>
          <button type="button" disabled={busy} onClick={() => setPreview(null)} className="rounded-xl border border-[var(--pv-line)] px-4 py-2.5 text-sm font-bold text-[var(--pv-ink)] disabled:opacity-50">Cancelar</button>
        </div>
        <p className="mt-3 text-xs text-[var(--pv-muted)]">Confira ou corrija o vínculo de cada pessoa antes de salvar.</p>
        <div className="mt-3 space-y-2">
          {preview.people.map((person, index) => <div key={`${person.sourceName}-${index}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--pv-line)] bg-white p-2.5 text-sm">
            <span className="font-semibold text-[var(--pv-ink)]">{person.sourceName}</span>
            <select aria-label={`Vincular ${person.sourceName}`} className="max-w-full rounded-lg border border-[var(--pv-line)] p-1.5 text-xs" value={person.collaboratorId ?? ''} disabled={busy} onChange={(event) => linkPerson(index, event.target.value)}>
              <option value="">Sem vínculo</option>{unitPeople.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.full_name}</option>)}
            </select>
          </div>)}
        </div>
      </>}
    </Modal>
    <section className="mt-5 rounded-2xl bg-[var(--pv-surface)] p-5 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-display text-xl text-[var(--pv-ink)]">Jornada, folgas e banco de horas</h2><p className="text-xs text-[var(--pv-muted)]">{week ? `${periodLabel(week.period_from, week.period_to)} · ${week.company_name}` : 'Nenhum espelho importado para esta unidade.'}</p></div>
        <div className="flex flex-wrap gap-2">
          {weeks.length > 0 && <select aria-label="Semana" value={week?.id ?? ''} onChange={(event) => { setWeekId(event.target.value); setDate('') }} className="rounded-xl border border-[var(--pv-line)] bg-white p-2 text-sm">{weeks.map((item) => <option key={item.id} value={item.id}>{periodLabel(item.period_from, item.period_to)}</option>)}</select>}
          {dates.length > 0 && <select aria-label="Dia" value={selectedDate} onChange={(event) => setDate(event.target.value)} className="rounded-xl border border-[var(--pv-line)] bg-white p-2 text-sm">{dates.map((item) => <option key={item} value={item}>{brDate(item)}</option>)}</select>}
        </div>
      </div>
      {unmatched.length > 0 && <p className="mt-4 rounded-xl bg-amber-100 p-3 text-xs text-amber-900">{unmatched.length} nome(s) do espelho sem vínculo: {unmatched.map((person) => person.sourceName).join(', ')}. Reimporte o período para corrigir.</p>}
      {rows.length ? <div className="mt-4 space-y-3 md:hidden" aria-label="Jornada por colaborador">{rows.map(({ collaborator, day, isDayOff, bank }) => {
        const delay = day ? lateness(day, tolerance) : null
        return <article key={collaborator.id} className="border border-[var(--pv-line)] bg-white p-4 text-sm text-[var(--pv-ink)]">
          <h3 className="font-display text-lg">{collaborator.full_name}</h3><p className="text-xs text-[var(--pv-muted)]">{collaborator.job_title}</p>
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3 border-t border-[var(--pv-line)] pt-3">
            <div><dt className="text-xs text-[var(--pv-muted)]">Entrada prevista</dt><dd className="font-bold">{day?.expectedEntry ?? '—'}</dd></div>
            <div><dt className="text-xs text-[var(--pv-muted)]">Chegou às</dt><dd className="font-bold">{day?.entry ?? '—'}</dd></div>
            <div><dt className="text-xs text-[var(--pv-muted)]">Saiu às</dt><dd className="font-bold">{(day && recordedExit(day)) ?? '—'}</dd></div>
            <div><dt className="text-xs text-[var(--pv-muted)]">Atraso</dt><dd className={delay && delay > 0 ? 'font-bold text-[var(--pv-terracotta)]' : 'font-bold text-[var(--pv-success)]'}>{delay === null ? '—' : delay > 0 ? `${delay} min` : 'No horário'}</dd></div>
            <div><dt className="text-xs text-[var(--pv-muted)]">Folga</dt><dd className="font-bold">{isDayOff ? brDate(selectedDate) : '—'}</dd></div>
            <div><dt className="text-xs text-[var(--pv-muted)]">Banco de horas</dt><dd className="font-bold">{formatMinutes(bank?.balance ?? null, true)}</dd></div>
          </dl>
        </article>
      })}</div> : null}
      <div className="mt-4 hidden overflow-x-auto md:block"><table className="w-full min-w-[720px] text-left text-sm"><thead><tr className="border-b border-[var(--pv-line)] text-xs text-[var(--pv-muted)]"><th className="py-2">Colaborador</th><th>Entrada prevista</th><th>Chegou às</th><th>Saiu às</th><th>Atrasou?</th><th>Dia de folga</th><th>Banco de horas</th></tr></thead><tbody>
        {rows.map(({ collaborator, day, isDayOff, bank }) => {
          const delay = day ? lateness(day, tolerance) : null
          return <tr key={collaborator.id} className="border-b border-[var(--pv-line)] text-[var(--pv-ink)]">
            <td className="py-3"><span className="font-bold">{collaborator.full_name}</span><span className="block text-xs text-[var(--pv-muted)]">{collaborator.job_title}</span></td>
            <td>{day?.expectedEntry ?? '—'}</td>
            <td className="font-semibold">{day?.entry ?? '—'}</td>
            <td className="font-semibold">{(day && recordedExit(day)) ?? '—'}</td>
            <td>{delay === null ? <span className="text-[var(--pv-muted)]">—</span> : delay > 0 ? <span className="font-bold text-[var(--pv-terracotta)]">Sim ({delay} min)</span> : <span className="font-bold text-[var(--pv-success)]">Não</span>}</td>
            <td>{isDayOff ? brDate(selectedDate) : '—'}</td>
            <td className="font-bold">{formatMinutes(bank?.balance ?? null, true)}{bank && <span className="block text-[10px] font-normal text-[var(--pv-muted)]">{bank.period}</span>}</td>
          </tr>
        })}
      </tbody></table>{rows.length === 0 && <p className="py-6 text-sm text-[var(--pv-muted)]">Ainda não há dados vinculados. Importe os relatórios e confira os nomes.</p>}</div>
    </section>
  </div>
}
