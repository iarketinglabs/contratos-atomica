import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { createHash, createCipheriv, pbkdf2Sync, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const KDF_ITERATIONS = 600_000;
const KEY_SALT = "atomica:contratos:shared-vault:v1";
const FENCE = String.fromCharCode(96).repeat(3);
const SOURCE_DIR = process.env.CONTRATOS_ATOMICA_SOURCE_DIR;
if (!SOURCE_DIR) throw new Error("Defina CONTRATOS_ATOMICA_SOURCE_DIR para os arquivos locais da minuta.");
const SOURCE_PATTERNS = [
  {
    filePattern: /-contrato-revisado\.docx\.md$/i,
    kind: "contrato-cliente",
    description: "Minuta de contrato de prestação de serviços em revisão.",
    typeCode: "MSA",
  },
  {
    filePattern: /-DPA-separado-minuta\.docx\.md$/i,
    kind: "dpa",
    description: "Minuta de acordo de tratamento de dados em revisão.",
    typeCode: "DPA",
  },
];
let REPORT_FILE = "";
let REVIEW_FILE = "";
let DOC_SOURCES = [];

function stableDocumentId(fileName) {
  const bytes = createHash("sha256").update("contratos-atomica:" + fileName).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function uniqueFileName(names, pattern, label) {
  const matches = names.filter((name) => pattern.test(name));
  if (matches.length !== 1) throw new Error(`Esperava um único arquivo para ${label}; encontrados: ${matches.length}.`);
  return matches[0];
}

async function discoverSources() {
  const names = await readdir(SOURCE_DIR);
  REPORT_FILE = uniqueFileName(names, /^relatorio-alteracoes-.*\.md$/i, "relatório de alterações");
  REVIEW_FILE = uniqueFileName(names, /^revisao-.*\.md$/i, "revisão");
  DOC_SOURCES = SOURCE_PATTERNS.map((pattern) => {
    const fileName = uniqueFileName(names, pattern.filePattern, pattern.typeCode);
    return { ...pattern, fileName, documentId: stableDocumentId(fileName) };
  });
}

function reportDate(fileName) {
  const date = /(\d{4}-\d{2}-\d{2})(?=\.md$)/i.exec(fileName)?.[1];
  if (!date || Number.isNaN(Date.parse(date))) throw new Error("O nome do relatório precisa conter a data ISO da revisão.");
  return date;
}

function followupDate(review) {
  const match = /Atualiza(?:ção|cao) de (\d{2})\/(\d{2})\/(\d{4})/i.exec(review);
  if (!match) throw new Error("A revisão precisa indicar a data da atualização posterior.");
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function readLoginList() {
  let parsed;
  try {
    parsed = JSON.parse(process.env.CONTRATOS_ATOMICA_LOGIN || "");
  } catch {
    throw new Error("CONTRATOS_ATOMICA_LOGIN deve ser uma lista JSON com exatamente dois logins.");
  }
  if (!Array.isArray(parsed) || parsed.length !== 2) {
    throw new Error("CONTRATOS_ATOMICA_LOGIN deve conter exatamente dois logins.");
  }
  const normalized = parsed.map((item) => {
    const email = typeof item === "string" ? item : item?.email;
    const displayName = typeof item === "object" && item ? item.displayName : undefined;
    if (typeof email !== "string" || !email.includes("@")) {
      throw new Error("Cada login permitido deve ter um email válido.");
    }
    return { email: email.trim().toLowerCase(), displayName: typeof displayName === "string" ? displayName : "" };
  });
  if (new Set(normalized.map((item) => item.email)).size !== 2) {
    throw new Error("Os dois logins permitidos precisam ser diferentes.");
  }
  return normalized;
}

function fieldBlock(section, label, nextLabel) {
  const marker = "**" + label + "**";
  const labelIndex = section.indexOf(marker);
  if (labelIndex < 0) throw new Error("Campo de auditoria ausente: " + label);
  const markerEnd = labelIndex + marker.length;
  const nextIndex = nextLabel ? section.indexOf("**" + nextLabel + "**", markerEnd) : -1;
  const limit = nextIndex >= 0 ? nextIndex : section.length;
  const openingIndex = section.indexOf(FENCE, markerEnd);
  if (openingIndex >= 0 && openingIndex < limit) {
    const contentStart = section.indexOf("\n", openingIndex) + 1;
    const closingIndex = section.indexOf(FENCE, contentStart);
    if (closingIndex < 0 || closingIndex > limit) throw new Error("Bloco de auditoria sem fechamento.");
    return section.slice(contentStart, closingIndex).replace(/\r?\n$/, "");
  }
  return section.slice(markerEnd, limit).trim();
}

function parseRows(block) {
  if (/sem linhas/i.test(block)) return [];
  const rows = [];
  for (const rawLine of block.split(/\r?\n/)) {
    const line = rawLine.replace(/\r$/, "");
    const reference = /^([ON])(\d+)\s*\|\s*(.*)$/.exec(line);
    if (reference) {
      const value = reference[3].trimEnd();
      rows.push({
        reference: Number(reference[2]),
        text: value === "<linha em branco>" ? "" : value,
      });
    } else if (line.length > 0) {
      rows.push({ reference: null, text: line.trimEnd() });
    } else if (rows.length > 0) {
      rows.push({ reference: null, text: "" });
    }
  }
  return rows;
}

function rowsToText(rows) {
  return rows.map((row) => row.text).join("\n").trim();
}

function currentRows(reportRows, sourceLines) {
  return reportRows.map((row) => {
    if (row.reference === null) return row;
    const actual = sourceLines[row.reference - 1];
    if (actual === undefined) {
      throw new Error("Uma referência de linha da auditoria está fora da minuta atual.");
    }
    return { ...row, text: actual.trimEnd() };
  });
}

function rowSignature(rows) {
  return JSON.stringify(rows.map((row) => row.text.trimEnd()));
}

function referencedLines(rows) {
  return [...new Set(rows.map((row) => row.reference).filter((line) => Number.isInteger(line)))];
}

function changedReferenceLines(beforeRows, afterRows) {
  const lines = [];
  const count = Math.max(beforeRows.length, afterRows.length);
  for (let index = 0; index < count; index += 1) {
    const before = beforeRows[index];
    const after = afterRows[index];
    if ((before?.text ?? "") === (after?.text ?? "")) continue;
    const line = after?.reference ?? before?.reference;
    if (Number.isInteger(line)) lines.push(line);
  }
  return [...new Set(lines)];
}

function sectionsFromReport(report) {
  const headingPattern = /^### (MSA|DPA)\s+(\d{2})\s+—\s+(.+)$/gm;
  const headings = [...report.matchAll(headingPattern)];
  return headings.map((match, index) => {
    const end = index + 1 < headings.length ? headings[index + 1].index : report.length;
    return {
      family: match[1],
      number: match[2],
      title: match[3].trim(),
      section: report.slice(match.index, end),
    };
  });
}

function extractChanges(report, sourceTexts, author, baseDate, updatedDate) {
  const sections = sectionsFromReport(report);
  const baseEvents = [];
  const deltaEvents = [];
  const counts = { MSA: { base: 0, delta: 0 }, DPA: { base: 0, delta: 0 } };

  for (const entry of sections) {
    const familySource = DOC_SOURCES.find((item) => item.typeCode === entry.family);
    if (!familySource) throw new Error("Tipo de documento desconhecido no relatório.");
    const sourceLines = sourceTexts.get(familySource.documentId).split(/\r?\n/);
    const beforeRows = parseRows(fieldBlock(entry.section, "Texto original", "Texto atual"));
    const reportAfterRows = parseRows(fieldBlock(entry.section, "Texto atual", null));
    const latestRows = currentRows(reportAfterRows, sourceLines);
    const latestText = rowsToText(latestRows);
    const reportAfterText = rowsToText(reportAfterRows);
    const afterLines = referencedLines(reportAfterRows);
    const beforeText = rowsToText(beforeRows);
    const eventCode = entry.family + " " + entry.number;
    const baseId = entry.family.toLowerCase() + "-" + entry.number + "-" + baseDate;

    baseEvents.push({
      family: entry.family,
      documentId: familySource.documentId,
      event: {
        eventId: baseId,
        author,
        createdAt: baseDate,
        summary: eventCode + " — " + entry.title,
        anchorLine: afterLines[0] ?? null,
        anchorLines: afterLines,
        before: { markdown: beforeText },
        after: { markdown: reportAfterText },
      },
    });
    counts[entry.family].base += 1;

    if (rowSignature(reportAfterRows) !== rowSignature(latestRows)) {
      const deltaId = entry.family.toLowerCase() + "-" + entry.number + "-" + updatedDate;
      const deltaAnchorLines = changedReferenceLines(reportAfterRows, latestRows);
      deltaEvents.push({
        family: entry.family,
        documentId: familySource.documentId,
        event: {
          eventId: deltaId,
          author,
          createdAt: updatedDate,
          summary: eventCode + " — " + entry.title + " (atualização posterior)",
          anchorLine: deltaAnchorLines[0] ?? afterLines[0] ?? null,
          anchorLines: deltaAnchorLines.length ? deltaAnchorLines : afterLines,
          before: { markdown: reportAfterText },
          after: { markdown: latestText },
        },
      });
      counts[entry.family].delta += 1;
    }
  }

  if (!sections.length || !counts.MSA.base || !counts.DPA.base) {
    throw new Error("O relatório precisa conter blocos auditáveis para contrato e DPA.");
  }
  return { sections, baseEvents, deltaEvents, counts };
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex").toUpperCase();
}

function verifyReportHashes(report, fileContents) {
  for (const source of DOC_SOURCES) {
    const tick = String.fromCharCode(96);
    const escapedName = source.fileName.replaceAll(".", "\\.");
    const pattern = new RegExp("\\|\\s*" + tick + escapedName + tick + "\\s*\\|\\s*" + tick + "([A-Fa-f0-9]{64})" + tick, "i");
    const match = pattern.exec(report);
    if (!match || match[1].toUpperCase() !== sha256(fileContents.get(source.documentId))) {
      throw new Error("O hash atual da minuta não corresponde ao relatório; seed cancelada.");
    }
  }
}

function titleFromMarkdown(markdown) {
  const title = /^#\s+(.+?)\s*$/m.exec(markdown)?.[1];
  if (!title) throw new Error("Uma minuta não contém título Markdown.");
  return title.replace(/\*\*/g, "").trim();
}

function makeSnapshot(meta, markdown) {
  return {
    name: meta.name,
    description: meta.description,
    kind: meta.kind,
    status: meta.status,
    markdown,
  };
}

function composeDocuments(sourceTexts, changes, author, baseDate, updatedDate) {
  return DOC_SOURCES.map((source) => {
    const markdown = sourceTexts.get(source.documentId);
    const meta = {
      name: titleFromMarkdown(markdown),
      description: source.description,
      kind: source.kind,
      status: "revisao",
    };
    const audit = [...changes.baseEvents, ...changes.deltaEvents]
      .filter((entry) => entry.documentId === source.documentId)
      .map((entry) => ({
        ...entry.event,
        before: entry.event.before ? makeSnapshot(meta, entry.event.before.markdown) : null,
        after: makeSnapshot(meta, entry.event.after.markdown),
      }));
    return {
      documentId: source.documentId,
      payload: {
        schemaVersion: 1,
        ...meta,
        markdown,
        createdAt: baseDate,
        updatedAt: updatedDate,
        updatedBy: author,
        audit,
      },
    };
  });
}

function encryptPayload(payload, password) {
  const key = pbkdf2Sync(password, KEY_SALT, KDF_ITERATIONS, 32, "sha256");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(Buffer.from(JSON.stringify(payload), "utf8")),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return {
    envelopeVersion: 1,
    algorithm: "AES-GCM",
    keyDerivation: {
      algorithm: "PBKDF2",
      hash: "SHA-256",
      iterations: KDF_ITERATIONS,
      salt: Buffer.from(KEY_SALT, "utf8").toString("base64"),
    },
    iv: iv.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

async function main() {
  await discoverSources();
  const names = [REPORT_FILE, REVIEW_FILE, ...DOC_SOURCES.map((source) => source.fileName)];
  const loaded = await Promise.all(names.map(async (name) => {
    const value = await readFile(path.join(SOURCE_DIR, name), "utf8");
    return [name, value];
  }));
  const files = new Map(loaded);
  const report = files.get(REPORT_FILE);
  const review = files.get(REVIEW_FILE);
  if (!report || !review) throw new Error("O relatório e a revisão são necessários para preparar o seed.");
  const baseDate = reportDate(REPORT_FILE);
  const updatedDate = followupDate(review);
  if (Date.parse(updatedDate) <= Date.parse(baseDate)) throw new Error("A data da revisão posterior precisa ser mais recente que a do relatório.");
  const checkOnly = process.argv.includes("--check");
  const loginList = checkOnly ? [{ email: "", displayName: "Utilizador autorizado" }] : readLoginList();
  const author = loginList[0].displayName || loginList[0].email || "Utilizador autorizado";
  const sourceTexts = new Map(DOC_SOURCES.map((source) => [source.documentId, files.get(source.fileName)]));
  verifyReportHashes(report, sourceTexts);
  const changes = extractChanges(report, sourceTexts, author, baseDate, updatedDate);
  const documents = composeDocuments(sourceTexts, changes, author, baseDate, updatedDate);

  if (checkOnly) {
    console.log(`Fontes verificadas: ${changes.baseEvents.length} alterações originais (${changes.counts.MSA.base} MSA, ${changes.counts.DPA.base} DPA) e ${changes.deltaEvents.length} posteriores (${changes.counts.MSA.delta} MSA, ${changes.counts.DPA.delta} DPA). Nenhum upload realizado.`);
    return;
  }

  const password1 = process.env.CONTRATOS_ATOMICA_SENHA1;
  const password2 = process.env.CONTRATOS_ATOMICA_SENHA2;
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!password1 || !password2 || password1 !== password2) {
    throw new Error("Defina CONTRATOS_ATOMICA_SENHA1 e CONTRATOS_ATOMICA_SENHA2 com o mesmo valor, sem os colocar no Git.");
  }
  if (!supabaseUrl || !publishableKey) {
    throw new Error("Defina VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no ambiente local.");
  }

  const supabase = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: sessionData, error: loginError } = await supabase.auth.signInWithPassword({
    email: loginList[0].email,
    password: password1,
  });
  if (loginError || !sessionData.session) {
    throw new Error("Não foi possível autenticar a conta de importação. Confirme a conta e a palavra-passe.");
  }

  try {
    const { data: existingData, error: listError } = await supabase.functions.invoke("contratos-atomica-api", {
      body: { action: "list" },
    });
    if (listError || !Array.isArray(existingData?.documents)) {
      throw new Error("A API privada não está configurada para listar documentos.");
    }
    const existingIds = new Set(existingData.documents.map((record) => record.documentId));
    let imported = 0;
    for (const document of documents) {
      if (existingIds.has(document.documentId)) continue;
      const encryptedPayload = encryptPayload(document.payload, password1);
      const { error } = await supabase.functions.invoke("contratos-atomica-api", {
        body: { action: "save", documentId: document.documentId, encryptedPayload, expectedRevision: 0 },
      });
      if (error) throw new Error("Falha ao importar um documento; o texto permaneceu cifrado no cliente.");
      imported += 1;
    }
    const changeCount = changes.baseEvents.length + changes.deltaEvents.length;
    console.log(`Seed concluído. Documentos novos: ${imported}; alterações: ${changeCount}. Conteúdo enviado apenas cifrado.`);
  } finally {
    await supabase.auth.signOut();
  }
}

main().catch((error) => fail(error instanceof Error ? error.message : "Falha ao preparar o seed."));
