# Segurança, configuração e seed

## Onde ficam os dados

O GitHub Pages entrega apenas o frontend estático. O repositório não contém documentos ou cópias em claro. O navegador cifra o documento completo, metadados e trilha de auditoria com AES-GCM; a chave é derivada da palavra-passe digitada com PBKDF2-SHA-256 (600.000 iterações). A palavra-passe, a chave e a sessão Supabase permanecem em memória no navegador; o login volta a ser pedido após uma atualização da página.

O Supabase Auth autentica a conta individual. Uma Edge Function valida o JWT e exige que o email esteja na allowlist CONTRATOS_ATOMICA_LOGIN; só então usa a chave administrativa do próprio runtime para ler/gravar envelopes cifrados. As tabelas contratos_atomica_* têm RLS ativa, nenhuma policy e nenhum grant para anon/authenticated. A chave administrativa nunca é enviada ao navegador.

O Pages é público como qualquer site estático; o conteúdo documental permanece em Supabase e cifrado. O frontend sozinho não dá acesso às tabelas nem aos documentos.

## Variáveis locais

Copie app/frontend/.env.example para app/frontend/.env.local. O .env.local é ignorado pelo Git.

- VITE_SUPABASE_URL: URL do projeto.
- VITE_SUPABASE_PUBLISHABLE_KEY: chave publicável; nunca usar service_role/secret key.
- CONTRATOS_ATOMICA_LOGIN: JSON com exatamente dois emails e nomes de apresentação, por exemplo [{"email":"pessoa1@exemplo.pt","displayName":"Pessoa autorizada 1"},{"email":"pessoa2@exemplo.pt","displayName":"Pessoa autorizada 2"}].
- CONTRATOS_ATOMICA_SENHA1 e CONTRATOS_ATOMICA_SENHA2: a mesma palavra-passe usada pelas duas contas Auth. Não há mínimo de caracteres; guarde-a num gestor de palavras-passe e não coloque estes valores em variáveis VITE_ nem no repositório.
- CONTRATOS_ATOMICA_SOURCE_DIR: diretório local com os quatro arquivos-fonte; não é copiado para o repositório.

A aplicação não possui cadastro público. As duas contas precisam existir e estar confirmadas no Supabase Auth antes do primeiro acesso. A palavra-passe partilhada funciona como credencial Auth e como segredo de derivação da chave de dados.

A primeira conta da lista CONTRATOS_ATOMICA_LOGIN é usada para executar o seed e o seu displayName será o autor dos eventos importados. Ordene a lista para que esse nome corresponda a quem fez a revisão original. CONTRATOS_ATOMICA_SENHA1 e CONTRATOS_ATOMICA_SENHA2 devem conter o mesmo valor. A política não impõe comprimento mínimo; uma palavra-passe curta reduz a resistência a tentativas de adivinhação, embora a derivação da chave mantenha PBKDF2-SHA-256 com 600.000 iterações. Não altere a palavra-passe da biblioteca sem primeiro desencriptar e voltar a cifrar todos os envelopes; se a palavra-passe for perdida, não há recuperação dos documentos.

## Allowlist da Edge Function

No Supabase Dashboard do projeto configurado, adicione o segredo de Edge Functions CONTRATOS_ATOMICA_LOGIN com o mesmo JSON da variável local. O runtime falha fechado se a allowlist não contiver exatamente dois emails. As variáveis CONTRATOS_ATOMICA_SENHA1 e CONTRATOS_ATOMICA_SENHA2 não são necessárias no runtime da função.

A função contratos-atomica-api cria o contexto de serviço com createSupabaseContext em modo none e valida o Bearer JWT com supabase.auth.getUser() antes de verificar a allowlist. Essa validação no Auth também suporta os JWTs HS256 legados deste projeto, que não aparecem no JWKS. Por isso, a configuração de deploy desativa a verificação de gateway verify_jwt e mantém a autenticação estrita no código da função; preflight CORS não exige sessão. Não remover essa validação do handler nem voltar a depender de verificação JWKS sem migrar as chaves de assinatura.

## Importar as duas minutas iniciais

Depois de preencher o .env.local, confirmar as duas contas Auth e configurar a allowlist:

    cd app/frontend
    npm run seed:check
    npm run seed:initial

seed:check descobre as fontes locais, valida os hashes publicados no relatório e compara as cláusulas atuais para identificar alterações posteriores, sem imprimir o conteúdo e sem fazer upload. seed:initial autentica a primeira conta permitida, constrói os eventos em memória, cifra cada documento e envia apenas o envelope cifrado à Edge Function. IDs estáveis evitam duplicações em reexecuções; documentos já importados são ignorados.

## GitHub Pages

O workflow constrói app/frontend e publica somente dist/. Configure as variáveis públicas do repositório VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY. Não configure a allowlist ou a palavra-passe como variável de build pública. A allowlist fica apenas nas Edge Function Secrets; as duas variáveis locais de palavra-passe ficam fora do Pages e não são incorporadas no bundle. O utilizador digita o valor no login.

URL planejada: https://iarketinglabs.github.io/contratos-atomica/.
