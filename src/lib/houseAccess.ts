import { adminSessionToken } from '@/lib/adminOverviewDb'
import { rhSessionToken } from '@/lib/rhAccess'
import { getSupabase } from '@/lib/supabaseClient'

const HOUSE_SESSION_KEY = 'panela-house-session'

export type HouseRole = 'gerente' | 'colaborador'

export interface HouseProfile {
  id: string
  role: HouseRole
  email: string
  full_name: string
  job_title: string
  unit_id: string
  unit_name: string
  collaborator_id: string
  manager_name?: string | null
  must_change_password?: boolean
}

export interface HouseAccountRow {
  id: string
  collaborator_id: string
  full_name: string
  unit_id: string
  unit_name: string
  role: HouseRole
  email: string
  active: boolean
  created_at: string
  manager_name?: string | null
  must_change_password?: boolean
}

export interface HouseTeammate {
  id: string
  unit_id: string
  unit_name: string
  full_name: string
  job_title: string
  status: string
  hired_on: string | null
}

export interface HouseDesk {
  full_name: string
  job_title: string
  unit_name: string
  role: HouseRole
  documentos_pendentes: number
  documentos_disponiveis: number
  documentos: Array<{
    id: string
    kind: string
    status: string
    file_name: string | null
    issued_on: string | null
  }>
  horas_lancadas_mes: number
}

function client() {
  return getSupabase()
}

function peopleToken() {
  return adminSessionToken() || rhSessionToken()
}

function readable(message: string, fallback: string) {
  if (/sessão expirada/i.test(message)) return 'Sua sessão expirou. Entre novamente.'
  return message || fallback
}

export function houseSessionToken() {
  return window.localStorage.getItem(HOUSE_SESSION_KEY) || ''
}

export function clearHouseSession() {
  window.localStorage.removeItem(HOUSE_SESSION_KEY)
}

export async function startHouseSession(email: string, password: string) {
  const supabase = client()
  if (!supabase) throw new Error('O banco da casa não está configurado.')
  const { data, error } = await supabase.rpc('house_start_session', {
    p_email: email.trim(),
    p_password: password,
  })
  if (error) throw new Error(readable(error.message, 'E-mail ou senha inválidos.'))
  if (typeof data !== 'string' || data.length !== 64) throw new Error('Não foi possível entrar.')
  window.localStorage.setItem(HOUSE_SESSION_KEY, data)
  return data
}

export async function loadHouseMe(token = houseSessionToken()): Promise<HouseProfile> {
  const supabase = client()
  if (!supabase) throw new Error('O banco da casa não está configurado.')
  if (!token) throw new Error('Sessão expirada. Entre novamente.')
  const { data, error } = await supabase.rpc('house_me', { p_token: token })
  if (error) throw new Error(readable(error.message, 'Não foi possível confirmar o acesso.'))
  return data as HouseProfile
}

async function peopleCall<T>(name: string, args: Record<string, unknown> = {}) {
  const supabase = client()
  const token = peopleToken()
  if (!supabase) throw new Error('O banco da casa não está configurado.')
  if (!token) throw new Error('Entre como RH ou administração para gerenciar acessos.')
  const { data, error } = await supabase.rpc(name, { p_token: token, ...args })
  if (error) throw new Error(readable(error.message, 'Não foi possível concluir esta operação.'))
  return data as T
}

async function houseCall<T>(name: string, args: Record<string, unknown> = {}) {
  const supabase = client()
  const token = houseSessionToken()
  if (!supabase) throw new Error('O banco da casa não está configurado.')
  if (!token) throw new Error('Sessão expirada. Entre novamente.')
  const { data, error } = await supabase.rpc(name, { p_token: token, ...args })
  if (error) throw new Error(readable(error.message, 'Não foi possível carregar seus dados.'))
  return data as T
}

export interface HousePersonOption {
  id: string
  full_name: string
  unit_name: string
  job_title: string
  status: string
}

export const listHouseAccounts = () => peopleCall<HouseAccountRow[]>('people_list_house_accounts')
export const listPeopleForAccess = () => peopleCall<HousePersonOption[]>('people_list_collaborators')

export const createHouseAccount = (input: {
  collaboratorId: string
  role: HouseRole
  email: string
  password: string
}) =>
  peopleCall<string>('people_create_house_account', {
    p_collaborator_id: input.collaboratorId,
    p_role: input.role,
    p_email: input.email.trim(),
    p_password: input.password,
  })

export const resetHousePassword = (accountId: string, password: string) =>
  peopleCall<void>('people_reset_house_password', { p_account_id: accountId, p_password: password })

export const revokeHouseAccount = (accountId: string) =>
  peopleCall<void>('people_revoke_house_account', { p_account_id: accountId })

export const loadHouseUnitPeople = () => houseCall<HouseTeammate[]>('house_unit_people')
export const loadHouseDesk = () => houseCall<HouseDesk>('house_my_desk')

export const changeHousePassword = (currentPassword: string, nextPassword: string) =>
  houseCall<void>('house_change_password', { p_current: currentPassword, p_new: nextPassword })
