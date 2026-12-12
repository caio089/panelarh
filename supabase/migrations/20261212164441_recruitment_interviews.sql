-- Preserve old applications without a resume while enforcing the requirement
-- for each new application and each change to its resume fields.
create function private.require_candidate_resume()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if nullif(btrim(new.curriculo_url), '') is null
     or nullif(btrim(new.curriculo_nome), '') is null then
    raise exception 'Anexe o currículo para registrar a candidatura.' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.require_candidate_resume() from public, anon, authenticated;

alter table public.candidatos drop constraint if exists candidatos_curriculo_obrigatorio;
create trigger candidatos_require_resume
before insert or update of curriculo_url, curriculo_nome on public.candidatos
for each row execute function private.require_candidate_resume();

-- Existing installations may have additional permissive insert policies.
create policy candidatos_recruitment_initial_stage on public.candidatos
as restrictive for insert to anon, authenticated
with check (
  status = 'pendente'
  and exists (select 1 from public.vagas v where v.id = vaga_id and v.ativa is true)
);

-- Interview notes are internal to recruitment. The public application endpoint
-- continues to accept only candidates in the initial stage.
create table private.candidate_interviews (
  candidato_id uuid primary key references public.candidatos(id) on delete cascade,
  interviewed boolean not null default false,
  notes text not null default '',
  constraint candidate_interview_notes_length check (char_length(notes) <= 4000)
);

alter table private.candidate_interviews enable row level security;
revoke all on table private.candidate_interviews from public, anon, authenticated;

create function private.require_recruitment_session(p_token text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not (coalesce(private.valid_rh_session(p_token), false)
          or coalesce(private.valid_admin_session(p_token), false)) then
    raise exception 'Sessão de recrutamento expirada. Entre novamente.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function private.require_recruitment_session(text) from public, anon, authenticated;

create function public.recruitment_list_interviews(p_token text)
returns table (candidato_id uuid, interviewed boolean, notes text)
language plpgsql security definer
set search_path = ''
as $$
begin
  perform private.require_recruitment_session(p_token);
  return query select i.candidato_id, i.interviewed, i.notes from private.candidate_interviews i;
end;
$$;

create function public.recruitment_save_interview(
  p_token text, p_candidate_id uuid, p_interviewed boolean, p_notes text
)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform private.require_recruitment_session(p_token);
  insert into private.candidate_interviews (candidato_id, interviewed, notes)
  values (p_candidate_id, p_interviewed, coalesce(btrim(p_notes), ''))
  on conflict (candidato_id) do update
    set interviewed = excluded.interviewed, notes = excluded.notes;
end;
$$;

create function public.recruitment_add_interview_candidate(
  p_token text, p_vaga_id uuid, p_nome text, p_cpf text, p_phone text,
  p_curriculo_url text, p_curriculo_nome text
)
returns public.candidatos
language plpgsql security definer
set search_path = ''
as $$
declare
  candidate public.candidatos;
begin
  perform private.require_recruitment_session(p_token);

  if p_cpf is null or p_cpf !~ '^[0-9]{11}$' then
    raise exception 'Informe um CPF válido.';
  end if;

  if p_phone is null or p_phone !~ '^[0-9]{10,11}$' then
    raise exception 'Informe um WhatsApp com DDD.';
  end if;

  insert into public.candidatos
    (vaga_id, nome, cpf, info_complementar, curriculo_url, curriculo_nome, status)
  values
    (p_vaga_id, btrim(p_nome), p_cpf, 'WhatsApp: ' || p_phone,
     btrim(p_curriculo_url), btrim(p_curriculo_nome), 'entrevista')
  returning * into candidate;

  return candidate;
end;
$$;

create function public.recruitment_move_to_interview(p_token text, p_candidate_id uuid, p_vaga_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform private.require_recruitment_session(p_token);

  update public.candidatos
  set status = 'entrevista', data_inicio_treinamento = null
  where id = p_candidate_id and vaga_id = p_vaga_id and status <> 'entrevista';

  if not found then
    raise exception 'A candidatura não foi encontrada nesta vaga ou já está em entrevista.';
  end if;
end;
$$;

revoke all on function public.recruitment_list_interviews(text) from public, anon, authenticated;
revoke all on function public.recruitment_save_interview(text, uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.recruitment_add_interview_candidate(text, uuid, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.recruitment_move_to_interview(text, uuid, uuid) from public, anon, authenticated;

grant execute on function public.recruitment_list_interviews(text) to anon, authenticated;
grant execute on function public.recruitment_save_interview(text, uuid, boolean, text) to anon, authenticated;
grant execute on function public.recruitment_add_interview_candidate(text, uuid, text, text, text, text, text) to anon, authenticated;
grant execute on function public.recruitment_move_to_interview(text, uuid, uuid) to anon, authenticated;
