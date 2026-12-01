import { diffLines } from "diff";
import type { AuditEvent, DocumentKind, DocumentStatus, OutlineHeading, PrivateDocument } from "../types";

export const kindLabels: Record<DocumentKind, string> = {
  "contrato-cliente": "Contrato com cliente",
  "contrato-sociedade": "Contrato societário",
  "contrato-fornecedor": "Contrato com fornecedor",
  dpa: "Acordo de tratamento de dados",
  adenda: "Adenda",
  politica: "Política",
  proposta: "Proposta",
  outro: "Outro",
};

export const statusLabels: Record<DocumentStatus, string> = {
  revisao: "Em revisão",
  aprovado: "Aprovado",
  assinado: "Assinado",
  arquivado: "Arquivado",
};

export function makeSnapshot(document: Pick<PrivateDocument, "name" | "description" | "kind" | "status" | "markdown">) {
  return {
    name: document.name,
    description: document.description,
    kind: document.kind,
    status: document.status,
    markdown: document.markdown,
  };
}

export function makeEvent(
  before: ReturnType<typeof makeSnapshot> | null,
  after: ReturnType<typeof makeSnapshot>,
  author: string,
  summary: string,
): AuditEvent {
  const anchorLines = before
    ? changedMarkdownLines(before.markdown, after.markdown)
    : after.markdown.trim() ? changedMarkdownLines("", after.markdown) : [];
  return {
    eventId: crypto.randomUUID(),
    author,
    createdAt: new Date().toISOString(),
    summary: summary.trim() || (before ? "Documento atualizado" : "Documento importado"),
    anchorLine: anchorLines[0] ?? null,
    anchorLines,
    before,
    after,
  };
}

export function rebaseAuditEvents(events: AuditEvent[], before: string, after: string): AuditEvent[] {
  if (before === after) return events;
  const positions = linePositionMap(before, after);
  return events.map((event) => {
    const previousLines = event.anchorLines?.length
      ? event.anchorLines
      : event.anchorLine ? [event.anchorLine] : [];
    const anchorLines = [...new Set(previousLines
      .map((line) => positions.get(line))
      .filter((line): line is number => line !== undefined))];
    const anchorLine = event.anchorLine === null
      ? anchorLines[0] ?? null
      : positions.get(event.anchorLine) ?? anchorLines[0] ?? null;
    return { ...event, anchorLine, anchorLines };
  });
}

function linePositionMap(before: string, after: string): Map<number, number> {
  const positions = new Map<number, number>();
  let beforeLine = 1;
  let afterLine = 1;
  let removed: { start: number; count: number } | null = null;
  const lineCount = (value: string) => value.split("\n").length - (value.endsWith("\n") ? 1 : 0);

  for (const part of diffLines(before, after)) {
    const count = lineCount(part.value);
    if (part.removed) {
      removed = { start: beforeLine, count };
      beforeLine += count;
      continue;
    }
    if (part.added) {
      if (removed) {
        const paired = Math.min(removed.count, count);
        for (let offset = 0; offset < paired; offset += 1) {
          positions.set(removed.start + offset, afterLine + offset);
        }
        removed = null;
      }
      afterLine += count;
      continue;
    }

    removed = null;
    for (let offset = 0; offset < count; offset += 1) {
      positions.set(beforeLine + offset, afterLine + offset);
    }
    beforeLine += count;
    afterLine += count;
  }
  return positions;
}

function changedMarkdownLines(before: string, after: string): number[] {
  if (before === after) return [];
  let line = 1;
  const changed: number[] = [];
  for (const part of diffLines(before, after)) {
    const lineCount = part.value.split("\n").length - (part.value.endsWith("\n") ? 1 : 0);
    if (part.added) {
      for (let offset = 0; offset < lineCount; offset += 1) changed.push(line + offset);
      line += lineCount;
    } else if (!part.removed) {
      line += lineCount;
    }
  }
  if (changed.length) return [...new Set(changed)];
  if (!after) return [];
  return [Math.max(1, Math.min(line, after.split("\n").length))];
}

export function getDiff(before: string | null, after: string) {
  return diffLines(before ?? "", after).map((part, index) => ({
    id: `${index}-${part.added ? "a" : part.removed ? "r" : "s"}`,
    value: part.value,
    added: Boolean(part.added),
    removed: Boolean(part.removed),
  }));
}

export function collectHeadings(markdown: string): OutlineHeading[] {
  const headings: OutlineHeading[] = [];
  const slugCounts = new Map<string, number>();
  let inFence = false;
  markdown.split("\n").forEach((line, index) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) return;
    const title = match[2].replace(/\*\*|__|\*|_|`/g, "").trim();
    const baseId = headingSlug(title) || "section";
    const count = (slugCounts.get(baseId) ?? 0) + 1;
    slugCounts.set(baseId, count);
    headings.push({ line: index + 1, level: match[1].length, title, id: count === 1 ? baseId : `${baseId}-${count}` });
  });
  return headings;
}

export function headingSlug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

export function formatDate(value: string, options: Intl.DateTimeFormatOptions = {}): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Data indisponível";
  return new Intl.DateTimeFormat("pt-PT", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...options,
  }).format(date);
}

export function isDocumentChanged(left: PrivateDocument, right: PrivateDocument): boolean {
  return (
    left.name !== right.name ||
    left.description !== right.description ||
    left.kind !== right.kind ||
    left.status !== right.status ||
    left.markdown !== right.markdown
  );
}
