import { MonthlyRhOccurrences } from '@/components/MonthlyRhOccurrences'
import { FinanceVouchersCard } from '@/components/FinanceVouchersCard'
import { PageHeader } from '@/components/ui'

export function MonthlyRhReportPage() {
  return <div className="space-y-6 px-5 py-6 sm:px-8 sm:py-8">
    <PageHeader eyebrow="Panela Velha / Pessoas" title="Relatório mensal de ocorrências" description="Faltas, atestados e suspensões das unidades da rede. Toque nos números para ver as pessoas." />
    <MonthlyRhOccurrences />
    <FinanceVouchersCard />
  </div>
}
