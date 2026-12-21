import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, FileUp, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { Alert, Button, Field, Input, Modal, PageHeader, Select, Textarea } from '@/components/ui'
import { formatDateBR } from '@/lib/utils'
import { listTimeCollaborators, type TimeCollaborator } from '@/lib/timeReportsDb'
import { bulkCreateTimeOff, createTimeOff, deleteTimeOff, listTimeOff, listWorkedHolidays, recordWorkedHoliday, type TimeOffEntry, type TimeOffInput, type TimeOffType, type WorkedHoliday } from '@/lib/timeOffDb'

const typeLabel: Record<TimeOffType, string> = { folga_mensal: 'Folga mensal', compensacao_feriado: 'Compensação de feriado' }
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Fortaleza' }).format(new Date())

type ImportRow = Omit<TimeOffInput, 'collaboratorId'> & { collaborator: TimeCollaborator }

export function TimeOffPage() {
  const [entries, setEntries] = useState<TimeOffEntry[]>([])
  const [holidays, setHolidays] = useState<WorkedHoliday[]>([])
  const [collaborators, setCollaborators] = useState<TimeCollaborator[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<'todos' | TimeOffType>('todos')
  const [monthFilter, setMonthFilter] = useState(() => today().slice(0, 7))
  const [showCreate, setShowCreate] = useState(false)
  const [showHoliday, setShowHoliday] = useState(false)
  const [compensating, setCompensating] = useState<WorkedHoliday | null>(null)
  const [showImport, setShowImport] = useState(false)
  const [importRows, setImportRows] = useState<ImportRow[]>([])
  const [importErrors, setImportErrors] = useState<string[]>([])

  const reload = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const [nextEntries, nextCollaborators, nextHolidays] = await Promise.all([listTimeOff(), listTimeCollaborators(), listWorkedHolidays()])
      setEntries(nextEntries || [])
      setCollaborators(nextCollaborators || [])
      setHolidays(nextHolidays || [])
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as folgas.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void reload() }, [reload])

  const visible = useMemo(() => entries.filter((entry) => {
    const matchesText = `${entry.collaborator_name} ${entry.unit_name}`.toLowerCase().includes(query.trim().toLowerCase())
    return matchesText && (typeFilter === 'todos' || entry.entry_type === typeFilter) && (!monthFilter || entry.off_date.startsWith(monthFilter))
  }), [entries, monthFilter, query, typeFilter])

  const activeCollaborators = collaborators.filter((person) => person.status === 'ativo')

  async function saveEntry(input: TimeOffInput) {
    setSaving(true); setError('')
    try { await createTimeOff(input); setShowCreate(false); setCompensating(null); setNotice('Folga registrada.'); await reload() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível registrar a folga.') }
    finally { setSaving(false) }
  }
  async function saveHoliday(collaboratorId: string, holidayDate: string) {
    setSaving(true); setError('')
    try { await recordWorkedHoliday(collaboratorId, holidayDate); setShowHoliday(false); setNotice('Feriado trabalhado registrado.'); await reload() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível registrar o feriado trabalhado.') }
    finally { setSaving(false) }
  }
  async function removeEntry(id: string) {
    if (!window.confirm('Apagar este lançamento de folga?')) return
    setSaving(true); setError('')
    try { await deleteTimeOff(id); setNotice('Lançamento apagado.'); await reload() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível apagar o lançamento.') }
    finally { setSaving(false) }
  }
  async function importEntries() {
    setSaving(true); setError('')
    try {
      await bulkCreateTimeOff(importRows.map(({ collaborator, ...row }) => ({ ...row, collaboratorId: collaborator.id })))
      setShowImport(false); setNotice(`${importRows.length} lançamento(s) importado(s).`); await reload()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'A importação não foi concluída.') }
    finally { setSaving(false) }
  }

  return <div className="px-5 py-6 sm:px-8 sm:py-8">
    <PageHeader eyebrow="Departamento pessoal" title="Folgas" description="Controle as folgas mensais e as compensações de feriados de cada colaborador." actions={<><Button variant="ghost" onClick={() => void reload()} disabled={loading}><RefreshCw size={15} /> Atualizar</Button><Button variant="ghost" onClick={() => setShowImport(true)}><FileUp size={15} /> Importar planilha</Button><Button onClick={() => setShowCreate(true)}><Plus size={16} /> Lançar folga</Button></>} />
    <section className="mt-6 grid gap-3 rounded-2xl bg-[var(--pv-surface)] p-4 shadow-xl md:grid-cols-[1fr_190px_170px]">
      <div className="relative"><Search className="absolute left-3 top-3 text-[var(--pv-muted)]" size={16} /><Input className="pl-9" placeholder="Buscar colaborador ou unidade" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      <Select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as typeof typeFilter)}><option value="todos">Todos os tipos</option><option value="folga_mensal">Folga mensal</option><option value="compensacao_feriado">Compensação de feriado</option></Select>
      <Input type="month" value={monthFilter} onChange={(event) => setMonthFilter(event.target.value)} />
    </section>
    {error ? <Alert tone="error" className="mt-4">{error}</Alert> : null}{notice ? <Alert tone="success" className="mt-4">{notice}</Alert> : null}
    <section className="mt-4 overflow-hidden rounded-2xl bg-[var(--pv-surface)] shadow-xl">
      <div className="flex items-center justify-between border-b border-[var(--pv-line)] px-5 py-4"><div><h2 className="font-display text-xl text-[var(--pv-ink)]">Lançamentos</h2><p className="text-xs text-[var(--pv-muted)]">{visible.length} registro(s) no filtro atual</p></div><CalendarDays className="text-[var(--pv-terracotta)]" size={22} /></div>
      {loading ? <p className="p-6 text-sm text-[var(--pv-muted)]">Carregando lançamentos…</p> : visible.length === 0 ? <p className="p-8 text-center text-sm text-[var(--pv-muted)]">Nenhuma folga encontrada neste período.</p> : <div className="divide-y divide-[var(--pv-line)]">{visible.map((entry) => <article key={entry.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"><div><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold text-[var(--pv-ink)]">{entry.collaborator_name}</h3><Pill label={typeLabel[entry.entry_type]} tone="blue" /><Pill label={entry.is_purchased ? 'Comprada' : 'Não comprada'} tone={entry.is_purchased ? 'orange' : 'green'} /></div><p className="mt-1 text-xs text-[var(--pv-muted)]">{entry.unit_name} · {formatDateBR(entry.off_date)}{entry.entry_type === 'compensacao_feriado' ? entry.holiday_date ? ` · Feriado de ${formatDateBR(entry.holiday_date)}` : ' · Feriado não vinculado' : ''}{entry.notes ? ` · ${entry.notes}` : ''}</p></div><button type="button" aria-label="Apagar lançamento" onClick={() => void removeEntry(entry.id)} disabled={saving} className="rounded-lg p-2 text-[var(--pv-muted)] hover:bg-[var(--pv-danger-bg)] hover:text-[var(--pv-danger)]"><Trash2 size={16} /></button></article>)}</div>}
    </section>
    <WorkedHolidaysBoard holidays={holidays} loading={loading} activeIds={new Set(activeCollaborators.map((person) => person.id))} onRecord={() => setShowHoliday(true)} onCompensate={setCompensating} />
    {showCreate || compensating ? <EntryModal collaborators={activeCollaborators} holidays={holidays} selectedHoliday={compensating} saving={saving} error={error} onClose={() => { setShowCreate(false); setCompensating(null); setError('') }} onSave={saveEntry} /> : null}
    {showHoliday ? <WorkedHolidayModal collaborators={collaborators} saving={saving} error={error} onClose={() => { setShowHoliday(false); setError('') }} onSave={saveHoliday} /> : null}
    <ImportModal open={showImport} rows={importRows} errors={importErrors} saving={saving} onClose={() => setShowImport(false)} onFile={(file) => parseImport(file, activeCollaborators, holidays, setImportRows, setImportErrors)} onSave={() => void importEntries()} />
  </div>
}

