import { listSharedUnits, createSharedUnit, updateSharedUnit, deleteSharedUnit } from '@/lib/unitsDb'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { CandidateInterview, CandidateStatus, Candidato, Unit, Vaga } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { houseSessionToken } from '@/lib/houseAccess'
import type { AppStore } from '@/lib/data'
import {
  candidatoIdentity,
  deleteRemoteCandidato,
  insertCandidato,
  listCandidatos,
  listCandidateInterviews,
  insertInterviewCandidate,
  moveCandidateToInterview,
  saveCandidateInterview,
  type InterviewCandidateInput,
  updateRemoteCandidato,
} from '@/lib/candidatosDb'
import { isCompleteCpf } from '@/lib/applicationForm'
import { deleteCurriculo, deleteCurriculosDaVaga } from '@/lib/curriculoStorage'
import { loadDemoStore, newId, resetDemoStore, saveDemoStore } from '@/lib/demo/storage'
import { deleteRemoteVaga, insertVaga, listStaffVagas, listVagas, updateRemoteVaga } from '@/lib/vagasDb'

type VagaEditableField =
  | 'titulo'
  | 'descricao'
  | 'localidade'
  | 'tipo'
  | 'ativa'
  | 'unit_id'
  | 'salario'
  | 'horario'
  | 'regime'
  | 'responsabilidades'
  | 'requisitos'
  | 'diferenciais'
  | 'beneficios'

interface NewVagaInput {
  unitId: string
  titulo: string
  descricao?: string
  localidade?: string
  tipo?: string
  ativa?: boolean
  salario?: string
  horario?: string
  regime?: string
  responsabilidades?: string
  requisitos?: string
  diferenciais?: string
  beneficios?: string
}

interface PublicApplicationInput {
  vagaId: string
  nome: string
  cpf: string
  phone: string
  city: string
  age: string
  preferredUnit: string
  shifts: string
  weekendAvailability: string
  commute: string
  holidays: string
  workedRestaurant: string
  roles: string
  experience: string
  dailyWork: string
  whyRole: string
  startWhen: string
  workCard: string
  source: string
  restriction: string
  curriculoUrl?: string | null
  curriculoNome?: string | null
}

interface DataContextValue {
  store: AppStore
  sharedReady: boolean
  vagasError: string
  candidatosError: string
  interviews: Record<string, CandidateInterview>
  interviewsError: string
  interviewsReady: boolean
  updateInterview: (id: string, interview: CandidateInterview) => Promise<void>
  addInterviewCandidate: (input: InterviewCandidateInput) => Promise<void>
  addExistingInterviewCandidate: (id: string, vagaId: string) => Promise<void>
  resetDemoData: () => void
  addVaga: (input: NewVagaInput) => Promise<string>
  updateVaga: (vagaId: string, patch: Partial<Pick<Vaga, VagaEditableField>>) => Promise<void>
  deleteVaga: (vagaId: string) => Promise<void>
  updateCandidatoStatus: (candidatoId: string, status: CandidateStatus, dataInicio?: string | null) => Promise<boolean>
  finishVagaSelection: (
    vagaId: string,
    candidatoId: string,
  ) => { chosenName: string; parked: number } | { error: string }
  deleteCandidato: (candidatoId: string) => Promise<void>
  submitPublicApplication: (input: PublicApplicationInput) => Promise<{ error?: string; candidatoId?: string }>
  sendMessage: (candidatoId: string, senderId: string, body: string) => void
  addUnit: (name: string) => Promise<string>
  updateUnit: (id: string, name: string) => Promise<void>
  deleteUnit: (id: string) => Promise<void>
  getVaga: (id: string) => (Vaga & { unitName?: string }) | undefined
  getCandidatosByVaga: (vagaId: string) => Candidato[]
}

const DataContext = createContext<DataContextValue | null>(null)

const DEFAULT_VAGA_DESCRICAO =
  'Oportunidade no time Panela Velha. Candidate-se e faça parte da nossa cozinha.'

