// Ponte server-side PanelaRH -> FinanceiroPV. O segredo nunca sai deste runtime.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-staff-token, x-cron-secret',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

const FINANCE_BRIDGE = 'https://uwyhkcwzbeazakvvfnln.supabase.co/functions/v1/finance-rh-bridge'
const MONTH_RE = /^\d{4}-\d{2}$/

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { ...cors, 'Cache-Control': 'no-store' } })

function serviceKey() {
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
}

function supabaseUrl() {
  return Deno.env.get('SUPABASE_URL') || ''
}

async function rpc(name: string, body: Record<string, unknown> = {}) {
  const service = serviceKey()
  const response = await fetch(`${supabaseUrl()}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: service,
      Authorization: `Bearer ${service}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'message' in payload
      ? String((payload as { message: string }).message)
      : 'Falha ao consultar o RH.'
    throw Object.assign(new Error(message), { statusCode: response.status === 401 ? 401 : 400 })
  }
  return payload
}

async function bridgeSecret() {
  const fromEnv = (Deno.env.get('FINANCE_BRIDGE_SECRET') || '').trim()
  if (fromEnv.length >= 16) return fromEnv
  const fromVault = await rpc('rh_bridge_secret')
  if (typeof fromVault === 'string' && fromVault.trim().length >= 16) return fromVault.trim()
  throw Object.assign(new Error('A ponte com o Financeiro ainda não está configurada.'), { statusCode: 503 })
}

async function isCron(req: Request) {
  const provided = (req.headers.get('x-cron-secret') || '').trim()
  if (provided.length < 16) return false
  const expected = await rpc('rh_finance_cron_secret')
  return typeof expected === 'string' && expected.length >= 16 && provided === expected
}

function staffToken(req: Request, body: Record<string, unknown>) {
  const header = (req.headers.get('x-staff-token') || '').trim()
  if (header) return header
  const fromBody = body.staffToken
  return typeof fromBody === 'string' ? fromBody.trim() : ''
}

function currentMonth() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Fortaleza' }).format(new Date()).slice(0, 7)
}

