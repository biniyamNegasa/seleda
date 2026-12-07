"use client";

import * as React from "react";
import type { ResizeAxis } from "../hooks/use-pointer-tools";
import {
  applyMarkdownFormat,
  continueMarkdownListOnEnter,
  parseInlineMarkdown,
  parseMarkdownBlocks,
  stripInlineMarkdown,
  type MarkdownFormatAction,
} from "../lib/wereqet/markdown";
import {
  isPeleLoaded,
  parseNoteSegments,
  preloadPele,
  renderPeleDiagram,
} from "../lib/wereqet/pele";
import { getAssetObjectUrl, getCachedAssetUrl } from "../lib/wereqet/storage/assets";
import {
  NOTE_MAX_HEIGHT,
  NOTE_MAX_WIDTH,
  NOTE_MIN_HEIGHT,
  NOTE_MIN_WIDTH,
  type Note,
  type NoteImage,
} from "../lib/wereqet/types";

interface NoteCardProps {
  note: Note;
  selected: boolean;
  editing: boolean;
  dragging: boolean;
  isClustered: boolean;
  collapsedStackCount?: number;
  hiddenInStack?: boolean;
  dimmed?: boolean;
  readOnly?: boolean;
  connectTarget?: boolean;
  pendingConnectFromId?: string | null;
  registerElement: (id: string, el: HTMLElement | null) => void;
  onPointerDown: (noteId: string, event: React.PointerEvent<HTMLElement>) => void;
  onStartResize: (noteId: string, event: React.PointerEvent<HTMLElement>, axis?: ResizeAxis) => void;
  onKeyboardResize: (noteId: string, deltaPx: number) => void;
  onKeyboardResizeHeight: (noteId: string, deltaPx: number) => void;
  onResetHeight: (noteId: string) => void;
  onStartConnect: (noteId: string, event: React.PointerEvent<HTMLElement>) => void;
  onKeyboardConnect: (noteId: string) => void;
  onExpandStack?: (clusterId: string) => void;
  onSelect: (noteId: string) => void;
  onStartEdit: (noteId: string) => void;
  onStopEdit: (noteId: string) => void;
  onChangeText: (noteId: string, nextText: string) => void;
  onTogglePin: (noteId: string) => void;
  onPeel: (noteId: string) => void;
  onDuplicate: (noteId: string) => void;
  onDelete: (noteId: string) => void;
  onNudge: (noteId: string, dx: number, dy: number) => void;
}

const CHECK_LINE_RE = /^(\s*-\s*\[)([ xX])(\]\s*)(.*)$/;
const LARGE_DIAGRAM_CHARS = 320;
const LARGE_DIAGRAM_LINES = 14;

function renderInlineMarkdown(text: string): React.ReactNode {
  const tokens = parseInlineMarkdown(text);
  if (tokens.length === 0) return "\u00A0";
  return tokens.map((tok, idx) => {
    switch (tok.kind) {
      case "code":
        return (
          <code key={idx} className="wereqet-md-code">
            {tok.text}
          </code>
        );
      case "link":
        return (
          <a
            key={idx}
            href={tok.href}
            target="_blank"
            rel="noopener noreferrer"
            className="wereqet-note-link"
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {tok.label}
          </a>
        );
      case "bold-italic":
        return (
          <strong key={idx}>
            <em>{tok.text}</em>
          </strong>
        );
      case "bold":
        return <strong key={idx}>{tok.text}</strong>;
      case "italic":
        return <em key={idx}>{tok.text}</em>;
      case "strike":
        return (
          <del key={idx} className="wereqet-md-strike">
            {tok.text}
          </del>
        );
      case "highlight":
        return (
          <mark key={idx} className="wereqet-md-mark">
            {tok.text}
          </mark>
        );
      default:
        return <React.Fragment key={idx}>{tok.text}</React.Fragment>;
    }
  });
}

