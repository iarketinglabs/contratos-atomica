revoke all on table public.contratos_atomica_documents from public, anon, authenticated, service_role;
revoke all on table public.contratos_atomica_versions from public, anon, authenticated, service_role;
grant select on table public.contratos_atomica_documents to service_role;
grant select on table public.contratos_atomica_versions to service_role;
