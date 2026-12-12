create function private.require_time_staff(p_token text)
returns void
language plpgsql set search_path = ''
as $$
begin
  if not private.valid_rh_session(p_token) and not private.valid_admin_session(p_token) then
    raise exception 'Sua sessão expirou. Entre novamente.';
  end if;
end;
$$;
revoke all on function private.require_time_staff(text) from public, anon, authenticated;

create function public.staff_time_collaborators(p_token text)
returns table (
  id uuid, unit_id uuid, unit_name text, full_name text, job_title text, status text
)
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_time_staff(p_token);
  return query
  select c.id, c.unit_id, u.name, c.full_name, c.job_title, c.status
  from public.collaborators c
  join public.units u on u.id = c.unit_id
  order by c.full_name;
end;
$$;

create function public.staff_time_units(p_token text)
returns table (id uuid, name text)
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_time_staff(p_token);
  return query select u.id, u.name from public.units u order by u.name;
end;
$$;

revoke all on function public.staff_time_collaborators(text) from public;
revoke all on function public.staff_time_units(text) from public;
grant execute on function public.staff_time_collaborators(text) to anon, authenticated;
grant execute on function public.staff_time_units(text) to anon, authenticated;

create table public.collaborator_worked_holidays (
  collaborator_id uuid not null references public.collaborators (id) on delete cascade,
  unit_id uuid not null references public.units (id),
  holiday_date date not null,
  primary key (collaborator_id, holiday_date)
);

create index collaborator_worked_holidays_unit_idx on public.collaborator_worked_holidays (unit_id);
create index collaborator_worked_holidays_date_idx on public.collaborator_worked_holidays (holiday_date desc);
alter table public.collaborator_worked_holidays enable row level security;
revoke all on table public.collaborator_worked_holidays from public, anon, authenticated;

alter table public.collaborator_time_off
  add column holiday_date date,
  add constraint collaborator_time_off_worked_holiday_fk
    foreign key (collaborator_id, holiday_date)
    references public.collaborator_worked_holidays (collaborator_id, holiday_date),
  add constraint collaborator_time_off_holiday_order_check
    check (holiday_date is null or (entry_type = 'compensacao_feriado' and not is_purchased and off_date > holiday_date));

create unique index collaborator_time_off_holiday_idx
  on public.collaborator_time_off (collaborator_id, holiday_date)
  where holiday_date is not null;

create unique index collaborator_time_off_holiday_off_date_idx
  on public.collaborator_time_off (collaborator_id, off_date)
  where holiday_date is not null;

create function public.rh_list_worked_holidays(p_token text)
returns table (
  collaborator_id uuid, collaborator_name text, unit_id uuid, unit_name text, holiday_date date, off_date date
)
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_time_staff(p_token);
  return query
    select h.collaborator_id, c.full_name, h.unit_id, u.name, h.holiday_date, t.off_date
    from public.collaborator_worked_holidays h
    join public.collaborators c on c.id = h.collaborator_id
    join public.units u on u.id = h.unit_id
    left join public.collaborator_time_off t
      on t.collaborator_id = h.collaborator_id and t.holiday_date = h.holiday_date
    order by h.holiday_date desc, c.full_name;
end;
$$;

