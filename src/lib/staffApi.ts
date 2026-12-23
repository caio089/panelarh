import { adminSessionToken } from '@/lib/adminOverviewDb'
import { rhSessionToken } from '@/lib/rhAccess'

/** Token opaco da sessão de RH ou admin, para APIs da Vercel. */
export function staffSessionToken() {
  return adminSessionToken() || rhSessionToken()
}

export function staffSessionHeaders(): Record<string, string> {
  const token = staffSessionToken()
  return token ? { 'x-panela-session': token } : {}
}
