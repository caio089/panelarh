-- Isola documentos da casa: cliente não lê a tabela; só o dono recebe o caminho do próprio arquivo.

alter table public.personnel_documents enable row level security;
alter table public.personnel_documents force row level security;

revoke all on table public.personnel_documents from anon, authenticated, public;

create or replace function public.house_document_path(p_token text, p_document_id uuid)
returns text
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_account public.house_accounts;
  v_path text;
begin
  v_account := private.require_house_account(p_token);
  if p_document_id is null then
    raise exception 'Documento não encontrado.';
  end if;

  select d.storage_path
    into v_path
  from public.personnel_documents d
  where d.id = p_document_id
    and d.collaborator_id = v_account.collaborator_id
    and d.status = 'disponivel'
    and d.storage_path is not null
    and char_length(d.storage_path) between 1 and 500;

  if v_path is null then
    raise exception 'Documento não encontrado.';
  end if;

  return v_path;
end;
$$;

comment on function public.house_document_path(text, uuid) is
  'Devolve o storage_path só do documento do colaborador autenticado na sessão da casa.';

create or replace function public.house_my_desk(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_account public.house_accounts;
  v_name text;
  v_title text;
  v_unit text;
begin
  v_account := private.require_house_account(p_token);
  select c.full_name, c.job_title, u.name
    into v_name, v_title, v_unit
  from public.collaborators c
  join public.units u on u.id = c.unit_id
  where c.id = v_account.collaborator_id;

  return jsonb_build_object(
    'full_name', coalesce(v_name, 'Colaborador'),
    'job_title', coalesce(v_title, ''),
    'unit_name', coalesce(v_unit, ''),
    'role', v_account.role,
    'documentos_pendentes', (
      select count(*) from public.personnel_documents d
      where d.collaborator_id = v_account.collaborator_id and d.status = 'pendente'
    ),
    'documentos_disponiveis', (
      select count(*) from public.personnel_documents d
      where d.collaborator_id = v_account.collaborator_id and d.status = 'disponivel'
    ),
    'documentos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'kind', d.kind,
        'status', d.status,
        'file_name', case when d.status = 'disponivel' then d.file_name else null end,
        'issued_on', d.issued_on
      ) order by d.created_at desc)
      from public.personnel_documents d
      where d.collaborator_id = v_account.collaborator_id
        and d.status in ('pendente', 'disponivel')
    ), '[]'::jsonb),
    'horas_lancadas_mes', (
      select count(*) from public.time_entries t
      where t.collaborator_id = v_account.collaborator_id
        and t.work_date >= date_trunc('month', current_date)::date
    )
  );
end;
$$;

revoke all on function public.house_document_path(text, uuid) from public;
revoke all on function public.house_my_desk(text) from public;
grant execute on function public.house_document_path(text, uuid) to anon, authenticated;
grant execute on function public.house_my_desk(text) to anon, authenticated;
