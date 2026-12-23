import type { CandidateInterview, CandidateStatus, Candidato } from '@/types'
import { cpfFromInfo, digitsCpf, isCompleteCpf } from '@/lib/applicationForm'
import { getSupabase } from '@/lib/supabaseClient'
import { currentDemoSessionId } from '@/lib/demo/auth'
import { adminSessionToken } from '@/lib/adminOverviewDb'
import { rhSessionToken } from '@/lib/rhAccess'

const STATUSES = new Set<CandidateStatus>(['pendente', 'entrevista', 'aprovada', 'reprovada', 'banco'])

type CandidatoRow = {
  id: string
  vaga_id: string
  nome: string
  cpf: string | null
  info_complementar: string | null
  experiencia: string | null
  referencia: string | null
  status: string
  data_inicio_treinamento: string | null
  curriculo_url: string | null
  curriculo_nome: string | null
  criado_em: string
}

const COLUMNS =
  'id, vaga_id, nome, cpf, info_complementar, experiencia, referencia, status, data_inicio_treinamento, curriculo_url, curriculo_nome, criado_em'

function requireDatabase() {
  const supabase = getSupabase()
  if (!supabase) throw new Error('Banco de candidatos não configurado neste ambiente.')
  return supabase
}

function toCandidato(row: CandidatoRow): Candidato {
  const status = STATUSES.has(row.status as CandidateStatus) ? (row.status as CandidateStatus) : 'pendente'
  return {
    id: row.id,
    vaga_id: row.vaga_id,
    profile_id: null,
    nome: row.nome,
    cpf: row.cpf || cpfFromInfo(row.info_complementar) || null,
    info_complementar: row.info_complementar,
    experiencia: row.experiencia,
    referencia: row.referencia,
    status,
    data_inicio_treinamento: row.data_inicio_treinamento,
    curriculo_url: row.curriculo_url,
    curriculo_nome: row.curriculo_nome,
    criado_em: row.criado_em,
  }
}

export function candidatoKey(candidato: Pick<Candidato, 'vaga_id' | 'nome' | 'criado_em'>) {
  return `${candidato.vaga_id}|${candidato.nome.trim().toLowerCase()}|${candidato.criado_em}`
}

/** Mesma pessoa: CPF. Sem CPF, cai no par vaga + nome. */
export function candidatoIdentity(candidato: Pick<Candidato, 'vaga_id' | 'nome' | 'cpf' | 'info_complementar'>) {
  const cpf = candidato.cpf || cpfFromInfo(candidato.info_complementar)
  if (isCompleteCpf(cpf)) return `cpf:${digitsCpf(cpf)}`
  return `${candidato.vaga_id}|nome:${candidato.nome.trim().toLowerCase()}`
}

/** Lista só para RH/admin. O site público não lê candidaturas. */
export async function listCandidatos(): Promise<Candidato[]> {
  const rows = (await recruitmentRpc('recruitment_list_candidatos', {})) as CandidatoRow[] | CandidatoRow | null
  return (Array.isArray(rows) ? rows : rows ? [rows] : []).map(toCandidato)
}

export async function insertCandidato(input: {
  vagaId: string
  nome: string
  cpf?: string | null
  experiencia: string | null
  info: string | null
  referencia?: string | null
  curriculoUrl?: string | null
  curriculoNome?: string | null
  criadoEm?: string
}): Promise<Candidato> {
  const nome = input.nome.trim()
  const cpf = digitsCpf(input.cpf || cpfFromInfo(input.info) || '')
  if (nome.length < 2) throw new Error('Informe o nome completo.')
  if (!isCompleteCpf(cpf)) throw new Error('Informe um CPF válido.')
  if (!input.curriculoUrl?.trim() || !input.curriculoNome?.trim()) {
    throw new Error('Anexe o currículo para enviar a candidatura.')
  }

  const { data, error } = await requireDatabase().rpc('public_apply_candidate', {
    p_vaga_id: input.vagaId,
    p_nome: nome,
    p_cpf: cpf,
    p_experiencia: input.experiencia,
    p_info: input.info,
    p_referencia: input.referencia || null,
    p_curriculo_url: input.curriculoUrl.trim(),
    p_curriculo_nome: input.curriculoNome.trim(),
  })
  if (error?.code === '23505' || /já possui uma candidatura/i.test(error?.message || '')) {
    throw new Error('Este CPF já possui uma candidatura. O RH já recebeu seus dados.')
  }
  if (error || !data) throw new Error(error?.message || 'Não foi possível registrar a candidatura.')
  return toCandidato(data as CandidatoRow)
}

export async function updateRemoteCandidato(
  candidatoId: string,
  patch: { status: CandidateStatus; data_inicio_treinamento: string | null },
) {
  await recruitmentRpc('recruitment_update_candidato', {
    p_candidato_id: candidatoId,
    p_status: patch.status,
    p_data_inicio: patch.status === 'aprovada' ? patch.data_inicio_treinamento : null,
  })
}

export async function deleteRemoteCandidato(candidatoId: string) {
  await recruitmentRpc('recruitment_delete_candidato', { p_candidato_id: candidatoId })
}

function recruitmentToken() {
  const token = currentDemoSessionId() === 'demo-admin' ? adminSessionToken() : rhSessionToken()
  if (!token) throw new Error('Sua sessão de recrutamento expirou. Entre novamente.')
  return token
}

async function recruitmentRpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await requireDatabase().rpc(name, { p_token: recruitmentToken(), ...args })
  if (error?.code === '23505') throw new Error('Este CPF já possui uma candidatura. Localize a pessoa na lista.')
  if (error) throw new Error(error.message || 'Não foi possível concluir a operação de recrutamento.')
  return data
}

export type InterviewCandidateInput = {
  vagaId: string
  nome: string
  cpf: string
  phone: string
  curriculoUrl: string
  curriculoNome: string
}

export async function listCandidateInterviews() {
  const rows = (await recruitmentRpc('recruitment_list_interviews', {})) as
    Array<CandidateInterview & { candidato_id: string }>
  return Object.fromEntries(rows.map(({ candidato_id, interviewed, notes }) => [candidato_id, { interviewed, notes }]))
}

export async function saveCandidateInterview(id: string, interview: CandidateInterview) {
  await recruitmentRpc('recruitment_save_interview', {
    p_candidate_id: id,
    p_interviewed: interview.interviewed,
    p_notes: interview.notes,
  })
}

export async function insertInterviewCandidate(input: InterviewCandidateInput) {
  const row = await recruitmentRpc('recruitment_add_interview_candidate', {
    p_vaga_id: input.vagaId,
    p_nome: input.nome,
    p_cpf: digitsCpf(input.cpf),
    p_phone: input.phone.replace(/\D/g, ''),
    p_curriculo_url: input.curriculoUrl,
    p_curriculo_nome: input.curriculoNome,
  })
  return toCandidato(row as CandidatoRow)
}

export async function moveCandidateToInterview(id: string, vagaId: string) {
  await recruitmentRpc('recruitment_move_to_interview', { p_candidate_id: id, p_vaga_id: vagaId })
}