create function public.rh_record_worked_holiday(p_token text, p_collaborator_id uuid, p_holiday_date date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_unit_id uuid;
begin
  perform private.require_time_staff(p_token);
  if p_holiday_date is null or not isfinite(p_holiday_date) or p_holiday_date > (now() at time zone 'America/Fortaleza')::date then
    raise exception 'Informe a data de um feriado já trabalhado.';
  end if;
  select unit_id into v_unit_id from public.collaborators where id = p_collaborator_id;
  if v_unit_id is null then raise exception 'Selecione um colaborador.'; end if;
  insert into public.collaborator_worked_holidays (collaborator_id, unit_id, holiday_date)
  values (p_collaborator_id, v_unit_id, p_holiday_date)
  on conflict (collaborator_id, holiday_date) do nothing;
end;
$$;

drop function public.rh_list_time_off(text);
create function public.rh_list_time_off(p_token text)
returns table (
  id uuid, collaborator_id uuid, collaborator_name text, unit_id uuid, unit_name text,
  entry_type text, off_date date, is_purchased boolean, notes text, created_at timestamptz, holiday_date date
)
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_time_staff(p_token);
  return query
    select t.id, t.collaborator_id, c.full_name, t.unit_id, u.name, t.entry_type, t.off_date, t.is_purchased, t.notes, t.created_at, t.holiday_date
    from public.collaborator_time_off t
    join public.collaborators c on c.id = t.collaborator_id
    join public.units u on u.id = t.unit_id
    order by t.off_date desc, c.full_name;
end;
$$;

create function private.insert_rh_time_off(
  p_collaborator_id uuid, p_entry_type text, p_off_date date,
  p_is_purchased boolean, p_notes text, p_holiday_date date
) returns uuid
language plpgsql set search_path = ''
as $$
declare v_id uuid; v_unit_id uuid;
begin
  select unit_id into v_unit_id from public.collaborators where id = p_collaborator_id and status = 'ativo';
  if v_unit_id is null then raise exception 'Selecione um colaborador ativo.'; end if;
  if p_entry_type is null or p_entry_type not in ('folga_mensal', 'compensacao_feriado') or p_off_date is null or not isfinite(p_off_date) then
    raise exception 'Informe o tipo e a data da folga.';
  end if;
  if char_length(coalesce(p_notes, '')) > 500 then raise exception 'A observação pode ter até 500 caracteres.'; end if;
  if p_entry_type = 'compensacao_feriado' then
    if p_holiday_date is null or p_off_date <= p_holiday_date or coalesce(p_is_purchased, false) then
      raise exception 'Informe o feriado trabalhado e uma data posterior para a folga compensatória.';
    end if;
    if not exists (
      select 1 from public.collaborator_worked_holidays where collaborator_id = p_collaborator_id and holiday_date = p_holiday_date
    ) then raise exception 'Registre o feriado trabalhado deste colaborador antes de lançar a compensação.'; end if;
  elsif p_holiday_date is not null then
    raise exception 'Vincule o feriado trabalhado somente a uma compensação de feriado.';
  end if;

  insert into public.collaborator_time_off (collaborator_id, unit_id, entry_type, off_date, is_purchased, notes, holiday_date)
  values (p_collaborator_id, v_unit_id, p_entry_type, p_off_date, coalesce(p_is_purchased, false), btrim(coalesce(p_notes, '')), p_holiday_date)
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'Já existe uma compensação para este feriado ou nesta data de folga.';
end;
$$;

drop function public.rh_create_time_off(text, uuid, text, date, boolean, text);
create function public.rh_create_time_off(
  p_token text, p_collaborator_id uuid, p_entry_type text, p_off_date date,
  p_is_purchased boolean default false, p_notes text default '', p_holiday_date date default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_time_staff(p_token);
  return private.insert_rh_time_off(p_collaborator_id, p_entry_type, p_off_date, p_is_purchased, p_notes, p_holiday_date);
end;
$$;

create or replace function public.rh_bulk_create_time_off(p_token text, p_entries jsonb)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare v_entry jsonb; v_count integer := 0;
begin
  perform private.require_time_staff(p_token);
  if jsonb_typeof(p_entries) is distinct from 'array' then raise exception 'Não há lançamentos para importar.'; end if;
  if jsonb_array_length(p_entries) = 0 then raise exception 'Não há lançamentos para importar.'; end if;

  for v_entry in select value from jsonb_array_elements(p_entries)
  loop
    perform private.insert_rh_time_off(
      nullif(v_entry->>'collaborator_id', '')::uuid,
      v_entry->>'entry_type',
      nullif(v_entry->>'off_date', '')::date,
      (v_entry->>'is_purchased')::boolean,
      v_entry->>'notes',
      nullif(v_entry->>'holiday_date', '')::date
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function private.insert_rh_time_off(uuid, text, date, boolean, text, date) from public, anon, authenticated;
revoke all on function public.rh_list_worked_holidays(text) from public;
revoke all on function public.rh_record_worked_holiday(text, uuid, date) from public;
revoke all on function public.rh_list_time_off(text) from public;
revoke all on function public.rh_create_time_off(text, uuid, text, date, boolean, text, date) from public;
revoke all on function public.rh_bulk_create_time_off(text, jsonb) from public;
grant execute on function public.rh_list_worked_holidays(text) to anon, authenticated;
grant execute on function public.rh_record_worked_holiday(text, uuid, date) to anon, authenticated;
grant execute on function public.rh_list_time_off(text) to anon, authenticated;
grant execute on function public.rh_create_time_off(text, uuid, text, date, boolean, text, date) to anon, authenticated;
grant execute on function public.rh_bulk_create_time_off(text, jsonb) to anon, authenticated;

create or replace function public.rh_list_time_reports(p_token text, p_unit_id uuid)
returns jsonb language plpgsql security definer set search_path = public, private as $$
begin
  perform private.require_time_staff(p_token);
  if not exists (select 1 from public.units where id = p_unit_id) then raise exception 'Unidade inválida.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.period_to desc, r.imported_at desc)
    from public.time_reports r where r.unit_id = p_unit_id), '[]'::jsonb);
end;
$$;

create or replace function public.rh_save_time_report(
  p_token text, p_unit_id uuid, p_kind text, p_from date, p_to date,
  p_company text, p_filename text, p_people jsonb
) returns uuid language plpgsql security definer set search_path = public, private as $$
declare v_id uuid; v_person jsonb; v_collaborator uuid;
begin
  perform private.require_time_staff(p_token);
  if not exists (select 1 from public.units where id = p_unit_id) then raise exception 'Unidade inválida.'; end if;
  if p_kind not in ('espelho', 'banco') or p_from is null or p_to is null
    or p_to < p_from or p_to > p_from + 92 then raise exception 'Tipo ou período inválido.'; end if;
  if length(btrim(coalesce(p_company, ''))) not between 2 and 160
    or length(btrim(coalesce(p_filename, ''))) not between 1 and 200 then raise exception 'Origem inválida.'; end if;
  if jsonb_typeof(p_people) <> 'array' or jsonb_array_length(p_people) not between 1 and 200
    or length(p_people::text) > 250000 then raise exception 'Dados do relatório inválidos.'; end if;
  for v_person in select value from jsonb_array_elements(p_people) loop
    if jsonb_typeof(v_person) <> 'object'
      or length(btrim(coalesce(v_person->>'sourceName', ''))) not between 2 and 160
      or jsonb_typeof(v_person->'days') <> 'array' then raise exception 'Colaborador do relatório inválido.'; end if;
    if nullif(v_person->>'collaboratorId', '') is not null then
      begin v_collaborator := (v_person->>'collaboratorId')::uuid;
      exception when invalid_text_representation then raise exception 'Vínculo de colaborador inválido.'; end;
      if not exists (select 1 from public.collaborators c where c.id = v_collaborator and c.unit_id = p_unit_id)
        then raise exception 'Colaborador não pertence à unidade.'; end if;
    end if;
  end loop;
  insert into public.time_reports (unit_id, kind, period_from, period_to, company_name, source_file, people)
  values (p_unit_id, p_kind, p_from, p_to, btrim(p_company), btrim(p_filename), p_people)
  on conflict (unit_id, kind, period_from, period_to) do update
    set company_name = excluded.company_name, source_file = excluded.source_file,
        people = excluded.people, imported_at = now()
  returning id into v_id;
  return v_id;
end;
$$;
create or replace function public.rh_delete_time_off(p_token text, p_time_off_id uuid)
returns void
language plpgsql security definer set search_path = public, private
as $$
begin
  perform private.require_time_staff(p_token);
  delete from public.collaborator_time_off where id = p_time_off_id;
  if not found then raise exception 'Lançamento não encontrado.'; end if;
end;
$$;
