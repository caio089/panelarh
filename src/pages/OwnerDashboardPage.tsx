import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Activity, ArrowRight, Building2, CalendarClock, ClipboardList, FileClock, FileText, HeartPulse, RefreshCw, ShieldAlert, Sparkles, Users, UserRoundCheck } from 'lucide-react'
import { CompetitionAdminPanel } from '@/features/dirceu/CompetitionAdminPanel'
import { shiftIsoDate, todayInFortaleza, formatRangeLabel, isIsoDate } from '@/features/dirceu/day'
import { useAuth } from '@/contexts/AuthContext'
import { MonthlyRhOccurrences } from '@/components/MonthlyRhOccurrences'
import { PageHeader } from '@/components/ui'
import { type AdminOverview, type AdminUnitOption, listAdminOverviewUnits, loadAdminOverview } from '@/lib/adminOverviewDb'

type Range = { from: string; to: string }
type Choice = '7' | '30' | '90' | 'custom'
const presets = [7, 30, 90] as const
const number = (value: number) => value.toLocaleString('pt-BR')
const dateLabel = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })
const presetRange = (days: number, to = todayInFortaleza()): Range => ({ from: shiftIsoDate(to, 1 - days), to })

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Fortaleza', hour: '2-digit', hourCycle: 'h23' }).format(new Date()))
  return hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'
}

function Metric({ label, value, detail, icon, tone = 'cream', to }: {
  label: string; value: number; detail: string; icon: React.ReactNode; tone?: 'cream' | 'peach' | 'blue' | 'mint'; to?: string
}) {
  const colors = {
    cream: 'bg-[#FFF3CD] text-[#332611]', peach: 'bg-[#F9D7C7] text-[#4E241A]',
    blue: 'bg-[#DCEBFC] text-[#172D52]', mint: 'bg-[#DDF4E8] text-[#153D31]',
  }
  const content = <>
    <div className="flex items-start justify-between gap-3"><p className="text-sm font-bold">{label}</p><span aria-hidden="true">{icon}</span></div>
    <p className="mt-4 font-display text-4xl font-bold tabular-nums sm:text-5xl">{number(value)}</p>
    <p className="mt-2 text-xs opacity-70">{detail}{to ? ' · Ver detalhes →' : ''}</p>
  </>
  const className = `min-w-0 border-t-[3px] border-current p-5 sm:p-6 ${colors[tone]}`
  return to ? <Link to={to} className={`${className} transition hover:-translate-y-0.5 hover:shadow-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white`}>{content}</Link> : <article className={className}>{content}</article>
}

function SectionTitle({ eyebrow, title, description }: { eyebrow: string; title: string; description?: string }) {
  return <div><p className="text-[11px] font-bold uppercase tracking-[.17em] text-[#F4B942]">{eyebrow}</p>
    <h2 className="mt-1 font-display text-2xl text-white sm:text-3xl">{title}</h2>
    {description ? <p className="mt-1 text-sm text-white/60">{description}</p> : null}</div>
}

function SimpleCount({ label, value, color }: { label: string; value: number; color: string }) {
  return <div className="flex items-center justify-between gap-3 border-b border-white/10 py-3 last:border-0">
    <span className="flex items-center gap-2 text-sm text-white/75"><span className={`h-2.5 w-2.5 rounded-full ${color}`} />{label}</span>
    <strong className="font-display text-xl tabular-nums text-white">{number(value)}</strong>
  </div>
}

export function OwnerDashboardPage() {
  const { isRh } = useAuth()
  if (isRh) return <div className="space-y-6 px-5 py-6 sm:px-8 sm:py-8">
    <PageHeader title="Visão geral do RH" description="Acompanhe as ocorrências mensais das unidades da rede." />
    <MonthlyRhOccurrences summary />
  </div>
  return <OwnerOverview />
}

