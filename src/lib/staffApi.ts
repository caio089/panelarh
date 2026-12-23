import { adminSessionToken } from '@/lib/adminOverviewDb'
import { rhSessionToken } from '@/lib/rhAccess'
import { getSupabase } from '@/lib/supabaseClient'

/** Token opaco da sessão de RH ou admin, para APIs da Vercel. */
export function staffSessionToken() {
  return adminSessionToken() || rhSessionToken()
}

export async function staffSessionIsLive(): Promise<boolean> {
  const token = staffSessionToken()
  const client = getSupabase()
  if (!client || token.length !== 64) return false
  const { data, error } = await client.rpc('recruitment_session_ok', { p_token: token })
  return !error && data === true
}

export function staffSessionHeaders(): Record<string, string> {
  const token = staffSessionToken()
  return token ? { 'x-panela-session': token } : {}
}
