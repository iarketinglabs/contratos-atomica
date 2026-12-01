# Frontend Contratos Atomica

Interface privada Vite + React + TypeScript para consultar e rever documentos cifrados no navegador. Nenhum documento ou conteúdo contratual de exemplo faz parte deste diretório.

## Configuração local

1. Instale as dependências: `npm install`.
2. Copie `.env.example` para `.env.local`.
3. Preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` com a URL e a chave publicável do projeto Supabase.
4. Inicie o frontend com `npm run dev`.

O frontend apresenta os nomes das variáveis em falta antes de permitir o início de sessão. Só utiliza uma chave publicável; uma `service_role` não pode ser colocada neste projeto. O fluxo não expõe cadastro público. A autorização de contas fica a cargo do Supabase Auth e da Edge Function.

Comandos de verificação:

- `npm run typecheck`
- `npm run build`

O `base: "./"` do Vite permite servir os artefactos em um caminho de projeto do GitHub Pages.

## Cifragem no navegador

Após a autenticação, o navegador deriva uma chave AES-256-GCM a partir da palavra-passe introduzida, usando PBKDF2 com SHA-256 e 600.000 iterações. O salt de derivação é público e versionado em `src/lib/crypto.ts`, para que contas autorizadas com a mesma palavra-passe partilhada consigam abrir a mesma biblioteca. Cada gravação usa um IV aleatório de 96 bits.

A chave `CryptoKey`, a sessão Supabase e os tokens ficam apenas em memória. GitHub Pages usa a mesma origem para vários projetos hospedados em caminhos diferentes; guardar o token em `localStorage` permitiria que outro projeto na mesma origem o lesse. Por isso, a interface pede novo login após atualizar ou fechar a página. A aplicação não guarda tokens, palavra-passe ou chave de cifragem em `localStorage` ou `sessionStorage`.

O payload cifrado contém nome, descrição, tipo, estado, texto Markdown, autor, datas, versões, eventos e comparações antes/depois. A API recebe o ID opaco do documento e o envelope cifrado. O envelope tem esta forma:

```json
{
  "envelopeVersion": 1,
  "algorithm": "AES-GCM",
  "keyDerivation": {
    "algorithm": "PBKDF2",
    "hash": "SHA-256",
    "iterations": 600000,
    "salt": "..."
  },
  "iv": "...",
  "ciphertext": "..."
}
```

Cada evento de revisão guarda `anchorLine` para a âncora principal do cartão e `anchorLines` para todas as linhas Markdown adicionadas pela alteração. O leitor usa o intervalo de linhas de cada bloco renderizado para realçar parágrafos multilinha, títulos, linhas de tabela e blocos de código.

## Contrato da Edge Function

O cliente usa `supabase.functions.invoke` para chamar `contratos-atomica-api` com a sessão Auth ativa. O contrato de resposta esperado pelo frontend é:

- `{ "action": "list" }` → `{ "documents": [{ "documentId": "<uuid opaco>", "encryptedPayload": <envelope> }] }`
- `{ "action": "history", "documentId": "<uuid opaco>" }` → `{ "versions": [{ "versionId": "<uuid opaco>", "encryptedPayload": <envelope> }] }`
- `{ "action": "save", "documentId": "<uuid opaco>", "encryptedPayload": <envelope> }` → `{ "documentId": "<uuid opaco>", "versionId": "<uuid opaco>" }`

O frontend não envia texto em claro, metadados documentais ou comparações para a função. Arquivar é uma alteração reversível ao estado cifrado do documento.

## Importação

São aceites ficheiros `.md`, `.txt` e `.docx`. Os dois primeiros são lidos como texto. O DOCX usa Mammoth para extrair texto localmente; estilos e paginação do Word podem não ser preservados. A importação cria um rascunho em memória, e apenas a gravação posterior envia um envelope cifrado à API.
