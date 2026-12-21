import { useMemo, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  useDroppable,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { useSortable, SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { ArrowLeft, GripVertical, MessageCircle, Plus, Trash2, UserRound, X } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useData } from '@/contexts/DataContext'
import { detectPipelineDrop, statusFromDrop } from '@/lib/pipelineDnd'
import { formatDateBR } from '@/lib/utils'
import { openWhatsAppChat, whatsAppMessageForStatus } from '@/lib/whatsapp'
import { phoneFromCandidatoInfo } from '@/lib/candidatoInfo'
import type { Candidato, CandidateStatus, Experience, Profile } from '@/types'
import { PIPELINE_ORDER, STATUS_META } from '@/types'
import { Alert, Button, Field, Input, NoticeModal, StatusPill, Textarea } from '@/components/ui'
import { AddInterviewCandidateModal, CandidateInterviewForm, InterviewStatusPill } from '@/components/CandidateDetailModal'
import { ProfileAnswers } from '@/components/ProfileAnswers'

type CandFull = Omit<Candidato, 'profile'> & { profile?: Profile | null; experiences?: Experience[] }

export function AdminVagaPage() {
  const { id } = useParams()
  const { user, isStaff, isAdmin, isRh } = useAuth()
  const { store, sharedReady, vagasError, getVaga, getCandidatosByVaga, updateCandidatoStatus, deleteCandidato, deleteVaga, sendMessage } =
    useData()

  const vaga = id ? getVaga(id) : undefined
  const cands = useMemo<CandFull[]>(() => {
    if (!id) return []
    return getCandidatosByVaga(id).map((c) => ({
      ...c,
      profile: store.profiles.find((p) => p.id === c.profile_id) || null,
      experiences: store.experiences.filter((e) => e.profile_id === c.profile_id),
    }))
  }, [id, getCandidatosByVaga, store])

  const [addingInterview, setAddingInterview] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [selected, setSelected] = useState<CandFull | null>(null)
  const [notifyOpen, setNotifyOpen] = useState(false)
  const [notifyBody, setNotifyBody] = useState('')
  const [notifyError, setNotifyError] = useState('')
  const [trainingDate, setTrainingDate] = useState('')
  const [pendingStatus, setPendingStatus] = useState<{ id: string; status: CandidateStatus } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 8 } }),
  )

  const columns = useMemo(() => {
    const map: Record<CandidateStatus, CandFull[]> = {
      pendente: [],
      entrevista: [],
      aprovada: [],
      banco: [],
      reprovada: [],
    }
    cands.forEach((c) => {
      const key = (c.status in map ? c.status : 'pendente') as CandidateStatus
      map[key].push(c)
    })
    return map
  }, [cands])

  if (!isStaff) return <Navigate to="/admin/login" replace />
  if (!vaga && !sharedReady) {
    return <p role="status" className="px-5 py-16 text-sm text-[var(--pv-cream)]">Carregando a vaga…</p>
  }
  if (!vaga) {
    return (
      <div className="px-5 py-16 sm:px-8">
        <p className="font-display text-2xl text-[#F7F4EC]">Vaga não encontrada</p>
        <p className="mt-2 text-sm text-[var(--pv-cream)]/70">{vagasError || 'Ela pode ter sido removida.'}</p>
        <Link
          to="/admin/quadro"
          className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--pv-terracotta)]"
        >
          <ArrowLeft size={14} /> Voltar ao quadro
        </Link>
      </div>
    )
  }

  const vagaTitle = vaga.titulo
  const vagaUnitName = vaga.unitName
  const vagaId = vaga.id

  async function moveCandidate(candId: string, nextStatus: CandidateStatus) {
    const cand = cands.find((item) => item.id === candId)
    const status = nextStatus
    if (!cand || cand.status === status) return
    if (status === 'aprovada') {
      setPendingStatus({ id: candId, status })
      setTrainingDate('')
      return
    }
    if (!await updateCandidatoStatus(candId, status)) return
    setSelected({ ...cand, status })
    setNotifyError('')
    setNotifyBody(
      whatsAppMessageForStatus({
        nome: cand.nome,
        vaga: vagaTitle,
        status,
      }),
    )
    setNotifyOpen(true)
  }

  function onDragEnd(event: DragEndEvent) {
    setActiveId(null)
    const { active, over } = event
    if (!over) return
    const nextStatus = statusFromDrop(String(over.id), (id) => cands.find((item) => item.id === id)?.status)
    if (!nextStatus) return
    moveCandidate(String(active.id), nextStatus)
  }

  const activeCand = cands.find((c) => c.id === activeId)

  return (
    <div>
      <header className="border-b border-white/10 px-5 py-5 sm:px-8">
        <Link
          to="/admin/quadro"
          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--pv-cream)]/75 transition hover:text-[var(--pv-cream)]"
        >
          <ArrowLeft size={14} /> Quadro
        </Link>
        <p className="pv-eyebrow mt-3">{vagaUnitName}</p>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl text-[#F7F4EC] sm:text-3xl">{vagaTitle}</h1>
            <p className="mt-1 text-sm pv-cream-text">
              {cands.length} candidato{cands.length === 1 ? '' : 's'} no pipeline · arraste o cartão ou use Passar para
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (!confirm(`Excluir a vaga "${vagaTitle}"?`)) return
              void deleteVaga(vagaId)
                .then(() => {
                  window.location.href = '/admin/quadro'
                })
                .catch((err: unknown) => {
                  setNotice(err instanceof Error ? err.message : 'Não foi possível excluir a vaga.')
                })
            }}
          >
            <Trash2 size={14} /> Excluir vaga
          </Button>
        </div>
      </header>

      <DndContext
        sensors={sensors}
        collisionDetection={detectPipelineDrop}
        onDragStart={(e: DragStartEvent) => setActiveId(String(e.active.id))}
        onDragCancel={() => setActiveId(null)}
        onDragEnd={onDragEnd}
      >
        <p className="px-5 pt-4 text-xs text-[#EFE3C4]/70 sm:hidden">Deslize para o lado para mudar de etapa. No celular, use Passar para.</p>
        <div className="pv-scroll flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 py-5 sm:gap-4 sm:px-8">
          {PIPELINE_ORDER.map((status) => (
            <KanbanColumn
              key={status}
              status={status}
              items={columns[status]}
              onAdd={status === 'entrevista' && (isAdmin || isRh) ? () => setAddingInterview(true) : undefined}
              onOpen={setSelected}
              onMove={moveCandidate}
              onDelete={(c) => {
                if (!confirm(`Excluir ${c.nome}? A candidatura e o currículo saem do painel.`)) return
                void deleteCandidato(c.id)
                  .then(() => {
                    if (selected?.id === c.id) setSelected(null)
                  })
                  .catch((err: unknown) => {
                    setNotice(err instanceof Error ? err.message : 'Não foi possível excluir o candidato.')
                  })
              }}
            />
          ))}
        </div>
        <DragOverlay>{activeCand ? <CandCard cand={activeCand} dragging /> : null}</DragOverlay>
      </DndContext>

      {addingInterview ? (
        <AddInterviewCandidateModal vagas={[vaga]} initialVagaId={vagaId} onClose={() => setAddingInterview(false)} />
      ) : null}

      {selected && (
        <aside className="fixed inset-x-0 bottom-0 z-40 max-h-[min(88dvh,720px)] w-full overflow-y-auto rounded-t-2xl border border-[#E7E2D3] bg-[#FBF9F3] pb-[calc(4.5rem+env(safe-area-inset-bottom))] shadow-2xl lg:inset-y-0 lg:right-0 lg:left-auto lg:max-h-none lg:max-w-md lg:rounded-none lg:border-l lg:pb-0">
          <div className="flex items-start justify-between border-b border-[#E7E2D3] bg-white px-5 py-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[1px] text-[var(--pv-terracotta)]">Perfil</p>
              <h2 className="font-display text-xl text-[var(--pv-navy)]">{selected.nome}</h2>
              <div className="mt-2">
                <StatusPill
                  label={STATUS_META[selected.status].label}
                  color={STATUS_META[selected.status].color}
                  bg={STATUS_META[selected.status].bg}
                />
              </div>
            </div>
            <button type="button" className="rounded-lg p-2 hover:bg-[#F1EDE0]" onClick={() => setSelected(null)}>
              <X size={18} />
            </button>
          </div>
          <div className="space-y-5 p-5 text-sm">
            <section>
              <h3 className="mb-2 flex items-center gap-2 font-bold text-[var(--pv-navy)]">
                <UserRound size={15} /> Dados
              </h3>
              <ProfileAnswers profile={selected.profile} candidato={selected} />
              {selected.data_inicio_treinamento ? (
                <p className="mt-2 text-[#4A4636]">
                  Início treinamento: {formatDateBR(selected.data_inicio_treinamento)}
                </p>
              ) : null}
            </section>

            <CandidateInterviewForm key={selected.id} candidateId={selected.id} />

            <Button
              variant="danger"
              className="w-full"
              onClick={() => {
                if (!confirm(`Excluir ${selected.nome}? A candidatura e o currículo saem do painel.`)) return
                void deleteCandidato(selected.id)
                  .then(() => setSelected(null))
                  .catch((err: unknown) => {
                    setNotice(err instanceof Error ? err.message : 'Não foi possível excluir o candidato.')
                  })
              }}
            >
              <Trash2 size={15} /> Excluir candidatura
            </Button>

            <Button
              className="w-full"
              onClick={() => {
                setNotifyError('')
                setNotifyBody(
                  whatsAppMessageForStatus({
                    nome: selected.nome,
                    vaga: vagaTitle,
                    status: selected.status,
                    trainingDate: selected.data_inicio_treinamento,
                  }),
                )
                setNotifyOpen(true)
              }}
            >
              <MessageCircle size={15} /> Enviar WhatsApp
            </Button>
          </div>
        </aside>
      )}

      {notifyOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(14,23,48,0.55)] p-4 sm:items-center sm:p-5">
          <div className="w-full max-w-md rounded-2xl bg-[#FBF9F3] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl">
            <h3 className="font-display text-xl text-[var(--pv-navy)]">Enviar no WhatsApp</h3>
            <p className="mt-1 text-sm text-[var(--pv-muted)]">
              A mensagem abre no WhatsApp com o número do candidato.
            </p>
            <div className="mt-4">
              <Field label="Mensagem">
                <Textarea value={notifyBody} onChange={(e) => setNotifyBody(e.target.value)} rows={5} />
              </Field>
            </div>
            {notifyError ? (
              <div className="mt-3">
                <Alert tone="error">{notifyError}</Alert>
              </div>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setNotifyOpen(false)}>
                Cancelar
              </Button>
              <Button
                onClick={() => {
                  if (!notifyBody.trim()) return
                  const sent = openWhatsAppChat(
                    phoneFromCandidatoInfo(selected.info_complementar, selected.profile?.phone),
                    notifyBody.trim(),
                  )
                  if (sent.error) {
                    setNotifyError(sent.error)
                    return
                  }
                  if (user) sendMessage(selected.id, user.id, notifyBody.trim())
                  setNotifyOpen(false)
                }}
              >
                <MessageCircle size={15} /> Abrir WhatsApp
              </Button>
            </div>
          </div>
        </div>
      )}

      {pendingStatus && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(14,23,48,0.55)] p-4 sm:items-center sm:p-5">
          <div className="w-full max-w-md rounded-2xl bg-[#FBF9F3] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl">
            <h3 className="font-display text-xl text-[var(--pv-navy)]">Aprovar candidato</h3>
            <div className="mt-4">
              <Field label="Data de início do treinamento">
                <Input type="date" value={trainingDate} onChange={(e) => setTrainingDate(e.target.value)} />
              </Field>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPendingStatus(null)}>
                Cancelar
              </Button>
              <Button
                onClick={async () => {
                  const cand = cands.find((c) => c.id === pendingStatus.id)
                  if (!await updateCandidatoStatus(pendingStatus.id, 'aprovada', trainingDate || null)) return
                  setPendingStatus(null)
                  if (cand) {
                    setSelected({ ...cand, status: 'aprovada' })
                    setNotifyError('')
                    setNotifyBody(
                      whatsAppMessageForStatus({
                        nome: cand.nome,
                        vaga: vagaTitle,
                        status: 'aprovada',
                        trainingDate: trainingDate || null,
                      }),
                    )
                    setNotifyOpen(true)
                  }
                }}
              >
                Confirmar
              </Button>
            </div>
          </div>
        </div>
      )}
      <NoticeModal message={notice} onClose={() => setNotice(null)} />
    </div>
  )
}

