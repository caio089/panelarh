import { useEffect, useMemo, useRef, useState } from 'react'
import { Bell, BellOff, Check, Settings2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { useData } from '@/contexts/DataContext'
import { loadPeopleOpsOverview } from '@/lib/peopleOpsDb'
import { staffSessionToken } from '@/lib/staffApi'
import { loadAdminOverview } from '@/lib/adminOverviewDb'
import { todayInFortaleza, shiftIsoDate } from '@/features/dirceu/day'
import { loadMonthlyRhReport } from '@/lib/monthlyRhReport'
import { listTimeOff } from '@/lib/timeOffDb'
import { listTimeReports } from '@/lib/timeReportsDb'
import { loadUnitSchedules } from '@/lib/unitSchedulesDb'
import { getWeekStart } from '@/features/gestao/escala/week'

type Category = 'candidaturas' | 'entrevistas' | 'vagas' | 'documentos' | 'atestados' | 'faltas' | 'folgas' | 'ponto' | 'escala' | 'treinamentos'
type Signal = { category: Category; count: number; label: string; to: string }
const CATEGORIES: { id: Category; label: string; to: string }[] = [
  { id: 'candidaturas', label: 'Candidaturas novas', to: '/admin/candidatos?status=pendente' },
  { id: 'entrevistas', label: 'Entrevistas', to: '/admin/candidatos?status=entrevista' },
  { id: 'vagas', label: 'Vagas', to: '/admin/vagas' },
  { id: 'documentos', label: 'Documentos pendentes', to: '/admin/pessoas?area=dp' },
  { id: 'atestados', label: 'Atestados', to: '/admin/relatorios-rh?tipo=medicalNotes' },
  { id: 'faltas', label: 'Faltas', to: '/admin/relatorios-rh?tipo=absences' },
  { id: 'folgas', label: 'Folgas', to: '/admin/folgas' },
  { id: 'ponto', label: 'Ponto e horas', to: '/admin/ponto' },
  { id: 'escala', label: 'Escalas', to: '/admin/unidades' },
  { id: 'treinamentos', label: 'Treinamentos', to: '/admin/pessoas?area=rh' },
]

function savedPreferences(key: string): Record<Category, boolean> {
  const defaults = Object.fromEntries(CATEGORIES.map(({ id }) => [id, true])) as Record<Category, boolean>
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, unknown>
    for (const { id } of CATEGORIES) if (typeof value[id] === 'boolean') defaults[id] = value[id] as boolean
  } catch { /* Preferências antigas inválidas não impedem o painel de abrir. */ }
  return defaults
}

