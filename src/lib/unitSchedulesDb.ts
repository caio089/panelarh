import type { EscalaSemana, ScheduleAssignments } from '@/features/gestao/types'
import { callUnitStaff } from '@/lib/unitsDb'

export const loadUnitSchedules = (unitId: string, weekStart: string) =>
  callUnitStaff<EscalaSemana[]>('staff_load_unit_schedules', { p_unit_id: unitId, p_week_start: weekStart })

export const saveUnitSchedule = (
  unitId: string,
  weekStart: string,
  assignments: ScheduleAssignments,
  source: EscalaSemana['origem'],
  expectedAt: string | null,
) => callUnitStaff<EscalaSemana>('staff_save_unit_schedule', {
  p_unit_id: unitId,
  p_week_start: weekStart,
  p_assignments: assignments,
  p_source: source,
  p_expected_at: expectedAt,
})
