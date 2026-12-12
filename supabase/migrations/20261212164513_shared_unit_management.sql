-- Keep existing links stable when the original houses are renamed.
alter table public.units add column legacy_key text unique;

with original_houses as (
  select distinct on (lower(btrim(name)))
    id, 'unit-' || lower(btrim(name)) as legacy_key
  from public.units
  where lower(btrim(name)) in ('dirceu', 'promorar', 'mocambinho')
  order by lower(btrim(name)), created_at, id
)
update public.units u
set legacy_key = h.legacy_key
from original_houses h
where u.id = h.id;

create index units_normalized_name_idx on public.units (lower(btrim(name)));

create function private.require_unit_staff(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.valid_admin_session(p_token) and not private.valid_rh_session(p_token) then
    raise exception 'Sessão expirada. Entre novamente.' using errcode = '42501';
  end if;
end;
$$;

create function private.resolve_shared_unit(p_unit_id text)
returns uuid language sql stable set search_path = '' as $$
  select u.id from public.units u
  where u.legacy_key = p_unit_id
    or u.id = case when p_unit_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_unit_id::uuid end
$$;

create function public.staff_create_shared_unit(p_token text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  perform private.require_unit_staff(p_token);
  if v_name = '' or char_length(v_name) > 120 then
    raise exception 'Informe um nome de unidade de até 120 caracteres.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('shared_unit_name:' || lower(v_name), 0));
  if exists (select 1 from public.units u where lower(btrim(u.name)) = lower(v_name)) then
    raise exception 'Já existe uma unidade com esse nome.';
  end if;
  insert into public.units (name) values (v_name) returning id into v_id;
  return jsonb_build_object('id', v_id, 'name', v_name);
end;
$$;

create function public.admin_update_shared_unit(p_token text, p_unit_id text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
  v_key text;
begin
  if not private.valid_admin_session(p_token) then
    raise exception 'Sessão administrativa expirada. Entre novamente.' using errcode = '42501';
  end if;
  if v_name = '' or char_length(v_name) > 120 then
    raise exception 'Informe um nome de unidade de até 120 caracteres.';
  end if;
  v_id := private.resolve_shared_unit(p_unit_id);
  perform pg_advisory_xact_lock(hashtextextended('shared_unit_name:' || lower(v_name), 0));
  if exists (select 1 from public.units u where u.id <> v_id and lower(btrim(u.name)) = lower(v_name)) then
    raise exception 'Já existe uma unidade com esse nome.';
  end if;
  update public.units u set name = v_name where u.id = v_id
  returning coalesce(u.legacy_key, u.id::text) into v_key;
  if not found then raise exception 'Unidade não encontrada.'; end if;
  return jsonb_build_object('id', v_key, 'name', v_name);
end;
$$;

create function public.admin_delete_shared_unit(p_token text, p_unit_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.valid_admin_session(p_token) then
    raise exception 'Sessão administrativa expirada. Entre novamente.' using errcode = '42501';
  end if;
  v_id := private.resolve_shared_unit(p_unit_id);
  perform 1 from public.units u where u.id = v_id for update;
  if not found then raise exception 'Unidade não encontrada.'; end if;
  if exists (select 1 from public.collaborators c where c.unit_id = v_id)
    or exists (select 1 from public.occurrences o where o.unit_id = v_id) then
    raise exception 'Esta unidade tem colaboradores ou ocorrências e não pode ser excluída.';
  end if;
  delete from public.units u where u.id = v_id;
exception when foreign_key_violation then
  raise exception 'Esta unidade tem registros vinculados e não pode ser excluída.';
end;
$$;

create function public.staff_unit_people_snapshot(p_token text, p_unit_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.require_unit_staff(p_token);
  v_id := private.resolve_shared_unit(p_unit_id);
  if v_id is null then raise exception 'Unidade não encontrada.'; end if;
  return jsonb_build_object(
    'unit_id', v_id,
    'unit_name', (select u.name from public.units u where u.id = v_id),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'full_name', c.full_name, 'job_title', c.job_title, 'status', c.status
      ) order by c.status, c.full_name, c.id)
      from public.collaborators c where c.unit_id = v_id
    ), '[]'::jsonb)
  );
end;
$$;

create table private.unit_week_schedules (
  unit_id uuid not null references public.units (id) on delete restrict,
  week_start date not null check (extract(isodow from week_start) = 1),
  assignments jsonb not null check (jsonb_typeof(assignments) = 'object'),
  source text not null check (source in ('manual', 'ia')),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (unit_id, week_start)
);

alter table private.unit_week_schedules enable row level security;
revoke all on table private.unit_week_schedules from public, anon, authenticated;

create function public.staff_load_unit_schedules(p_token text, p_unit_id text, p_week_start date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.require_unit_staff(p_token);
  v_id := private.resolve_shared_unit(p_unit_id);
  if v_id is null then raise exception 'Unidade não encontrada.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'unitId', p_unit_id, 'weekStart', s.week_start,
      'assignments', s.assignments, 'origem', s.source, 'atualizadaEm', s.updated_at
    ) order by s.week_start desc)
    from private.unit_week_schedules s
    where s.unit_id = v_id and s.week_start between p_week_start - 14 and p_week_start
  ), '[]'::jsonb);
