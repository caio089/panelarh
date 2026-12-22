import { useEffect, useMemo, useState } from 'react'
import { financeMonth, formatBRL, readFinanceVouchers, type FinanceVoucherPerson } from '@/lib/rhFinance'

const MOTIVE_CAP = 'Desconto no holerite. Destacamos quem passou de 30% do salário.'

/** Vales do mês vindo do Financeiro, cruzados com a ficha do RH. */
export function FinanceVouchersCard({
  collaboratorId,
  collaboratorName,
  month,
  hideMonthSelect = false,
}: {
  collaboratorId?: string
  collaboratorName?: string
  month?: string
  hideMonthSelect?: boolean
}) {
  const [selectedMonth, setSelectedMonth] = useState(month || financeMonth())

  useEffect(() => {
    if (month) setSelectedMonth(month)
  }, [month])
  const [people, setPeople] = useState<FinanceVoucherPerson[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let live = true
    setLoading(true)
    void readFinanceVouchers(selectedMonth)
      .then((payload) => {
        if (!live) return
        setPeople(payload.people || [])
        setError('')
      })
      .catch((reason) => {
        if (!live) return
        setError(reason instanceof Error ? reason.message : 'Não foi possível carregar os vales.')
        setPeople([])
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [selectedMonth])

  const visible = useMemo(() => {
    if (!collaboratorId && !collaboratorName) return people
    return people.filter((person) =>
      (collaboratorId && person.collaborator_id === collaboratorId)
      || (collaboratorName && person.collaborator_name.toLowerCase() === collaboratorName.toLowerCase())
    )
  }, [people, collaboratorId, collaboratorName])

  return (
    <section className="mt-6 rounded-2xl border border-[var(--pv-line)] bg-[var(--pv-surface)] p-5 shadow-xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.12em] text-[var(--pv-terracotta)]">Financeiro</p>
          <h3 className="mt-1 font-display text-xl text-[var(--pv-ink)]">Vales do mês</h3>
          <p className="mt-1 text-sm text-[var(--pv-muted)]">{MOTIVE_CAP}</p>
        </div>
        {hideMonthSelect ? null : (
          <label className="text-xs font-bold text-[var(--pv-muted)]">
            Mês
            <input
              type="month"
              value={selectedMonth}
              onChange={(event) => setSelectedMonth(event.target.value)}
              className="mt-1 block rounded-lg border border-[var(--pv-line)] px-3 py-2 text-sm text-[var(--pv-ink)]"
            />
          </label>
        )}
      </div>

      {error ? <p className="mt-4 rounded-xl bg-[#FBEAEA] px-4 py-3 text-sm text-[#B23B3B]">{error}</p> : null}
      {loading ? <p className="mt-4 text-sm text-[var(--pv-muted)]">Consultando o caixa…</p> : null}
      {!loading && visible.length === 0 ? (
        <p className="mt-4 text-sm text-[var(--pv-muted)]">Nenhum vale lançado neste mês.</p>
      ) : null}

      <ul className="mt-4 divide-y divide-[var(--pv-line)]">
        {visible.map((person) => (
          <li key={`${person.collaborator_id || person.collaborator_name}-${person.unit_name}`} className="py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-bold text-[var(--pv-ink)]">{person.collaborator_name}</p>
                <p className="text-xs text-[var(--pv-muted)]">
                  {person.unit_name}
                  {person.unmatched ? ' · não cruzou com a ficha' : ''}
                </p>
              </div>
              <p className={`shrink-0 text-sm font-bold ${person.over_30_percent ? 'text-[#B23B3B]' : 'text-[var(--pv-ink)]'}`}>
                {formatBRL(person.total)}
              </p>
            </div>
            {person.over_30_percent ? (
              <p className="mt-1 text-xs font-bold text-[#B23B3B]">Acima de 30% do salário cadastrado.</p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
