-- Repair name ambiguity in the public application RPC, preserving its
-- signature, existing permissions, validation, and duplicate-CPF protection.
CREATE OR REPLACE FUNCTION public.public_apply_candidate(
  p_vaga_id uuid, p_nome text, p_cpf text, p_experiencia text,
  p_info text, p_referencia text, p_curriculo_url text, p_curriculo_nome text
)
RETURNS public.candidatos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  candidate public.candidatos;
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_nome text := btrim(coalesce(p_nome, ''));
begin
  if char_length(v_nome) < 2 then
    raise exception 'Informe o nome completo.';
  end if;
  if v_cpf !~ '^[0-9]{11}$' then
    raise exception 'Informe um CPF válido.';
  end if;
  if nullif(btrim(coalesce(p_curriculo_url, '')), '') is null
     or nullif(btrim(coalesce(p_curriculo_nome, '')), '') is null then
    raise exception 'Anexe o currículo para enviar a candidatura.';
  end if;
  if not exists (select 1 from public.vagas v where v.id = p_vaga_id and v.ativa is true) then
    raise exception 'Esta vaga não está mais disponível.';
  end if;
  if exists (select 1 from public.candidatos c where c.cpf = v_cpf) then
    raise exception 'Este CPF já possui uma candidatura. O RH já recebeu seus dados.' using errcode = '23505';
  end if;

  insert into public.candidatos (
    vaga_id, nome, cpf, experiencia, info_complementar, referencia,
    curriculo_url, curriculo_nome, status
  ) values (
    p_vaga_id, v_nome, v_cpf, nullif(btrim(p_experiencia), ''), nullif(p_info, ''),
    nullif(btrim(p_referencia), ''), btrim(p_curriculo_url), btrim(p_curriculo_nome), 'pendente'
  )
  returning * into candidate;

  return candidate;
end;
$function$;

-- Keep old/cached clients working while the new frontend uses JPEG.
-- The existing INSERT policy already allows .webp and .jpg paths.
-- Preserve all existing limits, permissions and other allowed MIME types.
UPDATE storage.buckets
SET allowed_mime_types = array_append(allowed_mime_types, 'image/webp')
WHERE id = 'curriculos'
  AND allowed_mime_types IS NOT NULL
  AND NOT ('image/webp' = ANY(allowed_mime_types));