end;
$$;

create function public.staff_save_unit_schedule(
  p_token text, p_unit_id text, p_week_start date, p_assignments jsonb,
  p_source text, p_expected_at timestamptz
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_updated_at timestamptz;
  v_saved_assignments jsonb;
begin
  perform private.require_unit_staff(p_token);
  v_id := private.resolve_shared_unit(p_unit_id);
  if v_id is null then raise exception 'Unidade não encontrada.'; end if;
  if jsonb_typeof(p_assignments) is distinct from 'object' then
    raise exception 'Turnos inválidos.';
  end if;
  if exists (
    select 1
    from jsonb_each(p_assignments) a
    left join public.collaborators c on c.id = case
      when a.key ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then a.key::uuid end
      and c.unit_id = v_id and c.status = 'ativo'
    where c.id is null or case
      when jsonb_typeof(a.value) <> 'array' then true
      else jsonb_array_length(a.value) <> 7
        or exists (
          select 1 from jsonb_array_elements(a.value) as shift(code)
          where shift.code not in ('null'::jsonb, '"manha"'::jsonb, '"tarde"'::jsonb, '"folga"'::jsonb)
        )
      end
  ) then
    raise exception 'A equipe ou os turnos da escala são inválidos. Atualize a página e tente novamente.';
  end if;

  if p_expected_at is null then
    insert into private.unit_week_schedules (unit_id, week_start, assignments, source)
    values (v_id, p_week_start, p_assignments, p_source)
    on conflict (unit_id, week_start) do nothing
    returning updated_at, assignments into v_updated_at, v_saved_assignments;
  else
    update private.unit_week_schedules s
      set assignments = s.assignments || p_assignments, source = p_source, updated_at = clock_timestamp()
      where s.unit_id = v_id and s.week_start = p_week_start and s.updated_at = p_expected_at
      returning s.updated_at, s.assignments into v_updated_at, v_saved_assignments;
  end if;
  if not found then
    raise exception 'A escala foi atualizada em outra sessão. Recarregue a semana antes de salvar.';
  end if;
  return jsonb_build_object(
    'unitId', p_unit_id, 'weekStart', p_week_start, 'assignments', v_saved_assignments,
    'origem', p_source, 'atualizadaEm', v_updated_at
  );
end;
$$;

create index occurrences_monthly_operational_idx on public.occurrences (occurred_on, unit_id, collaborator_id)
where kind in ('falta', 'atestado', 'suspensao');

create function public.staff_monthly_occurrences(p_token text, p_month date)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_unit_staff(p_token);
  if p_month is null or extract(day from p_month) <> 1 then
    raise exception 'Informe o primeiro dia do mês de referência.';
  end if;

  return (
    with counted as (
      select o.unit_id, o.collaborator_id,
        count(*) filter (where o.kind = 'falta') as absences,
        count(*) filter (where o.kind = 'atestado') as medical_notes,
        count(*) filter (where o.kind = 'suspensao') as suspensions
      from public.occurrences o
      where o.occurred_on >= p_month
        and o.occurred_on < p_month + interval '1 month'
        and o.kind in ('falta', 'atestado', 'suspensao')
      group by o.unit_id, o.collaborator_id
    ), people_by_unit as (
      select counts.unit_id, jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.full_name,
        'absences', counts.absences, 'medicalNotes', counts.medical_notes, 'suspensions', counts.suspensions
      ) order by c.full_name, c.id) as people
      from counted counts
      join public.collaborators c on c.id = counts.collaborator_id
      group by counts.unit_id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'name', u.name, 'people', coalesce(p.people, '[]'::jsonb)
    ) order by u.name, u.id), '[]'::jsonb)
    from public.units u
    left join people_by_unit p on p.unit_id = u.id
  );
