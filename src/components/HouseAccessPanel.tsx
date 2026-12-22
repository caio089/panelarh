import { useEffect, useState, type FormEvent } from 'react'
import { KeyRound } from 'lucide-react'
import { Alert, Button, Field, Input, Select } from '@/components/ui'
import {
  createHouseAccount,
  listHouseAccounts,
  listPeopleForAccess,
  resetHousePassword,
  revokeHouseAccount,
  type HouseAccountRow,
  type HousePersonOption,
  type HouseRole,
} from '@/lib/houseAccess'

export function HouseAccessPanel() {
  const [people, setPeople] = useState<HousePersonOption[]>([])
  const [accounts, setAccounts] = useState<HouseAccountRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [collaboratorId, setCollaboratorId] = useState('')
  const [role, setRole] = useState<HouseRole>('gerente')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  async function reload() {
    setLoading(true)
    setError('')
    try {
      const [nextAccounts, nextPeople] = await Promise.all([listHouseAccounts(), listPeopleForAccess()])
      setAccounts(nextAccounts)
      setPeople(nextPeople)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível carregar os acessos.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  async function onCreate(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNotice('')
    if (!collaboratorId) {
      setError('Escolha a pessoa.')
      return
    }
    setSaving(true)
    try {
      await createHouseAccount({ collaboratorId, role, email, password })
      setEmail('')
      setPassword('')
      setNotice(role === 'gerente' ? 'Acesso de gerente criado.' : 'Acesso de colaborador criado.')
      await reload()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível criar o acesso.')
    } finally {
      setSaving(false)
    }
  }

  async function onReset(account: HouseAccountRow) {
    const next = window.prompt(`Nova senha para ${account.full_name} (mínimo 6 caracteres)`)
    if (!next) return
    setError('')
    setNotice('')
    setSaving(true)
    try {
      await resetHousePassword(account.id, next)
      setNotice('Senha atualizada. A sessão anterior foi encerrada.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível trocar a senha.')
    } finally {
      setSaving(false)
    }
  }

  async function onRevoke(account: HouseAccountRow) {
    if (!window.confirm(`Revogar o acesso de ${account.full_name}?`)) return
    setError('')
    setNotice('')
    setSaving(true)
    try {
      await revokeHouseAccount(account.id)
      setNotice('Acesso revogado.')
      await reload()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível revogar o acesso.')
    } finally {
      setSaving(false)
    }
  }

  const available = people.filter((person) => !accounts.some((account) => account.collaborator_id === person.id && account.active))

  return (
    <section className="rounded-2xl bg-[var(--pv-surface)] p-5 shadow-xl sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F8E8E3] text-[var(--pv-terracotta)]">
          <KeyRound size={18} />
        </span>
        <div>
          <p className="pv-eyebrow">Acessos da casa</p>
          <h2 className="mt-1 font-display text-2xl text-[var(--pv-ink)]">Cadastrar gerente e colaborador</h2>
          <p className="mt-1 max-w-2xl text-sm text-[var(--pv-muted)]">
            Cada pessoa entra só no que o papel permite. Gerente vê a unidade. Colaborador vê o próprio ponto, documentos e resumo.
          </p>
        </div>
      </div>

      {error ? <Alert tone="error" className="mt-4">{error}</Alert> : null}
      {notice ? <Alert tone="success" className="mt-4">{notice}</Alert> : null}

      <form onSubmit={(event) => void onCreate(event)} className="mt-5 grid gap-3 sm:grid-cols-2">
        <Field label="Pessoa">
          <Select value={collaboratorId} onChange={(event) => setCollaboratorId(event.target.value)} required>
            <option value="">Escolha na lista de colaboradores</option>
            {available.map((person) => (
              <option key={person.id} value={person.id}>
                {person.full_name} · {person.job_title} · {person.unit_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Papel">
          <Select value={role} onChange={(event) => setRole(event.target.value as HouseRole)}>
            <option value="gerente">Gerente da unidade</option>
            <option value="colaborador">Colaborador</option>
          </Select>
        </Field>
        <Field label="E-mail de acesso">
          <Input type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </Field>
        <Field label="Senha inicial">
          <Input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={6} />
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={saving || available.length === 0}>
            {saving ? 'Salvando…' : 'Liberar acesso'}
          </Button>
        </div>
      </form>

      <div className="mt-6 divide-y divide-[var(--pv-line)] border-t border-[var(--pv-line)]">
        {loading ? <p className="py-4 text-sm text-[var(--pv-muted)]">Carregando acessos…</p> : null}
        {!loading && accounts.length === 0 ? <p className="py-4 text-sm text-[var(--pv-muted)]">Nenhum acesso criado ainda.</p> : null}
        {accounts.map((account) => (
          <article key={account.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="truncate font-bold text-[var(--pv-ink)]">{account.full_name}</p>
              <p className="text-xs text-[var(--pv-muted)]">
                {account.role === 'gerente' ? 'Gerente' : 'Colaborador'} · {account.unit_name}
                {account.manager_name ? ` · gerente ${account.manager_name}` : ''} · {account.email}
                {account.must_change_password ? ' · senha padrão' : ''}
                {account.active ? '' : ' · revogado'}
              </p>
            </div>
            {account.active ? (
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => void onReset(account)} disabled={saving}>
                  Nova senha
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => void onRevoke(account)} disabled={saving}>
                  Revogar
                </Button>
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  )
}
