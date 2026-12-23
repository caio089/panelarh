import { useEffect, useRef, useState } from 'react'
import { Outlet, Navigate, Link, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  Building2,
  Briefcase,
  KanbanSquare,
  Users,
  Sparkles,
  LogOut,
  ExternalLink,
  UserCog,
  Store,
  PieChart,
  KeyRound,
  HeartHandshake,
  FileClock,
  CalendarDays,
  ClipboardList,
  Wallet,
  Menu,
  X,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { isColaboradorArea, isGerenteArea, isRhArea, staffHome } from '@/lib/access'
import { useData } from '@/contexts/DataContext'
import { BrandMark, LoadingScreen } from '@/components/Layout'
import { Button } from '@/components/ui'
import { StaffNotifications } from '@/components/StaffNotifications'
import { cn } from '@/lib/utils'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
  adminOnly?: boolean
}

interface NavGroup {
  title: string
  items: NavItem[]
}

const STATIC_GROUPS: NavGroup[] = [
  {
    title: 'Gestão',
    items: [
      { to: '/admin', end: true, label: 'Visão geral', icon: LayoutDashboard },
      { to: '/admin/selecao', label: 'IA', icon: Sparkles },
      { to: '/admin/gerentes', label: 'Gerentes', icon: UserCog },
    ],
  },
  {
    title: 'RH',
    items: [
      { to: '/admin/colaboradores', label: 'Colaboradores', icon: Users },
      { to: '/admin/pessoas', label: 'Central RH e DP', icon: HeartHandshake },
      { to: '/admin/ponto', label: 'Ponto e horas', icon: FileClock },
      { to: '/admin/folgas', label: 'Folgas', icon: CalendarDays },
      { to: '/admin/relatorios-rh', label: 'Relatório mensal', icon: ClipboardList },
      { to: '/admin/financeiro', label: 'Financeiro e folha', icon: Wallet },
      { to: '/admin/rh', label: 'Painel de vagas', icon: PieChart },
    ],
  },
  {
    title: 'Configurações',
    items: [{ to: '/admin/unidades', label: 'Cadastro de unidades', icon: Building2, adminOnly: true }],
  },
]

const RH_GROUPS: NavGroup[] = [
  {
    title: 'Comece aqui',
    items: [
      { to: '/admin/rh', label: 'Início do RH', icon: LayoutDashboard },
      { to: '/admin/visao-geral', label: 'Visão geral', icon: PieChart },
      { to: '/admin/unidades', label: 'Cadastro de unidades', icon: Building2 },
    ],
  },
  {
    title: 'Recrutamento',
    items: [
      { to: '/admin/candidatos', label: 'Candidaturas', icon: Users },
      { to: '/admin/vagas', label: 'Vagas', icon: Briefcase },
      { to: '/admin/quadro', label: 'Andamento das vagas', icon: KanbanSquare },
      { to: '/admin/selecao', label: 'Seleção guiada', icon: Sparkles },
    ],
  },
  {
    title: 'Pessoas e acesso',
    items: [
      { to: '/admin/colaboradores', label: 'Colaboradores', icon: Users },
      { to: '/admin/ponto', label: 'Ponto e horas', icon: FileClock },
      { to: '/admin/folgas', label: 'Folgas', icon: CalendarDays },
      { to: '/admin/relatorios-rh', label: 'Relatório mensal', icon: ClipboardList },
      { to: '/admin/financeiro', label: 'Financeiro e folha', icon: Wallet },
      { to: '/admin/pessoas', label: 'Central RH e DP', icon: HeartHandshake },
      { to: '/admin/acesso', label: 'Acesso do RH', icon: KeyRound },
      { to: '/admin/gerentes', label: 'Acessos da casa', icon: UserCog },
    ],
  },
]

const GERENTE_GROUPS: NavGroup[] = [
  {
    title: 'Sua unidade',
    items: [
      { to: '/admin/minha-unidade', label: 'Minha casa', icon: Store },
      { to: '/admin/manutencoes', label: 'Manutenções', icon: Wrench },
    ],
  },
]

const COLABORADOR_GROUPS: NavGroup[] = [
  {
    title: 'Minha área',
    items: [{ to: '/admin/eu', label: 'Meu resumo', icon: UserCog }],
  },
]

