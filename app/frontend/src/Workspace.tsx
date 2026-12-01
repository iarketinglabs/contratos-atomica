import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  AlignLeft,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  FilePlus2,
  FileText,
  Filter,
  History,
  LockKeyhole,
  Menu,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import AuditFlow from "./components/AuditFlow";
import CompareDialog from "./components/CompareDialog";
import MarkdownReader from "./components/MarkdownReader";
import { ParticleField } from "./components/particle-field";
import { DocumentConflictError, getEncryptedHistory, listEncryptedDocuments, saveEncryptedDocument } from "./lib/api";
import { decryptDocument, encryptDocument } from "./lib/crypto";
import {
  collectHeadings,
  formatDate,
  isDocumentChanged,
  kindLabels,
  makeEvent,
  makeSnapshot,
  rebaseAuditEvents,
  statusLabels,
} from "./lib/format";
import type {
  AppDocument,
  AuditEvent,
  DocumentKind,
  DocumentStatus,
  PrivateDocument,
} from "./types";

interface WorkspaceProps {
  session: Session;
  vaultKey: CryptoKey;
  onSignOut: () => void;
}

const kindOptions = Object.keys(kindLabels) as DocumentKind[];
const statusOptions = Object.keys(statusLabels) as DocumentStatus[];

export default function Workspace({ session, vaultKey, onSignOut }: WorkspaceProps) {
  const [documents, setDocuments] = useState<AppDocument[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PrivateDocument | null>(null);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [vaultReady, setVaultReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [hasConflict, setHasConflict] = useState(false);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<DocumentKind | "todos">("todos");
  const [statusFilter, setStatusFilter] = useState<DocumentStatus | "todos">("todos");
  const [changeSummary, setChangeSummary] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileAuditOpen, setMobileAuditOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyVersions, setHistoryVersions] = useState<PrivateDocument[]>([]);
  const [anchorPositions, setAnchorPositions] = useState<Record<number, number>>({});
  const [connectors, setConnectors] = useState<Array<{ id: string; path: string }>>([]);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

  const layoutRef = useRef<HTMLDivElement>(null);
  const flowRef = useRef<HTMLDivElement>(null);
  const readerRef = useRef<HTMLDivElement>(null);
  const readerPanelRef = useRef<HTMLElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const actor = useMemo(() => {
    const fullName = session.user.user_metadata?.full_name;
    return typeof fullName === "string" && fullName.trim()
      ? fullName.trim()
      : session.user.email ?? "Utilizador autorizado";
  }, [session.user.email, session.user.user_metadata]);

  const activeDocument = documents.find((document) => document.documentId === activeId) ?? null;
  const currentContent = editing ? draft : activeDocument;
  const visibleDocuments = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("pt-PT");
    return [...documents]
      .filter((document) => kindFilter === "todos" || document.kind === kindFilter)
      .filter((document) => statusFilter === "todos" || document.status === statusFilter)
      .filter((document) => !normalizedQuery || `${document.name} ${document.description}`.toLocaleLowerCase("pt-PT").includes(normalizedQuery))
      .sort((left, right) => left.name.localeCompare(right.name, "pt-PT"));
  }, [documents, kindFilter, query, statusFilter]);
  const outline = useMemo(() => collectHeadings(currentContent?.markdown ?? ""), [currentContent?.markdown]);
  const activeEvents = activeDocument?.audit ?? [];
  const isDirty = activeDocument && draft ? activeDocument.localOnly || isDocumentChanged(activeDocument, draft) : false;

  const refreshDocuments = useCallback(async () => {
    setLoading(true);
    setVaultReady(false);
    setError("");
    try {
      const response = await listEncryptedDocuments();
      const results = await Promise.allSettled(response.documents.map(async (record) => ({
        ...(await decryptDocument(record.encryptedPayload, vaultKey)),
        documentId: record.documentId,
        revision: record.revision,
      })));
      const decrypted = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      const allOpened = decrypted.length === response.documents.length;
      setDocuments(decrypted);
      setVaultReady(allOpened);
      if (!allOpened) setError("Um ou mais documentos não puderam ser abertos. A edição e a gravação ficam bloqueadas até confirmar a palavra-passe correta.");
      setActiveId((previous) => previous && decrypted.some((document) => document.documentId === previous)
        ? previous
        : decrypted[0]?.documentId ?? null);
      return allOpened;
    } catch (loadError) {
      setVaultReady(false);
      setError(loadError instanceof Error && loadError.message === "Não foi possível carregar o catálogo."
        ? loadError.message
        : "Não foi possível abrir o catálogo cifrado. Atualize para tentar novamente ou termine a sessão.");
      return false;
    } finally {
      setLoading(false);
    }
  }, [vaultKey]);

  useEffect(() => {
    void refreshDocuments();
  }, [refreshDocuments]);

  useEffect(() => {
    setEditing(false);
    setDraft(null);
    setChangeSummary("");
    setSelectedEvent(null);
  }, [activeId]);

  const measureAnchors = useCallback(() => {
    if (!readerRef.current || !flowRef.current || editing) {
      setAnchorPositions({});
      return;
    }
    const flowTop = flowRef.current.getBoundingClientRect().top;
    const next: Record<number, number> = {};
    readerRef.current.querySelectorAll<HTMLElement>("[data-annotation-anchor]").forEach((marker) => {
      const line = Number(marker.dataset.annotationAnchor);
      if (!Number.isFinite(line)) return;
      const rect = marker.getBoundingClientRect();
      next[line] = rect.top + rect.height / 2 - flowTop;
    });
    setAnchorPositions((current) => {
      const keys = Object.keys(next);
      if (keys.length === Object.keys(current).length && keys.every((key) => Math.abs((current[Number(key)] ?? 0) - next[Number(key)]) < 1)) {
        return current;
      }
      return next;
    });
  }, [editing]);

  useLayoutEffect(() => {
    const frame = window.requestAnimationFrame(measureAnchors);
    const reader = readerPanelRef.current;
    if (!reader || typeof ResizeObserver === "undefined") return () => window.cancelAnimationFrame(frame);
    const observer = new ResizeObserver(measureAnchors);
    observer.observe(reader);
    window.addEventListener("resize", measureAnchors);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", measureAnchors);
    };
  }, [measureAnchors, activeId, currentContent?.markdown, editing]);

  const measureConnectors = useCallback(() => {
    const layout = layoutRef.current;
    const reader = readerPanelRef.current;
    if (!layout || !reader || editing || window.matchMedia("(max-width: 780px)").matches) {
      setConnectors([]);
      return;
    }
    const layoutRect = layout.getBoundingClientRect();
    const next: Array<{ id: string; path: string }> = [];
    for (const event of activeEvents) {
      const markers = Array.from(readerRef.current?.querySelectorAll<HTMLElement>("[data-annotation-event-ids]") ?? [])
        .filter((marker) => marker.dataset.annotationEventIds?.split(" ").includes(event.eventId));
      const card = layout.querySelector<HTMLElement>(`.audit-panel [data-audit-card="${event.eventId}"]`);
      if (!markers.length || !card || card.getClientRects().length === 0) continue;
      const cardRect = card.getBoundingClientRect();
      const targetY = cardRect.top + cardRect.height / 2 - layoutRect.top;
      const endX = cardRect.left - layoutRect.left;
      markers.forEach((marker, index) => {
        const markerRect = marker.getBoundingClientRect();
        const sourceY = markerRect.top + markerRect.height / 2 - layoutRect.top;
        const startX = Math.min(markerRect.right - layoutRect.left + 4, endX - 10);
        if (endX <= startX) return;
        const bend = Math.max(12, (endX - startX) * 0.48);
        next.push({
          id: `${event.eventId}-${index}`,
          path: `M ${startX} ${sourceY} C ${startX + bend} ${sourceY}, ${endX - bend} ${targetY}, ${endX} ${targetY}`,
        });
      });
    }
    setConnectors(next);
  }, [activeEvents, editing]);

  useLayoutEffect(() => {
    const frame = window.requestAnimationFrame(measureConnectors);
    const layout = layoutRef.current;
    if (!layout || typeof ResizeObserver === "undefined") return () => window.cancelAnimationFrame(frame);
    const observer = new ResizeObserver(measureConnectors);
    observer.observe(layout);
    window.addEventListener("resize", measureConnectors);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", measureConnectors);
    };
  }, [measureConnectors, anchorPositions, activeId, currentContent?.markdown]);

  function chooseDocument(document: AppDocument) {
    if (hasConflict) {
      setError("Resolva o conflito de gravação e recarregue este documento antes de abrir outro.");
      return;
    }
    setActiveId(document.documentId);
    setSidebarOpen(false);
  }

  function startEditing() {
    if (!activeDocument || !vaultReady) return;
    setDraft({
      schemaVersion: activeDocument.schemaVersion,
      name: activeDocument.name,
      description: activeDocument.description,
      kind: activeDocument.kind,
      status: activeDocument.status,
      markdown: activeDocument.markdown,
      createdAt: activeDocument.createdAt,
      updatedAt: activeDocument.updatedAt,
      updatedBy: activeDocument.updatedBy,
      audit: activeDocument.audit,
    });
    setEditing(true);
    setChangeSummary("");
  }

  function cancelEditing() {
    if (hasConflict) {
      void discardDraftAndReload();
      return;
    }
    if (activeDocument?.localOnly) {
      const remaining = documents.filter((document) => document.documentId !== activeDocument.documentId);
      setDocuments(remaining);
      setActiveId(remaining[0]?.documentId ?? null);
    }
    setDraft(null);
    setEditing(false);
    setChangeSummary("");
  }

  async function saveDraft() {
    if (!vaultReady || !activeDocument || !draft || (!activeDocument.localOnly && !isDocumentChanged(activeDocument, draft))) return;
    setSaving(true);
    setError("");
    try {
      const before = activeDocument.localOnly ? null : makeSnapshot(activeDocument);
      const after = makeSnapshot(draft);
      const event = makeEvent(before, after, actor, changeSummary);
      const priorAudit = activeDocument.localOnly
        ? []
        : rebaseAuditEvents(activeDocument.audit, before?.markdown ?? "", after.markdown);
      const savedDocument: PrivateDocument = {
        ...draft,
        schemaVersion: 1,
        createdAt: activeDocument.createdAt,
        updatedAt: event.createdAt,
        updatedBy: actor,
        audit: [...priorAudit, event],
      };
      const encryptedPayload = await encryptDocument(savedDocument, vaultKey);
      const response = await saveEncryptedDocument(activeDocument.documentId, encryptedPayload, activeDocument.revision);
      const appDocument: AppDocument = { ...savedDocument, documentId: activeDocument.documentId, revision: response.revision };
      setDocuments((current) => current.map((document) => document.documentId === appDocument.documentId ? appDocument : document));
      setDraft(null);
      setEditing(false);
      setChangeSummary("");
      setHasConflict(false);
      setError("");
    } catch (saveError) {
      if (saveError instanceof DocumentConflictError) {
        setHasConflict(true);
        setError(`${saveError.message} Descarte o rascunho e carregue a versão mais recente antes de continuar.`);
      } else {
        setError(saveError instanceof Error ? saveError.message : "Não foi possível guardar a versão cifrada.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !vaultReady || hasConflict) return;
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (!extension || !["md", "txt", "docx"].includes(extension)) {
      setError("Formato não suportado. Importe um ficheiro .md, .txt ou .docx.");
      return;
    }

    setError("");
    try {
      let markdown: string;
      if (extension === "docx") {
        const { default: mammoth } = await import("mammoth");
        const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
        markdown = result.value;
      } else {
        markdown = await file.text();
      }
      const now = new Date().toISOString();
      const name = file.name.replace(/\.(md|txt|docx)$/i, "").trim() || "Novo documento";
      const document: AppDocument = {
        documentId: crypto.randomUUID(),
        schemaVersion: 1,
        name,
        description: "",
        kind: "outro",
        status: "revisao",
        markdown,
        createdAt: now,
        updatedAt: now,
        updatedBy: actor,
        audit: [],
        revision: 0,
        localOnly: true,
      };
      setDocuments((current) => [document, ...current]);
      setActiveId(document.documentId);
      setDraft(document);
      setEditing(true);
      setChangeSummary(`Importação de ${extension.toUpperCase()}`);
      setSidebarOpen(false);
    } catch {
      setError("Não foi possível ler o ficheiro. Confirme se está íntegro e volte a importar.");
    }
  }

  async function openHistory() {
    if (!activeDocument) return;
    setHistoryLoading(true);
    setHistoryError("");
    setHistoryOpen(true);
    try {
      const response = await getEncryptedHistory(activeDocument.documentId);
      const snapshots = await Promise.all(response.versions.map((version) => decryptDocument(version.encryptedPayload, vaultKey)));
      snapshots.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
      setHistoryVersions(snapshots);
    } catch {
      setHistoryVersions([]);
      setHistoryError("Não foi possível abrir o histórico cifrado deste documento.");
    } finally {
      setHistoryLoading(false);
    }
  }

  function compareHistory(version: PrivateDocument, index: number) {
    if (!activeDocument) return;
    setSelectedEvent({
      eventId: `history-${index}-${activeDocument.documentId}`,
      author: version.updatedBy,
      createdAt: version.updatedAt,
      summary: `Versão histórica ${formatDate(version.updatedAt)}`,
      anchorLine: null,
      before: makeSnapshot(version),
      after: makeSnapshot(activeDocument),
    });
  }

  function createBlankDocument() {
    if (!vaultReady || hasConflict) return;
    const now = new Date().toISOString();
    const document: AppDocument = {
      documentId: crypto.randomUUID(),
      schemaVersion: 1,
      name: "Novo documento",
      description: "",
      kind: "outro",
      status: "revisao",
      markdown: "",
      createdAt: now,
      updatedAt: now,
      updatedBy: actor,
      audit: [],
      revision: 0,
      localOnly: true,
    };
    setDocuments((current) => [document, ...current]);
    setActiveId(document.documentId);
    setDraft(document);
    setEditing(true);
    setChangeSummary("Criação do documento");
    setSidebarOpen(false);
  }

  async function discardDraftAndReload() {
    const refreshed = await refreshDocuments();
    if (refreshed) {
      setDraft(null);
      setEditing(false);
      setChangeSummary("");
      setHasConflict(false);
      setError("");
    } else {
      setHasConflict(true);
      setError("Não foi possível carregar a versão mais recente. O seu rascunho continua aberto; tente recarregar novamente.");
    }
  }

  function openComparison(eventId: string) {
    const event = activeEvents.find((item) => item.eventId === eventId);
    if (event) setSelectedEvent(event);
  }

  const documentView = currentContent;
  const createConnectorPaths = connectors.map((connector) => (
    <path key={connector.id} d={connector.path} className="audit-connector" />
  ));

  return (
    <div className="workspace-app">
      <header className="topbar">
        <button type="button" className="icon-button mobile-menu-button" aria-label="Abrir navegação" onClick={() => setSidebarOpen(true)}>
          <Menu size={19} />
        </button>
        <div className="topbar-brand">
          <span className="topbar-atom" aria-hidden="true"><span /><span /></span>
          <span>ATOMICA <b>/</b> CONTRATOS</span>
        </div>
        <div className="topbar-center"><span>ÁREA PRIVADA</span><span className="topbar-separator">/</span><span>REVISÃO DOCUMENTAL</span></div>
        <div className="topbar-user">
          <span className="online-dot" aria-hidden="true" />
          <span className="topbar-user-email">{session.user.email}</span>
          <button type="button" className="topbar-signout" onClick={onSignOut}>Sair <ArrowUpRight size={13} /></button>
        </div>
      </header>

      <div className="workspace-body">
        {sidebarOpen && <button type="button" className="sidebar-backdrop" aria-label="Fechar navegação" onClick={() => setSidebarOpen(false)} />}
        <aside className={`left-rail${sidebarOpen ? " left-rail-open" : ""}`}>
          <div className="particle-scope catalog-particle-scope"><ParticleField /></div>
          <div className="rail-heading">
            <div className="rail-label"><span className="rail-label-dot" />BIBLIOTECA PRIVADA</div>
            <button type="button" className="icon-button rail-close" aria-label="Fechar navegação" onClick={() => setSidebarOpen(false)}><X size={17} /></button>
          </div>

          <div className="catalog-heading">
            <div>
              <span className="section-index">01 / DOCUMENTOS</span>
              <h1>Biblioteca</h1>
            </div>
            <button type="button" className="add-document-button" aria-label="Criar documento" title="Criar documento vazio" onClick={createBlankDocument} disabled={!vaultReady || hasConflict}><Plus size={17} /></button>
          </div>

          <label className="search-box">
            <Search size={15} aria-hidden="true" />
            <input value={query} onChange={(inputEvent) => setQuery(inputEvent.target.value)} placeholder="Pesquisar documentos" aria-label="Pesquisar documentos" />
            {query ? <button type="button" aria-label="Limpar pesquisa" onClick={() => setQuery("")}><X size={13} /></button> : <kbd>⌘ K</kbd>}
          </label>

          <div className="catalog-filters">
            <label>
              <span className="sr-only">Filtrar por tipo</span>
              <Filter size={13} aria-hidden="true" />
              <select value={kindFilter} onChange={(inputEvent) => setKindFilter(inputEvent.target.value as DocumentKind | "todos")} aria-label="Filtrar por tipo">
                <option value="todos">Todos os tipos</option>
                {kindOptions.map((kind) => <option value={kind} key={kind}>{kindLabels[kind]}</option>)}
              </select>
              <ChevronDown size={12} aria-hidden="true" />
            </label>
            <label>
              <span className="sr-only">Filtrar por estado</span>
              <select value={statusFilter} onChange={(inputEvent) => setStatusFilter(inputEvent.target.value as DocumentStatus | "todos")} aria-label="Filtrar por estado">
                <option value="todos">Todos os estados</option>
                {statusOptions.map((status) => <option value={status} key={status}>{statusLabels[status]}</option>)}
              </select>
              <ChevronDown size={12} aria-hidden="true" />
            </label>
          </div>

          <div className="document-list" aria-label="Documentos">
            {loading ? <div className="list-loading"><span className="tiny-spinner" />A abrir biblioteca…</div> : null}
            {!loading && visibleDocuments.length === 0 && (
              <div className="catalog-empty">
                {documents.length === 0 ? <FileText size={17} /> : <Search size={17} />}
                <span>{documents.length === 0 ? "Ainda sem documentos" : "Nenhum resultado"}</span>
              </div>
            )}
            {!loading && visibleDocuments.map((document, index) => (
              <button
                key={document.documentId}
                type="button"
                className={`document-list-item${document.documentId === activeId ? " active" : ""}`}
                onClick={() => chooseDocument(document)}
              >
                <span className={`document-list-icon ${document.status}`}><FileText size={16} /></span>
                <span className="document-list-copy">
                  <strong>{document.name || "Sem título"}</strong>
                  <span className="document-list-meta">{kindLabels[document.kind]} <i>·</i> {statusLabels[document.status]}</span>
                  <span className="document-list-description">{document.description || "Sem descrição"}</span>
                </span>
                {document.localOnly ? <span className="local-draft-dot" title="Rascunho local" /> : <span className="document-list-number">{String(index + 1).padStart(2, "0")}</span>}
              </button>
            ))}
          </div>

          <div className="outline-section">
            <div className="outline-title"><AlignLeft size={14} />SUMÁRIO DO DOCUMENTO</div>
            {outline.length === 0 ? (
              <span className="outline-empty">{documentView ? "Sem títulos neste documento" : "Selecione um documento"}</span>
            ) : (
              <nav className="outline-list" aria-label="Sumário do documento">
                {outline.slice(0, 12).map((heading) => (
                  <button
                    type="button"
                    key={`${heading.line}-${heading.id}`}
                    className={`outline-link level-${Math.min(heading.level, 3)}`}
                    onClick={() => document.getElementById(heading.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  >
                    <span className="outline-line">{String(heading.line).padStart(2, "0")}</span>
                    <span>{heading.title}</span>
                  </button>
                ))}
                {outline.length > 12 && <span className="outline-more">+ {outline.length - 12} secções</span>}
              </nav>
            )}
          </div>

          <div className="rail-footer">
            <div className="rail-safe"><ShieldCheck size={14} /><span>Dados cifrados no navegador</span></div>
            <span className="rail-footnote">{documents.length} {documents.length === 1 ? "documento" : "documentos"} na biblioteca</span>
          </div>
        </aside>

        <main className="main-column">
          <div className="content-toolbar">
            <div className="breadcrumb">
              <span>Biblioteca</span><ChevronRight size={13} /><strong>{documentView?.name || "Visão geral"}</strong>
            </div>
            <div className="toolbar-actions">
              {activeDocument && vaultReady && !editing && (
                <>
                  <button type="button" className="secondary-button history-button" onClick={() => void openHistory()}><History size={15} />Histórico</button>
                  <button type="button" className="primary-button edit-button" onClick={startEditing}><Pencil size={14} />Editar documento</button>
                </>
              )}
              {activeDocument && vaultReady && editing && (
                <>
                  <button type="button" className="secondary-button" onClick={cancelEditing} disabled={saving}>{hasConflict ? "Descartar e recarregar" : "Cancelar"}</button>
                  <button type="button" className="primary-button save-button" onClick={() => void saveDraft()} disabled={saving || hasConflict || !draft || (!activeDocument.localOnly && !isDirty)}>
                    {saving ? <span className="button-spinner" /> : <Check size={15} />}{saving ? "A cifrar e guardar…" : "Guardar versão"}
                  </button>
                </>
              )}
              {activeDocument && vaultReady && <button type="button" className="icon-button mobile-toolbar-more" aria-label="Mais ações" onClick={() => setMobileToolsOpen((open) => !open)}><MoreHorizontal size={17} /></button>}
            </div>
          </div>

          {mobileToolsOpen && activeDocument && vaultReady && (
            <div className="mobile-tools-menu">
              {!editing ? <button type="button" onClick={startEditing}><Pencil size={14} />Editar documento</button> : null}
              <button type="button" onClick={() => void openHistory()}><History size={14} />Histórico</button>
              {editing ? <button type="button" onClick={cancelEditing}><X size={14} />{hasConflict ? "Descartar e recarregar" : "Cancelar edição"}</button> : null}
              {editing ? <button type="button" onClick={() => void saveDraft()} disabled={saving || hasConflict}><Check size={14} />Guardar versão</button> : null}
            </div>
          )}

          {error && <div className="workspace-alert" role="alert"><span>{error}</span>{hasConflict ? <button type="button" className="workspace-alert-action" onClick={() => void discardDraftAndReload()} disabled={loading}>Descartar rascunho e recarregar</button> : !vaultReady ? <button type="button" className="workspace-alert-action" onClick={() => void refreshDocuments()} disabled={loading}>Tentar novamente</button> : <button type="button" aria-label="Fechar aviso" onClick={() => setError("")}><X size={14} /></button>}</div>}

          {loading && documents.length === 0 ? (
            <div className="workspace-loading"><span className="loading-orbit" /><strong>A abrir a biblioteca cifrada</strong><span>Os metadados só são lidos depois da desencriptação neste navegador.</span></div>
          ) : !vaultReady && documents.length === 0 ? (
            <VaultUnavailable onRetry={() => void refreshDocuments()} onSignOut={onSignOut} loading={loading} />
          ) : !activeDocument || !documentView ? (
            <EmptyWorkspace onImport={() => importInputRef.current?.click()} onCreate={createBlankDocument} disabled={!vaultReady} />
          ) : (
            <div className="document-stage">
              {!vaultReady && <div className="read-only-notice"><LockKeyhole size={14} /><span>Leitura apenas: confirme que todos os documentos foram abertos antes de editar ou importar.</span></div>}
              <div className="document-intro">
                <div className="document-kicker"><span>{kindLabels[documentView.kind].toUpperCase()}</span><i />{statusLabels[documentView.status].toUpperCase()}</div>
                <div className="document-title-row">
                  <h1>{documentView.name || "Sem título"}</h1>
                  <div className="document-meta-top"><Clock3 size={13} />Atualizado {formatDate(documentView.updatedAt)}</div>
                </div>
                <p>{documentView.description || "Documento da biblioteca privada de revisão contratual."}</p>
              </div>

              <div className="review-layout" ref={layoutRef}>
                <svg className="connector-layer" aria-hidden="true" focusable="false">
                  {createConnectorPaths}
                </svg>

                <article className={`reader-panel${editing ? " reader-panel-editing" : ""}`} ref={readerPanelRef}>
                  <div className="reader-panel-head">
                    <div className="reader-panel-label"><BookOpen size={14} />DOCUMENTO</div>
                    <span className="reader-page-indicator">LEITURA / {String(outline.length || 1).padStart(2, "0")} SECÇÕES</span>
                  </div>
                  {editing && draft ? (
                    <div className="editor-form">
                      <div className="editor-form-head"><Pencil size={15} />MODO DE EDIÇÃO <span>As alterações são cifradas antes de guardar.</span></div>
                      <label className="editor-field editor-name-field">
                        <span>Nome do documento</span>
                        <input value={draft.name} onChange={(inputEvent) => setDraft({ ...draft, name: inputEvent.target.value })} maxLength={180} disabled={!vaultReady} />
                      </label>
                      <label className="editor-field">
                        <span>Descrição</span>
                        <input value={draft.description} onChange={(inputEvent) => setDraft({ ...draft, description: inputEvent.target.value })} maxLength={360} placeholder="Contexto breve para a biblioteca" disabled={!vaultReady} />
                      </label>
                      <div className="editor-select-grid">
                        <label className="editor-field">
                          <span>Tipo</span>
                          <select value={draft.kind} onChange={(inputEvent) => setDraft({ ...draft, kind: inputEvent.target.value as DocumentKind })} disabled={!vaultReady}>
                            {kindOptions.map((kind) => <option value={kind} key={kind}>{kindLabels[kind]}</option>)}
                          </select>
                        </label>
                        <label className="editor-field">
                          <span>Estado</span>
                          <select value={draft.status} onChange={(inputEvent) => setDraft({ ...draft, status: inputEvent.target.value as DocumentStatus })} disabled={!vaultReady}>
                            {statusOptions.map((status) => <option value={status} key={status}>{statusLabels[status]}</option>)}
                          </select>
                        </label>
                      </div>
                      <div className="editor-markdown-label"><span>Conteúdo Markdown</span><span><AlignLeft size={12} />MARKDOWN</span></div>
                      <textarea
                        className="markdown-editor"
                        value={draft.markdown}
                        onChange={(inputEvent) => setDraft({ ...draft, markdown: inputEvent.target.value })}
                        spellCheck
                        disabled={!vaultReady}
                        aria-label="Editar conteúdo Markdown"
                        placeholder="# Título do documento&#10;&#10;Escreva ou cole o conteúdo neste espaço."
                      />
                      <label className="editor-field change-summary-field">
                        <span>Nota desta alteração <small>opcional</small></span>
                        <input value={changeSummary} onChange={(inputEvent) => setChangeSummary(inputEvent.target.value)} maxLength={240} placeholder="Descreva brevemente a revisão" disabled={!vaultReady} />
                      </label>
                    </div>
                  ) : (
                    <div className="reader-content" ref={readerRef}>
                      <MarkdownReader markdown={documentView.markdown} events={activeEvents} onOpenEvent={openComparison} />
                    </div>
                  )}
                </article>

                <aside className="audit-panel">
                  <div className="audit-panel-head">
                    <div className="audit-heading-main"><span className="audit-index">02</span><span><strong>Trilha de auditoria</strong><small>Alterações ligadas ao documento</small></span></div>
                    <span className="audit-count">{activeEvents.length.toString().padStart(2, "0")}</span>
                  </div>
                  <div className="audit-track-label"><span>EVENTOS</span><span>MAIS ANTIGO <ArrowRight size={11} /> RECENTE</span></div>
                  <div ref={flowRef} className="audit-flow-wrap">
                    <AuditFlow events={activeEvents} anchorPositions={anchorPositions} onSelect={setSelectedEvent} />
                  </div>
                  <div className="audit-panel-footer"><LockKeyhole size={13} /><span>Notas e comparações cifradas no envelope.</span></div>
                </aside>
              </div>

              <div className="document-footer">
                <span>Última alteração por <strong>{documentView.updatedBy}</strong></span>
                <span><span className="safe-check"><Check size={10} /></span>Conteúdo guardado de forma cifrada</span>
              </div>
            </div>
          )}

          <input ref={importInputRef} className="visually-hidden" type="file" accept=".md,.txt,.docx,text/markdown,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => void handleImport(event)} />
          <button type="button" className="mobile-audit-button" onClick={() => setMobileAuditOpen(true)}>
            <PanelRight size={17} /><span>Trilha de auditoria</span><b>{activeEvents.length}</b><ArrowUpRight size={14} />
          </button>
        </main>
      </div>

      <div className="mobile-bottom-sheet-root">
        {mobileAuditOpen && (
          <div className="sheet-backdrop" role="presentation" onMouseDown={(mouseEvent) => {
            if (mouseEvent.target === mouseEvent.currentTarget) setMobileAuditOpen(false);
          }}>
            <section className="mobile-audit-sheet" role="dialog" aria-modal="true" aria-labelledby="mobile-audit-title">
              <div className="sheet-grabber" />
              <header className="sheet-header"><div><span className="eyebrow">TRILHA DE AUDITORIA · {activeEvents.length.toString().padStart(2, "0")}</span><h2 id="mobile-audit-title">Alterações do documento</h2></div><button type="button" className="icon-button" aria-label="Fechar trilha" onClick={() => setMobileAuditOpen(false)}><X size={18} /></button></header>
              <div className="sheet-events"><AuditFlow events={activeEvents} anchorPositions={{}} onSelect={(item) => { setSelectedEvent(item); setMobileAuditOpen(false); }} compact /></div>
            </section>
          </div>
        )}
      </div>

      {selectedEvent && <CompareDialog event={selectedEvent} onClose={() => setSelectedEvent(null)} />}

      {historyOpen && (
        <div className="dialog-backdrop" role="presentation" onMouseDown={(mouseEvent) => {
          if (mouseEvent.target === mouseEvent.currentTarget) setHistoryOpen(false);
        }}>
          <section className="history-dialog" role="dialog" aria-modal="true" aria-labelledby="history-title">
            <header className="dialog-header">
              <div><div className="eyebrow">VERSÕES IMUTÁVEIS</div><h2 id="history-title">Histórico do documento</h2></div>
              <button type="button" className="icon-button dialog-close" aria-label="Fechar histórico" onClick={() => setHistoryOpen(false)}><X size={18} /></button>
            </header>
            <p className="history-intro">Cada gravação cria uma nova versão cifrada. Selecione uma para comparar com a versão atual.</p>
            {historyLoading ? <div className="history-loading"><span className="tiny-spinner" />A abrir versões cifradas…</div> : null}
            {historyError ? <div className="form-alert" role="alert">{historyError}</div> : null}
            {!historyLoading && !historyError && historyVersions.length === 0 ? <div className="history-empty">Ainda não existem versões guardadas.</div> : null}
            <div className="history-list">
              {historyVersions.map((version, index) => (
                <button type="button" className="history-row" key={`${version.updatedAt}-${index}`} onClick={() => compareHistory(version, index)}>
                  <span className="history-version-number">{String(historyVersions.length - index).padStart(2, "0")}</span>
                  <span className="history-version-main"><strong>{version.name}</strong><span>{formatDate(version.updatedAt)} <i>·</i> {version.updatedBy}</span></span>
                  <span className="history-version-events">{version.audit.length} {version.audit.length === 1 ? "evento" : "eventos"}</span>
                  <ArrowUpRight size={15} />
                </button>
              ))}
            </div>
            <footer className="dialog-footer"><span>Autor e data são lidos do payload depois da desencriptação.</span><button type="button" className="secondary-button" onClick={() => setHistoryOpen(false)}>Fechar</button></footer>
          </section>
        </div>
      )}

      {vaultReady && !hasConflict && <div className="import-float-wrap">
        <button type="button" className="import-float" onClick={() => importInputRef.current?.click()}><FilePlus2 size={15} /><span>Importar ficheiro</span><ArrowUpRight size={13} /></button>
      </div>}
    </div>
  );
}

function EmptyWorkspace({ onImport, onCreate, disabled }: { onImport: () => void; onCreate: () => void; disabled: boolean }) {
  return (
    <div className="empty-workspace">
      <div className="empty-workspace-mark"><FileText size={24} /></div>
      <div className="eyebrow">BIBLIOTECA CIFRADA</div>
      <h2>Um lugar claro para<br />cada revisão.</h2>
      <p>Importe um documento para começar a acompanhar versões, alterações e decisões numa trilha única.</p>
      <div className="empty-workspace-actions">
        <button type="button" className="primary-button" onClick={onImport} disabled={disabled}><ArrowDownToLine size={15} />Importar documento</button>
        <button type="button" className="secondary-button" onClick={onCreate} disabled={disabled}><Plus size={15} />Criar vazio</button>
      </div>
      <div className="empty-format-note"><span>.MD</span><span>.TXT</span><span>.DOCX</span><i />O conteúdo só é cifrado ao guardar uma versão.
      </div>
    </div>
  );
}

function VaultUnavailable({ onRetry, onSignOut, loading }: { onRetry: () => void; onSignOut: () => void; loading: boolean }) {
  return (
    <div className="empty-workspace vault-unavailable">
      <div className="empty-workspace-mark"><LockKeyhole size={23} /></div>
      <div className="eyebrow">BIBLIOTECA BLOQUEADA</div>
      <h2>Não foi possível<br />abrir os documentos.</h2>
      <p>Confirme a palavra-passe usada na biblioteca cifrada. Os documentos permanecem intactos e nenhuma edição está disponível até a abertura ser concluída.</p>
      <div className="empty-workspace-actions">
        <button type="button" className="primary-button" onClick={onRetry} disabled={loading}>{loading ? "A tentar…" : "Tentar novamente"}</button>
        <button type="button" className="secondary-button" onClick={onSignOut}>Terminar sessão</button>
      </div>
    </div>
  );
}