/** Avisos operacionais enquanto o painel está aberto. Preferências são por navegador e conta. */
export function StaffNotifications() {
  const { isAdmin, isRh, user } = useAuth()
  const { store } = useData()
  const accountKey = `panela-notificacoes:${isAdmin ? 'admin' : 'rh'}:${user?.email || 'local'}`
  const [preferences, setPreferences] = useState(() => savedPreferences(accountKey))
  const [open, setOpen] = useState(false)
  const [settings, setSettings] = useState(false)
  const [signals, setSignals] = useState<Signal[]>([])
  const [unread, setUnread] = useState(false)
  const [permission, setPermission] = useState<NotificationPermission>(() => typeof Notification === 'undefined' ? 'denied' : Notification.permission)
  const [message, setMessage] = useState('')
  const previous = useRef<Record<string, number> | null>(null)
  const currentPreferences = useRef(preferences)
  const panel = useRef<HTMLDivElement>(null)
  currentPreferences.current = preferences

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      if (!panel.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  useEffect(() => {
    setPreferences(savedPreferences(accountKey))
    previous.current = null
    setUnread(false)
  }, [accountKey])

  useEffect(() => {
    let active = true
    let busy = false
    async function refresh() {
      if (busy) return
      if (!staffSessionToken()) return
      busy = true
      try {
        const today = todayInFortaleza()
        const uuidUnit = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        const [people, admin, monthly, timeOff, schedules, reports] = await Promise.all([
          isRh ? loadPeopleOpsOverview() : Promise.resolve(null),
          isAdmin ? loadAdminOverview(shiftIsoDate(today, -29), today) : Promise.resolve(null),
          loadMonthlyRhReport(today.slice(0, 7)).catch(() => null),
          isRh ? listTimeOff().catch(() => null) : Promise.resolve(null),
          Promise.all(store.units.map((unit) => loadUnitSchedules(unit.id, getWeekStart(new Date(`${today}T12:00:00`))).catch(() => []))),
          isRh ? Promise.all(store.units.filter((unit) => uuidUnit.test(unit.id)).map((unit) => listTimeReports(unit.id).catch(() => []))) : Promise.resolve(null),
        ])
        const candidates = store.candidatos
        if (!active) return
        const counts: Partial<Record<Category, number>> = {
          candidaturas: candidates.filter((candidate) => candidate.status === 'pendente').length,
          entrevistas: candidates.filter((candidate) => candidate.status === 'entrevista').length,
          vagas: store.vagas.filter((vaga) => vaga.ativa).length,
          ...(people ? { documentos: people.documentos_pendentes, atestados: people.atestados_abertos, treinamentos: people.treinamentos_pendentes } : {}),
          ...(admin ? { faltas: admin.occurrences.absences, atestados: admin.occurrences.medical_notes, ponto: admin.activity.time_reports_imported } : {}),
          ...(monthly ? { faltas: monthly.totals.absences, ...(!people && !admin ? { atestados: monthly.totals.medicalNotes } : {}) } : {}),
          ...(timeOff ? { folgas: timeOff.filter((entry) => entry.off_date >= today && entry.off_date <= shiftIsoDate(today, 14)).length } : {}),
          escala: schedules.flat().filter((schedule) => schedule.weekStart === getWeekStart(new Date(`${today}T12:00:00`))).length,
          ...(reports ? { ponto: reports.flat().filter((report) => report.imported_at.slice(0, 10) >= shiftIsoDate(today, -29)).length } : {}),
        }
        const next = Object.fromEntries(Object.entries(counts).filter(([, count]) => count !== undefined)) as Record<string, number>
        const changed = previous.current && CATEGORIES.filter(({ id }) => currentPreferences.current[id] && next[id] > (previous.current?.[id] ?? next[id]))
        if (changed?.length) {
          setUnread(true)
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            const registration = await navigator.serviceWorker?.getRegistration()
            if (registration && active) for (const { id, label, to } of changed) {
              void registration.showNotification(`Panela Velha · ${label}`, {
                body: 'Há novos registros para acompanhar no painel.', tag: `panela-${id}`,
                icon: '/logo-panela-velha.png', data: { url: to },
              }).catch(() => { /* O aviso no painel permanece disponível. */ })
            }
          }
        }
        previous.current = next
        setSignals(CATEGORIES.filter(({ id }) => counts[id] !== undefined && (counts[id] ?? 0) > 0).map(({ id, label, to }) => ({ category: id, label, to, count: counts[id]! })))
        setMessage('')
      } catch {
        if (active) setMessage('Não foi possível atualizar os avisos agora. O painel continua disponível.')
      } finally {
        busy = false
      }
    }
    void refresh()
    const timer = window.setInterval(() => { void refresh() }, 120_000)
    const onFocus = () => { void refresh() }
    window.addEventListener('focus', onFocus)
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', onFocus) }
  }, [isAdmin, isRh, store.vagas, store.candidatos, store.units])

  const visible = useMemo(() => signals.filter((signal) => preferences[signal.category]), [signals, preferences])

  async function enableBrowserNotifications() {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      setMessage('Este navegador não oferece avisos do sistema para este aplicativo.')
      return
    }
    const result = await Notification.requestPermission()
    setPermission(result)
    setMessage(result === 'granted' ? 'Avisos do navegador ativados enquanto o painel estiver aberto.' : 'Permissão não concedida. Os avisos dentro do painel continuam disponíveis.')
  }

  function toggle(id: Category) {
    const next = { ...preferences, [id]: !preferences[id] }
    setPreferences(next)
    localStorage.setItem(accountKey, JSON.stringify(next))
  }

  return <div className="relative" ref={panel}>
    <button type="button" aria-label={unread ? 'Avisos, há novidades' : 'Abrir avisos'} aria-expanded={open} onClick={() => { setOpen((value) => !value); setUnread(false) }} className="relative flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-white/20 text-[var(--pv-cream)] hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"><Bell size={20} />{unread ? <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[var(--pv-terracotta)]" /> : null}</button>
    {open ? <div className="fixed inset-x-3 top-[4.35rem] z-50 max-h-[min(75dvh,600px)] overflow-y-auto border border-[var(--pv-line)] bg-[var(--pv-surface)] p-4 text-[var(--pv-ink)] shadow-2xl lg:absolute lg:inset-x-auto lg:right-0 lg:top-12 lg:w-[360px]">
      <div className="flex items-center justify-between gap-3"><div><p className="font-display text-xl">Avisos do Panela</p><p className="text-xs text-[var(--pv-muted)]">Atualizados a cada 2 minutos com o painel aberto</p></div><button type="button" aria-label="Preferências de avisos" onClick={() => setSettings((value) => !value)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-white"><Settings2 size={18} /></button></div>
      {settings ? <div className="mt-4 space-y-1 border-t border-[var(--pv-line)] pt-3"><p className="mb-2 text-xs font-semibold text-[var(--pv-muted)]">Escolha o que quer acompanhar neste navegador</p>{CATEGORIES.map(({ id, label }) => <label key={id} className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm hover:bg-white"><input type="checkbox" checked={preferences[id]} onChange={() => toggle(id)} className="h-5 w-5 accent-[var(--pv-terracotta)]" />{label}</label>)}<button type="button" onClick={() => void enableBrowserNotifications()} disabled={permission === 'granted'} className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--pv-navy)] px-3 text-sm font-bold text-white disabled:bg-[var(--pv-success)]">{permission === 'granted' ? <Check size={16} /> : <BellOff size={16} />}{permission === 'granted' ? 'Avisos do navegador ativos' : 'Ativar avisos do navegador'}</button><p className="text-xs leading-relaxed text-[var(--pv-muted)]">Os avisos do navegador funcionam enquanto esta página está aberta. Para avisos com o aplicativo fechado, ainda será necessário configurar envio push no servidor.</p></div> : <div className="mt-4 divide-y divide-[var(--pv-line)] border-t border-[var(--pv-line)]">{visible.length ? visible.map((item) => <Link key={item.category} to={item.to} onClick={() => setOpen(false)} className="flex min-h-14 items-center justify-between gap-3 py-3 text-sm hover:text-[var(--pv-terracotta)]"><span>{item.label}</span><strong className="rounded-full bg-white px-2 py-1 tabular-nums">{item.count}</strong></Link>) : <p className="py-5 text-sm text-[var(--pv-muted)]">Nenhum aviso nas categorias escolhidas.</p>}</div>}
      {message ? <p role="status" className="mt-3 text-xs text-[var(--pv-muted)]">{message}</p> : null}
      <button type="button" onClick={() => setOpen(false)} className="mt-3 min-h-11 w-full border-t border-[var(--pv-line)] text-sm font-semibold text-[var(--pv-navy)]">Fechar avisos</button>
    </div> : null}
  </div>
}
