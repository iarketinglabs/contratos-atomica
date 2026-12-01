create table if not exists public.contratos_atomica_documents (
  id uuid primary key,
  encrypted_payload jsonb not null,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision integer not null default 0 check (revision >= 0),
  constraint contratos_atomica_documents_payload_object check (jsonb_typeof(encrypted_payload) = 'object')
);

create table if not exists public.contratos_atomica_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.contratos_atomica_documents(id) on delete cascade,
  version_number integer not null check (version_number > 0),
  encrypted_payload jsonb not null,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint contratos_atomica_versions_payload_object check (jsonb_typeof(encrypted_payload) = 'object'),
  constraint contratos_atomica_versions_document_version_unique unique (document_id, version_number)
);

create index if not exists contratos_atomica_versions_document_created_idx
  on public.contratos_atomica_versions (document_id, created_at desc);

alter table public.contratos_atomica_documents enable row level security;
alter table public.contratos_atomica_versions enable row level security;

revoke all on table public.contratos_atomica_documents from public, anon, authenticated, service_role;
revoke all on table public.contratos_atomica_versions from public, anon, authenticated, service_role;
grant select on table public.contratos_atomica_documents to service_role;
grant select on table public.contratos_atomica_versions to service_role;

create or replace function public.contratos_atomica_save_document(
  p_document_id uuid,
  p_encrypted_payload jsonb,
  p_actor uuid,
  p_expected_revision integer
) returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_revision integer;
  next_revision integer;
begin
  if p_document_id is null or p_actor is null or p_expected_revision is null or p_expected_revision < 0 or jsonb_typeof(p_encrypted_payload) <> 'object' then
    raise exception 'invalid document save payload' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_document_id::text), hashtext('contratos_atomica'));

  select revision into current_revision
    from public.contratos_atomica_documents
    where id = p_document_id
    for update;

  if current_revision is null then
    if p_expected_revision <> 0 then
      raise exception 'document version conflict' using errcode = '40001';
    end if;
    next_revision := 1;

    insert into public.contratos_atomica_documents (id, encrypted_payload, created_by, updated_by, revision)
    values (p_document_id, p_encrypted_payload, p_actor, p_actor, next_revision);
  else
    if current_revision <> p_expected_revision then
      raise exception 'document version conflict' using errcode = '40001';
    end if;
    next_revision := current_revision + 1;

    update public.contratos_atomica_documents set
    encrypted_payload = p_encrypted_payload,
    updated_by = p_actor,
    updated_at = now(),
    revision = next_revision
    where id = p_document_id;
  end if;

  insert into public.contratos_atomica_versions (document_id, version_number, encrypted_payload, actor_id)
  values (p_document_id, next_revision, p_encrypted_payload, p_actor);

  return next_revision;
end;
$$;

revoke all on function public.contratos_atomica_save_document(uuid, jsonb, uuid, integer) from public, anon, authenticated;
grant execute on function public.contratos_atomica_save_document(uuid, jsonb, uuid, integer) to service_role;
