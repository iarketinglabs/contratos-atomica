# Contratos da Atomica

Aplicação privada para catalogar contratos, rever minutas e acompanhar alterações com trilha de auditoria. O site público contém apenas a interface; o navegador cifra documentos, metadados e histórico antes de os enviar ao Supabase.

## Desenvolvimento

Consulte [o guia do frontend](app/frontend/README.md) para iniciar a aplicação localmente. A arquitetura, publicação no GitHub Pages, configuração segura do Supabase e importação inicial estão descritas em [segurança e configuração](docs/security-and-setup.md).

## Publicação

O workflow em `.github/workflows/pages.yml` valida tipos e gera o bundle do frontend antes de publicar `dist/`. O Pages requer as variáveis públicas `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`; credenciais de utilizador, allowlist e palavras-passe não entram no bundle.
