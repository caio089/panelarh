create or replace function public.people_list_collaborators(p_token text)
returns table (
  id uuid,
  full_name text,
  unit_name text,
  job_title text,
  status text
)
language plpgsql
security definer
set search_path = public, private, extensions
as $$
begin
  perform private.require_people_staff(p_token);
  return query
  select c.id, c.full_name, u.name, c.job_title, c.status
  from public.collaborators c
  join public.units u on u.id = c.unit_id
  where c.status = 'ativo'
  order by c.full_name;
end;
$$;

revoke all on function public.people_list_collaborators(text) from public;
grant execute on function public.people_list_collaborators(text) to anon, authenticated;
