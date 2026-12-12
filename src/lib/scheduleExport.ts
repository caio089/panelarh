import { SCHEDULE_DAYS, SHIFT_META } from '../features/gestao/escala/rules'
import { dayDate } from '../features/gestao/escala/week'
import type { ScheduleAssignments } from '../features/gestao/types'

export interface ScheduleExportInput {
  unitName: string
  weekStart: string
  people: Array<{ id: string; nome: string; cargo: string }>
  assignments: ScheduleAssignments
}

function dates(weekStart: string) {
  return SCHEDULE_DAYS.map((day) => ({
    ...day,
    date: dayDate(weekStart, day.index).toLocaleDateString('pt-BR'),
  }))
}

function shiftLabel(input: ScheduleExportInput, id: string, day: number) {
  const shift = input.assignments[id]?.[day]
  if (!shift) return 'Não definido'
  const meta = SHIFT_META[shift]
  return shift === 'folga' ? meta.label : `${meta.label} (${meta.hours})`
}

export function scheduleWhatsAppText(input: ScheduleExportInput) {
  const days = dates(input.weekStart)
  return [
    `Escala — ${input.unitName}`,
    `${days[0].date} a ${days[6].date}`,
    ...input.people.map((person) => [
      '', `${person.nome} · ${person.cargo}`,
      ...days.map((day) => `${day.short} ${day.date}: ${shiftLabel(input, person.id, day.index)}`),
    ].join('\n')),
  ].join('\n')
}

export function scheduleCsv(input: ScheduleExportInput) {
  const days = dates(input.weekStart)
  const rows = [
    ['Unidade', 'Colaborador', 'Cargo', ...days.map((day) => `${day.short} ${day.date}`)],
    ...input.people.map((person) => [
      input.unitName, person.nome, person.cargo,
      ...days.map((day) => shiftLabel(input, person.id, day.index)),
    ]),
  ]
  return '\uFEFF' + rows.map((row) => row.map((value) => {
    const safe = /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(value) ? `'${value}` : value
    return `"${safe.replaceAll('"', '""')}"`
  }).join(';')).join('\r\n')
}

export function scheduleExportFilename(unitName: string, weekStart: string) {
  const unit = unitName.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unidade'
  return `escala-${unit}-${weekStart}.csv`
}
