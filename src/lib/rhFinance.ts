import { adminSessionToken } from '@/lib/adminOverviewDb'
import { rhSessionToken } from '@/lib/rhAccess'
import { supabaseKey, supabaseUrl } from '@/lib/supabaseClient'

const FUNCTION_PATH = '/functions/v1/rh-finance-sync'

export function financeMonth() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Fortaleza' }).format(new Date()).slice(0, 7)
}

export function formatBRL(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0)
}

export interface FinanceVoucherPerson {
  collaborator_id: string | null
  collaborator_name: string
  unit_name: string
  job_title: string
  total: number
  salary_cents: number
  over_30_percent: boolean
  unmatched: boolean
  items: Array<{ id: string; date: string; description: string; amount: number }>
}

export interface FinanceDiaristaRow {
  unit_name: string
  diaristas_count: number
  diaristas_total: number
  faltas: number
  atestados: number
  afastamentos: number
  pontos_lancados: number
  motive: 'sem_custo' | 'afastamento_ou_falta' | 'excesso_de_escala'
}

export interface FinanceSummary {
  vouchers_total: number
  diaristas_total: number
  delivery_topup_total: number
}

function staffToken() {
  return rhSessionToken() || adminSessionToken()
}

function functionUrl() {
  const url = supabaseUrl()
  const key = supabaseKey()
  if (!url || !key) throw new Error('O banco do RH não está configurado neste ambiente.')
  return `${url}${FUNCTION_PATH}`
}

function anonKey() {
  const key = supabaseKey()
  if (!key) throw new Error('O banco do RH não está configurado neste ambiente.')
  return key
}

async function financeCall<T>(body: Record<string, unknown>): Promise<T> {
  const token = staffToken()
  if (!token) throw new Error('Entre como RH ou administração para ver o Financeiro.')
  const key = anonKey()
  const response = await fetch(functionUrl(), {
    method: 'POST',
    cache: 'no-store',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'x-staff-token': token,
    },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => ({})) as { ok?: boolean; message?: string } & T
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.message || 'Não foi possível falar com o Financeiro agora.')
  }
  return payload
}

export const readFinanceVouchers = (month: string) =>
  financeCall<{ people: FinanceVoucherPerson[] }>({ action: 'read', resource: 'vouchers', month })

export const readFinanceDiaristas = (month: string) =>
  financeCall<{ count: number; total: number; comparison: FinanceDiaristaRow[] }>({ action: 'read', resource: 'diaristas', month })

export const readFinanceSummary = (month: string) =>
  financeCall<FinanceSummary>({ action: 'read', resource: 'summary', month })

export const syncCollaboratorsToFinance = () =>
  financeCall<{ synced_count: number }>({ action: 'sync_collaborators' })

export const syncPayrollToFinance = (month: string) =>
  financeCall<{ synced_count: number; month: string }>({ action: 'sync_payroll', month })