function KanbanColumn({
  status,
  items,
  onAdd,
  onOpen,
  onMove,
  onDelete,
}: {
  onAdd?: () => void
  status: CandidateStatus
  items: CandFull[]
  onOpen: (c: CandFull) => void
  onMove: (id: string, status: CandidateStatus) => void
  onDelete: (c: CandFull) => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status })
  const meta = STATUS_META[status]
  return (
    <section
      ref={setNodeRef}
      className={`flex max-h-[calc(100dvh-13rem)] w-[min(86vw,20rem)] min-w-[min(86vw,20rem)] flex-shrink-0 snap-start flex-col rounded-[14px] bg-[rgba(247,244,236,0.97)] shadow-xl sm:w-[280px] sm:min-w-[280px] ${
        isOver ? 'ring-2 ring-[var(--pv-terracotta)]' : ''
      }`}
    >
      <div className="flex items-center justify-between rounded-t-[14px] px-4 py-3.5" style={{ background: meta.color }}>
        <h2 className="text-[12px] font-bold uppercase tracking-[0.4px] text-white">{meta.label}</h2>
        <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-bold text-white">{items.length}</span>
      </div>
      <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {onAdd ? <Button variant="outline" size="sm" onClick={onAdd}><Plus size={14} /> Adicionar pessoa</Button> : null}
        <SortableContext id={status} items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
          {items.map((cand) => (
            <SortableCand
              key={cand.id}
              cand={cand}
              onOpen={() => onOpen(cand)}
              onMove={onMove}
              onDelete={() => onDelete(cand)}
            />
          ))}
        </SortableContext>
        {items.length === 0 ? (
          <p className="py-6 text-center text-[12px] italic text-[#A9A493]">
            Arraste o cartão para cá
          </p>
        ) : null}
      </div>
    </section>
  )
}

