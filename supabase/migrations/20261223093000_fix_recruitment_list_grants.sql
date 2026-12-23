-- A RPC devolve SETOF candidatos. Sem GRANT SELECT o PostgREST não serializa
-- as linhas para o anon, mesmo em SECURITY DEFINER. O REST direto continua
-- vazio: RLS está ligado e não há policy de SELECT.

grant select on table public.candidatos to anon, authenticated;

drop function if exists public.recruitment_list_candidatos(text);

create function public.recruitment_list_candidatos(p_token text)
returns table (
  id uuid,
  vaga_id uuid,
  nome text,
  cpf text,
  info_complementar text,
  experiencia text,
  referencia text,
  status text,
  data_inicio_treinamento date,
  curriculo_url text,
  curriculo_nome text,
  criado_em timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_recruitment_session(p_token);
  return query
  select
    c.id, c.vaga_id, c.nome, c.cpf, c.info_complementar, c.experiencia, c.referencia,
    c.status, c.data_inicio_treinamento, c.curriculo_url, c.curriculo_nome, c.criado_em
  from public.candidatos c
  order by c.criado_em desc;
end;
$$;

revoke all on function public.recruitment_list_candidatos(text) from public, anon, authenticated;
grant execute on function public.recruitment_list_candidatos(text) to anon, authenticated;