function Pill({ label, tone }: { label: string; tone: 'blue' | 'orange' | 'green' }) { const colors = { blue: 'bg-[#E8F1FA] text-[#3B6EA5]', orange: 'bg-[#FBE8DE] text-[#B94D34]', green: 'bg-[var(--pv-success-bg)] text-[var(--pv-success)]' }; return <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${colors[tone]}`}>{label}</span> }

function WorkedHolidaysBoard({ holidays, loading, activeIds, onRecord, onCompensate }: {
  holidays: WorkedHoliday[]
  loading: boolean
  activeIds: Set<string>
  onRecord: () => void
  onCompensate: (holiday: WorkedHoliday) => void
}) {
  const currentDate = today()
  return <section className="mt-4 rounded-2xl bg-[var(--pv-surface)] p-5 shadow-xl">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-display text-xl text-[var(--pv-ink)]">Feriados trabalhados</h2>
      <Button onClick={onRecord}><Plus size={16} /> Registrar feriado trabalhado</Button>
    </div>
    {loading ? <p className="py-4 text-sm text-[var(--pv-muted)]">Carregando feriados…</p> : holidays.length ? <>
      <div className="mt-4 space-y-2 md:hidden">{holidays.map((holiday) => <article key={`${holiday.collaborator_id}-${holiday.holiday_date}`} className="border border-[var(--pv-line)] bg-white p-4 text-sm text-[var(--pv-ink)]">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-bold">{holiday.collaborator_name}</h3><p className="text-xs text-[var(--pv-muted)]">{holiday.unit_name}</p></div><Pill label={holiday.off_date ? holiday.off_date > currentDate ? 'Agendada' : 'Compensado' : 'Pendente'} tone={holiday.off_date ? holiday.off_date > currentDate ? 'blue' : 'green' : 'orange'} /></div>
        <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-[var(--pv-line)] pt-3 text-xs"><div><dt className="text-[var(--pv-muted)]">Feriado trabalhado</dt><dd className="mt-1 font-bold">{formatDateBR(holiday.holiday_date)}</dd></div><div><dt className="text-[var(--pv-muted)]">Folga compensatória</dt><dd className="mt-1 font-bold">{holiday.off_date ? formatDateBR(holiday.off_date) : 'Pendente'}</dd></div></dl>
        {!holiday.off_date && activeIds.has(holiday.collaborator_id) ? <Button className="mt-3 min-h-11 w-full justify-center" variant="ghost" onClick={() => onCompensate(holiday)}>Lançar compensação</Button> : null}
      </article>)}</div>
      <div className="mt-4 hidden overflow-x-auto md:block">
      <table className="w-full min-w-[620px] text-left text-sm">
        <thead><tr className="border-b border-[var(--pv-line)] text-xs text-[var(--pv-muted)]">
          <th scope="col" className="py-2">Colaborador</th><th scope="col">Unidade</th><th scope="col">Feriado trabalhado</th><th scope="col">Folga compensatória</th><th scope="col">Situação</th><th scope="col"><span className="sr-only">Ações</span></th>
        </tr></thead>
        <tbody>{holidays.map((holiday) => <tr key={`${holiday.collaborator_id}-${holiday.holiday_date}`} className="border-b border-[var(--pv-line)]">
          <th scope="row" className="py-3">{holiday.collaborator_name}</th>
          <td>{holiday.unit_name}</td>
          <td>{formatDateBR(holiday.holiday_date)}</td>
          <td>{holiday.off_date ? formatDateBR(holiday.off_date) : '—'}</td>
          <td><Pill label={holiday.off_date ? holiday.off_date > currentDate ? 'Agendada' : 'Compensado' : 'Pendente'} tone={holiday.off_date ? holiday.off_date > currentDate ? 'blue' : 'green' : 'orange'} /></td>
          <td>{!holiday.off_date && activeIds.has(holiday.collaborator_id) ? <Button variant="ghost" onClick={() => onCompensate(holiday)}>Lançar compensação</Button> : null}</td>
        </tr>)}</tbody>
      </table>
    </div></> : <p className="py-4 text-sm text-[var(--pv-muted)]">Nenhum feriado trabalhado registrado.</p>}
  </section>
}

function WorkedHolidayModal({ collaborators, saving, error, onClose, onSave }: {
  collaborators: TimeCollaborator[]
  saving: boolean
  error: string
  onClose: () => void
  onSave: (collaboratorId: string, holidayDate: string) => void
}) {
  const [collaboratorId, setCollaboratorId] = useState('')
  const [date, setDate] = useState(today)
  return <Modal open title="Registrar feriado trabalhado" onClose={saving ? () => {} : onClose}>
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); onSave(collaboratorId, date) }}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Field label="Colaborador"><Select required value={collaboratorId} onChange={(event) => setCollaboratorId(event.target.value)}>
        <option value="">Selecione…</option>
        {collaborators.map((person) => <option key={person.id} value={person.id}>{person.full_name} — {person.unit_name}</option>)}
      </Select></Field>
      <Field label="Data do feriado trabalhado"><Input required type="date" max={today()} value={date} onChange={(event) => setDate(event.target.value)} /></Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancelar</Button>
        <Button type="submit" disabled={saving || !collaboratorId || !date}>{saving ? 'Salvando…' : 'Registrar feriado'}</Button>
      </div>
    </form>
  </Modal>
}

function EntryModal({ collaborators, holidays, selectedHoliday, saving, error, onClose, onSave }: {
  collaborators: TimeCollaborator[]
  holidays: WorkedHoliday[]
  selectedHoliday: WorkedHoliday | null
  saving: boolean
  error: string
  onClose: () => void
  onSave: (input: TimeOffInput) => void
}) {
  const [collaboratorId, setCollaboratorId] = useState(selectedHoliday?.collaborator_id ?? '')
  const [type, setType] = useState<TimeOffType>(selectedHoliday ? 'compensacao_feriado' : 'folga_mensal')
  const [date, setDate] = useState(() => selectedHoliday?.holiday_date === today() ? '' : today())
  const [holidayDate, setHolidayDate] = useState(selectedHoliday?.holiday_date ?? '')
  const [purchased, setPurchased] = useState(false)
  const [notes, setNotes] = useState('')
  const isCompensation = type === 'compensacao_feriado'
  const pending = holidays.filter((holiday) => holiday.collaborator_id === collaboratorId && !holiday.off_date)
  const valid = collaboratorId && date && (!isCompensation || (holidayDate && date > holidayDate))
  return <Modal open title={isCompensation ? 'Lançar folga compensatória' : 'Lançar folga'} onClose={saving ? () => {} : onClose}>
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault()
      if (valid) onSave({ collaboratorId, type, date, holidayDate: isCompensation ? holidayDate : null, purchased: !isCompensation && purchased, notes })
    }}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Field label="Colaborador"><Select required disabled={Boolean(selectedHoliday)} value={collaboratorId} onChange={(event) => {
        setCollaboratorId(event.target.value)
        setHolidayDate('')
      }}>
        <option value="">Selecione…</option>
        {collaborators.map((person) => <option key={person.id} value={person.id}>{person.full_name} — {person.unit_name}</option>)}
      </Select></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tipo"><Select disabled={Boolean(selectedHoliday)} value={type} onChange={(event) => setType(event.target.value as TimeOffType)}>
          <option value="folga_mensal">Folga mensal</option>
          <option value="compensacao_feriado">Compensação de feriado</option>
        </Select></Field>
        <Field label="Data da folga"><Input required type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
      </div>
      {isCompensation ? <>
        <Field label="Feriado trabalhado"><Select required disabled={Boolean(selectedHoliday)} value={holidayDate} onChange={(event) => setHolidayDate(event.target.value)}>
          <option value="">Selecione…</option>
          {pending.map((holiday) => <option key={holiday.holiday_date} value={holiday.holiday_date}>{formatDateBR(holiday.holiday_date)}</option>)}
        </Select></Field>
        {collaboratorId && !pending.length ? <Alert tone="info">Registre um feriado trabalhado pendente para este colaborador.</Alert> : null}
        {holidayDate && date && date <= holidayDate ? <Alert tone="error">Escolha uma data de folga posterior ao feriado trabalhado.</Alert> : null}
      </> : <Field label="Folga comprada?"><Select value={purchased ? 'sim' : 'nao'} onChange={(event) => setPurchased(event.target.value === 'sim')}>
        <option value="nao">Não — não desconta na carteira</option>
        <option value="sim">Sim — desconta na carteira</option>
      </Select></Field>}
      <Field label="Observação (opcional)"><Textarea maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancelar</Button>
        <Button type="submit" disabled={saving || !valid}>{saving ? 'Salvando…' : 'Salvar folga'}</Button>
      </div>
    </form>
  </Modal>
}

function ImportModal({ open, rows, errors, saving, onClose, onFile, onSave }: { open: boolean; rows: ImportRow[]; errors: string[]; saving: boolean; onClose: () => void; onFile: (file: File) => void; onSave: () => void }) { return <Modal open={open} wide title="Importar planilha de folgas" onClose={onClose}><div className="space-y-4"><Alert tone="info">Envie um CSV com os cabeçalhos: <strong>colaborador, data, tipo, comprada, observacao</strong>. Para compensações, inclua <strong>feriado_trabalhado</strong> com a data do feriado já registrado no quadro. A coluna unidade é opcional e ajuda a identificar nomes repetidos. Tipos aceitos: “folga mensal” e “compensação de feriado”.</Alert><Input type="file" accept=".csv,text/csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) onFile(file) }} />{errors.length ? <Alert tone="error">{errors.slice(0, 5).map((item) => <p key={item}>{item}</p>)}{errors.length > 5 ? <p>…e mais {errors.length - 5} erro(s).</p> : null}</Alert> : null}{rows.length ? <div className="max-h-60 overflow-auto rounded-xl border border-[var(--pv-line)]"><table className="w-full text-left text-xs"><thead className="bg-[#F7F4EC] text-[var(--pv-muted)]"><tr><th className="p-3">Colaborador</th><th className="p-3">Data</th><th className="p-3">Tipo</th><th className="p-3">Feriado</th><th className="p-3">Carteira</th></tr></thead><tbody>{rows.map((row, index) => <tr key={`${row.collaborator.id}-${index}`} className="border-t border-[var(--pv-line)]"><td className="p-3">{row.collaborator.full_name}</td><td className="p-3">{formatDateBR(row.date)}</td><td className="p-3">{typeLabel[row.type]}</td><td className="p-3">{row.holidayDate ? formatDateBR(row.holidayDate) : '—'}</td><td className="p-3">{row.purchased ? 'Comprada' : 'Não comprada'}</td></tr>)}</tbody></table></div> : null}<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={onSave} disabled={saving || !rows.length || Boolean(errors.length)}>{saving ? 'Importando…' : `Importar ${rows.length || ''} lançamento(s)`}</Button></div></div></Modal> }

function parseDate(value: string): string | null {
  const date = /^\d{2}\/\d{2}\/\d{4}$/.test(value) ? value.split('/').reverse().join('-') : value
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const parsed = new Date(`${date}T00:00:00.000Z`)
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date ? date : null
}

function parseImport(file: File, collaborators: TimeCollaborator[], holidays: WorkedHoliday[], setRows: (rows: ImportRow[]) => void, setErrors: (errors: string[]) => void) {
  setRows([])
  setErrors([])
  const reader = new FileReader()
  reader.onerror = () => setErrors(['Não foi possível ler a planilha.'])
  reader.onload = () => {
    const lines = String(reader.result || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean)
    const separator = lines[0]?.includes(';') ? ';' : ','
    const normalize = (value: string) => value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    const headers = (lines.shift() || '').split(separator).map(normalize)
    const indexOf = (...names: string[]) => headers.findIndex((header) => names.includes(header))
    const nameIndex = indexOf('colaborador', 'nome', 'nome do colaborador')
    const dateIndex = indexOf('data', 'data da folga', 'data da compensacao')
    const typeIndex = indexOf('tipo', 'tipo de folga')
    const purchasedIndex = indexOf('comprada', 'folga comprada', 'desconta na carteira')
    const notesIndex = indexOf('observacao', 'observacoes', 'obs')
    const unitIndex = indexOf('unidade')
    const holidayIndex = indexOf('feriado_trabalhado', 'feriado trabalhado', 'data do feriado', 'feriado')
    const errors: string[] = []
    const rows: ImportRow[] = []
    const pendingHolidays = new Set(holidays.filter((holiday) => !holiday.off_date).map((holiday) => `${holiday.collaborator_id}/${holiday.holiday_date}`))
    if (nameIndex < 0 || dateIndex < 0 || typeIndex < 0) {
      setErrors(['A planilha precisa das colunas colaborador, data e tipo.'])
      return
    }
    lines.forEach((line, lineIndex) => {
      const cells = line.split(separator).map((cell) => cell.trim())
      const name = cells[nameIndex] || ''
      const unit = cells[unitIndex] || ''
      const people = collaborators.filter((candidate) => normalize(candidate.full_name) === normalize(name) && (!unit || normalize(candidate.unit_name) === normalize(unit)))
      const rawType = normalize(cells[typeIndex] || '')
      const type: TimeOffType | null = rawType.includes('compens') ? 'compensacao_feriado' : rawType.includes('folga') ? 'folga_mensal' : null
      const date = parseDate(cells[dateIndex] || '')
      const rawHoliday = cells[holidayIndex] || ''
      const holidayDate = parseDate(rawHoliday)
      const purchased = ['sim', 's', 'true', '1'].includes(normalize(cells[purchasedIndex] || ''))
      const notes = cells[notesIndex] || ''
      const rowLabel = `Linha ${lineIndex + 2}`
      if (people.length !== 1) errors.push(`${rowLabel}: ${people.length ? 'informe a unidade para identificar o colaborador.' : 'colaborador não encontrado.'}`)
      else if (!type || !date) errors.push(`${rowLabel}: revise a data ou o tipo.`)
      else if (type === 'compensacao_feriado' && (!holidayDate || holidayDate >= date || purchased || !pendingHolidays.has(`${people[0].id}/${holidayDate}`))) {
        errors.push(`${rowLabel}: informe um feriado trabalhado pendente, uma data posterior para a folga e comprada como “não”.`)
      } else if (type === 'folga_mensal' && rawHoliday) errors.push(`${rowLabel}: informe o feriado trabalhado somente em compensações.`)
      else if (notes.length > 500) errors.push(`${rowLabel}: a observação pode ter até 500 caracteres.`)
      else rows.push({ collaborator: people[0], type, date, holidayDate, purchased, notes })
    })
    setRows(rows)
    setErrors(errors)
  }
  reader.readAsText(file, 'utf-8')
}
