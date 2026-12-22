import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, CheckCircle2, Copy, ExternalLink, FileText, Link2, LogIn, Pencil, Plus, RefreshCw, Search, Trash2, UserRound } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Button, Field, Input, Modal, PageHeader, Select, Textarea } from '@/components/ui'
import { ConfirmDialog } from '@/features/gestao/components/ConfirmDialog'
import { formatDateBR } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'
import { AdminCollaboratorsPage } from './AdminCollaboratorsPage'
import {
  clearRhHistory,
  createRhCollaborator,
  deleteRhHistoryEvent,
  listCollaboratorHistory,
  listRhCollaborators,
  listRhUnits,
  loadCollaboratorDossier,
  registerRhDocument,
  registerRhOccurrence,
  updateRhHistoryEvent,
  type CollaboratorDossier,
  type CollaboratorHistoryEvent,
  type RhCollaborator,
  type RhUnit,
} from '@/lib/collaboratorsDb'
import {
  createCollaboratorPortalLink,
  loadDocumentAdminSnapshot,
  revokeCollaboratorPortalLink,
  uploadCollaboratorPdf,
  type CollaboratorDocumentAdminSnapshot,
} from '@/lib/collaboratorDocuments'
import { FinanceVouchersCard } from '@/components/FinanceVouchersCard'

type FormMode = 'falta' | 'atestado' | 'advertencia' | 'suspensao' | 'documento'

