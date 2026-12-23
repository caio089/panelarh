const SESSION_CACHE_MS = 60_000
const sessionCache = new Map()

const PROJECT_URL = process.env.VITE_SUPABASE_URL
  || process.env.NEXT_PUBLIC_SUPABASE_URL
  || 'https://pbyimrsfgnqrdmkojvdr.supabase.co'
const PUBLISHABLE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  || process.env.VITE_SUPABASE_ANON_KEY
  || 'sb_publishable_REfzMIgmsXAP__r6WBIG-A_plxMy41i'

function sessionToken(req) {
  const header = req?.headers?.['x-panela-session']
  const raw = Array.isArray(header) ? header[0] : header
  return typeof raw === 'string' ? raw.trim() : ''
}

async function rpcOk(fn, token) {
  const key = `${fn}:${token}`
  const cached = sessionCache.get(key)
  if (cached && cached.exp > Date.now()) return cached.ok
  if (!PUBLISHABLE_KEY || token.length !== 64) {
    sessionCache.set(key, { ok: false, exp: Date.now() + 5_000 })
    return false
  }
  try {
    const response = await fetch(`${PROJECT_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        apikey: PUBLISHABLE_KEY,
        Authorization: `Bearer ${PUBLISHABLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_token: token }),
    })
    const body = await response.json().catch(() => false)
    const ok = response.ok && body === true
    sessionCache.set(key, { ok, exp: Date.now() + SESSION_CACHE_MS })
    return ok
  } catch {
    sessionCache.set(key, { ok: false, exp: Date.now() + 5_000 })
    return false
  }
}

export function isAdminRequest(req) {
  const token = sessionToken(req)
  if (!token) return false
  return rpcOk('admin_session_ok', token)
}

/** Admin e RH podem pedir a seleção. A Saipos continua só com o admin. */
export function isStaffRequest(req) {
  const token = sessionToken(req)
  if (!token) return false
  return rpcOk('recruitment_session_ok', token)
}
