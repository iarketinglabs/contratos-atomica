import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, MessageSquareText, UserRound } from "lucide-react";
import type { AuditEvent } from "../types";
import { formatDate } from "../lib/format";

interface AuditFlowProps {
  events: AuditEvent[];
  anchorPositions: Record<number, number>;
  onSelect: (event: AuditEvent) => void;
  compact?: boolean;
}

export default function AuditFlow({ events, anchorPositions, onSelect, compact = false }: AuditFlowProps) {
  const cardRefs = useRef(new Map<string, HTMLButtonElement>());
  const [cardHeights, setCardHeights] = useState<Record<string, number>>({});

  const orderedEvents = useMemo(
    () => [...events].sort((left, right) => {
      const leftY = left.anchorLine ? anchorPositions[left.anchorLine] ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
      const rightY = right.anchorLine ? anchorPositions[right.anchorLine] ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
      return leftY - rightY || left.createdAt.localeCompare(right.createdAt);
    }),
    [events, anchorPositions],
  );

  const flow = useMemo(() => {
    let cursor = 12;
    const positions: Record<string, number> = {};
    for (const event of orderedEvents) {
      const height = cardHeights[event.eventId] ?? 148;
      const anchorY = event.anchorLine ? anchorPositions[event.anchorLine] : undefined;
      const preferred = anchorY == null ? cursor : Math.max(12, anchorY - height * 0.3);
      const top = Math.max(cursor, preferred);
      positions[event.eventId] = top;
      cursor = top + height + 18;
    }
    return { positions, height: orderedEvents.length ? cursor : 0 };
  }, [orderedEvents, anchorPositions, cardHeights]);

  useLayoutEffect(() => {
    const measure = () => {
      const measured: Record<string, number> = {};
      for (const event of orderedEvents) {
        const card = cardRefs.current.get(event.eventId);
        if (card) measured[event.eventId] = Math.ceil(card.getBoundingClientRect().height);
      }
      setCardHeights((current) => {
        const changed = Object.entries(measured).some(([id, height]) => current[id] !== height);
        return changed ? { ...current, ...measured } : current;
      });
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    for (const card of cardRefs.current.values()) observer?.observe(card);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [orderedEvents, compact]);

  if (events.length === 0) {
    return (
      <div className="audit-empty">
        <span className="audit-empty-icon"><MessageSquareText size={18} /></span>
        <strong>Sem alterações registadas</strong>
        <span>As próximas revisões aparecem aqui ligadas ao texto.</span>
      </div>
    );
  }

  return (
    <div
      className={`audit-flow${compact ? " audit-flow-compact" : ""}`}
      style={compact ? undefined : { height: `${flow.height + 8}px` }}
    >
      {orderedEvents.map((event) => (
        <button
          key={event.eventId}
          ref={(element) => {
            if (element) cardRefs.current.set(event.eventId, element);
            else cardRefs.current.delete(event.eventId);
          }}
          type="button"
          className="audit-card"
          data-audit-card={event.eventId}
          aria-label={`Abrir comparação: ${event.summary}, por ${event.author}, ${formatDate(event.createdAt)}`}
          style={compact ? undefined : { top: `${flow.positions[event.eventId] ?? 12}px` }}
          onClick={() => onSelect(event)}
        >
          <span className="audit-card-marker" aria-hidden="true"><span /></span>
          <span className="audit-card-topline">
            <span className="audit-card-kind">ALTERAÇÃO</span>
            <span className="audit-card-date"><CalendarDays size={12} />{formatDate(event.createdAt, { year: undefined, hour: undefined, minute: undefined })}</span>
          </span>
          <strong className="audit-card-summary">{event.summary}</strong>
          <span className="audit-card-author"><UserRound size={13} />{event.author}</span>
          <span className="audit-card-action">Ver comparação <span aria-hidden="true">↗</span></span>
        </button>
      ))}
    </div>
  );
}