end;
$$;

-- Preserve the existing owner snapshot and enrich each unit from the full period.
create function public.admin_dashboard_snapshot_with_occurrence_counts(
  p_token text, p_from date, p_to date, p_unit_id uuid default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_snapshot jsonb := public.admin_dashboard_snapshot_range_by_unit(p_token, p_from, p_to, p_unit_id);
begin
  return jsonb_set(v_snapshot, '{units}', (
    with counts as (
      select o.unit_id,
        count(*) filter (where o.kind = 'atestado') as medical_notes,
        count(*) filter (where o.kind = 'suspensao') as suspensions,
        count(distinct o.collaborator_id) filter (where o.kind = 'falta') as people_with_absences,
        count(distinct o.collaborator_id) filter (where o.kind = 'atestado') as people_with_medical_notes,
        count(distinct o.collaborator_id) filter (where o.kind = 'suspensao') as people_with_suspensions
      from public.occurrences o
      where o.occurred_on between p_from and p_to
        and o.kind in ('falta', 'atestado', 'suspensao')
        and (p_unit_id is null or o.unit_id = p_unit_id)
      group by o.unit_id
    )
    select coalesce(jsonb_agg(unit.info || jsonb_build_object(
      'medical_notes', coalesce(c.medical_notes, 0),
      'suspensions', coalesce(c.suspensions, 0),
      'people_with_absences', coalesce(c.people_with_absences, 0),
      'people_with_medical_notes', coalesce(c.people_with_medical_notes, 0),
      'people_with_suspensions', coalesce(c.people_with_suspensions, 0)
    ) order by unit.position), '[]'::jsonb)
    from jsonb_array_elements(v_snapshot->'units') with ordinality as unit(info, position)
    left join counts c on c.unit_id = (unit.info->>'id')::uuid
  ));
end;
$$;

revoke all on function private.require_unit_staff(text), private.resolve_shared_unit(text) from public, anon, authenticated;
revoke all on function
  public.staff_create_shared_unit(text, text),
  public.admin_update_shared_unit(text, text, text),
  public.admin_delete_shared_unit(text, text),
  public.staff_unit_people_snapshot(text, text),
  public.staff_load_unit_schedules(text, text, date),
  public.staff_save_unit_schedule(text, text, date, jsonb, text, timestamptz),
  public.staff_monthly_occurrences(text, date),
  public.admin_dashboard_snapshot_with_occurrence_counts(text, date, date, uuid)
from public;

grant execute on function
  public.staff_create_shared_unit(text, text),
  public.admin_update_shared_unit(text, text, text),
  public.admin_delete_shared_unit(text, text),
  public.staff_unit_people_snapshot(text, text),
  public.staff_load_unit_schedules(text, text, date),
  public.staff_save_unit_schedule(text, text, date, jsonb, text, timestamptz),
  public.staff_monthly_occurrences(text, date),
  public.admin_dashboard_snapshot_with_occurrence_counts(text, date, date, uuid)
to anon, authenticated;
