import { callUnitStaff } from '@/lib/unitsDb'

export interface AdminUnitPerson {
  id: string
  full_name: string
  job_title: string
  status: 'ativo' | 'inativo'
}

interface AdminUnitPeopleSnapshot {
  unit_id: string
  unit_name: string
  people: AdminUnitPerson[]
}

export const loadAdminUnitPeople = (unitId: string) =>
  callUnitStaff<AdminUnitPeopleSnapshot>('staff_unit_people_snapshot', { p_unit_id: unitId })