function sortUnits(units: Unit[]) {
  return [...units].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

function unitNameTaken(units: Unit[], name: string, ignoreId?: string) {
  const normalized = name.toLowerCase()
  return units.some((u) => u.id !== ignoreId && u.name.toLowerCase() === normalized)
}

function oneLine(value: string) {
  return value.replace(/\s+/g, ' ').trim()
}

function messageOf(reason: unknown, fallback: string) {
  return reason instanceof Error && reason.message.trim() ? reason.message : fallback
}

function optionalLine(label: string, value: string) {
  const text = oneLine(value)
  return text ? `${label}: ${text}` : ''
}

function buildPublicApplicationInfo(input: PublicApplicationInput) {
  return [
    `WhatsApp: ${input.phone}`,
    `CPF: ${input.cpf}`,
    `Bairro: ${input.city}`,
    optionalLine('Idade', input.age),
    `Unidade: ${input.preferredUnit}`,
    `Turnos: ${input.shifts}`,
    `Fim de semana: ${input.weekendAvailability}`,
    `Como chega: ${input.commute}`,
    optionalLine('Feriados', input.holidays),
    `Restaurante: ${input.workedRestaurant}`,
    optionalLine('Funções', input.roles),
    `Último trabalho: ${oneLine(input.experience)}`,
    `Ritmo: ${oneLine(input.dailyWork)}`,
    `Por que a vaga: ${oneLine(input.whyRole)}`,
    `Começa: ${input.startWhen}`,
    optionalLine('Conhece a casa', input.workCard),
    optionalLine('Como soube', input.source),
    optionalLine('Compromisso', input.restriction),
  ]
    .filter(Boolean)
    .join('\n')
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<AppStore>(() => loadDemoStore())
  const [sharedReady, setSharedReady] = useState(false)
  const [vagasError, setVagasError] = useState('')
  const [candidatosError, setCandidatosError] = useState('')
  const { isAdmin, isRh, isGerente, isCollaborator } = useAuth()
  const [interviews, setInterviews] = useState<Record<string, CandidateInterview>>({})
  const [interviewsError, setInterviewsError] = useState('')
  const [interviewsReady, setInterviewsReady] = useState(false)
  const interviewWrite = useRef(0)
  const vagaWrite = useRef(0)
  const candidatoWrite = useRef(0)
  const pullingShared = useRef(false)
  const lastPull = useRef(-Infinity)
  const lastInterviewPull = useRef(-Infinity)

  useEffect(() => {
    saveDemoStore(store)
  }, [store])

  const pullShared = useCallback(async () => {
    if (document.hidden || pullingShared.current) return
    const staffDesk = isAdmin || isRh
    if (Date.now() - lastPull.current < 30_000) return
    // Casa não lista candidaturas. Sessão de casa residual não pode bloquear o RH.
    if (!staffDesk && (isGerente || isCollaborator || Boolean(houseSessionToken()))) {
      setSharedReady(true)
      return
    }
    pullingShared.current = true
    lastPull.current = Date.now()
    const seenVagas = vagaWrite.current
    const seenCandidatos = candidatoWrite.current
    try {
      const [vagasResult, listedResult, unitsResult] = await Promise.allSettled([
        staffDesk ? listStaffVagas() : listVagas(),
        staffDesk ? listCandidatos() : Promise.resolve([] as Candidato[]),
        listSharedUnits(),
      ])
      if (seenVagas !== vagaWrite.current || seenCandidatos !== candidatoWrite.current) return

      const vagas = vagasResult.status === 'fulfilled' ? vagasResult.value : null
      const listed = listedResult.status === 'fulfilled' ? listedResult.value : []
      const units = unitsResult.status === 'fulfilled' ? unitsResult.value : null
      setVagasError(vagasResult.status === 'rejected' ? messageOf(vagasResult.reason, 'Não foi possível carregar as vagas.') : '')
      setCandidatosError(listedResult.status === 'rejected' ? messageOf(listedResult.reason, 'Não foi possível carregar as candidaturas.') : '')

      const candidatos = listed
        .filter((candidato, index, all) => all.findIndex((item) => candidatoIdentity(item) === candidatoIdentity(candidato)) === index)
        .sort((a, b) => +new Date(b.criado_em) - +new Date(a.criado_em))

      setStore((prev) => ({
        ...prev,
        units: units ? sortUnits(units) : prev.units,
        vagas: vagas ?? prev.vagas,
        candidatos: staffDesk ? candidatos : [],
      }))
    } finally {
      pullingShared.current = false
      setSharedReady(true)
    }
  }, [isAdmin, isRh, isGerente, isCollaborator])

  useEffect(() => {
    const timer = window.setTimeout(pullShared, 0)
    const onVisible = () => { if (!document.hidden) void pullShared() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [pullShared])

  useEffect(() => {
    if (!isAdmin && !isRh) {
      setInterviews({})
      setInterviewsError('')
      setInterviewsReady(false)
      return
    }

    let mounted = true
    let request = 0
    async function refreshInterviews(force = false) {
      if (document.hidden) return
      if (!force && Date.now() - lastInterviewPull.current < 30_000) return
      const current = ++request
      const seenWrites = interviewWrite.current
      lastInterviewPull.current = Date.now()
      try {
        const result = await listCandidateInterviews()
        if (!mounted || current !== request) return
        if (seenWrites === interviewWrite.current) setInterviews(result)
        setInterviewsError('')
        setInterviewsReady(true)
      } catch (err) {
        if (!mounted || current !== request) return
        setInterviewsError(err instanceof Error ? err.message : 'Não foi possível carregar as entrevistas.')
      }
    }

    void refreshInterviews(true)
    const onVisible = () => { if (!document.hidden) void refreshInterviews() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      mounted = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [isAdmin, isRh])

  const updateInterview = useCallback(async (id: string, interview: CandidateInterview) => {
    const record = { ...interview, notes: interview.notes.trim() }
    await saveCandidateInterview(id, record)
    interviewWrite.current += 1
    setInterviews((prev) => ({ ...prev, [id]: record }))
  }, [])

  const addInterviewCandidate = useCallback(async (input: InterviewCandidateInput) => {
    const candidate = await insertInterviewCandidate(input)
    candidatoWrite.current += 1
    setStore((prev) => ({
      ...prev,
      candidatos: [candidate, ...prev.candidatos.filter((item) => item.id !== candidate.id)],
    }))
  }, [])

  const addExistingInterviewCandidate = useCallback(async (id: string, vagaId: string) => {
    await moveCandidateToInterview(id, vagaId)
    candidatoWrite.current += 1
    setStore((prev) => ({
      ...prev,
      candidatos: prev.candidatos.map((item) => item.id === id
        ? { ...item, status: 'entrevista', data_inicio_treinamento: null }
        : item),
    }))
  }, [])

  const resetDemoData = useCallback(() => {
    setStore(resetDemoStore())
  }, [])

  const addVaga = useCallback(async (input: NewVagaInput) => {
    if (!input.unitId) throw new Error('Selecione uma unidade.')
    if (!input.titulo.trim()) throw new Error('Informe o título da vaga.')

    vagaWrite.current += 1
    const vaga = await insertVaga({
      unit_id: input.unitId,
      titulo: input.titulo.trim(),
      descricao: input.descricao || DEFAULT_VAGA_DESCRICAO,
      localidade: input.localidade || 'Presencial',
      tipo: input.tipo || 'Presencial',
      ativa: input.ativa ?? true,
      salario: input.salario || null,
      horario: input.horario || null,
      regime: input.regime || 'CLT',
      responsabilidades: input.responsabilidades || null,
      requisitos: input.requisitos || null,
      diferenciais: input.diferenciais || null,
      beneficios: input.beneficios || null,
    })
    vagaWrite.current += 1
    setStore((prev) => ({ ...prev, vagas: [vaga, ...prev.vagas.filter((item) => item.id !== vaga.id)] }))
    return vaga.id
  }, [])

  const updateVaga = useCallback(async (vagaId: string, patch: Partial<Pick<Vaga, VagaEditableField>>) => {
    vagaWrite.current += 1
    await updateRemoteVaga(vagaId, patch)
    vagaWrite.current += 1
    setStore((prev) => ({
      ...prev,
      vagas: prev.vagas.map((v) => (v.id === vagaId ? { ...v, ...patch } : v)),
    }))
  }, [])

  const deleteVaga = useCallback(async (vagaId: string) => {
    vagaWrite.current += 1
    candidatoWrite.current += 1
    const resumeUrls = store.candidatos
      .filter((candidato) => candidato.vaga_id === vagaId)
      .map((candidato) => candidato.curriculo_url)
    await deleteRemoteVaga(vagaId)
    vagaWrite.current += 1
    candidatoWrite.current += 1
    setStore((prev) => {
      const removedCandidatoIds = new Set(prev.candidatos.filter((c) => c.vaga_id === vagaId).map((c) => c.id))
      return {
        ...prev,
        vagas: prev.vagas.filter((v) => v.id !== vagaId),
        candidatos: prev.candidatos.filter((c) => c.vaga_id !== vagaId),
        messages: prev.messages.filter((m) => !removedCandidatoIds.has(m.candidato_id)),
      }
    })
    void deleteCurriculosDaVaga(vagaId, resumeUrls)
  }, [store.candidatos])

  const updateCandidatoStatus = useCallback(
    async (candidatoId: string, status: CandidateStatus, dataInicio?: string | null) => {
      const trainingDate = status === 'aprovada' ? dataInicio || null : null
      candidatoWrite.current += 1
      try {
        await updateRemoteCandidato(candidatoId, {
          status,
          data_inicio_treinamento: trainingDate,
        })
        setStore((prev) => ({
          ...prev,
          candidatos: prev.candidatos.map((c) => c.id === candidatoId
            ? { ...c, status, data_inicio_treinamento: trainingDate }
            : c),
        }))
        setCandidatosError('')
        return true
      } catch (err) {
        setCandidatosError(err instanceof Error ? err.message : 'Não foi possível atualizar o candidato.')
        return false
      } finally {
        candidatoWrite.current += 1
      }
    },
    [],
  )

  const finishVagaSelection = useCallback((vagaId: string, candidatoId: string) => {
    let result: { chosenName: string; parked: number } | { error: string } = {
      error: 'Não foi possível encerrar a seleção.',
    }
    setStore((prev) => {
      const vaga = prev.vagas.find((item) => item.id === vagaId)
      const chosen = prev.candidatos.find((item) => item.id === candidatoId && item.vaga_id === vagaId)
      if (!vaga || !chosen) {
        result = { error: 'Vaga ou candidato não encontrado.' }
        return prev
      }
      if (vaga.ativa === false) {
        result = { error: 'Esta vaga já está encerrada.' }
        return prev
      }
      let parked = 0
      const candidatos = prev.candidatos.map((item) => {
        if (item.vaga_id !== vagaId) return item
        if (item.id === candidatoId) {
          return { ...item, status: 'aprovada' as const, data_inicio_treinamento: null }
        }
        if (item.status === 'pendente' || item.status === 'entrevista') {
          parked += 1
          return { ...item, status: 'banco' as const, data_inicio_treinamento: null }
        }
        return item
      })
      result = { chosenName: chosen.nome, parked }
      return {
        ...prev,
        vagas: prev.vagas.map((item) => (item.id === vagaId ? { ...item, ativa: false } : item)),
        candidatos,
      }
    })
    if ('chosenName' in result) {
      vagaWrite.current += 1
      candidatoWrite.current += 1
      void updateRemoteVaga(vagaId, { ativa: false }).catch(() => {
        setVagasError('A vaga foi encerrada neste navegador, mas o site ainda não confirmou.')
      })
      const chosen = store.candidatos.find((item) => item.id === candidatoId)
      const parked = store.candidatos.filter(
        (item) =>
          item.vaga_id === vagaId &&
          item.id !== candidatoId &&
          (item.status === 'pendente' || item.status === 'entrevista'),
      )
      void Promise.all([
        updateRemoteCandidato(candidatoId, {
          status: 'aprovada',
          data_inicio_treinamento: chosen?.data_inicio_treinamento ?? null,
        }),
        ...parked.map((item) =>
          updateRemoteCandidato(item.id, { status: 'banco', data_inicio_treinamento: null }),
        ),
      ]).catch(() => {
        setCandidatosError('A seleção mudou neste navegador, mas o outro painel ainda não confirmou.')
      })
    }
    return result
  }, [store.candidatos])

  const deleteCandidato = useCallback(async (candidatoId: string) => {
    const target = store.candidatos.find((candidato) => candidato.id === candidatoId)
    const identity = target ? candidatoIdentity(target) : ''
    candidatoWrite.current += 1
    try {
      await deleteRemoteCandidato(candidatoId)
      setCandidatosError('')
      void deleteCurriculo(target?.curriculo_url)
      setStore((prev) => ({
        ...prev,
        candidatos: prev.candidatos.filter((candidato) => {
          if (candidato.id === candidatoId) return false
          return !(identity && candidatoIdentity(candidato) === identity)
        }),
        messages: prev.messages.filter((message) => message.candidato_id !== candidatoId),
      }))
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível excluir o candidato.'
      setCandidatosError(message)
      throw err instanceof Error ? err : new Error(message)
    }
  }, [store.candidatos])

  const submitPublicApplication = useCallback(
    async (input: PublicApplicationInput) => {
      if (!store.vagas.some((v) => v.id === input.vagaId && v.ativa !== false)) {
        return { error: 'Esta vaga não está mais disponível.' }
      }
      if (input.nome.trim().length < 2) return { error: 'Informe seu nome.' }
      if (!isCompleteCpf(input.cpf)) return { error: 'Informe um CPF válido.' }

      candidatoWrite.current += 1
      try {
        const candidato = await insertCandidato({
          vagaId: input.vagaId,
          nome: input.nome,
          cpf: input.cpf,
          experiencia: input.experience || null,
          info: buildPublicApplicationInfo(input),
          curriculoUrl: input.curriculoUrl || null,
          curriculoNome: input.curriculoNome || null,
        })
        candidatoWrite.current += 1
        setCandidatosError('')
        setStore((prev) => ({
          ...prev,
          candidatos: [candidato, ...prev.candidatos.filter((item) => item.id !== candidato.id)],
        }))
        return { candidatoId: candidato.id }
      } catch (err) {
        candidatoWrite.current += 1
        const message = err instanceof Error ? err.message : 'Não foi possível registrar a candidatura.'
        return { error: message }
      }
    },
    [store.vagas],
  )

  const sendMessage = useCallback((candidatoId: string, senderId: string, body: string) => {
    const trimmed = body.trim()
    if (!trimmed) return
    setStore((prev) => ({
      ...prev,
      messages: [
        {
          id: newId('msg'),
          candidato_id: candidatoId,
          sender_id: senderId,
          body: trimmed,
          created_at: new Date().toISOString(),
          read_at: null,
        },
        ...prev.messages,
      ],
    }))
  }, [])

  const addUnit = useCallback(
    async (name: string) => {
      const trimmed = name.trim()
      if (!trimmed) throw new Error('Informe o nome da unidade.')
      if (unitNameTaken(store.units, trimmed)) throw new Error('Já existe uma unidade com esse nome.')

      const unit = await createSharedUnit(trimmed)
      setStore((prev) => ({ ...prev, units: sortUnits([...prev.units, unit]) }))
      return unit.id
    },
    [store.units],
  )

  const updateUnit = useCallback(
    async (id: string, name: string) => {
      const trimmed = name.trim()
      if (!trimmed) throw new Error('Informe o nome da unidade.')
      if (unitNameTaken(store.units, trimmed, id)) throw new Error('Já existe uma unidade com esse nome.')

      const unit = await updateSharedUnit(id, trimmed)
      setStore((prev) => ({
        ...prev,
        units: sortUnits(prev.units.map((u) => (u.id === id ? unit : u))),
      }))
    },
    [store.units],
  )

  const deleteUnit = useCallback(async (id: string) => {
    await deleteSharedUnit(id)
    setStore((prev) => {
      const removedVagaIds = new Set(prev.vagas.filter((v) => v.unit_id === id).map((v) => v.id))
      const removedCandidatoIds = new Set(
        prev.candidatos.filter((c) => removedVagaIds.has(c.vaga_id)).map((c) => c.id),
      )
      return {
        ...prev,
        units: prev.units.filter((u) => u.id !== id),
        vagas: prev.vagas.filter((v) => !removedVagaIds.has(v.id)),
        candidatos: prev.candidatos.filter((c) => !removedCandidatoIds.has(c.id)),
        messages: prev.messages.filter((m) => !removedCandidatoIds.has(m.candidato_id)),
      }
    })
  }, [])

  const getVaga = useCallback(
    (id: string) => {
      const vaga = store.vagas.find((v) => v.id === id)
      if (!vaga) return undefined
      const unit = store.units.find((u) => u.id === vaga.unit_id)
      return { ...vaga, unitName: unit?.name }
    },
    [store],
  )

  const getCandidatosByVaga = useCallback(
    (vagaId: string) => store.candidatos.filter((c) => c.vaga_id === vagaId),
    [store],
  )

  const value = useMemo(
    () => ({
      store,
      sharedReady,
      vagasError,
      candidatosError,
      interviews: isAdmin || isRh ? interviews : {},
      interviewsError,
      interviewsReady,
      updateInterview,
      addInterviewCandidate,
      addExistingInterviewCandidate,
      resetDemoData,
      addVaga,
      updateVaga,
      deleteVaga,
      updateCandidatoStatus,
      finishVagaSelection,
      deleteCandidato,
      submitPublicApplication,
      sendMessage,
      addUnit,
      updateUnit,
      deleteUnit,
      getVaga,
      getCandidatosByVaga,
    }),
    [
      store,
      sharedReady,
      vagasError,
      candidatosError,
      isAdmin,
      isRh,
      interviews,
      interviewsError,
      interviewsReady,
      updateInterview,
      addInterviewCandidate,
      addExistingInterviewCandidate,
      resetDemoData,
      addVaga,
      updateVaga,
      deleteVaga,
      updateCandidatoStatus,
      finishVagaSelection,
      deleteCandidato,
      submitPublicApplication,
      sendMessage,
      addUnit,
      updateUnit,
      deleteUnit,
      getVaga,
      getCandidatosByVaga,
    ],
  )

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData() {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData deve ser usado dentro de DataProvider')
  return ctx
}