const RECORD_TITLE: Record<FormMode, string> = {
  falta: 'Registrar falta',
  atestado: 'Registrar atestado',
  advertencia: 'Registrar advertência',
  suspensao: 'Registrar suspensão',
  documento: 'Registrar documento',
}
const HISTORY_LABEL: Record<string, string> = {
  falta: 'Falta',
  atestado: 'Atestado',
  advertencia: 'Advertência',
  suspensao: 'Suspensão',
  documento: 'Documento',
  sid: 'SID',
  admissao: 'Admissão',
}
const DOCUMENT_LABEL: Record<string, string> = {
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

const today = () => new Date().toISOString().slice(0, 10)

export function CollaboratorsPage() {
  const { isAdmin } = useAuth()
  return isAdmin ? <AdminCollaboratorsPage /> : <RhCollaboratorsPage />
}

function RhCollaboratorsPage() {
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [units, setUnits] = useState<RhUnit[]>([])
  const [collaborators, setCollaborators] = useState<RhCollaborator[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dossier, setDossier] = useState<CollaboratorDossier | null>(null)
  const [history, setHistory] = useState<CollaboratorHistoryEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [opening, setOpening] = useState(false)
  const [saving, setSaving] = useState(false)
  const [pageError, setPageError] = useState('')
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [mode, setMode] = useState<FormMode | null>(null)
  const [filter, setFilter] = useState('')
  const [unitFilter, setUnitFilter] = useState(() => searchParams.get('unidade') || 'todas')
  const [editing, setEditing] = useState<CollaboratorHistoryEvent | null>(null)
  const [deleting, setDeleting] = useState<CollaboratorHistoryEvent | null>(null)
  const [clearing, setClearing] = useState(false)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [documentsVersion, setDocumentsVersion] = useState(0)

  const people = collaborators
  const selected = people.find((person) => person.id === selectedId) ?? null

  const visible = people.filter((person) => {
    const haystack = `${person.full_name} ${person.unit_name} ${person.job_title}`.toLowerCase()
    if (filter.trim() && !haystack.includes(filter.trim().toLowerCase())) return false
    if (unitFilter !== 'todas' && person.unit_name !== unitFilter) return false
    return true
  })

  const reload = useCallback(async () => {
    setLoading(true)
    setPageError('')
    setSessionExpired(false)
    try {
      const [nextUnits, nextCollaborators] = await Promise.all([listRhUnits(), listRhCollaborators()])
      setUnits(nextUnits || [])
      setCollaborators(nextCollaborators || [])
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Não foi possível carregar os colaboradores.'
      const expired = /sessão do rh expirada/i.test(message)
      setSessionExpired(expired)
      setPageError(expired ? 'Sua sessão expirou. Entre novamente para carregar os colaboradores.' : message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 2800)
    return () => window.clearTimeout(timer)
  }, [notice])

  async function openPerson(person: RhCollaborator) {
    setSelectedId(person.id)
    setMode(null)
    setFormError('')
    setDossier(null)
    setOpening(true)
    setPageError('')
    try {
      setHistory((await listCollaboratorHistory(person.id)) || [])
    } catch (reason) {
      setHistory([])
      setPageError(reason instanceof Error ? reason.message : 'Não foi possível abrir a ficha.')
    } finally {
      setOpening(false)
    }
  }

  async function revealFile() {
    if (!selected || dossier) return
    try {
      setDossier(await loadCollaboratorDossier(selected.id))
    } catch (reason) {
      setPageError(reason instanceof Error ? reason.message : 'Não foi possível carregar os dados da ficha.')
    }
  }

  async function saveRecord(input: RecordInput) {
    if (!selected) return
    setSaving(true)
    setFormError('')
    try {
      if (input.mode === 'documento') {
        if (input.file) {
          await uploadCollaboratorPdf({
            collaboratorId: selected.id,
            kind: input.kind,
            competence: input.competence,
            notes: input.notes,
            file: input.file,
            requiresAcknowledgement: input.requiresAcknowledgement,
          })
        } else {
          await registerRhDocument({
            collaboratorId: selected.id,
            kind: input.kind,
            competence: input.competence,
            notes: input.notes,
          })
        }
      } else {
        const occurrenceId = await registerRhOccurrence({
          collaboratorId: selected.id,
          kind: input.mode,
          occurredOn: input.occurredOn,
          note: input.note,
          days: input.days,
        })
        if (input.file) {
          try {
            await uploadCollaboratorPdf({
              collaboratorId: selected.id,
              kind: input.mode,
              competence: input.occurredOn,
              notes: input.notes,
              file: input.file,
              requiresAcknowledgement: input.requiresAcknowledgement,
              sourceKind: 'ocorrencia',
              sourceId: occurrenceId,
            })
          } catch (reason) {
            setMode(null)
            setPageError(`O registro foi salvo, mas o PDF não foi anexado. ${reason instanceof Error ? reason.message : ''}`.trim())
            setHistory((await listCollaboratorHistory(selected.id)) || [])
            return
          }
        }
      }
      setMode(null)
      setNotice(RECORD_TITLE[input.mode].replace('Registrar', 'Registrado'))
      setHistory((await listCollaboratorHistory(selected.id)) || [])
      setDocumentsVersion((version) => version + 1)
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : 'Não foi possível salvar o registro.')
    } finally {
      setSaving(false)
    }
  }

  async function refreshHistory(personId: string) {
    setHistory((await listCollaboratorHistory(personId)) || [])
  }

  async function saveHistoryEdit(eventDate: string, summary: string) {
    if (!selected || !editing) return
    setSaving(true)
    setFormError('')
    try {
      await updateRhHistoryEvent({ eventId: editing.id, eventDate, summary })
      setEditing(null)
      setNotice('Registro atualizado.')
      await refreshHistory(selected.id)
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : 'Não foi possível editar o registro.')
    } finally {
      setSaving(false)
    }
  }

  async function removeHistoryEvent() {
    if (!selected || !deleting) return
    setSaving(true)
    setPageError('')
    try {
      await deleteRhHistoryEvent(deleting.id)
      setDeleting(null)
      setNotice('Registro apagado do histórico.')
      await refreshHistory(selected.id)
    } catch (reason) {
      setPageError(reason instanceof Error ? reason.message : 'Não foi possível apagar o registro.')
    } finally {
      setSaving(false)
    }
  }

  async function wipeHistory() {
    if (!selected) return
    setSaving(true)
    setPageError('')
    try {
      await clearRhHistory(selected.id)
      setClearing(false)
      setNotice('Histórico limpo. A admissão permanece na ficha.')
      await refreshHistory(selected.id)
    } catch (reason) {
      setPageError(reason instanceof Error ? reason.message : 'Não foi possível limpar o histórico.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="px-5 py-6 sm:px-8 sm:py-8">
      <PageHeader
        eyebrow="Departamento pessoal"
        title="Colaboradores"
        description="Escolha a pessoa e registre falta, atestado, advertência ou documento."
        actions={
          <Button onClick={() => setShowCreate(true)}>
            <Plus size={16} /> Nova pessoa
          </Button>
        }
      />

      {pageError ? (
        <Alert tone="error" className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{pageError}</span>
            {sessionExpired ? (
              <Button
                size="sm"
                variant="navy"
                onClick={() => {
                  void signOut().then(() => navigate('/admin/login', { replace: true }))
                }}
              >
                <LogIn size={14} /> Entrar novamente
              </Button>
            ) : null}
          </div>
        </Alert>
      ) : null}
      {notice ? <Alert tone="success" className="mt-5">{notice}</Alert> : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
        <section className={selected ? 'hidden lg:block' : undefined}>
          <PeopleList
            loading={loading}
            people={visible}
            selectedId={selectedId}
            filter={filter}
            unitFilter={unitFilter}
            counts={people}
            onFilter={setFilter}
            onUnit={setUnitFilter}
            onOpen={(person) => void openPerson(person)}
          />
        </section>

        <section>
          {selected ? (
            <PersonPanel
              person={selected}
              dossier={dossier}
              history={history}
              loading={opening}
              mode={mode}
              saving={saving}
              formError={formError}
              onBack={() => {
                setSelectedId(null)
                setMode(null)
                setFormError('')
                setEditing(null)
                setDeleting(null)
                setClearing(false)
              }}
              onRecord={setMode}
              onRevealFile={() => void revealFile()}
              onSave={(input) => void saveRecord(input)}
              onEditEvent={setEditing}
              onDeleteEvent={setDeleting}
              onClearHistory={() => setClearing(true)}
              documentsVersion={documentsVersion}
            />
          ) : (
            <EmptyPanel />
          )}
        </section>
      </div>

      <EditHistoryModal
        event={editing}
        saving={saving}
        error={formError}
        onClose={() => {
          setEditing(null)
          setFormError('')
        }}
        onSave={(eventDate, summary) => void saveHistoryEdit(eventDate, summary)}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Apagar este registro?"
        description={
          deleting ? (
            <>
              Isso tira <strong>{HISTORY_LABEL[deleting.event_type] || deleting.event_type}</strong> de{' '}
              {formatDateBR(deleting.event_date)} do histórico. A ficha da pessoa continua.
            </>
          ) : null
        }
        confirmLabel={saving ? 'Apagando…' : 'Apagar'}
        onConfirm={() => void removeHistoryEvent()}
        onClose={() => setDeleting(null)}
      />
      <ConfirmDialog
        open={clearing}
        title="Limpar o histórico?"
        description="Apaga faltas, atestados, advertências e documentos desta pessoa. A admissão permanece na ficha."
        confirmLabel={saving ? 'Limpando…' : 'Limpar histórico'}
        onConfirm={() => void wipeHistory()}
        onClose={() => setClearing(false)}
      />

      <CreateCollaboratorModal
        open={showCreate}
        units={units}
        saving={saving}
        onClose={() => setShowCreate(false)}
        onSave={async (input) => {
          setSaving(true)
          setPageError('')
          try {
            await createRhCollaborator(input)
            setShowCreate(false)
            setNotice('Pessoa cadastrada.')
            await reload()
          } catch (reason) {
            setPageError(reason instanceof Error ? reason.message : 'Não foi possível cadastrar.')
          } finally {
            setSaving(false)
          }
        }}
      />
    </div>
  )
}

function PeopleList({
  loading,
  people,
  selectedId,
  filter,
  unitFilter,
  counts,
  onFilter,
  onUnit,
  onOpen,
}: {
  loading: boolean
  people: RhCollaborator[]
  selectedId: string | null
  filter: string
  unitFilter: string
  counts: RhCollaborator[]
  onFilter: (value: string) => void
  onUnit: (value: string) => void
  onOpen: (person: RhCollaborator) => void
}) {
  return (
    <div className="rounded-2xl bg-[var(--pv-surface)] p-4 shadow-xl">
      <label className="relative block">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--pv-muted)]" />
        <Input value={filter} onChange={(event) => onFilter(event.target.value)} placeholder="Buscar pelo nome" className="pl-9" />
      </label>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <UnitChip active={unitFilter === 'todas'} label={`Todas · ${counts.length}`} onClick={() => onUnit('todas')} />
        {[...new Set(counts.map((person) => person.unit_name))].sort((a, b) => a.localeCompare(b, 'pt-BR')).map((name) => (
          <UnitChip
            key={name}
            active={unitFilter === name}
            label={`${name} · ${counts.filter((person) => person.unit_name === name).length}`}
            onClick={() => onUnit(name)}
          />
        ))}
      </div>
      {loading ? (
        <p className="py-10 text-center text-sm text-[var(--pv-muted)]">Carregando…</p>
      ) : people.length === 0 ? (
        <p className="py-10 text-center text-sm text-[var(--pv-muted)]">Nenhuma pessoa com esse filtro.</p>
      ) : (
        <ul className="mt-3 max-h-[70vh] space-y-1 overflow-y-auto pr-1">
          {people.map((person) => {
            const active = person.id === selectedId
            return (
              <li key={person.id}>
                <button
                  type="button"
                  onClick={() => onOpen(person)}
                  className={
                    active
                      ? 'flex w-full items-center gap-3 rounded-xl bg-[var(--pv-navy)] px-3 py-2.5 text-left text-white'
                      : 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-[#F7F4EC]'
                  }
                >
                  <span className={active ? 'flex h-9 w-9 items-center justify-center rounded-lg bg-white/10' : 'flex h-9 w-9 items-center justify-center rounded-lg bg-[#F8E8E3] text-[var(--pv-terracotta)]'}>
                    <UserRound size={16} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">{person.full_name}</span>
                    <span className={active ? 'block truncate text-xs text-white/70' : 'block truncate text-xs text-[var(--pv-muted)]'}>
                      {person.job_title} · {person.unit_name}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function PersonPanel({
  person,
  dossier,
  history,
  loading,
  mode,
  saving,
  formError,
  onBack,
  onRecord,
  onRevealFile,
  onSave,
  onEditEvent,
  onDeleteEvent,
  onClearHistory,
  documentsVersion,
}: {
  person: RhCollaborator
  dossier: CollaboratorDossier | null
  history: CollaboratorHistoryEvent[]
  loading: boolean
  mode: FormMode | null
  saving: boolean
  formError: string
  onBack: () => void
  onRecord: (mode: FormMode | null) => void
  onRevealFile: () => void
  onSave: (input: RecordInput) => void
  onEditEvent: (event: CollaboratorHistoryEvent) => void
  onDeleteEvent: (event: CollaboratorHistoryEvent) => void
  onClearHistory: () => void
  documentsVersion: number
}) {
  const [showFile, setShowFile] = useState(false)
  const counts = history.reduce<Record<string, number>>((total, event) => {
    total[event.event_type] = (total[event.event_type] || 0) + 1
    return total
  }, {})

  useEffect(() => {
    setShowFile(false)
  }, [person.id])

  return (
    <div className="rounded-2xl bg-[var(--pv-surface)] p-5 shadow-xl sm:p-6">
      <button type="button" onClick={onBack} className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-[var(--pv-muted)] lg:hidden">
        <ArrowLeft size={15} /> Voltar à lista
      </button>
      <p className="text-[11px] font-bold uppercase tracking-[1.2px] text-[var(--pv-terracotta)]">{person.unit_name}</p>
      <h2 className="mt-1 font-display text-2xl text-[var(--pv-ink)]">{person.full_name}</h2>
      <p className="mt-1 text-sm text-[var(--pv-muted)]">
        {person.job_title}
        {person.hired_on ? ` · Desde ${formatDateBR(person.hired_on)}` : ''}
      </p>

      <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <ActionButton strong active={mode === 'falta'} onClick={() => onRecord(mode === 'falta' ? null : 'falta')}>Falta</ActionButton>
        <ActionButton strong active={mode === 'atestado'} onClick={() => onRecord(mode === 'atestado' ? null : 'atestado')}>Atestado</ActionButton>
        <ActionButton strong active={mode === 'advertencia'} onClick={() => onRecord(mode === 'advertencia' ? null : 'advertencia')}>Advertência</ActionButton>
        <ActionButton active={mode === 'suspensao'} onClick={() => onRecord(mode === 'suspensao' ? null : 'suspensao')}>Suspensão</ActionButton>
        <ActionButton active={mode === 'documento'} onClick={() => onRecord(mode === 'documento' ? null : 'documento')}>
          <FileText size={14} /> Documento
        </ActionButton>
      </div>

      {mode ? (
        <RecordForm
          mode={mode}
          saving={saving}
          error={formError}
          onCancel={() => onRecord(null)}
          onSave={onSave}
        />
      ) : null}

      <p className="mt-4 text-xs font-semibold text-[var(--pv-muted)]">
        {counts.falta || 0} faltas · {counts.atestado || 0} atestados · {counts.advertencia || 0} advertências
      </p>

      <button
        type="button"
        onClick={() => {
          const next = !showFile
          setShowFile(next)
          if (next) onRevealFile()
        }}
        className="mt-5 text-sm font-bold text-[var(--pv-navy)]"
      >
        {showFile ? 'Ocultar dados da ficha' : 'Ver dados da ficha'}
      </button>
      {showFile ? <Dossier dossier={dossier} /> : null}

      <FinanceVouchersCard collaboratorId={person.id} collaboratorName={person.full_name} />

      <DocumentPortalPanel person={person} refreshKey={documentsVersion} />

      <div className="mt-6 flex items-center justify-between gap-3">
        <h3 className="font-display text-xl text-[var(--pv-ink)]">Histórico</h3>
        {history.some((event) => event.event_type !== 'admissao') ? (
          <Button type="button" size="sm" variant="ghost" onClick={onClearHistory}>
            Limpar histórico
          </Button>
        ) : null}
      </div>
      {loading ? (
        <p className="mt-3 text-sm text-[var(--pv-muted)]">Abrindo ficha…</p>
      ) : history.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--pv-muted)]">Nada registrado ainda. Use os botões acima.</p>
      ) : (
        <ol className="mt-3 space-y-3 border-l-2 border-[#F3D0C6] pl-4">
          {history.map((event) => (
            <li key={event.id} className="relative">
              <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-[var(--pv-terracotta)]" />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--pv-terracotta)]">
                    {HISTORY_LABEL[event.event_type] || event.event_type} · {formatDateBR(event.event_date)}
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-[var(--pv-ink)]">{event.title}</p>
                  {event.summary ? <p className="mt-1 text-sm text-[var(--pv-muted)]">{event.summary}</p> : null}
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button type="button" size="sm" variant="ghost" onClick={() => onEditEvent(event)} aria-label="Editar registro">
                    <Pencil size={14} /> Editar
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => onDeleteEvent(event)} aria-label="Apagar registro">
                    <Trash2 size={14} /> Apagar
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function DocumentPortalPanel({ person, refreshKey }: { person: RhCollaborator; refreshKey: number }) {
  const [snapshot, setSnapshot] = useState<CollaboratorDocumentAdminSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [shareUrl, setShareUrl] = useState('')
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setSnapshot(await loadDocumentAdminSnapshot(person.id))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível carregar os documentos.')
    } finally {
      setLoading(false)
    }
  }, [person.id])

  useEffect(() => {
    setShareUrl('')
    setCopied(false)
    void load()
  }, [load, refreshKey])

  async function generateLink() {
    setWorking(true)
    setError('')
    try {
      const url = await createCollaboratorPortalLink(person.id)
      setShareUrl(url)
      setCopied(false)
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível gerar o link.')
    } finally {
      setWorking(false)
    }
  }

  async function copyLink() {
    if (!shareUrl) return
    try {
      await window.navigator.clipboard.writeText(shareUrl)
      setCopied(true)
    } catch {
      setError('Não consegui copiar automaticamente. Selecione o link e copie manualmente.')
    }
  }

  async function revokeLink() {
    setWorking(true)
    setError('')
    try {
      await revokeCollaboratorPortalLink(person.id)
      setShareUrl('')
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível desativar o link.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-[var(--pv-line)] bg-[#F7F4EC] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-bold text-[var(--pv-navy)]"><Link2 size={16} /> Documentos e link do colaborador</p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--pv-muted)]">PDFs privados, contratos, holerites e confirmações de leitura.</p>
        </div>
        <Button type="button" size="sm" variant="navy" onClick={() => void generateLink()} disabled={working}>
          <RefreshCw size={14} /> {snapshot?.portal.active ? 'Gerar novo link' : 'Gerar link'}
        </Button>
      </div>

      {error ? <Alert tone="error" className="mt-3">{error}</Alert> : null}
      {shareUrl ? (
        <div className="mt-4 rounded-xl bg-white p-3">
          <p className="text-xs font-bold text-[var(--pv-success)]">Novo link criado. Envie somente para {person.full_name}.</p>
          <div className="mt-2 flex gap-2">
            <Input readOnly value={shareUrl} aria-label="Link do colaborador" />
            <Button type="button" size="sm" onClick={() => void copyLink()}><Copy size={14} /> {copied ? 'Copiado' : 'Copiar'}</Button>
          </div>
        </div>
      ) : snapshot?.portal.active ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3">
          <div>
            <p className="text-xs font-bold text-[var(--pv-success)]">Link ativo</p>
            <p className="mt-0.5 text-xs text-[var(--pv-muted)]">
              {snapshot.portal.last_accessed_at ? `Acessado em ${formatDateBR(snapshot.portal.last_accessed_at)}.` : 'Ainda não acessado.'} Gere um novo link somente se precisar substituir o anterior.
            </p>
          </div>
          <Button type="button" size="sm" variant="ghost" onClick={() => void revokeLink()} disabled={working}>Desativar</Button>
        </div>
      ) : null}

      {loading ? (
        <p className="mt-4 text-sm text-[var(--pv-muted)]">Carregando documentos…</p>
      ) : snapshot && snapshot.documents.length > 0 ? (
        <div className="mt-4 space-y-2">
          {snapshot.documents.map((document) => (
            <div key={document.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white px-3 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[var(--pv-ink)]">{DOCUMENT_LABEL[document.kind] || 'Documento'} · {document.file_name}</p>
                <p className="mt-0.5 text-xs text-[var(--pv-muted)]">
                  {document.status === 'disponivel' ? 'Disponível' : 'Envio pendente'}
                  {document.acknowledged_at ? ` · Lido por ${document.signer_name} em ${formatDateBR(document.acknowledged_at)}` : document.requires_acknowledgement ? ' · Leitura pendente' : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {document.acknowledged_at ? <CheckCircle2 size={17} className="text-[var(--pv-success)]" /> : null}
                {document.view_url ? (
                  <a href={document.view_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-[var(--pv-navy)] hover:underline">
                    <ExternalLink size={13} /> Abrir PDF
                  </a>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-4 text-sm text-[var(--pv-muted)]">Nenhum PDF anexado ainda. Use os botões acima para registrar e anexar.</p>
      )}
    </section>
  )
}

function ActionButton({
  active,
  strong,
  onClick,
  children,
}: {
  active: boolean
  strong?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button size="sm" variant={active || strong ? 'primary' : 'ghost'} onClick={onClick}>
      {children}
    </Button>
  )
}

function EmptyPanel() {
  return (
    <div className="hidden h-full items-center justify-center rounded-2xl bg-[var(--pv-surface)] px-6 py-16 text-center shadow-xl lg:flex lg:min-h-[420px]">
      <div>
        <UserRound className="mx-auto text-[var(--pv-terracotta)]" size={28} />
        <p className="mt-3 font-display text-2xl text-[var(--pv-ink)]">Escolha uma pessoa</p>
        <p className="mt-2 text-sm text-[var(--pv-muted)]">A ficha abre ao lado. Dali você registra falta, atestado ou documento.</p>
      </div>
    </div>
  )
}

function UnitChip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={active ? 'rounded-full bg-[var(--pv-navy)] px-3 py-1.5 text-xs font-bold text-white' : 'rounded-full bg-[#F1EDE0] px-3 py-1.5 text-xs font-bold text-[var(--pv-navy)]'}
    >
      {label}
    </button>
  )
}

function EditHistoryModal({
  event,
  saving,
  error,
  onClose,
  onSave,
}: {
  event: CollaboratorHistoryEvent | null
  saving: boolean
  error: string
  onClose: () => void
  onSave: (eventDate: string, summary: string) => void
}) {
  const [eventDate, setEventDate] = useState(today())
  const [summary, setSummary] = useState('')

  useEffect(() => {
    if (!event) return
    setEventDate(event.event_date.slice(0, 10))
    setSummary(event.summary || '')
  }, [event])

  return (
    <Modal open={Boolean(event)} title="Editar registro" onClose={onClose}>
      {event ? (
        <form
          className="space-y-4"
          onSubmit={(formEvent) => {
            formEvent.preventDefault()
            onSave(eventDate, summary)
          }}
        >
          <p className="text-sm text-[var(--pv-muted)]">
            {HISTORY_LABEL[event.event_type] || event.event_type} · {event.title}
          </p>
          <Field label="Data">
            <Input type="date" value={eventDate} onChange={(change) => setEventDate(change.target.value)} required />
          </Field>
          <Field label="Observação" hint="Sem CID, diagnóstico ou laudo.">
            <Textarea value={summary} onChange={(change) => setSummary(change.target.value)} maxLength={1000} />
          </Field>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar alteração'}
            </Button>
          </div>
        </form>
      ) : null}
    </Modal>
  )
}

function CreateCollaboratorModal({
  open,
  units,
  saving,
  onClose,
  onSave,
}: {
  open: boolean
  units: RhUnit[]
  saving: boolean
  onClose: () => void
  onSave: (input: { unitId: string; fullName: string; jobTitle: string; phone?: string; hiredOn?: string }) => Promise<void>
}) {
  const [unitId, setUnitId] = useState('')
  const [fullName, setFullName] = useState('')
  const [jobTitle, setJobTitle] = useState('')
  const [phone, setPhone] = useState('')
  const [hiredOn, setHiredOn] = useState(today())

  useEffect(() => {
    if (open && !unitId && units[0]) setUnitId(units[0].id)
  }, [open, unitId, units])

  return (
    <Modal open={open} title="Cadastrar pessoa" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          void onSave({ unitId, fullName, jobTitle, phone, hiredOn })
        }}
      >
        <Field label="Unidade">
          <Select value={unitId} onChange={(event) => setUnitId(event.target.value)} required>
            <option value="">Selecione</option>
            {units.map((unit) => (
              <option key={unit.id} value={unit.id}>{unit.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Nome completo">
          <Input value={fullName} onChange={(event) => setFullName(event.target.value)} required maxLength={120} />
        </Field>
        <Field label="Cargo">
          <Input value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} required maxLength={80} />
        </Field>
        <Field label="Data de admissão">
          <Input type="date" value={hiredOn} onChange={(event) => setHiredOn(event.target.value)} />
        </Field>
        <Field label="Telefone">
          <Input value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={20} />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={saving || !unitId}>{saving ? 'Salvando…' : 'Cadastrar'}</Button>
        </div>
      </form>
    </Modal>
  )
}

function Dossier({ dossier }: { dossier: CollaboratorDossier | null }) {
  if (!dossier) {
    return <p className="mt-3 text-sm text-[var(--pv-muted)]">Carregando dados da ficha…</p>
  }
  const fields = [
    ['CPF', dossier.cpf],
    ['Nascimento', dossier.birth_date ? formatDateBR(dossier.birth_date) : null],
    ['E-mail', dossier.email],
    ['Telefone', dossier.operational_phone],
    ['PIX', dossier.pix_key],
    ['Endereço', [dossier.address_line, dossier.neighborhood, dossier.city_state].filter(Boolean).join(' · ')],
    ['Contrato', dossier.contract_type],
    ['Salário', dossier.contractual_salary],
  ].filter((field): field is [string, string] => Boolean(field[1]))
  if (fields.length === 0) {
    return <p className="mt-3 text-sm text-[var(--pv-muted)]">Esta ficha ainda não tem dados cadastrais.</p>
  }
  return (
    <dl className="mt-3 grid gap-2 sm:grid-cols-2">
      {fields.map(([label, value]) => (
        <div key={label} className="rounded-xl bg-[#F7F4EC] px-3 py-2">
          <dt className="text-[10px] font-bold uppercase tracking-wide text-[var(--pv-muted)]">{label}</dt>
          <dd className="mt-0.5 text-sm font-semibold text-[var(--pv-ink)]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

interface RecordInput {
  mode: FormMode
  occurredOn: string
  note: string
  notes: string
  days: number
  kind: string
  competence: string
  file: File | null
  requiresAcknowledgement: boolean
}

function RecordForm({
  mode,
  saving,
  error,
  onCancel,
  onSave,
}: {
  mode: FormMode
  saving: boolean
  error: string
  onCancel: () => void
  onSave: (input: RecordInput) => void
}) {
  const [date, setDate] = useState(today())
  const [notes, setNotes] = useState('')
  const [days, setDays] = useState('1')
  const [docKind, setDocKind] = useState('holerite')
  const [file, setFile] = useState<File | null>(null)
  const [requiresAcknowledgement, setRequiresAcknowledgement] = useState(true)
  const occurrence = mode !== 'documento'
  const asksDays = mode === 'falta' || mode === 'atestado' || mode === 'suspensao'

  useEffect(() => {
    setDate(today())
    setNotes('')
    setDays('1')
    setDocKind('holerite')
    setFile(null)
    setRequiresAcknowledgement(true)
  }, [mode])

  return (
    <form
      className="mt-4 space-y-3 rounded-2xl bg-[#F7F4EC] p-4"
      onSubmit={(event) => {
        event.preventDefault()
        onSave({
          mode,
          occurredOn: date,
          note: notes,
          notes,
          days: Number(days) || 1,
          kind: docKind,
          competence: date,
          file,
          requiresAcknowledgement,
        })
      }}
    >
      <p className="text-sm font-bold text-[var(--pv-navy)]">{RECORD_TITLE[mode]}</p>
      {occurrence ? (
        <>
          <div className={asksDays ? 'grid grid-cols-2 gap-3' : undefined}>
            <Field label="Data">
              <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
            </Field>
            {asksDays ? (
              <Field label="Dias">
                <Input type="number" min="1" max="60" value={days} onChange={(event) => setDays(event.target.value)} required />
              </Field>
            ) : null}
          </div>
          <Field label="Observação" hint="Sem CID, diagnóstico ou laudo.">
            <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} />
          </Field>
        </>
      ) : (
        <>
          <Field label="Tipo">
            <Select value={docKind} onChange={(event) => setDocKind(event.target.value)}>
              <option value="holerite">Holerite</option>
              <option value="exame_admissional">Exame admissional</option>
              <option value="exame_periodico">Exame periódico</option>
              <option value="aso">ASO</option>
              <option value="contrato">Contrato</option>
              <option value="ferias">Férias</option>
              <option value="outro">Outro</option>
            </Select>
          </Field>
          <Field label="Data">
            <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
          <Field label="Observação">
            <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} />
          </Field>
        </>
      )}
      <Field label="Anexar PDF" hint="Opcional · PDF de até 10 MB. O arquivo ficará privado.">
        <Input
          type="file"
          accept="application/pdf,.pdf"
          onChange={(event) => setFile(event.target.files?.[0] || null)}
          className="file:mr-3 file:rounded-lg file:border-0 file:bg-[#F1EDE0] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-[var(--pv-navy)]"
        />
      </Field>
      {file ? (
        <label className="flex cursor-pointer items-start gap-2 rounded-xl bg-white p-3 text-xs font-semibold text-[var(--pv-ink)]">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={requiresAcknowledgement}
            onChange={(event) => setRequiresAcknowledgement(event.target.checked)}
          />
          Pedir que o colaborador confirme que abriu e leu este PDF.
        </label>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>Cancelar</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Salvar'}</Button>
      </div>
    </form>
  )
}
