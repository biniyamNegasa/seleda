"use client";

import * as React from "react";
import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from "@ui-sdk/react/toolbar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ui-sdk/react/tooltip";
import {
  noteHasPeleDiagram,
  parseNoteSegments,
  renderPeleDiagram,
} from "../lib/wereqet/pele";
import {
  PAPER_TONES,
  type Note,
  type PaperTone,
} from "../lib/wereqet/types";

interface NoteCardProps {
  note: Note;
  selected: boolean;
  showToolbar: boolean;
  toolbarSide: "top" | "bottom";
  editing: boolean;
  dragging: boolean;
  isClustered: boolean;
  /** Number of total cards in this stack when collapsed as the stack's lead card (0 = not collapsed) */
  collapsedStackCount?: number;
  /** True when hidden underneath a collapsed cluster stack */
  hiddenInStack?: boolean;
  /** True when currently targeted by an active elastic connector drag */
  connectTarget?: boolean;
  registerElement: (id: string, el: HTMLElement | null) => void;
  onPointerDown: (noteId: string, event: React.PointerEvent<HTMLElement>) => void;
  onStartResize: (noteId: string, event: React.PointerEvent<HTMLElement>) => void;
  onStartConnect: (noteId: string, event: React.PointerEvent<HTMLElement>) => void;
  onExpandStack?: (clusterId: string) => void;
  onSelect: (noteId: string) => void;
  onStartEdit: (noteId: string) => void;
  onStopEdit: (noteId: string) => void;
  onChangeText: (noteId: string, nextText: string) => void;
  onChangeTone: (noteId: string, tone: PaperTone) => void;
  onTogglePin: (noteId: string) => void;
  onPeel: (noteId: string) => void;
  onDuplicate: (noteId: string) => void;
  onDelete: (noteId: string) => void;
  onNudge: (noteId: string, dx: number, dy: number) => void;
}

