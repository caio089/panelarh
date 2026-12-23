-- Fecha leitura/escrita anônima de candidaturas, vagas inativas e listagem
-- de currículos. O site público só vê vagas ativas e aplica via RPC.
-- O painel do RH/admin passa a usar as funções recruitment_* com token.

revoke all on function public.enforce_collaborator_unit() from public, anon, authenticated;

drop policy if exists candidatos_read on public.candidatos;
drop policy if exists candidatos_insert on public.candidatos;
drop policy if exists candidatos_update on public.candidatos;
drop policy if exists candidatos_delete on public.candidatos;
drop policy if exists candidatos_recruitment_initial_stage on public.candidatos;

revoke all on table public.candidatos from public, anon, authenticated;

drop policy if exists vagas_insert on public.vagas;
drop policy if exists vagas_update on public.vagas;
drop policy if exists vagas_delete on public.vagas;
drop policy if exists vagas_read on public.vagas;

create policy vagas_public_read_active on public.vagas
  for select to anon, authenticated
  using (ativa is true);

revoke insert, update, delete on table public.vagas from public, anon, authenticated;
grant select on table public.vagas to anon, authenticated;

drop policy if exists curriculos_select on storage.objects;
drop policy if exists curriculos_delete on storage.objects;
drop policy if exists curriculos_insert on storage.objects;

create policy curriculos_insert on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'curriculos'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|webp)$'
  );

