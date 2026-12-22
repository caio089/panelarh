-- Ponte PanelaRH -> FinanceiroPV. Segredo fica no Vault; cliente nunca lê salário nem a chave da ponte.

create extension if not exists unaccent with schema extensions;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create or replace function private.brl_to_cents(p_value text)
returns integer
language plpgsql
immutable
as $$
declare
  v text;
begin
  v := regexp_replace(coalesce(p_value, ''), '[^0-9,.-]', '', 'g');
  if v is null or btrim(v) = '' then return null; end if;
  if v ~ ',\d{1,2}$' then
    v := replace(replace(v, '.', ''), ',', '.');
  else
    v := replace(v, ',', '');
  end if;
  if v ~ '^-?[0-9]+(\.[0-9]+)?$' then
    return round(v::numeric * 100)::integer;
  end if;
  return null;
end;
$$;

create or replace function private.assert_rh_finance_staff(p_token text)
returns void
language plpgsql
stable
set search_path = public, private
as $$
begin
  if coalesce(private.valid_rh_session(p_token), false)
     or coalesce(private.valid_admin_session(p_token), false) then
    return;
  end if;
  raise exception 'Sem permissão para dados financeiros.';
end;
$$;

create or replace function public.rh_bridge_secret()
returns text
language sql
security definer
set search_path = vault, public
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = 'rh_bridge_secret'
  order by created_at desc
  limit 1;
$$;

create or replace function public.rh_finance_cron_secret()
returns text
language sql
security definer
set search_path = vault, public
as $$
  select decrypted_secret
  from vault.decrypted_secrets
  where name = 'rh_finance_cron_secret'
  order by created_at desc
  limit 1;
$$;

create or replace function private.rh_finance_collaborators_json()
returns jsonb
language sql
stable
set search_path = public
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
      'rh_id', c.id,
      'full_name', c.full_name,
      'job_title', c.job_title,
      'unit_name', u.name,
      'status', c.status,
      'shift_preference', c.shift_preference
    ) order by u.name, c.full_name)
    from public.collaborators c
    join public.units u on u.id = c.unit_id
  ), '[]'::jsonb);
$$;

create or replace function public.rh_finance_collaborators_payload(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
begin
  perform private.assert_rh_finance_staff(p_token);
  return private.rh_finance_collaborators_json();
end;
$$;

create or replace function public.rh_finance_collaborators_payload_cron()
returns jsonb
language sql
security definer
set search_path = public, private
as $$
  select private.rh_finance_collaborators_json();
$$;

create or replace function public.rh_finance_people(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
begin
  perform private.assert_rh_finance_staff(p_token);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id,
      'full_name', c.full_name,
      'unit_name', u.name,
      'job_title', c.job_title,
      'salary_cents', coalesce(pd.salary_cents, private.brl_to_cents(c.contractual_salary), 0)
    ) order by c.full_name)
    from public.collaborators c
    join public.units u on u.id = c.unit_id
    left join public.personal_data pd on pd.collaborator_id = c.id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.rh_finance_payroll_payload(p_token text, p_month text)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_start date;
  v_next date;
begin
  perform private.assert_rh_finance_staff(p_token);
  if p_month is null or p_month !~ '^\d{4}-\d{2}$' then
    raise exception 'Informe o mês no formato AAAA-MM.';
  end if;
  v_start := (p_month || '-01')::date;
  v_next := (v_start + interval '1 month')::date;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'rh_collaborator_id', c.id,
      'full_name', c.full_name,
      'unit_name', u.name,
      'job_title', c.job_title,
      'salary_cents', coalesce(pd.salary_cents, private.brl_to_cents(c.contractual_salary), 0),
      'bank_details', case
        when pd.bank_details is not null and pd.bank_details ~ '^\s*\{'
          then coalesce(pd.bank_details::jsonb, '{}'::jsonb) - 'cpf' - 'pix' - 'pix_key'
        else '{}'::jsonb
      end,
      'purchased_time_off_count', (
        select count(*)::int from public.collaborator_time_off t
        where t.collaborator_id = c.id and t.is_purchased and t.off_date >= v_start and t.off_date < v_next
      ),
      'worked_holidays_count', (
        select count(*)::int from public.collaborator_worked_holidays h
        where h.collaborator_id = c.id and h.holiday_date >= v_start and h.holiday_date < v_next
      ),
      'medical_leaves_count', (
        select count(*)::int from public.medical_leave_records m
        where m.collaborator_id = c.id
          and m.status in ('em_analise', 'aprovado', 'encerrado')
          and m.starts_on < v_next and m.ends_on >= v_start
      ) + (
        select count(*)::int from public.occurrences o
        where o.collaborator_id = c.id and o.kind = 'atestado'
          and o.occurred_on >= v_start and o.occurred_on < v_next
      )
    ) order by u.name, c.full_name)
    from public.collaborators c
    join public.units u on u.id = c.unit_id
    left join public.personal_data pd on pd.collaborator_id = c.id
    where c.status = 'ativo'
  ), '[]'::jsonb);