function normalizeName(value: string) {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

type Person = { id: string; full_name: string; unit_name: string; job_title: string; salary_cents: number }

function matchPerson(people: Person[], name: string, unit: string) {
  const nName = normalizeName(name)
  const nUnit = normalizeName(unit)
  if (!nName) return null
  const exact = people.find((person) =>
    normalizeName(person.full_name) === nName && (!nUnit || normalizeName(person.unit_name) === nUnit)
  )
  if (exact) return exact
  const byName = people.filter((person) => normalizeName(person.full_name) === nName)
  return byName.length === 1 ? byName[0] : null
}

async function callFinance(pathQuery: string, init: RequestInit = {}) {
  const secret = await bridgeSecret()
  const response = await fetch(`${FINANCE_BRIDGE}${pathQuery}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'x-bridge-secret': secret,
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(20000),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'message' in payload
      ? String((payload as { message: string }).message)
      : 'O Financeiro não respondeu a esta consulta.'
    throw Object.assign(new Error(message), { statusCode: response.status === 401 ? 502 : 400 })
  }
  return payload
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

  try {
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) as Record<string, unknown> : {}
    const cron = await isCron(req)
    const token = staffToken(req, body)
    if (!cron) {
      if (!token) return json({ ok: false, message: 'Sessão do RH ou da administração é obrigatória.' }, 401)
      await rpc('rh_finance_people', { p_token: token })
    }

    const url = new URL(req.url)
    const action = String(body.action || url.searchParams.get('action') || (req.method === 'GET' ? 'read' : ''))
    const resource = String(body.resource || url.searchParams.get('resource') || 'summary').toLowerCase()
    const month = String(body.month || body.month_key || url.searchParams.get('month') || currentMonth())
    if (!MONTH_RE.test(month)) return json({ ok: false, message: 'Informe o mês no formato AAAA-MM.' }, 400)

    if (action === 'sync_collaborators') {
      const collaborators = cron
        ? await rpc('rh_finance_collaborators_payload_cron')
        : await rpc('rh_finance_collaborators_payload', { p_token: token })
      const list = Array.isArray(collaborators) ? collaborators : []
      if (!list.length) return json({ ok: false, message: 'Não há colaboradores para enviar.' }, 400)
      const result = await callFinance('', {
        method: 'POST',
        body: JSON.stringify({ action: 'sync_collaborators', collaborators: list }),
      }) as { synced_count?: number }
      return json({ ok: true, action, synced_count: result.synced_count ?? list.length })
    }

    if (action === 'sync_payroll') {
      if (cron) return json({ ok: false, message: 'A prévia da folha só pode ser enviada pelo RH.' }, 403)
      const records = await rpc('rh_finance_payroll_payload', { p_token: token, p_month: month })
      const list = Array.isArray(records) ? records : []
      if (!list.length) return json({ ok: false, message: 'Não há folha ativa para este mês.' }, 400)
      const result = await callFinance('', {
        method: 'POST',
        body: JSON.stringify({ action: 'sync_payroll', month_key: month, records: list }),
      }) as { synced_count?: number }
      return json({ ok: true, action, month, synced_count: result.synced_count ?? list.length })
    }

    if (action === 'read' || req.method === 'GET') {
      if (cron) return json({ ok: false, message: 'Leitura financeira exige sessão do RH.' }, 403)
      const finance = await callFinance(`?resource=${encodeURIComponent(resource)}&month=${encodeURIComponent(month)}`) as Record<string, any>
      if (resource === 'vouchers') {
        const people = (await rpc('rh_finance_people', { p_token: token })) as Person[]
        const rows = Array.isArray(finance.people) ? finance.people : []
        const mapped = rows.map((row: { collaborator_name?: string; unit?: string; total?: number; items?: unknown[] }) => {
          const matched = matchPerson(people, String(row.collaborator_name || ''), String(row.unit || ''))
          const total = Number(row.total) || 0
          const salaryCents = matched?.salary_cents || 0
          const overCap = salaryCents > 0 && total * 100 > salaryCents * 0.3
          return {
            collaborator_id: matched?.id || null,
            collaborator_name: matched?.full_name || row.collaborator_name || 'Não identificado',
            unit_name: matched?.unit_name || row.unit || '',
            job_title: matched?.job_title || '',
            total,
            salary_cents: salaryCents,
            over_30_percent: overCap,
            unmatched: !matched,
            items: Array.isArray(row.items) ? row.items : [],
          }
        })
        return json({ ok: true, resource, month, people: mapped })
      }
      if (resource === 'diaristas') {
        const absences = await rpc('rh_finance_absences_month', { p_token: token, p_month: month })
        const units = Array.isArray(absences) ? absences : []
        const rows = Array.isArray(finance.rows) ? finance.rows : []
        const byUnit = new Map<string, { unit_name: string; total: number; count: number }>()
        for (const row of rows) {
          const unitName = String(row.unit || 'Sem unidade')
          const key = normalizeName(unitName) || 'sem unidade'
          const curr = byUnit.get(key) || { unit_name: unitName, total: 0, count: 0 }
          curr.total = Math.round((curr.total + (Number(row.amount) || 0)) * 100) / 100
          curr.count += 1
          byUnit.set(key, curr)
        }
        const comparison = units.map((unit: { unit_name: string; faltas: number; atestados: number; afastamentos: number; pontos_lancados: number }) => {
          const money = byUnit.get(normalizeName(unit.unit_name)) || { unit_name: unit.unit_name, total: 0, count: 0 }
          const coverage = Number(unit.faltas || 0) + Number(unit.atestados || 0) + Number(unit.afastamentos || 0)
          const motive = money.total <= 0
            ? 'sem_custo'
            : coverage > 0
              ? 'afastamento_ou_falta'
              : 'excesso_de_escala'
          return {
            unit_name: unit.unit_name,
            diaristas_count: money.count,
            diaristas_total: money.total,
            faltas: unit.faltas,
            atestados: unit.atestados,
            afastamentos: unit.afastamentos,
            pontos_lancados: unit.pontos_lancados,
            motive,
          }
        })
        return json({
          ok: true,
          resource,
          month,
          count: finance.count || 0,
          total: finance.total || 0,
          comparison,
        })
      }
      return json({ ok: true, month, ...finance })
    }

    return json({ ok: false, message: 'Ação inválida.' }, 400)
  } catch (error) {
    const status = Number((error as { statusCode?: number }).statusCode) || 500
    const message = error instanceof Error ? error.message : 'Não foi possível falar com o Financeiro agora.'
    return json({ ok: false, message }, status)
  }
})
