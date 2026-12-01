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

  const affectedEvents = (range: LineRange | null, primaryOnly = false) => {
    if (!range) return [];
    return events.filter((event) => {
      const eventLines = primaryOnly
        ? event.anchorLine ? [event.anchorLine] : []
        : event.anchorLines?.length ? event.anchorLines : event.anchorLine ? [event.anchorLine] : [];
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

  const marker = (range: LineRange | null) => {
    const anchoredEvents = affectedEvents(range, true);
    if (!anchoredEvents.length) return null;
    const eventsByAnchor = new Map<number, AuditEvent[]>();
    for (const event of anchoredEvents) {
      if (!event.anchorLine) continue;
      const group = eventsByAnchor.get(event.anchorLine) ?? [];
      group.push(event);
      eventsByAnchor.set(event.anchorLine, group);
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
          data-annotation-anchor={line}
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
      return <li {...props} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited")}>
        {children}{marker(range)}
      </li>;
    },
    blockquote: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <blockquote {...props} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited")}>
        {children}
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
      return <pre {...props} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited-code-block")}>
        {children}{marker(range)}
      </pre>;
    },
    code: ({ node, children, ...props }) => {
      const range = nodeRange(node);
      const audited = isAudited(range);
      return <code {...props} data-source-line={range?.start} className={classes(props.className, audited && "markdown-audited-code")}>
        {audited ? <span className="audited-text">{children}</span> : children}
      </code>;
    },
  };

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
