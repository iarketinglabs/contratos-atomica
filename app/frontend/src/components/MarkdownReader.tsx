import { useMemo, type CSSProperties, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { MessageSquareText } from "lucide-react";
import type { AuditEvent } from "../types";
import { collectHeadings, headingSlug } from "../lib/format";

interface MarkdownReaderProps {
  markdown: string;
  events: AuditEvent[];
  onOpenEvent: (eventId: string) => void;
}

interface PositionedNode {
  position?: {
    start?: { line?: number };
    end?: { line?: number };
  };
}

interface LineRange {
  start: number;
  end: number;
}

function nodeRange(node: PositionedNode | undefined): LineRange | null {
  const start = node?.position?.start?.line;
  const end = node?.position?.end?.line ?? start;
  return start ? { start, end: end ?? start } : null;
}

function textContent(value: ReactNode): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(textContent).join("");
  if (value && typeof value === "object" && "props" in value) {
    return textContent((value.props as { children?: ReactNode }).children);
  }
  return "";
}

function collectAnchoredDescendantLines(
  value: ReactNode,
  componentTypes: Set<unknown>,
  events: AuditEvent[],
  parentRange: LineRange | null,
  lines = new Set<number>(),
): Set<number> {
  if (Array.isArray(value)) {
    value.forEach((child) => collectAnchoredDescendantLines(child, componentTypes, events, parentRange, lines));
    return lines;
  }
  if (!value || typeof value !== "object" || !("type" in value) || !("props" in value)) return lines;
  const element = value as { type: unknown; props: { children?: ReactNode; node?: PositionedNode } };
  const childRange = nodeRange(element.props.node);
  if (parentRange && childRange && componentTypes.has(element.type)) {
    const minLine = Math.max(parentRange.start, childRange.start);
    const maxLine = Math.min(parentRange.end, childRange.end);
    if (minLine <= maxLine) {
      for (const event of events) {
        const eventLines = event.anchorLines?.length ? event.anchorLines : event.anchorLine ? [event.anchorLine] : [];
        eventLines.forEach((line) => {
          if (line >= minLine && line <= maxLine) lines.add(line);
        });
      }
    }
  }
  collectAnchoredDescendantLines(element.props.children, componentTypes, events, parentRange, lines);
  return lines;
}

function classes(current: string | undefined, added: string | false): string {
  return [current, added || ""].filter(Boolean).join(" ");
}

