import type { Vaga } from '@/types'
import { adminSessionToken } from '@/lib/adminOverviewDb'
import { currentDemoSessionId } from '@/lib/demo/auth'
import { rhSessionToken } from '@/lib/rhAccess'
import { getSupabase } from '@/lib/supabaseClient'

type VagaRow = {
  id: string
  unit_id: string
  titulo: string
  descricao: string | null
  localidade: string | null
  tipo: string | null
  ativa: boolean | null
  criada_em: string
  salario: string | null
  horario: string | null
  regime: string | null
  responsabilidades: string | null
  requisitos: string | null
  diferenciais: string | null
  beneficios: string | null
  units: { legacy_key: string | null } | { legacy_key: string | null }[] | null
}

const VAGA_COLUMNS =
  'id, unit_id, titulo, descricao, localidade, tipo, ativa, criada_em, salario, horario, regime, responsabilidades, requisitos, diferenciais, beneficios, units(legacy_key)'

function getDatabase() {
  return getSupabase()
}

function unitAliasOf(units: VagaRow['units']) {
  if (!units) return null
  return Array.isArray(units) ? (units[0]?.legacy_key ?? null) : units.legacy_key
}

function toVaga(row: VagaRow): Vaga {
  return {
    id: row.id,
    unit_id: unitAliasOf(row.units) ?? row.unit_id,
    titulo: row.titulo,
    descricao: row.descricao,
    localidade: row.localidade,
    tipo: row.tipo,
    ativa: row.ativa,
    criada_em: row.criada_em,
    salario: row.salario,
    horario: row.horario,
    regime: row.regime,
    responsabilidades: row.responsabilidades,
    requisitos: row.requisitos,
    diferenciais: row.diferenciais,
    beneficios: row.beneficios,
  }
}

function blank(value: string | null | undefined) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

type StaffVagaRow = VagaRow & { unit_legacy_key?: string | null }

function requireDatabase() {
  const supabase = getDatabase()
  if (!supabase) throw new Error('Banco de vagas não configurado neste ambiente.')
  return supabase
}

function recruitmentToken() {
  const token = currentDemoSessionId() === 'demo-admin' ? adminSessionToken() : rhSessionToken()
  if (!token) throw new Error('Sua sessão de recrutamento expirou. Entre novamente.')
  return token
}

async function recruitmentRpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await requireDatabase().rpc(name, { p_token: recruitmentToken(), ...args })
  if (error) throw new Error(error.message || 'Não foi possível concluir a operação de vagas.')
  return data
}

function toStaffVaga(row: StaffVagaRow): Vaga {
  return toVaga({
    ...row,
    units: { legacy_key: row.unit_legacy_key ?? unitAliasOf(row.units) },
  })
}

/** Lista pública: só vagas abertas. */
export async function listVagas(): Promise<Vaga[]> {
  const supabase = requireDatabase()
  const { data, error } = await supabase
    .from('vagas')
    .select(VAGA_COLUMNS)
    .eq('ativa', true)
    .order('criada_em', { ascending: false })
  if (error) throw new Error('Não foi possível carregar as vagas.')
  return ((data ?? []) as VagaRow[]).map(toVaga)
}

/** Lista do painel: inclui vagas encerradas. */
export async function listStaffVagas(): Promise<Vaga[]> {
  const rows = (await recruitmentRpc('recruitment_list_vagas', {})) as StaffVagaRow[] | StaffVagaRow | null
  return (Array.isArray(rows) ? rows : rows ? [rows] : []).map(toStaffVaga)
}

export async function insertVaga(vaga: Omit<Vaga, 'id' | 'criada_em'>): Promise<Vaga> {
  const row = (await recruitmentRpc('recruitment_insert_vaga', {
    p_unit_id: vaga.unit_id,
    p_titulo: vaga.titulo.trim(),
    p_descricao: blank(vaga.descricao),
    p_localidade: blank(vaga.localidade),
    p_tipo: blank(vaga.tipo) ?? 'Presencial',
    p_ativa: vaga.ativa !== false,
    p_salario: blank(vaga.salario),
    p_horario: blank(vaga.horario),
    p_regime: blank(vaga.regime) ?? 'CLT',
    p_responsabilidades: blank(vaga.responsabilidades),
    p_requisitos: blank(vaga.requisitos),
    p_diferenciais: blank(vaga.diferenciais),
    p_beneficios: blank(vaga.beneficios),
  })) as StaffVagaRow[] | StaffVagaRow | null
  const created = Array.isArray(row) ? row[0] : row
  if (!created) throw new Error('Não foi possível publicar a vaga.')
  return toStaffVaga(created)
}

export async function updateRemoteVaga(vagaId: string, patch: Partial<Vaga>) {
  const payload: Record<string, string | boolean | null> = {}
  if (patch.unit_id) payload.unit_id = patch.unit_id
  if (patch.titulo !== undefined) payload.titulo = patch.titulo.trim()
  if (patch.descricao !== undefined) payload.descricao = blank(patch.descricao)
  if (patch.localidade !== undefined) payload.localidade = blank(patch.localidade)
  if (patch.tipo !== undefined) payload.tipo = blank(patch.tipo) ?? 'Presencial'
  if (patch.ativa !== undefined) payload.ativa = patch.ativa !== false
  if (patch.salario !== undefined) payload.salario = blank(patch.salario)
  if (patch.horario !== undefined) payload.horario = blank(patch.horario)
  if (patch.regime !== undefined) payload.regime = blank(patch.regime) ?? 'CLT'
  if (patch.responsabilidades !== undefined) payload.responsabilidades = blank(patch.responsabilidades)
  if (patch.requisitos !== undefined) payload.requisitos = blank(patch.requisitos)
  if (patch.diferenciais !== undefined) payload.diferenciais = blank(patch.diferenciais)
  if (patch.beneficios !== undefined) payload.beneficios = blank(patch.beneficios)
  await recruitmentRpc('recruitment_update_vaga', { p_vaga_id: vagaId, p_patch: payload })
}

export async function deleteRemoteVaga(vagaId: string) {
  await recruitmentRpc('recruitment_delete_vaga', { p_vaga_id: vagaId })
}