function OwnerOverview() {
  const [choice, setChoice] = useState<Choice>('30')
  const [appliedPresetDays, setAppliedPresetDays] = useState<7 | 30 | 90 | undefined>(30)
  const [range, setRange] = useState<Range>(() => presetRange(30))
  const [draft, setDraft] = useState<Range>(() => presetRange(30))
  const [rangeError, setRangeError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [units, setUnits] = useState<AdminUnitOption[]>([])
  const [unitId, setUnitId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const today = todayInFortaleza()

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setOverview(null)
      setLoading(true)
      setError('')
      loadAdminOverview(range.from, range.to, unitId).then((data) => {
        if (active) setOverview(data)
      }).catch((cause: unknown) => {
        if (active) { setOverview(null); setError(cause instanceof Error ? cause.message : 'Não foi possível carregar o painel.') }
      }).finally(() => { if (active) setLoading(false) })
    }, 0)
    return () => { active = false; window.clearTimeout(timer) }
  }, [range, refreshKey, unitId])

  useEffect(() => {
    listAdminOverviewUnits().then(setUnits).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : 'Não foi possível carregar as unidades.')
    })
  }, [])

  function applyPreset(days: 7 | 30 | 90) {
    const next = presetRange(days)
    setChoice(String(days) as Choice)
    setAppliedPresetDays(days)
    setDraft(next)
    setRange(next)
    setRangeError('')
  }

  function applyCustom() {
    if (!isIsoDate(draft.from) || !isIsoDate(draft.to) || draft.from > draft.to || draft.to > today ||
      (Date.parse(draft.to) - Date.parse(draft.from)) / 86_400_000 > 365) {
      setRangeError('Selecione datas válidas, sem dias futuros, em um intervalo de até 366 dias.')
      return
    }
    setRangeError('')
    setAppliedPresetDays(undefined)
    setRange({ ...draft })
  }

  const candidates = overview?.candidates
  const activity = overview?.activity
  const occurrences = overview?.occurrences
  const weekly = overview?.weekly_candidates ?? []
  const maxWeekly = Math.max(1, ...weekly.map((item) => item.count))
  const updatedAt = overview?.generated_at ? new Date(overview.generated_at).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' }) : ''
  const selectedUnit = units.find((unit) => unit.id === unitId)

  return <div className="min-w-0 space-y-6 px-4 py-6 sm:px-8 sm:py-8">
    <header className="relative overflow-hidden border-b-2 border-[#E15B3F] bg-[#111D3B] p-6 text-white sm:p-8">
      <img src="/logo-panela-velha.png" alt="" aria-hidden="true" className="pointer-events-none absolute -right-4 -top-8 h-40 w-auto select-none opacity-[0.12] sm:h-52" />
      <div className="relative flex flex-wrap items-start justify-between gap-5"><div className="max-w-2xl">
        <p className="text-xs font-bold uppercase tracking-[.2em] text-[#F7A483]">Panela Velha / Visão geral</p>
        <h1 className="mt-2 font-display text-3xl leading-tight sm:text-4xl">{greeting()}, Matheus e Andressa.</h1>
        <p className="mt-2 text-sm text-white/70">Candidatos, equipe, faltas e operação da rede em um só lugar.</p>
        <p className="mt-3 flex items-center gap-2 text-xs text-white/55"><Activity size={14} />{updatedAt ? `Dados atualizados em ${updatedAt}` : 'Consultando dados da rede'}</p>
      </div><div className="flex flex-wrap gap-2"><Link to="/admin/relatorios-rh" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 text-sm font-semibold hover:bg-white/20"><FileText size={16} /> Relatório mensal</Link><button type="button" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 text-sm font-semibold transition hover:bg-white/20 disabled:opacity-50"><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Atualizar tudo</button></div></div>
    </header>

    <section className="border border-white/15 bg-[#1d2b4b] p-4 sm:p-5" aria-label="Período da visão geral">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.14em] text-[#F4B942]">Período da visão geral</p><p className="mt-1 text-sm text-white/70">{formatRangeLabel(range.from, range.to)} · A operação usa os últimos turnos concluídos</p></div>
        <div className="flex max-w-full flex-wrap gap-1 rounded-2xl border border-white/15 bg-white/5 p-1">
          {presets.map((days) => <button key={days} type="button" aria-pressed={choice === String(days)} onClick={() => applyPreset(days)} className={`min-h-10 rounded-xl px-3 text-sm font-semibold transition ${choice === String(days) ? 'bg-[#F4B942] text-[#15213D]' : 'text-white/70 hover:text-white'}`}>{days} dias</button>)}
          <button type="button" aria-pressed={choice === 'custom'} onClick={() => { setChoice('custom'); setDraft(range); setRangeError('') }} className={`min-h-10 rounded-xl px-3 text-sm font-semibold transition ${choice === 'custom' ? 'bg-[#F4B942] text-[#15213D]' : 'text-white/70 hover:text-white'}`}>Personalizado</button>
        </div></div>
      {choice === 'custom' ? <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-white/10 pt-4">
        <label className="min-w-[145px] flex-1 text-xs font-semibold text-white/70">De<input aria-label="Data inicial" type="date" max={today} value={draft.from} onChange={(event) => setDraft((value) => ({ ...value, from: event.target.value }))} className="mt-1 block min-h-11 w-full rounded-xl border border-white/20 bg-[#172448] px-3 text-sm text-white" /></label>
        <label className="min-w-[145px] flex-1 text-xs font-semibold text-white/70">Até<input aria-label="Data final" type="date" max={today} value={draft.to} onChange={(event) => setDraft((value) => ({ ...value, to: event.target.value }))} className="mt-1 block min-h-11 w-full rounded-xl border border-white/20 bg-[#172448] px-3 text-sm text-white" /></label>
        <button type="button" onClick={applyCustom} className="min-h-11 rounded-xl bg-[#F4B942] px-5 text-sm font-bold text-[#15213D]">Aplicar período</button>
        {rangeError ? <p role="alert" className="w-full text-sm text-[#FFB2A0]">{rangeError}</p> : null}
      </div> : null}
      <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-white/10 pt-4">
        <label className="min-w-[220px] flex-1 text-xs font-semibold text-white/70">Unidade
          <span className="relative mt-1 flex items-center"><Building2 size={16} className="pointer-events-none absolute left-3 text-white/55" /><select aria-label="Filtrar por unidade" value={unitId} onChange={(event) => setUnitId(event.target.value)} className="block min-h-11 w-full appearance-none rounded-xl border border-white/20 bg-[#172448] py-2 pl-9 pr-3 text-sm text-white"><option value="">Toda a rede</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></span>
        </label>
        <p className="pb-2 text-xs text-white/55">{selectedUnit ? `Exibindo apenas os dados de ${selectedUnit.name}.` : 'Exibindo os dados consolidados de todas as unidades.'}</p>
      </div>
    </section>

    {error ? <div role="alert" className="rounded-2xl border border-[#F5B49D] bg-[#5A2A29] p-5 text-sm text-white"><p>{error}</p><div className="mt-3 flex flex-wrap gap-3"><button className="font-bold underline" onClick={() => setRefreshKey((value) => value + 1)}>Tentar novamente</button><button className="font-bold underline" onClick={() => void signOut().then(() => navigate('/admin/login', { replace: true }))}>Entrar novamente</button></div></div> : null}
    {loading && !overview ? <div role="status" className="rounded-2xl bg-white/10 p-8 text-sm text-white/70">Carregando o panorama da rede…</div> : null}

    {overview ? <section aria-label="Indicadores principais" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric label="Candidaturas novas" value={candidates?.new ?? 0} detail={`${number(candidates?.total ?? 0)} cadastradas ${selectedUnit ? 'na unidade' : 'no total'}`} icon={<Users size={22} />} tone="cream" />
      <Metric label="Colaboradores ativos" value={overview.units.reduce((sum, unit) => sum + unit.headcount, 0)} detail={selectedUnit ? `Equipe de ${selectedUnit.name}` : 'Equipe cadastrada na rede'} icon={<HeartPulse size={22} />} tone="mint" to={selectedUnit ? `/admin/colaboradores?unidade=${encodeURIComponent(selectedUnit.name)}` : '/admin/colaboradores'} />
      <Metric label="Faltas" value={occurrences?.absences ?? 0} detail="No período selecionado" icon={<ShieldAlert size={22} />} tone="peach" to="/admin/relatorios-rh?tipo=absences" />
      <Metric label="Advertências" value={occurrences?.warnings ?? 0} detail="No período selecionado" icon={<ClipboardList size={22} />} tone="blue" />
    </section> : null}

    <CompetitionAdminPanel from={range.from} to={range.to} presetDays={appliedPresetDays} refreshKey={refreshKey} />

    {overview ? <>
      <div className="grid gap-4 xl:grid-cols-[.85fr_1.15fr]">
        <section className="border-t-[3px] border-[#E15B3F] bg-[#492D45] p-5 text-white sm:p-7"><div className="flex flex-wrap items-start justify-between gap-3"><SectionTitle eyebrow="Pessoas" title="Faltas e ocorrências" description="Quem teve falta, advertência ou suspensão no período." /><Link to="/admin/colaboradores" className="inline-flex items-center gap-1 text-sm font-semibold text-[#FFD8B1] hover:underline">Ver colaboradores <ArrowRight size={15} /></Link></div>
          <div className="mt-5 grid grid-cols-2 gap-3"><div className="rounded-2xl bg-white/10 p-4"><p className="font-display text-3xl">{number(occurrences?.absences ?? 0)}</p><p className="text-sm text-white/70">Faltas</p></div><div className="rounded-2xl bg-white/10 p-4"><p className="font-display text-3xl">{number(occurrences?.warnings ?? 0)}</p><p className="text-sm text-white/70">Advertências</p></div></div>
          <div className="mt-3 flex flex-wrap gap-2 text-xs"><Link to="/admin/relatorios-rh?tipo=medicalNotes" className="rounded-full bg-white/10 px-3 py-2 text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white">{number(occurrences?.medical_notes ?? 0)} atestados · Ver detalhes →</Link><Link to="/admin/relatorios-rh?tipo=suspensions" className="rounded-full bg-white/10 px-3 py-2 text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white">{number(occurrences?.suspensions ?? 0)} suspensões · Ver detalhes →</Link></div>
          <p className="mt-2 text-xs text-white/55">Os detalhes abrem no relatório mensal; escolha o mês correspondente ao período acima.</p>
          <div className="mt-4 divide-y divide-white/10">{overview.recent_occurrences.length ? overview.recent_occurrences.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-1 py-3 text-sm"><span><strong>{item.collaborator_name}</strong><span className="ml-2 text-white/60">{item.unit_name}</span></span><span className="text-xs text-[#FFD8B1]">{item.kind === 'falta' ? 'Falta' : item.kind === 'advertencia' ? 'Advertência' : 'Suspensão'} · {dateLabel(item.occurred_on)}</span></div>) : <p className="py-4 text-sm text-white/65">Nenhuma falta, advertência ou suspensão registrada neste período.</p>}</div>
        </section>
        <section className="border-t-[3px] border-[#E15B3F] bg-[#1C3554] p-5 sm:p-7"><div className="flex flex-wrap items-start justify-between gap-3"><SectionTitle eyebrow={selectedUnit ? 'Unidade selecionada' : 'Rede'} title={selectedUnit ? selectedUnit.name : 'Colaboradores por unidade'} description={selectedUnit ? 'Equipe, ocorrências e vagas desta unidade.' : 'Equipe, ocorrências e vagas em cada casa.'} /><Link to="/admin/colaboradores" className="inline-flex items-center gap-1 text-sm font-semibold text-[#F4B942] hover:underline">Abrir cadastro <ArrowRight size={15} /></Link></div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">{overview.units.map((unit) => (
            <article key={unit.id} className="min-w-0 rounded-2xl bg-white/10 p-4 text-white">
              <h3 className="truncate font-display text-xl">{unit.name}</h3>
              <p className="mt-2 text-sm text-white/70">{number(unit.headcount)} colaboradores ativos · {number(unit.active_vacancies)} vagas abertas</p>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                {[
                  { label: 'Faltas', records: unit.absences, people: unit.people_with_absences },
                  { label: 'Atestados', records: unit.medical_notes, people: unit.people_with_medical_notes },
                  { label: 'Suspensões', records: unit.suspensions, people: unit.people_with_suspensions },
                ].map((item) => <div key={item.label}>
                  <dt className="text-white/70">{item.label}</dt>
                  <dd className="font-bold">{number(item.records)} registros</dd>
                  <dd className="text-xs text-white/65">{number(item.people)} pessoas</dd>
                </div>)}
                <div><dt className="text-white/70">Advertências</dt><dd className="font-bold">{number(unit.warnings)} registros</dd></div>
              </dl>
              <p className="mt-3 border-t border-white/10 pt-3 text-xs text-white/65">{unit.new_candidates} candidatos novos · {unit.interviews} em entrevista</p>
            </article>
          ))}</div>
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.1fr_.9fr]">
        <section className="min-w-0 border-t-[3px] border-[#E15B3F] bg-[#16274B] p-5 sm:p-7"><div className="flex flex-wrap items-start justify-between gap-4"><SectionTitle eyebrow="Recrutamento" title="Funil de candidatos" description="Situação atual de todas as candidaturas." /><Link className="inline-flex items-center gap-1 text-sm font-semibold text-[#F4B942] hover:underline" to="/admin/candidatos">Abrir candidaturas <ArrowRight size={15} /></Link></div>
          <div className="mt-5 grid gap-x-8 sm:grid-cols-2"><div><SimpleCount label="Aguardando análise" value={candidates?.pending ?? 0} color="bg-[#F4B942]" /><SimpleCount label="Em entrevista" value={candidates?.interviews ?? 0} color="bg-[#FF9A77]" /><SimpleCount label="Aprovados" value={candidates?.approved ?? 0} color="bg-[#8DD9A9]" /></div><div><SimpleCount label="Banco de talentos" value={candidates?.talent_pool ?? 0} color="bg-[#9FBFF8]" /><SimpleCount label="Reprovados" value={candidates?.rejected ?? 0} color="bg-[#9AACC9]" /><SimpleCount label="Pendentes há mais de 7 dias" value={candidates?.pending_over_7_days ?? 0} color="bg-[#F27B74]" /></div></div>
          <div className="mt-4 flex flex-wrap gap-3 text-sm text-white/65"><span>{overview.active_vacancies} vagas abertas</span><span>·</span><span>{candidates?.interviews ?? 0} candidatos em entrevista</span></div>
        </section>
        <section className="min-w-0 border-t-[3px] border-[#E15B3F] bg-[#203C43] p-5 sm:p-7"><SectionTitle eyebrow="Entrada no funil" title="Candidaturas por semana" description="Novos cadastros no período escolhido." /><div className="mt-7 flex h-36 items-end gap-2 sm:gap-3" role="img" aria-label={weekly.map((item) => `${dateLabel(item.week_start)}: ${item.count}`).join(', ')}>{weekly.map((item) => <div key={item.week_start} className="flex min-w-0 flex-1 flex-col items-center gap-2"><span className="text-xs font-bold text-white">{item.count}</span><div className="w-full rounded-t-lg bg-[#74D3B2]" style={{ height: `${Math.max(5, item.count / maxWeekly * 100)}px` }} /><span className="truncate text-[10px] text-white/65">{dateLabel(item.week_start)}</span></div>)}</div></section>
      </div>

      <section className="rounded-[28px] bg-[#F9F1E4] p-5 text-[#2E2C2A] shadow-xl sm:p-7"><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-[11px] font-bold uppercase tracking-[.17em] text-[#A84E39]">Acompanhamento do RH</p><h2 className="mt-1 font-display text-2xl sm:text-3xl">Trabalho em andamento</h2><p className="mt-1 max-w-2xl text-sm text-[#6B645A]">Movimentações registradas no sistema. Elas mostram o andamento do processo, sem identificar quem fez cada ação.</p></div><Link to="/admin/quadro" className="inline-flex items-center gap-1 text-sm font-bold text-[#A84E39] hover:underline">Ver vagas <ArrowRight size={15} /></Link></div>
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[
          { label: 'Mudanças de etapa', value: activity?.status_changes ?? 0, icon: <Activity size={18} /> },
          { label: 'Entrevistas iniciadas', value: activity?.interviews_started ?? 0, icon: <CalendarClock size={18} /> },
          { label: 'Decisões registradas', value: activity?.decisions ?? 0, icon: <UserRoundCheck size={18} /> },
          { label: 'Ocorrências lançadas', value: activity?.occurrences_recorded ?? 0, icon: <ClipboardList size={18} /> },
          { label: 'Documentos cadastrados', value: activity?.documents_registered ?? 0, icon: <FileText size={18} /> },
          { label: 'Relatórios de ponto', value: activity?.time_reports_imported ?? 0, icon: <FileClock size={18} /> },
        ].map((item) => <article key={item.label} className="rounded-2xl bg-white p-4"><div className="flex items-center gap-2 text-xs font-semibold text-[#796C5E]">{item.icon}{item.label}</div><p className="mt-3 font-display text-3xl font-bold tabular-nums">{number(item.value)}</p></article>)}</div>
        <p className="mt-4 text-xs text-[#796C5E]">Mudanças de etapa são contadas desde a ativação do painel; registros anteriores não têm histórico de movimentação.</p>
      </section>
    </> : null}

    <Link to="/admin/selecao" className="flex items-center justify-between gap-4 rounded-[24px] bg-[#D95B3D] p-5 text-white shadow-xl transition hover:-translate-y-0.5 sm:p-6"><div><p className="text-[11px] font-bold uppercase tracking-[.16em] text-white/75">Seleção guiada</p><p className="mt-1 font-display text-2xl">Analisar candidatos com IA</p><p className="mt-1 text-sm text-white/80">Compare os perfis com os requisitos de cada vaga.</p></div><Sparkles size={24} className="shrink-0" /></Link>
    <div className="flex flex-wrap gap-3 text-sm"><Link to="/admin/colaboradores" className="rounded-xl border border-white/20 px-4 py-3 text-white hover:bg-white/10">Colaboradores <ArrowRight size={14} className="ml-1 inline" /></Link><Link to="/admin/ponto" className="rounded-xl border border-white/20 px-4 py-3 text-white hover:bg-white/10">Ponto e horas <ArrowRight size={14} className="ml-1 inline" /></Link><Link to="/admin/pessoas" className="rounded-xl border border-white/20 px-4 py-3 text-white hover:bg-white/10">Central RH e DP <ArrowRight size={14} className="ml-1 inline" /></Link></div>
  </div>
}
