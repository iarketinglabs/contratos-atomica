import { useEffect } from "react";
import { ArrowDown, ArrowUp, CalendarDays, X } from "lucide-react";
import type { AuditEvent } from "../types";
import { formatDate, getDiff, kindLabels, statusLabels } from "../lib/format";

interface CompareDialogProps {
  event: AuditEvent;
  onClose: () => void;
}

export default function CompareDialog({ event, onClose }: CompareDialogProps) {
  const changes = getDiff(event.before?.markdown ?? null, event.after.markdown);

  useEffect(() => {
    function onKeyDown(keyEvent: KeyboardEvent) {
      if (keyEvent.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const metadataChanges = [
    ["Nome", event.before?.name ?? "Documento novo", event.after.name],
    ["Tipo", event.before ? kindLabels[event.before.kind] : "—", kindLabels[event.after.kind]],
    ["Estado", event.before ? statusLabels[event.before.status] : "—", statusLabels[event.after.status]],
    ["Descrição", event.before?.description || "—", event.after.description || "—"],
  ].filter(([, before, after]) => before !== after);

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(mouseEvent) => {
      if (mouseEvent.target === mouseEvent.currentTarget) onClose();
    }}>
      <section className="compare-dialog" role="dialog" aria-modal="true" aria-labelledby="compare-title">
        <header className="dialog-header">
          <div>
            <div className="eyebrow">TRILHA DE AUDITORIA</div>
            <h2 id="compare-title">Comparação da alteração</h2>
          </div>
          <button type="button" className="icon-button dialog-close" aria-label="Fechar comparação" onClick={onClose}><X size={18} /></button>
        </header>
        <div className="compare-meta">
          <span><CalendarDays size={14} />{formatDate(event.createdAt)}</span>
          <span className="compare-author">por <strong>{event.author}</strong></span>
          <span className="compare-summary">{event.summary}</span>
        </div>
        {metadataChanges.length > 0 && (
          <div className="metadata-diff">
            <h3>Metadados alterados</h3>
            {metadataChanges.map(([label, before, after]) => (
              <div className="metadata-diff-row" key={label}>
                <span>{label}</span>
                <del>{before}</del>
                <ArrowDown size={13} aria-hidden="true" />
                <ins>{after}</ins>
              </div>
            ))}
          </div>
        )}
        <div className="text-diff-heading">
          <h3>Texto do documento</h3>
          <span><span className="diff-legend removed" />Removido <span className="diff-legend added" />Adicionado</span>
        </div>
        <div className="text-diff" aria-label="Diferenças no texto">
          {changes.length === 0 ? (
            <p className="no-text-diff">O conteúdo textual não foi alterado nesta versão.</p>
          ) : changes.map((part) => (
            <div className={`diff-line${part.added ? " diff-added" : part.removed ? " diff-removed" : ""}`} key={part.id}>
              <span className="diff-sign" aria-hidden="true">
                {part.added ? <ArrowDown size={12} /> : part.removed ? <ArrowUp size={12} /> : null}
              </span>
              <pre>{part.value || "\n"}</pre>
            </div>
          ))}
        </div>
        <footer className="dialog-footer">
          <span>Comparação cifrada junto ao histórico da versão.</span>
          <button type="button" className="secondary-button" onClick={onClose}>Fechar</button>
        </footer>
      </section>
    </div>
  );
}
