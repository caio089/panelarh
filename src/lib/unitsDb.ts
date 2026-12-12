import type { Unit } from '@/types'
import { adminSessionToken } from '@/lib/adminOverviewDb'
import { currentDemoSessionId } from '@/lib/demo/auth'
import { rhSessionToken } from '@/lib/rhAccess'
import { getSupabase } from '@/lib/supabaseClient'

export async function callUnitStaff<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const client = getSupabase()
  const token = currentDemoSessionId() === 'demo-admin' ? adminSessionToken() : rhSessionToken()
  if (!client) throw new Error('O banco de gestão não está configurado.')
  if (!token) throw new Error('Sua sessão expirou. Entre novamente.')
  const { data, error } = await client.rpc(name, { ...args, p_token: token })
  if (error) throw new Error(error.message)
  return data as T
}

export async function listSharedUnits(): Promise<Unit[]> {
  const client = getSupabase()
  if (!client) throw new Error('O banco de gestão não está configurado.')
  const { data, error } = await client.from('units').select('id, name, legacy_key').order('name').order('id')
  if (error) throw new Error(error.message)
  return (data ?? []).map((unit) => ({ id: unit.legacy_key ?? unit.id, name: unit.name }))
}
export const createSharedUnit = (name: string) =>
  callUnitStaff<Unit>('staff_create_shared_unit', { p_name: name })
export const updateSharedUnit = (id: string, name: string) =>
  callUnitStaff<Unit>('admin_update_shared_unit', { p_unit_id: id, p_name: name })
export const deleteSharedUnit = (id: string) =>
  callUnitStaff<void>('admin_delete_shared_unit', { p_unit_id: id })
