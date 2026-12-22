import { useEffect, useState, type ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { Users, Wrench, LineChart } from 'lucide-react'
import { PageHeader } from '@/components/ui'
import { useAuth } from '@/contexts/AuthContext'
import { HousePasswordForm } from '@/components/HousePasswordForm'
import { InstallAppBanner } from '@/components/InstallAppBanner'
import { loadHouseMe, loadHouseUnitPeople, type HouseProfile, type HouseTeammate } from '@/lib/houseAccess'

/** Mesa do gerente: só a própria unidade, equipe e manutenções. */
export function ManagerHomePage() {
  const { isGerente, profile } = useAuth()
  const [people, setPeople] = useState<HouseTeammate[]>([])
  const [me, setMe] = useState<HouseProfile | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let live = true
    void Promise.all([loadHouseUnitPeople(), loadHouseMe()])
      .then(([rows, profile]) => {
        if (!live) return
        setPeople(rows)
        setMe(profile)
        setError('')
      })
      .catch((reason) => {
        if (!live) return
        setError(reason instanceof Error ? reason.message : 'Não foi possível carregar a equipe.')
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [])

  if (!isGerente) return <Navigate to="/admin/login" replace />

  const active = people.filter((person) => person.status === 'ativo')

  return (
    <div className="mx-auto max-w-5xl px-5 py-6 sm:px-8 sm:py-8">
      <PageHeader
        eyebrow={`Gerente · ${profile?.full_name || ''}`}
        title={me?.unit_name || people[0]?.unit_name || 'Minha unidade'}
        description="Você vê indicadores, equipe e manutenções desta casa. Candidatos e o restante da rede ficam com o RH."
      />

      <section className="mt-6 grid gap-3 sm:grid-cols-3">
        <SummaryCard icon={<Users size={18} />} label="Equipe ativa" value={String(active.length)} />
        <SummaryCard icon={<LineChart size={18} />} label="Metas e indicadores" value="Em seguida" hint="Internos e externos da unidade" />
        <SummaryCard icon={<Wrench size={18} />} label="Manutenções" value="Próxima etapa" hint="Equipamentos, prestadores e nota fiscal" />
      </section>

      {error ? <p className="mt-5 rounded-xl bg-[#FBEAEA] px-4 py-3 text-sm text-[#B23B3B]">{error}</p> : null}

      <section className="mt-6 rounded-2xl bg-[var(--pv-surface)] p-5 shadow-xl">
        <h2 className="font-display text-xl text-[var(--pv-ink)]">Colaboradores da unidade</h2>
        {loading ? <p className="mt-4 text-sm text-[var(--pv-muted)]">Carregando a equipe…</p> : null}
        {!loading && people.length === 0 ? <p className="mt-4 text-sm text-[var(--pv-muted)]">Nenhuma pessoa nesta casa.</p> : null}
        <ul className="mt-4 divide-y divide-[var(--pv-line)]">
          {people.map((person) => (
            <li key={person.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate font-bold text-[var(--pv-ink)]">{person.full_name}</p>
                <p className="text-xs text-[var(--pv-muted)]">{person.job_title}</p>
              </div>
              <span className="text-xs font-bold text-[var(--pv-muted)]">{person.status === 'ativo' ? 'Ativo' : 'Inativo'}</span>
            </li>
          ))}
        </ul>
      </section>

      <InstallAppBanner />

      <div className="mt-6">
        <HousePasswordForm required={Boolean(me?.must_change_password)} />
      </div>
    </div>
  )
}

function SummaryCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: ReactNode
  label: string
  value: string
  hint?: string
}) {
  return (
    <article className="rounded-2xl bg-[var(--pv-surface)] p-4 shadow-xl">
      <div className="flex items-center gap-2 text-[var(--pv-terracotta)]">{icon}<span className="text-[11px] font-bold uppercase tracking-[.12em]">{label}</span></div>
      <p className="mt-3 font-display text-2xl text-[var(--pv-ink)]">{value}</p>
      {hint ? <p className="mt-1 text-xs text-[var(--pv-muted)]">{hint}</p> : null}
    </article>
  )
}