function renderMarkdownTextBlock(
  text: string,
  startLine: number,
  noteId: string,
  onToggleCheckbox: (lineIndex: number) => void,
) {
  const blocks = parseMarkdownBlocks(text, startLine);
  return blocks.map((block) => {
    switch (block.kind) {
      case "heading":
        return (
          <div key={block.lineIndex} className={`wereqet-md-h${block.level}`}>
            {renderInlineMarkdown(block.text)}
          </div>
        );
      case "hr":
        return <hr key={block.lineIndex} className="wereqet-md-hr" />;
      case "code-block":
        return (
          <pre
            key={block.lineIndex}
            className="wereqet-md-pre"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <code>{block.code || "\u00A0"}</code>
          </pre>
        );
      case "quote":
        return (
          <div key={block.lineIndex} className="wereqet-md-quote">
            {block.text ? renderInlineMarkdown(block.text) : "\u00A0"}
          </div>
        );
      case "checklist": {
        const checkId = `chk_${noteId}_${block.lineIndex}`;
        const label = block.text;
        return (
          <div
            key={block.lineIndex}
            className="wereqet-check-row"
            style={block.indent > 0 ? { paddingLeft: `${block.indent * 16}px` } : undefined}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <input
              id={checkId}
              type="checkbox"
              className="wereqet-check-box"
              checked={block.checked}
              onChange={() => onToggleCheckbox(block.lineIndex)}
              aria-label={stripInlineMarkdown(label) || `Checklist item ${block.lineIndex + 1}`}
            />
            <label
              htmlFor={checkId}
              className="wereqet-check-text"
              data-checked={block.checked ? "true" : "false"}
              onClick={(e) => e.stopPropagation()}
            >
              {label ? renderInlineMarkdown(label) : "\u00A0"}
            </label>
          </div>
        );
      }
      case "bullet":
        return (
          <div
            key={block.lineIndex}
            className="wereqet-md-list-row"
            style={block.indent > 0 ? { paddingLeft: `${block.indent * 16}px` } : undefined}
          >
            <span className="wereqet-md-bullet" aria-hidden="true">
              •
            </span>
            <span className="wereqet-md-list-text">{renderInlineMarkdown(block.text)}</span>
          </div>
        );
      case "ordered":
        return (
          <div
            key={block.lineIndex}
            className="wereqet-md-list-row"
            style={block.indent > 0 ? { paddingLeft: `${block.indent * 16}px` } : undefined}
          >
            <span className="wereqet-md-num" aria-hidden="true">
              {block.marker}
            </span>
            <span className="wereqet-md-list-text">{renderInlineMarkdown(block.text)}</span>
          </div>
        );
      case "blank":
        return (
          <div key={block.lineIndex} className="wereqet-md-blank">
            {"\u00A0"}
          </div>
        );
      default:
        return <div key={block.lineIndex}>{renderInlineMarkdown(block.text)}</div>;
    }
  });
}

const PeleDiagramBlock = React.memo(function PeleDiagramBlock({
  code,
  idPrefix,
  live = false,
}: {
  code: string;
  idPrefix: string;
  live?: boolean;
}) {
  const [peleReady, setPeleReady] = React.useState(isPeleLoaded);
  const [debouncedCode, setDebouncedCode] = React.useState(code);

  React.useEffect(() => {
    if (peleReady) return;
    let active = true;
    preloadPele().then(() => {
      if (active) setPeleReady(true);
    });
    return () => {
      active = false;
    };
  }, [peleReady]);

  const isLarge =
    live && (code.length > LARGE_DIAGRAM_CHARS || code.split("\n").length > LARGE_DIAGRAM_LINES);

  React.useEffect(() => {
    if (!isLarge) {
      setDebouncedCode(code);
      return;
    }
    const timer = window.setTimeout(() => setDebouncedCode(code), 75);
    return () => window.clearTimeout(timer);
  }, [code, isLarge]);

  const effectiveCode = isLarge ? debouncedCode : code;
  const rendered = React.useMemo(
    () => (peleReady ? renderPeleDiagram(effectiveCode, idPrefix) : null),
    [effectiveCode, idPrefix, peleReady],
  );

  if (!rendered || (!rendered.ok && rendered.pending)) {
    return (
      <div className="wereqet-pele-loading" role="status">
        Loading diagram…
      </div>
    );
  }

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
      role="img"
      aria-label={`${rendered.type} diagram`}
      dangerouslySetInnerHTML={{ __html: rendered.svg }}
    />
  );
});

