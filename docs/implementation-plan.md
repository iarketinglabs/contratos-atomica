# Plano de implementacao — Contratos da Atomica

## Contexto

Aplicacao privada de revisao de contratos, publicada como frontend estatico no GitHub Pages. O conteudo contratual e o historico sao cifrados no navegador; o Pages nao recebe texto juridico em claro. Supabase Auth autentica os utilizadores, e uma Edge Function valida a sessao e a allowlist antes de consultar tabelas isoladas do projeto Supabase configurado.

## Escopo

- Login individual e catalogo de documentos com descricao, tipo, estado e pesquisa.
- Visualizador Markdown formatado, edicao direta, importacao futura de `.md`, `.txt` e `.docx`, versoes persistentes e trilha de auditoria.
- Destaques nos trechos atuais e notas laterais conectadas aos pontos de edicao. Cartoes devem ocupar uma faixa propria, sem sobrepor texto ou uns aos outros; no telemovel, usar bottom sheet.
- Documentos iniciais carregados de fontes locais, com cada alteração do relatório e cada diferença posterior registrada como evento de auditoria.
- Publicacao GitHub Pages com documentos cifrados e dados somente acessiveis apos autenticacao e autorizacao.

## Arquitetura

- Vite + React + TypeScript; o bundle do Pages contem apenas interface, configuracao publica e nenhuma chave administrativa.
- Supabase Auth para credenciais individuais. Nao habilitar cadastro publico no fluxo da aplicacao.
- AES-GCM no cliente; a chave e derivada no navegador a partir da senha digitada, via PBKDF2. Documentos, metadados e comparacoes ficam cifrados antes de deixar o navegador.
- Tabelas `contratos_atomica_*` com RLS habilitada e sem policies/grants para `anon`/`authenticated`. A Edge Function valida Auth, allowlist e opera com service role apenas no servidor.
- Saves criam snapshot imutavel de versao. Eventos iniciais e cada edicao persistida ficam ligados ao documento.
- `CONTRATOS_ATOMICA_LOGIN` contem os dois logins permitidos e `CONTRATOS_ATOMICA_SENHA1`/`CONTRATOS_ATOMICA_SENHA2` guardam a mesma senha compartilhada escolhida. Nenhum valor secreto entra no Git ou no bundle.

## Tarefas

1. Criar scaffold isolado, politica de segredos, configuracao e documentacao de execucao.
2. Implementar login, catalogo, visualizador/editor, importacao, cifragem, historico e layout responsivo de auditoria.
3. Implementar schema Supabase isolado e Edge Function autenticada com deny-by-default.
4. Implementar parser local dos quatro arquivos-fonte, validacao dos 51 eventos e importacao cifrada por utilizador autorizado sem guardar texto em claro no repositorio.
5. Configurar workflow GitHub Pages, variaveis publicas e passos operacionais para credenciais.
6. Verificar build, seguranca, RLS/grants, paginas responsivas e documentar o handoff e bloqueios externos.

## Limites de publicacao

O repositario Pages pode ser criado e o frontend pode ser preparado sem credenciais, mas o login e o seed dos contratos dependem das duas contas/senha em ambiente seguro. Nao publicar documentos em claro, nao reutilizar outras senhas existentes, e nao afirmar que a aplicacao esta operacional antes de validar autenticacao, leitura cifrada e persistencia.
