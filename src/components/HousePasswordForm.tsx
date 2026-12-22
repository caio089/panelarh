import { useState, type FormEvent } from 'react'
import { Alert, Button, Field, Input } from '@/components/ui'
import { changeHousePassword } from '@/lib/houseAccess'

export function HousePasswordForm({ required }: { required?: boolean }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNotice('')
    if (next.length < 6) {
      setError('A nova senha precisa ter pelo menos 6 caracteres.')
      return
    }
    if (next !== confirm) {
      setError('A confirmação não confere.')
      return
    }
    setSaving(true)
    try {
      await changeHousePassword(current, next)
      setCurrent('')
      setNext('')
      setConfirm('')
      setNotice('Senha atualizada.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível trocar a senha.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="rounded-2xl bg-[var(--pv-surface)] p-5 shadow-xl">
      <h2 className="font-display text-xl text-[var(--pv-ink)]">
        {required ? 'Troque a senha padrão' : 'Alterar senha'}
      </h2>
      <p className="mt-1 text-sm text-[var(--pv-muted)]">
        {required
          ? 'A primeira senha é a mesma para todo mundo. Escolha uma só sua para continuar.'
          : 'A senha fica só com você. Ninguém do painel consegue lê-la.'}
      </p>
      {error ? <Alert tone="error" className="mt-3">{error}</Alert> : null}
      {notice ? <Alert tone="success" className="mt-3">{notice}</Alert> : null}
      <form onSubmit={(event) => void onSubmit(event)} className="mt-4 grid gap-3 sm:grid-cols-3">
        <Field label="Senha atual">
          <Input type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} required />
        </Field>
        <Field label="Nova senha">
          <Input type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} required minLength={6} />
        </Field>
        <Field label="Confirmar">
          <Input type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} required minLength={6} />
        </Field>
        <div className="sm:col-span-3">
          <Button type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Salvar senha'}</Button>
        </div>
      </form>
    </section>
  )
}