const NoteImageFrame = React.memo(function NoteImageFrame({ image }: { image: NoteImage }) {
  const [url, setUrl] = React.useState<string | null>(() => getCachedAssetUrl(image.assetId));
  const [missing, setMissing] = React.useState(false);

  React.useEffect(() => {
    const cached = getCachedAssetUrl(image.assetId);
    if (cached) {
      setUrl(cached);
      setMissing(false);
      return;
    }
    let active = true;
    void getAssetObjectUrl(image.assetId).then((loaded) => {
      if (!active) return;
      if (loaded) {
        setUrl(loaded);
        setMissing(false);
      } else {
        setMissing(true);
      }
    });
    return () => {
      active = false;
    };
  }, [image.assetId]);

  const aspectRatio = `${Math.max(1, image.width)} / ${Math.max(1, image.height)}`;

  return (
    <figure className="wereqet-note-photo" style={{ aspectRatio }}>
      {url ? (
        <img
          src={url}
          alt={image.alt || "Attached paper note image"}
          className="wereqet-note-photo-img"
          draggable={false}
          decoding="async"
        />
      ) : (
        <div
          className="wereqet-note-photo-fallback"
          role="img"
          aria-label={image.alt || "Local image"}
        >
          {missing ? "Local image unavailable in link preview" : "Loading image…"}
        </div>
      )}
    </figure>
  );
});

