import { MonthlyRhOccurrences } from '@/components/MonthlyRhOccurrences'
import { PageHeader } from '@/components/ui'

export function MonthlyRhReportPage() {
  return <div className="space-y-6 px-5 py-6 sm:px-8 sm:py-8">
    <PageHeader title="Relatório mensal de ocorrências" description="Faltas, atestados e suspensões das unidades da rede." />
    <MonthlyRhOccurrences />
  </div>
}