export default function MarkdownReader({ markdown, events, onOpenEvent }: MarkdownReaderProps) {
  const headingIds = useMemo(() => new Map(collectHeadings(markdown).map((heading) => [heading.line, heading.id])), [markdown]);
  const highlightedLines = useMemo(() => {
    const lines = new Set<number>();
    for (const event of events) {
      const eventLines = event.anchorLines?.length ? event.anchorLines : event.anchorLine ? [event.anchorLine] : [];
      eventLines.forEach((line) => lines.add(line));
    }
    return lines;
  }, [events]);

  const affectedEvents = (range: LineRange | null) => {
    if (!range) return [];
    return events.filter((event) => {
      const eventLines = event.anchorLines?.length ? event.anchorLines : event.anchorLine ? [event.anchorLine] : [];
      return eventLines.some((line) => line >= range.start && line <= range.end);
    });
  };

  const isAudited = (range: LineRange | null) => {
    if (!range) return false;
    for (let line = range.start; line <= range.end; line += 1) {
      if (highlightedLines.has(line)) return true;
    }
    return false;
  };

  const marker = (range: LineRange | null, coveredLines: Set<number> = new Set()) => {
    if (!range) return null;
    const eventsByAnchor = new Map<number, AuditEvent[]>();
    for (const event of events) {
      const eventLines = event.anchorLines?.length ? event.anchorLines : event.anchorLine ? [event.anchorLine] : [];
      const line = eventLines
        .filter((anchor) => anchor >= range.start && anchor <= range.end && !coveredLines.has(anchor))
        .sort((left, right) => left - right)[0];
      if (!line) continue;
      const group = eventsByAnchor.get(line) ?? [];
      group.push(event);
      eventsByAnchor.set(line, group);
    }
    return Array.from(eventsByAnchor.entries()).map(([line, lineEvents], index) => {
      const label = lineEvents.length === 1
        ? "Abrir comparação desta alteração"
        : `Abrir ${lineEvents.length} comparações desta alteração`;
      const style: CSSProperties = index ? { transform: `translateY(calc(-50% + ${index * 24}px))` } : {};
      return (
        <button
          key={`${line}-${lineEvents[0].eventId}`}
          type="button"
          className="annotation-marker"
          data-annotation-event-ids={lineEvents.map((event) => event.eventId).join(" ")}
          data-annotation-anchor={lineEvents.some((event) => event.anchorLine === line) ? line : undefined}
          data-annotation-secondary-anchor={lineEvents.some((event) => event.anchorLine === line) ? undefined : line}
          aria-label={label}
          title={label}
          style={style}
          onClick={() => onOpenEvent(lineEvents[lineEvents.length - 1].eventId)}
        >
          {lineEvents.length > 1 ? <span>{lineEvents.length}</span> : <MessageSquareText size={13} />}
        </button>
      );
    });
  };

  const headingId = (range: LineRange | null, children: ReactNode) =>
    (range && headingIds.get(range.start)) || headingSlug(textContent(children)) || "section";

  const markerComponents = new Set<unknown>();
  const components: Components = {
    h1: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <h1 {...props} id={headingId(range, children)} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited")}>
        {audited ? <span className="audited-text">{children}</span> : children}{marker(range)}
      </h1>;
    },
    h2: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <h2 {...props} id={headingId(range, children)} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited")}>
        {audited ? <span className="audited-text">{children}</span> : children}{marker(range)}
      </h2>;
    },
    h3: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <h3 {...props} id={headingId(range, children)} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited")}>
        {audited ? <span className="audited-text">{children}</span> : children}{marker(range)}
      </h3>;
    },
    h4: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <h4 {...props} id={headingId(range, children)} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited")}>
        {audited ? <span className="audited-text">{children}</span> : children}{marker(range)}
      </h4>;
    },
    h5: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <h5 {...props} id={headingId(range, children)} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited")}>
        {audited ? <span className="audited-text">{children}</span> : children}{marker(range)}
      </h5>;
    },
    h6: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <h6 {...props} id={headingId(range, children)} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited")}>
        {audited ? <span className="audited-text">{children}</span> : children}{marker(range)}
      </h6>;
    },
    p: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <p {...props} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited")}>
        {audited ? <span className="audited-text">{children}</span> : children}{marker(range)}
      </p>;
    },
    li: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      const coveredLines = collectAnchoredDescendantLines(children, markerComponents, events, range);
      return <li {...props} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited")}>
        {children}{marker(range, coveredLines)}
      </li>;
    },
    blockquote: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      const coveredLines = collectAnchoredDescendantLines(children, markerComponents, events, range);
      return <blockquote {...props} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited")}>
        {children}{marker(range, coveredLines)}
      </blockquote>;
    },
    table: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <div className="markdown-table-wrap" data-source-line={range?.start}>
        <div className="markdown-table-scroller">
          <table {...props} className={classes(props.className, audited && "markdown-audited-table")}>
            {children}
          </table>
        </div>
        {marker(range)}
      </div>;
    },
    tr: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <tr {...props} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited-row")}>
        {children}
      </tr>;
    },
    th: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <th {...props} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited-cell")}>
        {children}
      </th>;
    },
    td: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <td {...props} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited-cell")}>
        {children}
      </td>;
    },
    pre: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <div className="markdown-code-wrap" data-source-line={range?.start}>
        <pre {...props} className={classes(props.className, audited && "markdown-audited-code-block")}>
          {children}
        </pre>
        {marker(range)}
      </div>;
    },
    code: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <code {...props} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited-code")}>
        {audited ? <span className="audited-text">{children}</span> : children}
      </code>;
    },
  };
  [components.h1, components.h2, components.h3, components.h4, components.h5, components.h6, components.p, components.li, components.blockquote, components.pre, components.table]
    .forEach((component) => markerComponents.add(component));

  return (
    <div className="markdown-body">
      {markdown.trim() ? (
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
          {markdown}
        </ReactMarkdown>
      ) : (
        <p className="empty-document-copy">Este documento ainda não tem conteúdo.</p>
      )}
    </div>
  );
}
