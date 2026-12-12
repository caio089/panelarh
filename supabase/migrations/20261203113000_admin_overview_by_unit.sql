-- Visão dos sócios filtrada por unidade opcional.
create or replace function public.admin_list_units(p_token text)
returns table (id uuid, name text)
language plpgsql security definer set search_path = public, private
as $$
begin
  if not private.valid_admin_session(p_token) then raise exception 'Sessão administrativa expirada. Entre novamente.'; end if;
  return query select u.id, u.name from public.units u order by u.name;
end;
$$;

create or replace function public.admin_dashboard_snapshot_range_by_unit(
  p_token text, p_from date, p_to date, p_unit_id uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'America/Fortaleza')::date;
  v_from_at timestamptz;
  v_to_exclusive_at timestamptz;
begin
  if not private.valid_admin_session(p_token) then raise exception 'Sessão administrativa expirada. Entre novamente.'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to > v_today or p_to - p_from > 365 then raise exception 'Escolha um intervalo válido de até 366 dias, sem datas futuras.'; end if;
  if p_unit_id is not null and not exists (select 1 from public.units where id = p_unit_id) then raise exception 'Unidade não encontrada.'; end if;
  v_from_at := p_from::timestamp at time zone 'America/Fortaleza';
  v_to_exclusive_at := (p_to + 1)::timestamp at time zone 'America/Fortaleza';

  return jsonb_build_object(
    'generated_at', now(), 'period_from', p_from, 'period_to', p_to,
    'candidates', (select jsonb_build_object(
      'total', count(*), 'new', count(*) filter (where c.criado_em >= v_from_at and c.criado_em < v_to_exclusive_at),
      'pending', count(*) filter (where c.status = 'pendente'), 'pending_over_7_days', count(*) filter (where c.status = 'pendente' and c.criado_em < now() - interval '7 days'),
      'interviews', count(*) filter (where c.status = 'entrevista'), 'approved', count(*) filter (where c.status = 'aprovada'),
      'rejected', count(*) filter (where c.status = 'reprovada'), 'talent_pool', count(*) filter (where c.status = 'banco')
    ) from public.candidatos c join public.vagas v on v.id = c.vaga_id where p_unit_id is null or v.unit_id = p_unit_id),
    'active_vacancies', (select count(*) from public.vagas v where v.ativa is true and (p_unit_id is null or v.unit_id = p_unit_id)),
    'activity', jsonb_build_object(
      'status_changes', (select count(*) from private.candidate_status_events e where e.changed_at >= v_from_at and e.changed_at < v_to_exclusive_at and (p_unit_id is null or e.unit_id = p_unit_id)),
      'interviews_started', (select count(*) from private.candidate_status_events e where e.next_status = 'entrevista' and e.changed_at >= v_from_at and e.changed_at < v_to_exclusive_at and (p_unit_id is null or e.unit_id = p_unit_id)),
      'decisions', (select count(*) from private.candidate_status_events e where e.next_status in ('aprovada', 'reprovada') and e.changed_at >= v_from_at and e.changed_at < v_to_exclusive_at and (p_unit_id is null or e.unit_id = p_unit_id)),
      'occurrences_recorded', (select count(*) from public.occurrences o where o.created_at >= v_from_at and o.created_at < v_to_exclusive_at and (p_unit_id is null or o.unit_id = p_unit_id)),
      'documents_registered', (select count(*) from public.personnel_documents d where d.created_at >= v_from_at and d.created_at < v_to_exclusive_at and (p_unit_id is null or d.unit_id = p_unit_id)),
      'time_reports_imported', (select count(*) from public.time_reports r where r.imported_at >= v_from_at and r.imported_at < v_to_exclusive_at and (p_unit_id is null or r.unit_id = p_unit_id))
    ),
    'occurrences', (select jsonb_build_object('absences', count(*) filter (where o.kind = 'falta'), 'warnings', count(*) filter (where o.kind = 'advertencia'), 'medical_notes', count(*) filter (where o.kind = 'atestado'), 'suspensions', count(*) filter (where o.kind = 'suspensao')) from public.occurrences o where o.occurred_on between p_from and p_to and (p_unit_id is null or o.unit_id = p_unit_id)),
    'recent_occurrences', (select coalesce(jsonb_agg(jsonb_build_object('id', recent.id, 'kind', recent.kind, 'occurred_on', recent.occurred_on, 'collaborator_name', recent.collaborator_name, 'unit_name', recent.unit_name) order by recent.occurred_on desc, recent.id), '[]'::jsonb) from (select o.id, o.kind, o.occurred_on, c.full_name as collaborator_name, u.name as unit_name from public.occurrences o join public.collaborators c on c.id = o.collaborator_id join public.units u on u.id = o.unit_id where o.occurred_on between p_from and p_to and o.kind in ('falta', 'advertencia', 'suspensao') and (p_unit_id is null or o.unit_id = p_unit_id) order by o.occurred_on desc, o.created_at desc limit 8) recent),
    'units', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name,
      'headcount', (select count(*) from public.collaborators c where c.unit_id = u.id and c.status = 'ativo'),
      'active_vacancies', (select count(*) from public.vagas v where v.unit_id = u.id and v.ativa is true),
      'new_candidates', (select count(*) from public.candidatos c join public.vagas v on v.id = c.vaga_id where v.unit_id = u.id and c.criado_em >= v_from_at and c.criado_em < v_to_exclusive_at),
      'pending', (select count(*) from public.candidatos c join public.vagas v on v.id = c.vaga_id where v.unit_id = u.id and c.status = 'pendente'),
      'interviews', (select count(*) from public.candidatos c join public.vagas v on v.id = c.vaga_id where v.unit_id = u.id and c.status = 'entrevista'),
      'absences', (select count(*) from public.occurrences o where o.unit_id = u.id and o.kind = 'falta' and o.occurred_on between p_from and p_to),
      'warnings', (select count(*) from public.occurrences o where o.unit_id = u.id and o.kind = 'advertencia' and o.occurred_on between p_from and p_to)
    ) order by u.name), '[]'::jsonb) from public.units u where p_unit_id is null or u.id = p_unit_id),
    'weekly_candidates', (select coalesce(jsonb_agg(jsonb_build_object('week_start', g.week_start::date, 'count', (select count(*) from public.candidatos c join public.vagas v on v.id = c.vaga_id where c.criado_em >= greatest(g.week_start at time zone 'America/Fortaleza', v_from_at) and c.criado_em < least((g.week_start + interval '7 days') at time zone 'America/Fortaleza', v_to_exclusive_at) and (p_unit_id is null or v.unit_id = p_unit_id))) order by g.week_start), '[]'::jsonb) from generate_series(date_trunc('week', p_from::timestamp), date_trunc('week', p_to::timestamp), interval '7 days') as g(week_start))
  );
end;
$$;

revoke all on function public.admin_list_units(text) from public;
revoke all on function public.admin_dashboard_snapshot_range_by_unit(text, date, date, uuid) from public;
grant execute on function public.admin_list_units(text) to anon, authenticated;
grant execute on function public.admin_dashboard_snapshot_range_by_unit(text, date, date, uuid) to anon, authenticated;
