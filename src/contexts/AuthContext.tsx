import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { Profile } from '@/types'
import {
  currentDemoSessionId,
  demoAccountById,
  endDemoSession,
  findDemoAccount,
  rememberRhEmail,
  rememberedRhEmail,
  startDemoSession,
  syncStaffCookie,
  type DemoUser,
} from '@/lib/demo/auth'
import { clearRhSession, startRhSession } from '@/lib/rhAccess'
import { clearAdminSession, startAdminSession } from '@/lib/adminOverviewDb'
import { DEMO_ADMIN_EMAIL } from '@/lib/demo/auth'
import {
  clearHouseSession,
  houseSessionToken,
  loadHouseMe,
  startHouseSession,
  type HouseProfile,
} from '@/lib/houseAccess'

interface AuthContextValue {
  user: DemoUser | null
  profile: Profile | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<{ error?: string }>
  signOut: () => Promise<void>
  updateRhEmail: (email: string) => void
  isStaff: boolean
  isAdmin: boolean
  isRh: boolean
  isGerente: boolean
  isCollaborator: boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

function houseAsProfile(house: HouseProfile): { user: DemoUser; profile: Profile } {
  return {
    user: { id: house.collaborator_id, email: house.email },
    profile: {
      id: house.collaborator_id,
      email: house.email,
      full_name: house.full_name,
      role: house.role,
      unit_id: house.unit_id,
      phone: null,
      cpf: null,
      city: null,
      birth_date: null,
      desired_role: house.job_title,
      availability: null,
      salary_expectation: null,
      linkedin: null,
      disc_d: null,
      disc_i: null,
      disc_s: null,
      disc_c: null,
      onboarding_completed: true,
    },
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sessionId, setSessionId] = useState(() => {
    const id = currentDemoSessionId()
    syncStaffCookie(id)
    return id
  })
  const account = demoAccountById(sessionId)
  const [rhEmail, setRhEmail] = useState(rememberedRhEmail)
  const [house, setHouse] = useState<HouseProfile | null>(null)
  const [loading, setLoading] = useState(() => Boolean(houseSessionToken()) && !account)

  useEffect(() => {
    if (account) {
      setLoading(false)
      return
    }
    const token = houseSessionToken()
    if (!token) {
      setLoading(false)
      return
    }
    let live = true
    void loadHouseMe(token)
      .then((profile) => {
        if (!live) return
        setHouse(profile)
        syncStaffCookie(profile.collaborator_id)
      })
      .catch(() => {
        if (!live) return
        clearHouseSession()
        setHouse(null)
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [account])

  const signIn = useCallback(async (email: string, password: string) => {
    if (email.trim().toLowerCase() === DEMO_ADMIN_EMAIL) {
      try {
        await startAdminSession(email, password)
        clearHouseSession()
        setHouse(null)
        startDemoSession('demo-admin')
        setSessionId('demo-admin')
        return {}
      } catch (reason) {
        return { error: reason instanceof Error ? reason.message : 'Não foi possível entrar no painel.' }
      }
    }

    const remoteSession = await startRhSession(email, password)
    if (remoteSession) {
      rememberRhEmail(email)
      setRhEmail(email.trim().toLowerCase())
      clearHouseSession()
      setHouse(null)
      startDemoSession('demo-rh')
      setSessionId('demo-rh')
      return {}
    }

    try {
      await startHouseSession(email, password)
      const profile = await loadHouseMe()
      endDemoSession()
      setSessionId(null)
      setHouse(profile)
      syncStaffCookie(profile.collaborator_id)
      return {}
    } catch (reason) {
      const fallback = findDemoAccount(email, password)
      if (fallback?.profile.role !== 'rh') {
        return { error: reason instanceof Error ? reason.message : 'E-mail ou senha inválidos.' }
      }
      rememberRhEmail(fallback.user.email)
      setRhEmail(fallback.user.email)
      startDemoSession(fallback.user.id)
      setSessionId(fallback.user.id)
      return {}
    }
  }, [])

  const updateRhEmail = useCallback((email: string) => {
    rememberRhEmail(email)
    setRhEmail(email.trim().toLowerCase())
  }, [])

  const signOut = useCallback(async () => {
    clearRhSession()
    clearAdminSession()
    clearHouseSession()
    endDemoSession()
    setHouse(null)
    setSessionId(null)
  }, [])

  const mapped = house ? houseAsProfile(house) : null
  const isRh = account?.profile.role === 'rh'
  const user = mapped
    ? mapped.user
    : account
      ? { ...account.user, email: isRh ? rhEmail : account.user.email }
      : null
  const profile = mapped
    ? mapped.profile
    : account
      ? { ...account.profile, email: user?.email ?? account.profile.email }
      : null
  const role = profile?.role
  const isGerente = role === 'gerente'
  const isCollaborator = role === 'colaborador'
  const isAdmin = role === 'admin'

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      loading,
      signIn,
      signOut,
      updateRhEmail,
      isStaff: Boolean(role && ['admin', 'rh', 'gerente', 'colaborador'].includes(role)),
      isAdmin,
      isRh: role === 'rh',
      isGerente,
      isCollaborator,
    }),
    [user, profile, loading, signIn, signOut, updateRhEmail, role, isAdmin, isGerente, isCollaborator],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider')
  return ctx
}