create function public.admin_session_ok(p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce(private.valid_admin_session(p_token), false);
end;
$$;

create function public.recruitment_session_ok(p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce(private.valid_rh_session(p_token), false)
      or coalesce(private.valid_admin_session(p_token), false);
end;
$$;

create function public.public_apply_candidate(
  p_vaga_id uuid,
  p_nome text,
  p_cpf text,
  p_experiencia text,
  p_info text,
  p_referencia text,
  p_curriculo_url text,
  p_curriculo_nome text
)
returns public.candidatos
language plpgsql
security definer
set search_path = ''
as $$
declare
  candidate public.candidatos;
  cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  nome text := btrim(coalesce(p_nome, ''));
begin
  if char_length(nome) < 2 then
    raise exception 'Informe o nome completo.';
  end if;
  if cpf !~ '^[0-9]{11}$' then
    raise exception 'Informe um CPF válido.';
  end if;
  if nullif(btrim(coalesce(p_curriculo_url, '')), '') is null
     or nullif(btrim(coalesce(p_curriculo_nome, '')), '') is null then
    raise exception 'Anexe o currículo para enviar a candidatura.';
  end if;
  if not exists (select 1 from public.vagas v where v.id = p_vaga_id and v.ativa is true) then
    raise exception 'Esta vaga não está mais disponível.';
  end if;
  if exists (select 1 from public.candidatos c where c.cpf = cpf) then
    raise exception 'Este CPF já possui uma candidatura. O RH já recebeu seus dados.' using errcode = '23505';
  end if;

  insert into public.candidatos (
    vaga_id, nome, cpf, experiencia, info_complementar, referencia,
    curriculo_url, curriculo_nome, status
  ) values (
    p_vaga_id, nome, cpf, nullif(btrim(p_experiencia), ''), nullif(p_info, ''),
    nullif(btrim(p_referencia), ''), btrim(p_curriculo_url), btrim(p_curriculo_nome), 'pendente'
  )
  returning * into candidate;

  return candidate;
end;
$$;

create function public.recruitment_list_candidatos(p_token text)
returns setof public.candidatos
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_recruitment_session(p_token);
  return query select c.* from public.candidatos c order by c.criado_em desc;
end;
$$;

create function public.recruitment_update_candidato(
  p_token text,
  p_candidato_id uuid,
  p_status text,
  p_data_inicio date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_recruitment_session(p_token);
  if p_status not in ('pendente', 'entrevista', 'aprovada', 'reprovada', 'banco') then
    raise exception 'Etapa de candidatura inválida.';
  end if;
  update public.candidatos
  set
    status = p_status,
    data_inicio_treinamento = case when p_status = 'aprovada' then p_data_inicio else null end
  where id = p_candidato_id;
  if not found then
    raise exception 'Não foi possível gravar a etapa do candidato. Tente novamente.';
  end if;
end;
$$;

create function public.recruitment_delete_candidato(p_token text, p_candidato_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_recruitment_session(p_token);
  delete from public.candidatos where id = p_candidato_id;
  if not found then
    raise exception 'Não foi possível excluir o candidato.';
  end if;
end;
$$;

create function public.recruitment_list_vagas(p_token text)
returns table (
  id uuid,
  unit_id uuid,
  unit_legacy_key text,
  titulo text,
  descricao text,
  localidade text,
  tipo text,
  ativa boolean,
  criada_em timestamptz,
  salario text,
  horario text,
  regime text,
  responsabilidades text,
  requisitos text,
  diferenciais text,
  beneficios text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_recruitment_session(p_token);
  return query
  select
    v.id, v.unit_id, u.legacy_key, v.titulo, v.descricao, v.localidade, v.tipo, v.ativa,
    v.criada_em, v.salario, v.horario, v.regime, v.responsabilidades, v.requisitos,
    v.diferenciais, v.beneficios
  from public.vagas v
  left join public.units u on u.id = v.unit_id
  order by v.criada_em desc;
end;
$$;

create function private.resolve_unit_id(p_unit_id text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  resolved uuid;
begin
  if p_unit_id is null or btrim(p_unit_id) = '' then
    raise exception 'Unidade não encontrada no banco.';
  end if;
  if p_unit_id ~ '^unit-' then
    select u.id into resolved from public.units u where u.legacy_key = p_unit_id;
  else
    begin
      resolved := p_unit_id::uuid;
    exception when invalid_text_representation then
      resolved := null;
    end;
    if resolved is not null and not exists (select 1 from public.units u where u.id = resolved) then
      resolved := null;
    end if;
  end if;
  if resolved is null then
    raise exception 'Unidade não encontrada no banco.';
  end if;
  return resolved;
end;
$$;

revoke all on function private.resolve_unit_id(text) from public, anon, authenticated;

create function public.recruitment_insert_vaga(
  p_token text,
  p_unit_id text,
  p_titulo text,
  p_descricao text,
  p_localidade text,
  p_tipo text,
  p_ativa boolean,
  p_salario text,
  p_horario text,
  p_regime text,
  p_responsabilidades text,
  p_requisitos text,
  p_diferenciais text,
  p_beneficios text
)
returns table (
  id uuid,
  unit_id uuid,
  unit_legacy_key text,
  titulo text,
  descricao text,
  localidade text,
  tipo text,
  ativa boolean,
  criada_em timestamptz,
  salario text,
  horario text,
  regime text,
  responsabilidades text,
  requisitos text,
  diferenciais text,
  beneficios text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  created public.vagas;
begin
  perform private.require_recruitment_session(p_token);
  insert into public.vagas (
    unit_id, titulo, descricao, localidade, tipo, ativa, salario, horario, regime,
    responsabilidades, requisitos, diferenciais, beneficios
  ) values (
    private.resolve_unit_id(p_unit_id),
    btrim(p_titulo),
    nullif(btrim(p_descricao), ''),
    nullif(btrim(p_localidade), ''),
    coalesce(nullif(btrim(p_tipo), ''), 'Presencial'),
    coalesce(p_ativa, true),
    nullif(btrim(p_salario), ''),
    nullif(btrim(p_horario), ''),
    coalesce(nullif(btrim(p_regime), ''), 'CLT'),
    nullif(btrim(p_responsabilidades), ''),
    nullif(btrim(p_requisitos), ''),
    nullif(btrim(p_diferenciais), ''),
    nullif(btrim(p_beneficios), '')
  )
  returning * into created;

  return query
  select
    created.id, created.unit_id, u.legacy_key, created.titulo, created.descricao, created.localidade,
    created.tipo, created.ativa, created.criada_em, created.salario, created.horario, created.regime,
    created.responsabilidades, created.requisitos, created.diferenciais, created.beneficios
  from public.units u
  where u.id = created.unit_id;
end;
$$;

create function public.recruitment_update_vaga(p_token text, p_vaga_id uuid, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  patch jsonb := coalesce(p_patch, '{}'::jsonb);
  next_unit uuid;
begin
  perform private.require_recruitment_session(p_token);
  if patch ? 'unit_id' then
    next_unit := private.resolve_unit_id(patch->>'unit_id');
  end if;
  update public.vagas
  set
    unit_id = coalesce(next_unit, unit_id),
    titulo = case when patch ? 'titulo' then btrim(patch->>'titulo') else titulo end,
    descricao = case when patch ? 'descricao' then nullif(btrim(patch->>'descricao'), '') else descricao end,
    localidade = case when patch ? 'localidade' then nullif(btrim(patch->>'localidade'), '') else localidade end,
    tipo = case when patch ? 'tipo' then coalesce(nullif(btrim(patch->>'tipo'), ''), 'Presencial') else tipo end,
    ativa = case when patch ? 'ativa' then coalesce((patch->>'ativa')::boolean, true) else ativa end,
    salario = case when patch ? 'salario' then nullif(btrim(patch->>'salario'), '') else salario end,
    horario = case when patch ? 'horario' then nullif(btrim(patch->>'horario'), '') else horario end,
    regime = case when patch ? 'regime' then coalesce(nullif(btrim(patch->>'regime'), ''), 'CLT') else regime end,
    responsabilidades = case when patch ? 'responsabilidades' then nullif(btrim(patch->>'responsabilidades'), '') else responsabilidades end,
    requisitos = case when patch ? 'requisitos' then nullif(btrim(patch->>'requisitos'), '') else requisitos end,
    diferenciais = case when patch ? 'diferenciais' then nullif(btrim(patch->>'diferenciais'), '') else diferenciais end,
    beneficios = case when patch ? 'beneficios' then nullif(btrim(patch->>'beneficios'), '') else beneficios end
  where id = p_vaga_id;
  if not found then
    raise exception 'Não foi possível atualizar a vaga.';
  end if;
end;
$$;

create function public.recruitment_delete_vaga(p_token text, p_vaga_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_recruitment_session(p_token);
  delete from public.vagas where id = p_vaga_id;
  if not found then
    raise exception 'Não foi possível excluir a vaga.';
  end if;
end;
$$;

revoke all on function public.admin_session_ok(text) from public, anon, authenticated;
revoke all on function public.recruitment_session_ok(text) from public, anon, authenticated;
revoke all on function public.public_apply_candidate(uuid, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.recruitment_list_candidatos(text) from public, anon, authenticated;
revoke all on function public.recruitment_update_candidato(text, uuid, text, date) from public, anon, authenticated;
revoke all on function public.recruitment_delete_candidato(text, uuid) from public, anon, authenticated;
revoke all on function public.recruitment_list_vagas(text) from public, anon, authenticated;
revoke all on function public.recruitment_insert_vaga(text, text, text, text, text, text, boolean, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.recruitment_update_vaga(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.recruitment_delete_vaga(text, uuid) from public, anon, authenticated;

grant execute on function public.admin_session_ok(text) to anon, authenticated;
grant execute on function public.recruitment_session_ok(text) to anon, authenticated;
grant execute on function public.public_apply_candidate(uuid, text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.recruitment_list_candidatos(text) to anon, authenticated;
grant execute on function public.recruitment_update_candidato(text, uuid, text, date) to anon, authenticated;
grant execute on function public.recruitment_delete_candidato(text, uuid) to anon, authenticated;
grant execute on function public.recruitment_list_vagas(text) to anon, authenticated;
grant execute on function public.recruitment_insert_vaga(text, text, text, text, text, text, boolean, text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.recruitment_update_vaga(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.recruitment_delete_vaga(text, uuid) to anon, authenticated;
