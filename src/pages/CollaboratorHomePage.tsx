import { useEffect, useState, type ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { FileText, Clock3 } from 'lucide-react'
import { PageHeader } from '@/components/ui'
import { useAuth } from '@/contexts/AuthContext'
import { HousePasswordForm } from '@/components/HousePasswordForm'
import { InstallAppBanner } from '@/components/InstallAppBanner'
import { openOwnDocument } from '@/lib/houseDocuments'
import { loadHouseDesk, loadHouseMe, type HouseDesk, type HouseProfile } from '@/lib/houseAccess'

const KIND_LABEL: Record<string, string> = {
  holerite: 'Holerite',
  exame_admissional: 'Exame admissional',
  exame_periodico: 'Exame periódico',
  aso: 'ASO',
  contrato: 'Contrato',
  ferias: 'Férias',
  falta: 'Falta',
  atestado: 'Atestado',
  advertencia: 'Advertência',
  suspensao: 'Suspensão',
  comunicado: 'Comunicado',
  outro: 'Documento',
}

/** Mesa do colaborador: só o próprio resumo, horas e documentos. */
export function CollaboratorHomePage() {
  const { isCollaborator, profile } = useAuth()
  const [desk, setDesk] = useState<HouseDesk | null>(null)
  const [me, setMe] = useState<HouseProfile | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [openingId, setOpeningId] = useState<string | null>(null)

  async function openDocument(documentId: string) {
    setError('')
    setOpeningId(documentId)
    try {
      await openOwnDocument(documentId)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível abrir o documento.')
    } finally {
      setOpeningId(null)
    }
  }

  useEffect(() => {
    let live = true
    void Promise.all([loadHouseDesk(), loadHouseMe()])
      .then(([payload, profile]) => {
        if (!live) return
        setDesk(payload)
        setMe(profile)
      })
      .catch((reason) => {
        if (!live) return
        setError(reason instanceof Error ? reason.message : 'Não foi possível abrir sua área.')
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [])

  if (!isCollaborator) return <Navigate to="/admin/login" replace />

  return (
    <div className="mx-auto max-w-3xl px-5 py-6 sm:px-8 sm:py-8">
      <PageHeader
        eyebrow={desk?.unit_name || 'Minha área'}
        title={desk?.full_name || profile?.full_name || 'Colaborador'}
        description={
          me?.manager_name
            ? `Unidade ${desk?.unit_name || ''}. Seu gerente: ${me.manager_name}. Aqui ficam só o seu resumo, suas horas e os seus documentos.`
            : 'Aqui ficam só o seu resumo, suas horas e os seus documentos. O restante da casa não aparece.'
        }
      />

      {error ? <p className="mt-5 rounded-xl bg-[#FBEAEA] px-4 py-3 text-sm text-[#B23B3B]">{error}</p> : null}
      {loading ? <p className="mt-5 text-sm text-[#EFE3C4]/80">Carregando o que é seu…</p> : null}

      {desk ? (
        <>
          <section className="mt-6 grid gap-3 sm:grid-cols-2">
            <Tile icon={<Clock3 size={18} />} label="Lançamentos de ponto neste mês" value={String(desk.horas_lancadas_mes)} />
            <Tile
              icon={<FileText size={18} />}
              label="Documentos"
              value={`${desk.documentos_disponiveis} disponíveis`}
              hint={desk.documentos_pendentes ? `${desk.documentos_pendentes} ainda pendentes` : 'Nada pendente'}
            />
          </section>

          <section className="mt-6 rounded-2xl bg-[var(--pv-surface)] p-5 shadow-xl">
            <h2 className="font-display text-xl text-[var(--pv-ink)]">Seus documentos</h2>
            {desk.documentos.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--pv-muted)]">O RH ainda não anexou documentos na sua ficha.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--pv-line)]">
                {desk.documentos.map((document) => (
                  <li key={document.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[var(--pv-ink)]">{KIND_LABEL[document.kind] || 'Documento'}</p>
                      <p className="truncate text-xs text-[var(--pv-muted)]">{document.file_name || 'Arquivo'}</p>
                    </div>
                    {document.status === 'disponivel' ? (
                      <button
                        type="button"
                        onClick={() => void openDocument(document.id)}
                        disabled={openingId === document.id}
                        className="shrink-0 rounded-lg bg-[var(--pv-navy)] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
                      >
                        {openingId === document.id ? 'Abrindo…' : 'Abrir'}
                      </button>
                    ) : (
                      <span className="text-xs font-bold text-[var(--pv-muted)]">Pendente</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <InstallAppBanner />

          <div className="mt-6">
            <HousePasswordForm required={Boolean(me?.must_change_password)} />
          </div>
        </>
      ) : null}
    </div>
  )
}

function Tile({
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
      <div className="flex items-center gap-2 text-[var(--pv-terracotta)]">
        {icon}
        <span className="text-[11px] font-bold uppercase tracking-[.12em]">{label}</span>
      </div>
      <p className="mt-3 font-display text-2xl text-[var(--pv-ink)]">{value}</p>
      {hint ? <p className="mt-1 text-xs text-[var(--pv-muted)]">{hint}</p> : null}
    </article>
  )
}