export const NoteCard = React.memo(function NoteCard({
  note,
  selected,
  editing,
  dragging,
  isClustered,
  collapsedStackCount = 0,
  hiddenInStack = false,
  dimmed = false,
  readOnly = false,
  connectTarget = false,
  pendingConnectFromId = null,
  registerElement,
  onPointerDown,
  onStartResize,
  onKeyboardResize,
  onKeyboardResizeHeight,
  onResetHeight,
  onStartConnect,
  onKeyboardConnect,
  onExpandStack,
  onSelect,
  onStartEdit,
  onStopEdit,
  onChangeText,
  onTogglePin,
  onPeel,
  onDuplicate,
  onDelete,
  onNudge,
}: NoteCardProps) {
  const articleRef = React.useRef<HTMLElement | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const hasFixedHeight = typeof note.height === "number";

  const setRef = React.useCallback(
    (el: HTMLElement | null) => {
      articleRef.current = el;
      registerElement(note.id, el);
    },
    [note.id, registerElement],
  );

  const segments = React.useMemo(() => parseNoteSegments(note.text), [note.text]);
  const diagramBlocks = React.useMemo(
    () => segments.filter((s) => s.kind === "diagram"),
    [segments],
  );
  const hasDiagram = diagramBlocks.length > 0;

  React.useEffect(() => {
    if (!editing) return;
    const raf = window.requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus();
      ta.selectionStart = ta.value.length;
      ta.selectionEnd = ta.value.length;
      if (!hasFixedHeight) {
        ta.style.height = "auto";
        ta.style.height = `${Math.max(44, ta.scrollHeight)}px`;
      } else {
        ta.style.height = "";
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [editing, hasFixedHeight]);

  React.useEffect(() => {
    if (editing && textareaRef.current) {
      const ta = textareaRef.current;
      if (!hasFixedHeight) {
        ta.style.height = "auto";
        ta.style.height = `${Math.max(44, ta.scrollHeight)}px`;
      } else {
        ta.style.height = "";
      }
    }
  }, [editing, hasFixedHeight, note.text, note.width, note.height]);

  const handleToggleCheckbox = React.useCallback(
    (lineIndex: number) => {
      if (readOnly) return;
      const lines = note.text.split("\n");
      const line = lines[lineIndex];
      if (!line) return;
      const match = CHECK_LINE_RE.exec(line);
      if (!match) return;
      const nextMark = match[2].toLowerCase() === "x" ? " " : "x";
      lines[lineIndex] = `${match[1]}${nextMark}${match[3]}${match[4]}`;
      onChangeText(note.id, lines.join("\n"));
    },
    [note.id, note.text, onChangeText, readOnly],
  );

  const handleArticleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (editing || readOnly || e.target !== articleRef.current) return;

    if (
      pendingConnectFromId &&
      pendingConnectFromId !== note.id &&
      (e.key === "Enter" || e.key === " ")
    ) {
      e.preventDefault();
      e.stopPropagation();
      onKeyboardConnect(note.id);
      return;
    }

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
    if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key === "Enter")) {
      e.preventDefault();
      e.stopPropagation();
      onStopEdit(note.id);
      articleRef.current?.focus();
      return;
    }

    // Rich Markdown formatting shortcuts: Cmd/Ctrl + B / I / E / Shift+X
    if (e.metaKey || e.ctrlKey) {
      const lower = e.key.toLowerCase();
      let formatAction: MarkdownFormatAction | null = null;
      if (lower === "b" && !e.shiftKey) formatAction = "bold";
      else if (lower === "i" && !e.shiftKey) formatAction = "italic";
      else if (lower === "e" && !e.shiftKey) formatAction = "code";
      else if (lower === "x" && e.shiftKey) formatAction = "strike";

      if (formatAction) {
        e.preventDefault();
        e.stopPropagation();
        const ta = e.currentTarget;
        const next = applyMarkdownFormat(ta.value, ta.selectionStart, ta.selectionEnd, formatAction);
        onChangeText(note.id, next.value);
        window.requestAnimationFrame(() => {
          ta.selectionStart = next.selectionStart;
          ta.selectionEnd = next.selectionEnd;
        });
        return;
      }
    }

    // Smart Enter continuation for checklists, bullets, and numbered lists
    if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const ta = e.currentTarget;
      if (ta.selectionStart === ta.selectionEnd) {
        const continued = continueMarkdownListOnEnter(ta.value, ta.selectionStart);
        if (continued) {
          e.preventDefault();
          onChangeText(note.id, continued.value);
          window.requestAnimationFrame(() => {
            ta.selectionStart = continued.caret;
            ta.selectionEnd = continued.caret;
          });
        }
      }
    }
  };

  const rawFirstLine = note.text.split("\n")[0]?.trim() || "";
  const firstLine =
    stripInlineMarkdown(rawFirstLine.replace(/^#{1,3}\s+/, "")) || note.image?.alt || "Empty note";
  const accessibleName = firstLine.length > 48 ? `${firstLine.slice(0, 48)}…` : firstLine;
  const initialTransform = `translate(${Math.round(note.x)}px, ${Math.round(note.y)}px) rotate(${note.angle.toFixed(2)}deg)`;

  return (
    <article
      ref={setRef}
      className="wereqet-note"
      style={{
        width: `${note.width}px`,
        ...(hasFixedHeight ? { height: `${note.height}px` } : {}),
        transform: initialTransform,
        zIndex: note.zOrder + (dragging ? 1200 : selected ? 700 : 0),
      }}
      data-note-id={note.id}
      data-tone={note.tone}
      data-selected={selected ? "true" : "false"}
      data-editing={editing ? "true" : "false"}
      data-dragging={dragging ? "true" : "false"}
      data-pinned={note.pinned ? "true" : "false"}
      data-has-diagram={hasDiagram ? "true" : "false"}
      data-has-image={note.image ? "true" : "false"}
      data-fixed-height={hasFixedHeight ? "true" : "false"}
      data-dimmed={dimmed ? "true" : "false"}
      data-stack-lead={collapsedStackCount > 1 ? "true" : "false"}
      data-hidden-stack={hiddenInStack ? "true" : "false"}
      data-connect-target={
        connectTarget || (pendingConnectFromId && pendingConnectFromId !== note.id && selected)
          ? "true"
          : "false"
      }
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
        } else if (!readOnly) {
          onStartEdit(note.id);
        }
      }}
      onKeyDown={handleArticleKeyDown}
    >
      {note.pinned ? <span className="wereqet-pinhead" aria-hidden="true" /> : null}

      {!readOnly && !editing && !dragging && !hiddenInStack ? (
        <button
          type="button"
          className="wereqet-connect-handle"
          aria-label={
            pendingConnectFromId === note.id
              ? "Cancel linking from this note"
              : "Connect this note to another note (drag or press Enter)"
          }
          aria-pressed={pendingConnectFromId === note.id}
          title="Drag or click to link another note"
          onPointerDown={(e) => {
            e.stopPropagation();
            onStartConnect(note.id, e);
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (e.detail === 0) onKeyboardConnect(note.id);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      ) : null}

      {!readOnly && !dragging && !hiddenInStack ? (
        <>
          <div
            className="wereqet-resize-handle"
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-valuenow={Math.round(note.width)}
            aria-valuemin={NOTE_MIN_WIDTH}
            aria-valuemax={NOTE_MAX_WIDTH}
            aria-label="Resize note width (drag or press Left and Right arrow keys)"
            onPointerDown={(e) => {
              e.stopPropagation();
              onStartResize(note.id, e, "width");
            }}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 48 : 16;
              if (e.key === "ArrowRight") {
                e.preventDefault();
                e.stopPropagation();
                onKeyboardResize(note.id, step);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                e.stopPropagation();
                onKeyboardResize(note.id, -step);
              }
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          />

          <div
            className="wereqet-resize-handle-bottom"
            role="separator"
            tabIndex={0}
            aria-orientation="horizontal"
            aria-valuenow={Math.round(note.height ?? 136)}
            aria-valuemin={NOTE_MIN_HEIGHT}
            aria-valuemax={NOTE_MAX_HEIGHT}
            aria-label="Resize note height (drag, press Up or Down arrow keys, or double-click to auto-fit)"
            title={hasFixedHeight ? "Drag height · Double-click to auto-fit" : "Drag to resize height"}
            onPointerDown={(e) => {
              e.stopPropagation();
              onStartResize(note.id, e, "height");
            }}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 48 : 16;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                e.stopPropagation();
                onKeyboardResizeHeight(note.id, step);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                e.stopPropagation();
                onKeyboardResizeHeight(note.id, -step);
              } else if (e.key === "0" || e.key === "Backspace") {
                e.preventDefault();
                e.stopPropagation();
                onResetHeight(note.id);
              }
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onResetHeight(note.id);
            }}
          />

          <div
            className="wereqet-resize-handle-corner"
            aria-hidden="true"
            title={
              hasFixedHeight
                ? "Drag corner to resize · Double-click to reset height"
                : "Drag corner to resize width & height"
            }
            onPointerDown={(e) => {
              e.stopPropagation();
              onStartResize(note.id, e, "corner");
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onResetHeight(note.id);
            }}
          />
        </>
      ) : null}

      {editing && !readOnly ? (
        <div className="wereqet-note-editor wereqet-note-scroll">
          {note.image ? <NoteImageFrame image={note.image} /> : null}
          {diagramBlocks.length > 0 ? (
            <div
              className="wereqet-pele-live-preview"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {diagramBlocks.map((seg) => (
                <PeleDiagramBlock
                  key={seg.key}
                  code={seg.code}
                  idPrefix={`pele_${note.id}_live_${seg.key}`}
                  live
                />
              ))}
            </div>
          ) : null}

          <textarea
            ref={textareaRef}
            className="wereqet-note-textarea"
            data-code={hasDiagram ? "true" : "false"}
            value={note.text}
            aria-label="Edit paper note text"
            placeholder="Write in Markdown… (# heading, **bold**, - [ ] task, ```mermaid)"
            onChange={(e) => onChangeText(note.id, e.target.value)}
            onBlur={() => onStopEdit(note.id)}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={handleTextareaKeyDown}
          />
        </div>
      ) : (
        <div className="wereqet-note-body wereqet-note-scroll">
          {note.image ? <NoteImageFrame image={note.image} /> : null}
          {!note.text.trim() ? (
            note.image ? null : (
              <span className="wereqet-note-placeholder">Write a thought...</span>
            )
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
                  {renderMarkdownTextBlock(seg.text, seg.startLine, note.id, handleToggleCheckbox)}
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
