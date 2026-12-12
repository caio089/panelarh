import { useState, type FormEvent } from 'react'
import { MessageCircle } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useData } from '@/contexts/DataContext'
import { DEFAULT_WHATSAPP_MSG, openWhatsAppChat, whatsAppMessageForStatus } from '@/lib/whatsapp'
import { phoneFromCandidatoInfo } from '@/lib/candidatoInfo'
import { formatDateBR } from '@/lib/utils'
import { STATUS_META, type Candidato, type Experience, type Profile, type Vaga } from '@/types'
import { Alert, Button, Field, Input, Modal, NoticeModal, Select, StatusPill, Textarea } from '@/components/ui'
import { ProfileAnswers } from '@/components/ProfileAnswers'
import { formatCpf, formatPhone, isCompleteCpf } from '@/lib/applicationForm'
import { deleteCurriculo, uploadCurriculo } from '@/lib/curriculoStorage'
import { resumeReadLabel } from '@/lib/grokSelection'

export type CandidateDetailData = {
  candidato: Candidato
  profile?: Profile | null
  experiences?: Experience[]
  vaga?: Vaga | null
  unitName?: string
  score?: number
  reasons?: string[]
  leuCurriculo?: boolean
  curriculoFonte?: string
}

export function CandidateDetailModal({
  open,
  onClose,
  data,
  waMsg,
}: {
  open: boolean
  onClose: () => void
  data: CandidateDetailData | null
  waMsg?: string
}) {
  const { user } = useAuth()
  const { sendMessage } = useData()
  const [notice, setNotice] = useState<string | null>(null)

  if (!data) return null

  const { candidato, profile, experiences = [], vaga, unitName, score, reasons, curriculoFonte } = data
  const message =
    waMsg ||
    whatsAppMessageForStatus({
      nome: candidato.nome,
      vaga: vaga?.titulo || '',
      status: candidato.status,
      trainingDate: candidato.data_inicio_treinamento,
    }) ||
    DEFAULT_WHATSAPP_MSG
  const phone = phoneFromCandidatoInfo(candidato.info_complementar, profile?.phone)
  const hasPhone = Boolean(phone)

  return (
    <>
    <Modal open={open} title={candidato.nome} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill
          label={STATUS_META[candidato.status].label}
          color={STATUS_META[candidato.status].color}
          bg={STATUS_META[candidato.status].bg}
        />
        {typeof score === 'number' ? (
          <span className="rounded-md bg-[#F8E8E3] px-2.5 py-1 text-[11px] font-bold text-[var(--pv-terracotta)]">
            Match {score}%
          </span>
        ) : null}
        {curriculoFonte ? (
          <span className="rounded-md bg-[#F1EDE0] px-2.5 py-1 text-[11px] font-bold text-[#4A4636]">
            {resumeReadLabel(curriculoFonte)}
          </span>
        ) : null}
      </div>

      <p className="mt-3 text-sm font-semibold text-[var(--pv-ink)]">
        {vaga?.titulo || profile?.desired_role || 'Vaga'}
        {unitName ? ` · ${unitName}` : ''}
        {profile?.preferred_unit ? ` · quer ${profile.preferred_unit}` : ''}
      </p>

      <div className="mt-4">
        <ProfileAnswers profile={profile} candidato={candidato} />
      </div>

      {open ? <CandidateInterviewForm key={candidato.id} candidateId={candidato.id} /> : null}

      {candidato.data_inicio_treinamento ? (
        <p className="mt-3 text-sm text-[#4A4636]">
          <strong>Início treinamento:</strong> {formatDateBR(candidato.data_inicio_treinamento)}
        </p>
      ) : null}
      <p className="mt-1 text-sm text-[#4A4636]">
        <strong>Candidatura:</strong> {formatDateBR(candidato.criado_em)}
      </p>

      {experiences.length > 0 ? (
        <section className="mt-4">
          <h4 className="mb-2 text-[11px] font-bold uppercase tracking-[1px] text-[var(--pv-terracotta)]">
            Experiências
          </h4>
          <div className="space-y-2">
            {experiences.map((exp) => (
              <div key={exp.id} className="rounded-xl border border-[var(--pv-line)] bg-white p-3 text-sm">
                <p className="font-semibold text-[var(--pv-ink)]">
                  {exp.role_title} · {exp.company}
                </p>
                <p className="text-xs text-[var(--pv-muted)]">
                  {exp.start_date || '—'} — {exp.end_date || 'atual'}
                </p>
                {exp.description ? <p className="mt-1 text-[#4A4636]">{exp.description}</p> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {reasons && reasons.length > 0 ? (
        <ul className="mt-4 space-y-1 text-sm text-[var(--pv-muted)]">
          {reasons.map((reason) => (
            <li key={reason}>• {reason}</li>
          ))}
        </ul>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-2">
        {hasPhone ? (
          <Button
            onClick={() => {
              const sent = openWhatsAppChat(phone, message)
              if (sent.error) {
                setNotice(sent.error)
                return
              }
              if (user) sendMessage(candidato.id, user.id, message)
            }}
          >
            <MessageCircle size={14} /> WhatsApp
          </Button>
        ) : (
          <Button variant="ghost" disabled title="Sem telefone cadastrado">
            <MessageCircle size={14} /> Sem WhatsApp
          </Button>
        )}
        <Button variant="ghost" onClick={onClose}>
          Fechar
        </Button>
      </div>
    </Modal>
    <NoticeModal message={notice} onClose={() => setNotice(null)} />
    </>
  )
}

export function InterviewStatusPill({ interviewed }: { interviewed: boolean }) {
  return (
    <StatusPill
      label={interviewed ? 'Já entrevistado' : 'Não entrevistado'}
      color={interviewed ? '#2F7D4F' : '#655D4B'}
      bg={interviewed ? '#E4F3E9' : '#F1EDE0'}
    />
  )
}

export function CandidateInterviewForm({ candidateId }: { candidateId: string }) {
  const { isAdmin, isRh } = useAuth()
  const { interviews, interviewsReady, interviewsError } = useData()

  if (!isAdmin && !isRh) return null
  if (interviewsError) return <Alert tone="error">{interviewsError}</Alert>
  if (!interviewsReady) return <p className="mt-4 text-sm text-[var(--pv-muted)]">Carregando entrevista…</p>

  const interview = interviews[candidateId]
  return (
    <InterviewFields
      key={candidateId}
      candidateId={candidateId}
      interviewed={interview?.interviewed ?? false}
      notes={interview?.notes ?? ''}
    />
  )
}

function InterviewFields({ candidateId, interviewed, notes }: { candidateId: string; interviewed: boolean; notes: string }) {
  const { updateInterview } = useData()
  const [draft, setDraft] = useState<{ interviewed: boolean; notes: string } | null>(null)
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const value = draft ?? { interviewed, notes }
  const changed = value.interviewed !== interviewed || value.notes.trim() !== notes

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!changed || saving) return
    setSaving(true)
    setFeedback(null)
    try {
      await updateInterview(candidateId, value)
      setDraft(null)
      setFeedback({ error: false, message: 'Entrevista salva.' })
    } catch (err) {
      setFeedback({ error: true, message: err instanceof Error ? err.message : 'Não foi possível salvar a entrevista.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3 rounded-xl border border-[var(--pv-line)] bg-white p-4">
      <h3 className="text-sm font-bold text-[var(--pv-navy)]">Registro da entrevista</h3>
      <Field label="Status da entrevista">
        <Select
          aria-label="Status da entrevista"
          value={value.interviewed ? 'sim' : 'nao'}
          onChange={(e) => setDraft({ ...value, interviewed: e.target.value === 'sim' })}
          disabled={saving}
        >
          <option value="nao">Não entrevistado</option>
          <option value="sim">Já entrevistado</option>
        </Select>
      </Field>
      <Field label="Como foi a entrevista?">
        <Textarea
          aria-label="Como foi a entrevista?"
          value={value.notes}
          onChange={(e) => setDraft({ ...value, notes: e.target.value })}
          rows={4}
          maxLength={4000}
          disabled={saving}
        />
      </Field>
      <Button size="sm" type="submit" disabled={saving || !changed}>
        {saving ? 'Salvando…' : 'Salvar entrevista'}
      </Button>
      {feedback && (feedback.error
        ? <Alert tone="error">{feedback.message}</Alert>
        : <p role="status" className="text-sm text-[#2F7D4F]">{feedback.message}</p>)}
    </form>
  )
}

export function AddInterviewCandidateModal({
  vagas,
  initialVagaId,
  onClose,
  onAdded,
}: {
  vagas: Vaga[]
  initialVagaId?: string
  onClose: () => void
  onAdded?: (vagaId: string) => void
}) {
  const { store, addInterviewCandidate, addExistingInterviewCandidate } = useData()
  const [vagaId, setVagaId] = useState(initialVagaId || vagas[0]?.id || '')
  const [mode, setMode] = useState<'new' | 'existing'>('existing')
  const [candidateId, setCandidateId] = useState('')
  const [nome, setNome] = useState('')
  const [cpf, setCpf] = useState('')
  const [phone, setPhone] = useState('')
  const [resume, setResume] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const existing = store.candidatos.filter((item) => item.vaga_id === vagaId && item.status !== 'entrevista')
  const selectedVaga = vagas.some((vaga) => vaga.id === vagaId)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedVaga || saving) return
    setError('')
    setSaving(true)
    let uploadedUrl: string | undefined
    try {
      if (mode === 'existing') {
        if (!existing.some((item) => item.id === candidateId)) throw new Error('Selecione uma pessoa da vaga.')
        await addExistingInterviewCandidate(candidateId, vagaId)
      } else {
        if (nome.trim().length < 2) throw new Error('Informe o nome completo.')
        if (!isCompleteCpf(cpf)) throw new Error('Informe um CPF válido.')
        if (phone.replace(/\D/g, '').length < 10) throw new Error('Informe um WhatsApp com DDD.')
        if (!resume) throw new Error('Anexe uma foto do currículo.')
        const uploaded = await uploadCurriculo(resume, vagaId)
        uploadedUrl = uploaded.url
        await addInterviewCandidate({ vagaId, nome, cpf, phone, curriculoUrl: uploaded.url, curriculoNome: uploaded.nome })
      }
    } catch (err) {
      if (uploadedUrl) void deleteCurriculo(uploadedUrl)
      setError(err instanceof Error ? err.message : 'Não foi possível adicionar a pessoa à entrevista.')
      setSaving(false)
      return
    }
    onAdded?.(vagaId)
    onClose()
  }

  return (
    <Modal open title="Adicionar pessoa à entrevista" onClose={() => { if (!saving) onClose() }}>
      <form className="space-y-4" onSubmit={submit}>
        <fieldset className="space-y-3" disabled={saving}>
          <Field label="Vaga">
            <Select
              aria-label="Vaga"
              value={selectedVaga ? vagaId : ''}
              onChange={(e) => { setVagaId(e.target.value); setCandidateId(''); setError('') }}
              required
            >
              <option value="">Selecione a vaga</option>
              {vagas.map((vaga) => <option key={vaga.id} value={vaga.id}>{vaga.titulo}</option>)}
            </Select>
          </Field>
          <Field label="Pessoa">
            <Select aria-label="Pessoa" value={mode} onChange={(e) => { setMode(e.target.value === 'new' ? 'new' : 'existing'); setError('') }}>
              <option value="existing">Já tem candidatura nesta vaga</option>
              <option value="new">Cadastrar nova pessoa</option>
            </Select>
          </Field>
          {mode === 'existing' ? (
            <Field label="Candidatura">
              <Select aria-label="Candidatura" value={candidateId} onChange={(e) => setCandidateId(e.target.value)} required>
                <option value="">{existing.length ? 'Selecione a pessoa' : 'Nenhuma candidatura disponível'}</option>
                {existing.map((item) => (
                  <option key={item.id} value={item.id}>{item.nome} · {STATUS_META[item.status].label}</option>
                ))}
              </Select>
            </Field>
          ) : (
            <div className="space-y-3">
              <Field label="Nome completo">
                <Input aria-label="Nome completo" value={nome} onChange={(e) => setNome(e.target.value)} minLength={2} maxLength={160} required />
              </Field>
              <Field label="CPF">
                <Input aria-label="CPF" value={cpf} inputMode="numeric" onChange={(e) => setCpf(formatCpf(e.target.value))} required />
              </Field>
              <Field label="WhatsApp com DDD">
                <Input aria-label="WhatsApp com DDD" value={phone} type="tel" onChange={(e) => setPhone(formatPhone(e.target.value))} required />
              </Field>
              <Field label="Foto do currículo">
                <Input
                  aria-label="Foto do currículo"
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.heic,.heif"
                  onChange={(e) => setResume(e.target.files?.[0] ?? null)}
                  required
                />
              </Field>
            </div>
          )}
        </fieldset>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="submit" disabled={saving || !selectedVaga || (mode === 'existing' && !candidateId)}>
            {saving ? 'Adicionando…' : 'Adicionar à entrevista'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
