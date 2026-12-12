import { callUnitStaff } from '@/lib/unitsDb'

export const occurrenceColumns = [
  { key: 'absences', label: 'Faltas' },
  { key: 'medicalNotes', label: 'Atestados' },
  { key: 'suspensions', label: 'Suspensões' },
] as const

type OccurrenceKey = (typeof occurrenceColumns)[number]['key']
type Counts = Record<OccurrenceKey, number>
type Person = Counts & { id: string; name: string }
type UnitOccurrences = { id: string; name: string; people: Person[] }
export type UnitReport = UnitOccurrences & { totals: Counts; distinctPeople: Counts }

function emptyCounts(): Counts {
  return { absences: 0, medicalNotes: 0, suspensions: 0 }
}

export async function loadMonthlyRhReport(month: string) {
  const units = await callUnitStaff<UnitOccurrences[]>('staff_monthly_occurrences', { p_month: `${month}-01` })
  const totals = emptyCounts()
  const report = units.map((unit): UnitReport => {
    const unitTotals = emptyCounts()
    const distinctPeople = emptyCounts()
    for (const person of unit.people) {
      for (const { key } of occurrenceColumns) {
        unitTotals[key] += person[key]
        if (person[key] > 0) distinctPeople[key] += 1
      }
    }
    for (const { key } of occurrenceColumns) totals[key] += unitTotals[key]
    return { ...unit, totals: unitTotals, distinctPeople }
  })

  return { units: report, totals }
}

export type MonthlyRhReport = Awaited<ReturnType<typeof loadMonthlyRhReport>>

export function monthlyRhReportCsv(month: string, report: MonthlyRhReport) {
  const rows: Array<Array<string | number>> = [[
    'Mês', 'Linha', 'Unidade', 'ID da unidade', 'Colaborador', 'ID do colaborador',
    ...occurrenceColumns.map(({ label }) => label),
  ]]
  const values = (counts: Counts) => occurrenceColumns.map(({ key }) => counts[key])

  for (const unit of report.units) {
    for (const person of unit.people) {
      rows.push([month, 'Colaborador', unit.name, unit.id, person.name, person.id, ...values(person)])
    }
    rows.push([month, 'Total da unidade', unit.name, unit.id, '', '', ...values(unit.totals)])
  }
  rows.push([month, 'Total geral', '', '', '', '', ...values(report.totals)])

  return '\uFEFF' + rows.map((row) => row.map((value) => {
    // Protege nomes iniciados por caracteres que planilhas interpretam como fórmulas.
    const cell = String(value)
    const text = typeof value === 'string' && /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(cell) ? "'" + cell : cell
    return '"' + text.replaceAll('"', '""') + '"'
  }).join(';')).join('\r\n')
}