function SortableCand({
  cand,
  onOpen,
  onMove,
  onDelete,
}: {
  cand: CandFull
  onOpen: () => void
  onMove: (id: string, status: CandidateStatus) => void
  onDelete: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: cand.id })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }}
      className="touch-none"
      {...attributes}
      {...listeners}
    >
      <CandCard cand={cand} onOpen={onOpen} onMove={onMove} onDelete={onDelete} />
    </div>
  )
}

function CandCard({
  cand,
  onOpen,
  onMove,
  onDelete,
  dragging,
}: {
  cand: CandFull
  onOpen?: () => void
  onMove?: (id: string, status: CandidateStatus) => void
  onDelete?: () => void
  dragging?: boolean
}) {
  const { interviews, interviewsReady } = useData()
  return (
    <div className={`rounded-[10px] border border-[#E7E2D3] bg-white p-3 shadow-sm ${dragging ? 'ring-2 ring-[var(--pv-terracotta)]' : ''}`}>
      <div className="flex items-start gap-2">
        <span className="mt-0.5 text-[#A9A493]" aria-hidden>
          <GripVertical size={14} />
        </span>
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onOpen}
        >
          <div className="text-sm font-bold text-[var(--pv-navy)]">{cand.nome}</div>
          <div className="mt-1 text-[11.5px] text-[#6B664F]">{cand.profile?.city || cand.profile?.desired_role || 'Candidato'}</div>
        </button>
      </div>
      {cand.status === 'entrevista' && interviewsReady ? (
        <div className="mt-2"><InterviewStatusPill interviewed={interviews[cand.id]?.interviewed ?? false} /></div>
      ) : null}
      {onMove ? (
        <label className="mt-2 block" onPointerDown={(event) => event.stopPropagation()}>
          <span className="sr-only">Passar para outra etapa</span>
          <select
            className="min-h-11 w-full rounded-lg border border-[#E7E2D3] bg-[#FBF9F3] px-2 text-[13px] font-semibold text-[var(--pv-navy)]"
            value={cand.status}
            onChange={(event) => onMove(cand.id, event.target.value as CandidateStatus)}
          >
            {PIPELINE_ORDER.map((status) => (
              <option key={status} value={status}>
                {STATUS_META[status].label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {onDelete ? (
        <button
          type="button"
          className="mt-2 text-[11px] font-semibold text-[#B23B3B]"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            onDelete()
          }}
        >
          Excluir
        </button>
      ) : null}
    </div>
  )
}
