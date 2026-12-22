import { useEffect, useState } from 'react'
import { RefreshCw, Send, Users } from 'lucide-react'
import { Alert, Button, PageHeader } from '@/components/ui'
import { FinanceVouchersCard } from '@/components/FinanceVouchersCard'
import {
  financeMonth,
  formatBRL,
  readFinanceDiaristas,
  readFinanceSummary,
  syncCollaboratorsToFinance,
  syncPayrollToFinance,
  type FinanceDiaristaRow,
  type FinanceSummary,
} from '@/lib/rhFinance'

const MOTIVE_LABEL: Record<FinanceDiaristaRow['motive'], string> = {
  sem_custo: 'Sem diarista no mês',
  afastamento_ou_falta: 'Custo alinhado a falta/atestado',
  excesso_de_escala: 'Custo sem afastamento — revisar escala',
}

/** Fechamento RH x caixa: envio de folha e leitura de vales/diaristas. */
export function FinanceBridgePage() {
  const [month, setMonth] = useState(financeMonth())
  const [summary, setSummary] = useState<FinanceSummary | null>(null)
  const [diaristas, setDiaristas] = useState<FinanceDiaristaRow[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<'people' | 'payroll' | null>(null)

  async function reload() {
    setLoading(true)
    setError('')
    try {
      const [nextSummary, nextDiaristas] = await Promise.all([readFinanceSummary(month), readFinanceDiaristas(month)])
      setSummary(nextSummary)
      setDiaristas(nextDiaristas.comparison || [])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível abrir o Financeiro.')
      setSummary(null)
      setDiaristas([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month])

  async function sendPeople() {
    setBusy('people')
    setNotice('')
    setError('')
    try {
      const result = await syncCollaboratorsToFinance()
      setNotice(`${result.synced_count} colaboradores enviados para o autocomplete de vales.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível sincronizar a equipe.')
    } finally {
      setBusy(null)
    }
  }

  async function sendPayroll() {
    setBusy('payroll')
    setNotice('')
    setError('')
    try {
      const result = await syncPayrollToFinance(month)
      setNotice(`Prévia da folha de ${result.month} enviada (${result.synced_count} pessoas). O financeiro recebe um aviso.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível enviar a folha.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-6 px-5 py-6 sm:px-8 sm:py-8">
      <PageHeader
        eyebrow="Departamento pessoal"
        title="Financeiro e folha"
        description="O RH envia equipe e prévia da folha. Os vales e diaristas vêm do caixa, sem expor chave ou salário no navegador além desta sessão."
        actions={
          <label className="text-xs font-bold text-white/80">
            Mês
            <input
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className="mt-1 block rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm text-white"
            />
          </label>
        }
      />

      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => void sendPeople()} disabled={Boolean(busy)}>
          <Users size={16} /> {busy === 'people' ? 'Enviando…' : 'Sincronizar com Financeiro'}
        </Button>
        <Button type="button" variant="navy" onClick={() => void sendPayroll()} disabled={Boolean(busy)}>
          <Send size={16} /> {busy === 'payroll' ? 'Enviando…' : 'Enviar prévia da folha para o Financeiro'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => void reload()} disabled={loading}>
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Atualizar
        </Button>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <section className="grid gap-3 sm:grid-cols-3">
        <SummaryTile label="Vales no caixa" value={formatBRL(summary?.vouchers_total || 0)} />
        <SummaryTile label="Diaristas" value={formatBRL(summary?.diaristas_total || 0)} />
        <SummaryTile label="Complemento entregadores" value={formatBRL(summary?.delivery_topup_total || 0)} />
      </section>

      <FinanceVouchersCard month={month} hideMonthSelect />

      <section className="rounded-2xl bg-[var(--pv-surface)] p-5 shadow-xl">
        <h2 className="font-display text-xl text-[var(--pv-ink)]">Diaristas vs atestados e faltas</h2>
        <p className="mt-1 text-sm text-[var(--pv-muted)]">
          Cruza o custo de diarista do caixa com faltas, atestados e afastamentos lançados no RH, por unidade.
        </p>
        {loading ? <p className="mt-4 text-sm text-[var(--pv-muted)]">Comparando unidades…</p> : null}
        {!loading && diaristas.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--pv-muted)]">Nenhum dado de diarista neste mês.</p>
        ) : null}
        <ul className="mt-4 divide-y divide-[var(--pv-line)]">
          {diaristas.map((row) => (
            <li key={row.unit_name} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div>
                <p className="font-bold text-[var(--pv-ink)]">{row.unit_name}</p>
                <p className="text-xs text-[var(--pv-muted)]">
                  {row.faltas} faltas · {row.atestados} atestados · {row.afastamentos} afastamentos
                </p>
                <p className={`mt-1 text-xs font-bold ${row.motive === 'excesso_de_escala' ? 'text-[#B23B3B]' : 'text-[var(--pv-muted)]'}`}>
                  {MOTIVE_LABEL[row.motive]}
                </p>
              </div>
              <p className="text-sm font-bold text-[var(--pv-ink)]">
                {formatBRL(row.diaristas_total)}
                <span className="ml-2 text-xs font-semibold text-[var(--pv-muted)]">{row.diaristas_count} lançamentos</span>
              </p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function SummaryTile({ label, value }: { label: string; value: string }) {
  return (
    <article className="rounded-2xl bg-[var(--pv-surface)] p-4 shadow-xl">
      <p className="text-[11px] font-bold uppercase tracking-[.12em] text-[var(--pv-terracotta)]">{label}</p>
      <p className="mt-2 font-display text-2xl text-[var(--pv-ink)]">{value}</p>
    </article>
  )
}
