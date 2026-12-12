import { callTimeStaff } from './timeReportsDb'

export type TimeOffType = 'folga_mensal' | 'compensacao_feriado'

export interface TimeOffEntry {
  id: string
  collaborator_id: string
  collaborator_name: string
  unit_id: string
  unit_name: string
  entry_type: TimeOffType
  off_date: string
  holiday_date: string | null
  is_purchased: boolean
  notes: string
  created_at: string
}

export interface WorkedHoliday {
  collaborator_id: string
  collaborator_name: string
  unit_id: string
  unit_name: string
  holiday_date: string
  off_date: string | null
}

export interface TimeOffInput {
  collaboratorId: string
  type: TimeOffType
  date: string
  holidayDate: string | null
  purchased: boolean
  notes: string
}

export const listTimeOff = () => callTimeStaff<TimeOffEntry[]>('rh_list_time_off', {})
export const listWorkedHolidays = () => callTimeStaff<WorkedHoliday[]>('rh_list_worked_holidays', {})
export const recordWorkedHoliday = (collaboratorId: string, holidayDate: string) =>
  callTimeStaff<null>('rh_record_worked_holiday', { p_collaborator_id: collaboratorId, p_holiday_date: holidayDate })
export const createTimeOff = (input: TimeOffInput) =>
  callTimeStaff<string>('rh_create_time_off', {
    p_collaborator_id: input.collaboratorId, p_entry_type: input.type, p_off_date: input.date,
    p_is_purchased: input.purchased, p_notes: input.notes, p_holiday_date: input.holidayDate,
  })
export const deleteTimeOff = (id: string) => callTimeStaff<null>('rh_delete_time_off', { p_time_off_id: id })
export const bulkCreateTimeOff = (entries: TimeOffInput[]) =>
  callTimeStaff<number>('rh_bulk_create_time_off', {
    p_entries: entries.map((entry) => ({
      collaborator_id: entry.collaboratorId, entry_type: entry.type, off_date: entry.date,
      is_purchased: entry.purchased, notes: entry.notes, holiday_date: entry.holidayDate,
    })),
  })