const CHECK_LINE_RE = /^(\s*-\s*\[)([ xX])(\]\s*)(.*)$/;
const URL_SPLIT_RE = /(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;

function renderInlineTextWithLinks(text: string): React.ReactNode {
  if (!text.includes("http://") && !text.includes("https://")) {
    return text;
  }
  const parts = text.split(URL_SPLIT_RE);
  return parts.map((part, idx) => {
    if (part.startsWith("http://") || part.startsWith("https://")) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="wereqet-note-link"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderPlainTextBlock(
  text: string,
  startLine: number,
  noteId: string,
  onToggleCheckbox: (lineIndex: number) => void,
) {
  const lines = text.split("\n");
  return lines.map((line, offset) => {
    const lineIndex = startLine + offset;
    const match = CHECK_LINE_RE.exec(line);
    if (match) {
      const checked = match[2].toLowerCase() === "x";
      const label = match[4];
      const checkId = `chk_${noteId}_${lineIndex}`;
      return (
        <div
          key={lineIndex}
          className="wereqet-check-row"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <input
            id={checkId}
            type="checkbox"
            className="wereqet-check-box"
            checked={checked}
            onChange={() => onToggleCheckbox(lineIndex)}
            aria-label={label || `Checklist item ${lineIndex + 1}`}
          />
          <label
            htmlFor={checkId}
            className="wereqet-check-text"
            data-checked={checked ? "true" : "false"}
            onClick={(e) => e.stopPropagation()}
          >
            {label ? renderInlineTextWithLinks(label) : "\u00A0"}
          </label>
        </div>
      );
    }

    return (
      <div key={lineIndex}>
        {line.length > 0 ? renderInlineTextWithLinks(line) : "\u00A0"}
      </div>
    );
  });
}

const PeleDiagramBlock = React.memo(function PeleDiagramBlock({
  code,
  idPrefix,
}: {
  code: string;
  idPrefix: string;
}) {
  const rendered = React.useMemo(
    () => renderPeleDiagram(code, idPrefix),
    [code, idPrefix],
  );

  if (!rendered.ok) {
    return (
      <div className="wereqet-pele-error" role="status">
        Diagram syntax: {rendered.error}
      </div>
    );
  }

  return (
    <div
      className="wereqet-pele-diagram"
      aria-label={`${rendered.type} diagram`}
      dangerouslySetInnerHTML={{ __html: rendered.svg }}
    />
  );
});

function NoteToolTip({
  label,
  side,
  children,
}: {
  label: string;
  side: "top" | "bottom";
  children: React.ReactElement;
}) {
  return (
    <Tooltip delay={350}>
      <TooltipTrigger render={children} />
      <TooltipContent className="wereqet-tooltip" side={side} sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

export const NoteCard = React.memo(function NoteCard({
  note,
  selected,
  showToolbar,
  toolbarSide,
  editing,
  dragging,
  isClustered,
  collapsedStackCount = 0,
  hiddenInStack = false,
  connectTarget = false,
  registerElement,
  onPointerDown,
  onStartResize,
  onStartConnect,
  onExpandStack,
  onSelect,
  onStartEdit,
  onStopEdit,
  onChangeText,
  onChangeTone,
  onTogglePin,
  onPeel,
  onDuplicate,
  onDelete,
  onNudge,
}: NoteCardProps) {
  const articleRef = React.useRef<HTMLElement | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  const setRef = React.useCallback(
    (el: HTMLElement | null) => {
      articleRef.current = el;
      registerElement(note.id, el);
    },
    [note.id, registerElement],
  );

  const segments = React.useMemo(() => parseNoteSegments(note.text), [note.text]);
  const hasDiagram = React.useMemo(
    () => segments.some((s) => s.kind === "diagram"),
    [segments],
  );
  const diagramBlocks = React.useMemo(
    () => segments.filter((s) => s.kind === "diagram"),
    [segments],
  );

  // Auto-focus & auto-grow textarea when entering edit mode
  React.useEffect(() => {
    if (!editing) return;
    const raf = window.requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus();
      ta.selectionStart = ta.value.length;
      ta.selectionEnd = ta.value.length;
      ta.style.height = "auto";
      ta.style.height = `${Math.max(44, ta.scrollHeight)}px`;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [editing]);

  React.useEffect(() => {
    if (editing && textareaRef.current) {
      const ta = textareaRef.current;
      ta.style.height = "auto";
      ta.style.height = `${Math.max(44, ta.scrollHeight)}px`;
    }
  }, [editing, note.text, note.width]);

  const handleToggleCheckbox = React.useCallback(
    (lineIndex: number) => {
      const lines = note.text.split("\n");
      const line = lines[lineIndex];
      if (!line) return;
      const match = CHECK_LINE_RE.exec(line);
      if (!match) return;
      const nextMark = match[2].toLowerCase() === "x" ? " " : "x";
      lines[lineIndex] = `${match[1]}${nextMark}${match[3]}${match[4]}`;
      onChangeText(note.id, lines.join("\n"));
    },
    [note.id, note.text, onChangeText],
  );

  const handleInsertChecklist = React.useCallback(() => {
    const trimmed = note.text;
    const prefix =
      trimmed.length === 0
        ? "- [ ] "
        : trimmed.endsWith("\n")
          ? "- [ ] "
          : "\n- [ ] ";
    onChangeText(note.id, `${trimmed}${prefix}`);
    if (!editing) {
      onStartEdit(note.id);
    } else {
      window.requestAnimationFrame(() => {
        const ta = textareaRef.current;
        if (ta) {
          ta.focus();
          ta.selectionStart = ta.value.length;
          ta.selectionEnd = ta.value.length;
        }
      });
    }
  }, [editing, note.id, note.text, onChangeText, onStartEdit]);

  const handleInsertDiagram = React.useCallback(() => {
    const trimmed = note.text;
    const snippet = "```mermaid\nflowchart LR\n  A[Start] --> B[Next]\n```";
    const nextText = trimmed.trim().length === 0 ? snippet : `${trimmed}\n\n${snippet}`;
    onChangeText(note.id, nextText);
    if (!editing) {
      onStartEdit(note.id);
    }
  }, [editing, note.id, note.text, onChangeText, onStartEdit]);

  const handleArticleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (editing) return;
    if (e.target !== articleRef.current) return;

    if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      if (collapsedStackCount > 1 && note.clusterId && onExpandStack) {
        onExpandStack(note.clusterId);
      } else {
        onStartEdit(note.id);
      }
      return;
    }

    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      onDelete(note.id);
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      onDuplicate(note.id);
      return;
    }

    if (!e.metaKey && !e.ctrlKey && !e.altKey) {
      if (e.key === "p" || e.key === "P") {
        e.preventDefault();
        onTogglePin(note.id);
        return;
      }
      if ((e.key === "e" || e.key === "E") && isClustered) {
        e.preventDefault();
        onPeel(note.id);
        return;
      }
    }

    const step = e.shiftKey ? 48 : 16;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onNudge(note.id, -step, 0);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onNudge(note.id, step, 0);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      onNudge(note.id, 0, -step);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      onNudge(note.id, 0, step);
    }
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onStopEdit(note.id);
      articleRef.current?.focus();
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      onStopEdit(note.id);
      articleRef.current?.focus();
      return;
    }

    if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      if (start === end) {
        const value = ta.value;
        const lineStart = value.lastIndexOf("\n", start - 1) + 1;
        const currentLine = value.slice(lineStart, start);
        const match = CHECK_LINE_RE.exec(currentLine);
        if (match) {
          e.preventDefault();
          const hasContent = match[4].trim().length > 0;
          if (!hasContent) {
            const nextValue = value.slice(0, lineStart) + value.slice(end);
            onChangeText(note.id, nextValue);
            window.requestAnimationFrame(() => {
              ta.selectionStart = lineStart;
              ta.selectionEnd = lineStart;
            });
          } else {
            const insert = "\n- [ ] ";
            const nextValue = value.slice(0, start) + insert + value.slice(end);
            const nextCaret = start + insert.length;
            onChangeText(note.id, nextValue);
            window.requestAnimationFrame(() => {
              ta.selectionStart = nextCaret;
              ta.selectionEnd = nextCaret;
            });
          }
        }
      }
    }
  };

  const preventToolbarBlur = (e: React.PointerEvent | React.MouseEvent) => {
    e.stopPropagation();
    if (editing) {
      e.preventDefault();
    }
  };

  const firstLine = note.text.split("\n")[0]?.trim() || "Empty note";
  const accessibleName = firstLine.length > 48 ? `${firstLine.slice(0, 48)}…` : firstLine;
  const tooltipSide = toolbarSide === "bottom" ? "bottom" : "top";
  const isDiagramCode = hasDiagram || noteHasPeleDiagram(note.text);

  return (
    <article
      ref={setRef}
      className="wereqet-note"
      style={{
        width: `${note.width}px`,
        zIndex: note.zOrder + (dragging ? 1200 : selected ? 700 : 0),
      }}
      data-note-id={note.id}
      data-tone={note.tone}
      data-selected={selected ? "true" : "false"}
      data-editing={editing ? "true" : "false"}
      data-dragging={dragging ? "true" : "false"}
      data-pinned={note.pinned ? "true" : "false"}
      data-has-diagram={isDiagramCode ? "true" : "false"}
      data-stack-lead={collapsedStackCount > 1 ? "true" : "false"}
      data-hidden-stack={hiddenInStack ? "true" : "false"}
      data-connect-target={connectTarget ? "true" : "false"}
      tabIndex={hiddenInStack ? -1 : 0}
      aria-hidden={hiddenInStack ? "true" : undefined}
      aria-label={
        collapsedStackCount > 1
          ? `Collapsed paper stack (${collapsedStackCount} sheets): ${accessibleName}`
          : `Paper note: ${accessibleName}`
      }
      onPointerDown={(e) => {
        if (editing || hiddenInStack) return;
        onPointerDown(note.id, e);
      }}
      onFocus={() => {
        if (!selected && !hiddenInStack) onSelect(note.id);
      }}
      onDoubleClick={(e) => {
        if (hiddenInStack) return;
        e.stopPropagation();
        if (collapsedStackCount > 1 && note.clusterId && onExpandStack) {
          onExpandStack(note.clusterId);
        } else {
          onStartEdit(note.id);
        }
      }}
      onKeyDown={handleArticleKeyDown}
    >
      {note.pinned ? <span className="wereqet-pinhead" aria-hidden="true" /> : null}

      {/* Floating contextual toolbar */}
      {showToolbar && !dragging && !hiddenInStack ? (
        <Toolbar
          className="wereqet-note-toolbar"
          data-side={toolbarSide}
          aria-label="Note formatting and actions"
          orientation="horizontal"
          onPointerDown={preventToolbarBlur}
          onMouseDown={preventToolbarBlur}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {PAPER_TONES.map((tone) => (
            <NoteToolTip key={tone.id} label={`${tone.label} paper`} side={tooltipSide}>
              <ToolbarButton
                className="wereqet-swatch"
                aria-label={`${tone.label} paper`}
                aria-pressed={note.tone === tone.id}
                onClick={() => onChangeTone(note.id, tone.id)}
              >
                <span
                  className="wereqet-swatch-dot"
                  style={{ backgroundColor: `var(--tone-${tone.id})` }}
                  aria-hidden="true"
                />
              </ToolbarButton>
            </NoteToolTip>
          ))}

          <ToolbarSeparator className="wereqet-hud-sep" />

          <NoteToolTip label={editing ? "Finish editing" : "Edit text"} side={tooltipSide}>
            <ToolbarButton
              className="wereqet-note-tool-btn"
              aria-label="Edit note text"
              aria-pressed={editing}
              onClick={() => {
                if (editing) {
                  onStopEdit(note.id);
                  articleRef.current?.focus();
                } else {
                  onStartEdit(note.id);
                }
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z" />
              </svg>
            </ToolbarButton>
          </NoteToolTip>

          <NoteToolTip label={note.pinned ? "Unpin note (P)" : "Pin note to desk (P)"} side={tooltipSide}>
            <ToolbarButton
              className="wereqet-note-tool-btn"
              aria-label="Pin note to desk"
              aria-pressed={note.pinned}
              onClick={() => onTogglePin(note.id)}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 17v5" />
                <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
              </svg>
            </ToolbarButton>
          </NoteToolTip>

          <NoteToolTip label="Add checklist item" side={tooltipSide}>
            <ToolbarButton
              className="wereqet-note-tool-btn"
              aria-label="Add checklist item"
              onClick={handleInsertChecklist}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="5" width="6" height="6" rx="1" />
                <path d="m4.5 8 1 1 2-2" />
                <path d="M13 8h8" />
                <path d="M13 16h8" />
                <rect x="3" y="13" width="6" height="6" rx="1" />
              </svg>
            </ToolbarButton>
          </NoteToolTip>

          {!isDiagramCode ? (
            <NoteToolTip label="Insert Pele diagram" side={tooltipSide}>
              <ToolbarButton
                className="wereqet-note-tool-btn"
                aria-label="Insert Pele diagram"
                onClick={handleInsertDiagram}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="2" y="8" width="6" height="8" rx="1.5" />
                  <rect x="16" y="3" width="6" height="6" rx="1.5" />
                  <rect x="16" y="15" width="6" height="6" rx="1.5" />
                  <path d="M8 12h4v-6h4" />
                  <path d="M12 12v6h4" />
                </svg>
              </ToolbarButton>
            </NoteToolTip>
          ) : null}

          {isClustered ? (
            <NoteToolTip label="Peel free (E or Alt+drag)" side={tooltipSide}>
              <ToolbarButton
                className="wereqet-note-tool-btn"
                aria-label="Peel note from cluster"
                onClick={() => onPeel(note.id)}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 15 3 21" />
                  <path d="M15 3h6v6" />
                  <path d="m21 3-7 7" />
                  <path d="M3 16v5h5" />
                </svg>
              </ToolbarButton>
            </NoteToolTip>
          ) : null}

          <NoteToolTip label="Duplicate note" side={tooltipSide}>
            <ToolbarButton
              className="wereqet-note-tool-btn"
              aria-label="Duplicate note"
              onClick={() => onDuplicate(note.id)}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="8" y="8" width="12" height="12" rx="2" />
                <path d="M4 16V6a2 2 0 0 1 2-2h10" />
              </svg>
            </ToolbarButton>
          </NoteToolTip>

          <NoteToolTip label="Delete note" side={tooltipSide}>
            <ToolbarButton
              className="wereqet-note-tool-btn"
              data-danger="true"
              aria-label="Delete note"
              onClick={() => onDelete(note.id)}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 6h18" />
                <path d="M8 6V4h8v2" />
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              </svg>
            </ToolbarButton>
          </NoteToolTip>
        </Toolbar>
      ) : null}

      {/* Elastic Connector drag port (drag from right edge dot to link another note) */}
      {!editing && !dragging && !hiddenInStack ? (
        <button
          type="button"
          className="wereqet-connect-handle"
          aria-label="Drag to connect this note to another note"
          title="Drag to link another note"
          onPointerDown={(e) => {
            e.stopPropagation();
            onStartConnect(note.id, e);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      ) : null}

      {/* Drag-to-resize right edge handle */}
      {!dragging && !hiddenInStack ? (
        <div
          className="wereqet-resize-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label="Drag to resize note width"
          onPointerDown={(e) => {
            e.stopPropagation();
            onStartResize(note.id, e);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      ) : null}

      {editing ? (
        <div className="wereqet-note-editor">
          {/* Live stacked Pele SVG preview updating synchronously on every keystroke */}
          {diagramBlocks.length > 0 ? (
            <div
              className="wereqet-pele-live-preview"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {diagramBlocks.map((seg) =>
                seg.kind === "diagram" ? (
                  <PeleDiagramBlock
                    key={seg.key}
                    code={seg.code}
                    idPrefix={`pele_${note.id}_live_${seg.key}`}
                  />
                ) : null,
              )}
            </div>
          ) : null}

          <textarea
            ref={textareaRef}
            className="wereqet-note-textarea"
            data-code={isDiagramCode ? "true" : "false"}
            value={note.text}
            aria-label="Edit paper note text"
            placeholder="Write a thought… (- [ ] for checklists, ```mermaid for diagrams)"
            onChange={(e) => onChangeText(note.id, e.target.value)}
            onBlur={() => onStopEdit(note.id)}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={handleTextareaKeyDown}
          />
        </div>
      ) : (
        <div className="wereqet-note-body">
          {!note.text.trim() ? (
            <span className="wereqet-note-placeholder">Write a thought...</span>
          ) : (
            segments.map((seg, idx) =>
              seg.kind === "diagram" ? (
                <PeleDiagramBlock
                  key={seg.key}
                  code={seg.code}
                  idPrefix={`pele_${note.id}_${seg.key}`}
                />
              ) : (
                <React.Fragment key={`t_${idx}`}>
                  {renderPlainTextBlock(
                    seg.text,
                    seg.startLine,
                    note.id,
                    handleToggleCheckbox,
                  )}
                </React.Fragment>
              ),
            )
          )}

          {collapsedStackCount > 1 && note.clusterId && onExpandStack ? (
            <button
              type="button"
              className="wereqet-stack-badge"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onExpandStack(note.clusterId!);
              }}
            >
              <span>{collapsedStackCount} sheets stacked</span>
              <span aria-hidden="true">↗</span>
            </button>
          ) : null}

          {note.flickCue ? (
            <div className="wereqet-flick-cue" aria-hidden="true">
              <span>Flick &amp; release</span>
              <span>→</span>
            </div>
          ) : null}
        </div>
      )}
    </article>
  );
});