export function AdminShell() {
  const { loading, isStaff, isAdmin, isRh, isGerente, isCollaborator, profile, signOut } = useAuth()
  const { store, candidatosError, vagasError } = useData()
  const { pathname } = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const drawer = useRef<HTMLElement>(null)
  useEffect(() => { setMenuOpen(false) }, [pathname])
  useEffect(() => {
    if (!menuOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    drawer.current?.querySelector<HTMLButtonElement>('[aria-label="Fechar menu"]')?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMenuOpen(false); menuButton.current?.focus(); return }
      if (event.key !== 'Tab' || !drawer.current || window.innerWidth >= 1024) return
      const focusable = Array.from(drawer.current.querySelectorAll<HTMLElement>('a, button:not([disabled])'))
      const first = focusable[0]
      const last = focusable.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', onKey) }
  }, [menuOpen])

  if (loading) return <LoadingScreen text="Abrindo painel…" />
  if (!isStaff) return <Navigate to="/admin/login" replace />
  if (isRh && !isRhArea(pathname)) return <Navigate to="/admin/rh" replace />
  if (isGerente && !isGerenteArea(pathname)) return <Navigate to="/admin/minha-unidade" replace />
  if (isCollaborator && !isColaboradorArea(pathname)) return <Navigate to="/admin/eu" replace />
  if (!isAdmin && !isRh && !isGerente && !isCollaborator) return <Navigate to="/" replace />

  const unitGroup: NavGroup = {
    title: 'Unidades',
    items: store.units.map((u) => ({ to: `/admin/unidade/${u.id}`, label: u.name, icon: Store })),
  }
  const groups = (
    isCollaborator
      ? COLABORADOR_GROUPS
      : isGerente
        ? GERENTE_GROUPS
        : isRh
          ? [RH_GROUPS[0], unitGroup, ...RH_GROUPS.slice(1)]
          : [STATIC_GROUPS[0], unitGroup, ...STATIC_GROUPS.slice(1)]
  )
    .map((g) => ({ ...g, items: g.items.filter((item) => !item.adminOnly || isAdmin) }))
    .filter((g) => g.items.length > 0)
  const who = isCollaborator
    ? { title: profile?.full_name || 'Colaborador', detail: 'Só o que é seu' }
    : isGerente
      ? { title: profile?.full_name || 'Gerente', detail: 'Unidade, equipe e manutenção' }
      : isRh
        ? { title: 'Equipe de RH', detail: 'Pessoas, unidades e seleção' }
        : { title: 'Matheus & Andressa', detail: 'Sócios · acesso total' }
  const home = staffHome(profile?.role || 'admin')

  return (
    <div className="pv-admin-shell min-h-screen lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
      {menuOpen ? <button type="button" aria-label="Fechar menu" onClick={() => setMenuOpen(false)} className="animate-fade-in fixed inset-0 z-40 bg-[#080f21]/75 lg:hidden" /> : null}
      <aside ref={drawer} id="admin-menu" aria-label="Menu principal" onClick={(event) => { if ((event.target as HTMLElement).closest('a')) setMenuOpen(false) }} className={`pv-admin-nav fixed inset-y-0 left-0 z-50 flex w-[min(84vw,310px)] flex-col border-r border-[#34405e] shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:sticky lg:top-0 lg:h-screen lg:w-auto lg:translate-x-0 lg:shadow-none ${menuOpen ? 'visible translate-x-0' : 'invisible -translate-x-full lg:visible'}`}>
        <div className="border-b pv-nav-rule px-4 py-4">
          <div className="flex items-start justify-between gap-2">
            <Link to={home} aria-label="Panela Velha" className="pv-brand-plate min-w-0 max-w-[12.5rem] rounded-2xl px-2.5 py-2">
              <BrandMark layout="horizontal" compact />
            </Link>
            <button type="button" aria-label="Fechar menu" onClick={() => { setMenuOpen(false); menuButton.current?.focus() }} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-white lg:hidden"><X size={20} /></button>
          </div>
          <p className="pv-nav-kicker mt-4 px-1 text-[10px] font-bold uppercase tracking-[.22em]">Gente & operação</p>
          <div className="mt-3 flex items-center gap-2.5 border-l-2 border-[var(--pv-terracotta)] bg-white/5 px-3 py-2.5">
            <div className="flex -space-x-2">
              {isRh || isGerente || isCollaborator ? (
                <OwnerInitial letter={(profile?.full_name || 'P').slice(0, 1).toUpperCase()} color="#E15B3F" />
              ) : (
                <>
                  <OwnerInitial letter="M" color="#E15B3F" />
                  <OwnerInitial letter="A" color="#3B6EA5" />
                </>
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-[#F7F4EC]">{who.title}</p>
              <p className="mt-0.5 text-[11px] font-medium text-[var(--pv-cream)]/60">{who.detail}</p>
            </div>
          </div>
        </div>

        <nav aria-label="Navegação administrativa" className="pv-scroll flex-1 overflow-y-auto px-3 py-5">
          {groups.map((group) => (
            <div key={group.title} className="mb-5">
              <p className="pv-nav-kicker px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[1.6px]">
                {group.title}
              </p>
              {group.items.map((item) => (
                <SideLink key={item.to} item={item} />
              ))}
            </div>
          ))}
        </nav>

        <div className="space-y-2 border-t pv-nav-rule px-3 pb-5 pt-4">
          <Link to="/">
            <Button variant="outline" size="sm" className="w-full justify-start">
              <ExternalLink size={14} /> Site de vagas
            </Button>
          </Link>
          <Button variant="outline" size="sm" className="w-full justify-start" onClick={() => void signOut()}>
            <LogOut size={14} /> Sair
          </Button>
        </div>
      </aside>

      <div className="pv-admin-main min-w-0 pb-[calc(6.25rem+env(safe-area-inset-bottom))] lg:pb-0">
        <div className="sticky top-0 z-30 flex min-h-16 items-center gap-2 border-b border-white/10 bg-[#141d38]/92 px-3 py-2 backdrop-blur lg:h-16 lg:justify-end lg:px-8">
          <button
            ref={menuButton}
            type="button"
            aria-label="Abrir menu"
            aria-controls="admin-menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[var(--pv-cream)] lg:hidden"
          >
            <Menu size={24} />
          </button>
          <Link to={home} aria-label="Panela Velha" className="pv-brand-plate min-w-0 max-w-[9.5rem] shrink overflow-hidden rounded-xl px-2 py-1 sm:max-w-[14rem] lg:hidden">
            <BrandMark layout="horizontal" compact />
          </Link>
          <div className="ml-auto">
            {isAdmin || isRh ? <StaffNotifications /> : null}
          </div>
        </div>
        {candidatosError || vagasError ? (
          <p className="border-b border-[#E15B3F]/40 bg-[#3A1420] px-5 py-3 text-sm text-[#F7F4EC]">
            {candidatosError || vagasError}
          </p>
        ) : null}
        <div key={pathname} className="pv-page-in">
          <Outlet />
        </div>
      </div>
      <QuickNav pathname={pathname} isRh={isRh} isGerente={isGerente} isCollaborator={isCollaborator} hidden={menuOpen} onMore={() => setMenuOpen(true)} />
    </div>
  )
}

function QuickNav({
  pathname,
  isRh,
  isGerente,
  isCollaborator,
  hidden,
  onMore,
}: {
  pathname: string
  isRh: boolean
  isGerente: boolean
  isCollaborator: boolean
  hidden?: boolean
  onMore: () => void
}) {
  const items = isCollaborator
    ? [{ to: '/admin/eu', label: 'Eu', icon: UserCog, end: true }]
    : isGerente
      ? [
          { to: '/admin/minha-unidade', label: 'Casa', icon: Store },
          { to: '/admin/manutencoes', label: 'Manutenção', icon: Wrench },
        ]
    : isRh
    ? [
        { to: '/admin/rh', label: 'Início', icon: LayoutDashboard },
        { to: '/admin/candidatos', label: 'Candidatos', icon: KanbanSquare },
        { to: '/admin/colaboradores', label: 'Pessoas', icon: Users },
      ]
    : [
        { to: '/admin', label: 'Início', icon: LayoutDashboard, end: true },
        { to: '/admin/colaboradores', label: 'Pessoas', icon: Users },
        { to: '/admin/relatorios-rh', label: 'Relatórios', icon: ClipboardList },
      ]

  return (
    <nav
      aria-label="Acesso rápido"
      className={`pv-quick-nav fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-[#45516b] bg-[#0e162c] pb-[env(safe-area-inset-bottom)] text-[#e9ddc5] lg:hidden ${hidden ? 'invisible pointer-events-none' : ''}`}
    >
      {items.map((item) => {
        const active = item.end
          ? pathname === item.to
          : pathname === item.to || pathname.startsWith(`${item.to}/`)
        return (
          <Link
            key={item.to}
            to={item.to}
            aria-current={active ? 'page' : undefined}
            className="flex flex-col items-center justify-center gap-0.5 font-semibold aria-[current=page]:text-[#ff9b7b]"
          >
            <item.icon size={20} />
            {item.label}
          </Link>
        )
      })}
      <button
        type="button"
        onClick={onMore}
        className="flex flex-col items-center justify-center gap-0.5 font-semibold"
      >
        <Menu size={20} />
        Mais
      </button>
    </nav>
  )
}

function SideLink({ item }: { item: NavItem }) {
  const Icon = item.icon
  const { pathname, search } = useLocation()
  const talentView = search.includes('status=banco')
  const itemIsTalent = item.to.includes('status=banco')
  const onCandidates = pathname === '/admin/candidatos'
  const active = onCandidates
    ? itemIsTalent
      ? talentView
      : item.to === '/admin/candidatos' && !talentView
    : pathname === item.to || (!item.end && item.to.startsWith('/') && !item.to.includes('?') && pathname.startsWith(`${item.to}/`))
  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'pv-nav-link flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-semibold transition mb-0.5',
        active
          ? 'bg-[var(--pv-terracotta)] text-white'
          : '',
      )}
    >
      <Icon size={16} />
      {item.label}
    </Link>
  )
}

function OwnerInitial({ letter, color }: { letter: string; color: string }) {
  return (
    <span
      className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold text-white ring-2 ring-[#0A1228]"
      style={{ background: color }}
    >
      {letter}
    </span>
  )
}