end;
$$;

create or replace function public.rh_finance_absences_month(p_token text, p_month text)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_start date;
  v_next date;
begin
  perform private.assert_rh_finance_staff(p_token);
  if p_month is null or p_month !~ '^\d{4}-\d{2}$' then
    raise exception 'Informe o mês no formato AAAA-MM.';
  end if;
  v_start := (p_month || '-01')::date;
  v_next := (v_start + interval '1 month')::date;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'unit_id', u.id,
      'unit_name', u.name,
      'faltas', (
        select count(*)::int from public.occurrences o
        where o.unit_id = u.id and o.kind = 'falta' and o.occurred_on >= v_start and o.occurred_on < v_next
      ),
      'atestados', (
        select count(*)::int from public.occurrences o
        where o.unit_id = u.id and o.kind = 'atestado' and o.occurred_on >= v_start and o.occurred_on < v_next
      ),
      'afastamentos', (
        select count(*)::int from public.medical_leave_records m
        where m.unit_id = u.id
          and m.status in ('em_analise', 'aprovado', 'encerrado')
          and m.starts_on < v_next and m.ends_on >= v_start
      ),
      'pontos_lancados', (
        select count(*)::int from public.time_entries t
        where t.unit_id = u.id and t.work_date >= v_start and t.work_date < v_next
      )
    ) order by u.name)
    from public.units u
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.rh_bridge_secret() from public, anon, authenticated;
revoke all on function public.rh_finance_cron_secret() from public, anon, authenticated;
revoke all on function public.rh_finance_collaborators_payload(text) from public;
revoke all on function public.rh_finance_collaborators_payload_cron() from public, anon, authenticated;
revoke all on function private.rh_finance_collaborators_json() from public, anon, authenticated;
revoke all on function public.rh_finance_people(text) from public;
revoke all on function public.rh_finance_payroll_payload(text, text) from public;
revoke all on function public.rh_finance_absences_month(text, text) from public;
revoke all on function private.brl_to_cents(text) from public, anon, authenticated;
revoke all on function private.assert_rh_finance_staff(text) from public, anon, authenticated;

grant execute on function public.rh_bridge_secret() to service_role;
grant execute on function public.rh_finance_cron_secret() to service_role;
grant execute on function public.rh_finance_collaborators_payload(text) to anon, authenticated, service_role;
grant execute on function public.rh_finance_collaborators_payload_cron() to service_role;
grant execute on function public.rh_finance_people(text) to anon, authenticated, service_role;
grant execute on function public.rh_finance_payroll_payload(text, text) to anon, authenticated, service_role;
grant execute on function public.rh_finance_absences_month(text, text) to anon, authenticated, service_role;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'rh_finance_cron_secret') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'rh_finance_cron_secret',
      'Autenticação interna do cron da ponte RH-Financeiro'
    );
  end if;
end $$;

create or replace function private.request_finance_collaborator_sync()
returns void
language plpgsql
security definer
set search_path = public, private, net, vault, extensions
as $$
declare
  v_cron text;
begin
  select decrypted_secret into v_cron
  from vault.decrypted_secrets
  where name = 'rh_finance_cron_secret'
  order by created_at desc
  limit 1;
  if v_cron is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://pbyimrsfgnqrdmkojvdr.supabase.co/functions/v1/rh-finance-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBieWltcnNmZ25xcmRta29qdmRyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE4NDE3NTYsImV4cCI6MjEwNzQxNzc1Nn0.ZcklcnrnV6mjdGAdJwxtYUgz0o9Tr3uANe8ZQGxTH1A',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBieWltcnNmZ25xcmRta29qdmRyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE4NDE3NTYsImV4cCI6MjEwNzQxNzc1Nn0.ZcklcnrnV6mjdGAdJwxtYUgz0o9Tr3uANe8ZQGxTH1A',
      'x-cron-secret', v_cron
    ),
    body := '{"action":"sync_collaborators"}'::jsonb,
    timeout_milliseconds := 8000
  );
exception
  when others then
    null;
end;
$$;

create or replace function private.rh_finance_request_collaborator_sync()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  perform private.request_finance_collaborator_sync();
  return null;
end;
$$;

drop trigger if exists rh_finance_sync_collaborators on public.collaborators;
create trigger rh_finance_sync_collaborators
  after insert or update of full_name, job_title, unit_id, status, shift_preference
  on public.collaborators
  for each statement
  execute function private.rh_finance_request_collaborator_sync();

do $$
begin
  perform cron.unschedule('rh-finance-collaborators-daily');
exception when others then
  null;
end $$;

select cron.schedule(
  'rh-finance-collaborators-daily',
  '0 5 * * *',
  $job$
  select private.request_finance_collaborator_sync();
  $job$
);
