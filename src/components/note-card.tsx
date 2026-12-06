"use client";

import * as React from "react";
import {
  PAPER_TONES,
  type Note,
  type PaperTone,
} from "../lib/wereqet/types";

interface NoteCardProps {
  note: Note;
  selected: boolean;
  editing: boolean;
  dragging: boolean;
  isClustered: boolean;
  registerElement: (id: string, el: HTMLElement | null) => void;
  onPointerDown: (noteId: string, event: React.PointerEvent<HTMLElement>) => void;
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

function renderNoteLines(
  text: string,
  noteId: string,
  onToggleCheckbox: (lineIndex: number) => void,
) {
  if (!text.trim()) {
    return <span className="wereqet-note-placeholder">Write a thought...</span>;
  }

  const lines = text.split("\n");
  return lines.map((line, index) => {
    const match = CHECK_LINE_RE.exec(line);
    if (match) {
      const checked = match[2].toLowerCase() === "x";
      const label = match[4];
      const checkId = `chk_${noteId}_${index}`;
      return (
        <div
          key={index}
          className="wereqet-check-row"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <input
            id={checkId}
            type="checkbox"
            className="wereqet-check-box"
            checked={checked}
            onChange={() => onToggleCheckbox(index)}
            aria-label={label || `Checklist item ${index + 1}`}
          />
          <label
            htmlFor={checkId}
            className="wereqet-check-text"
            data-checked={checked ? "true" : "false"}
            onClick={(e) => e.stopPropagation()}
          >
            {label || "\u00A0"}
          </label>
        </div>
      );
    }

    return (
      <div key={index}>
        {line.length > 0 ? line : "\u00A0"}
      </div>
    );
  });
}

export const NoteCard = React.memo(function NoteCard({
  note,
  selected,
  editing,
  dragging,
  isClustered,
  registerElement,
  onPointerDown,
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

  // Auto-focus & auto-grow textarea when entering edit mode (deferred 1 frame so shortcut keys like 'N' don't leak into textarea)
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
  }, [editing, note.text]);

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
    const prefix = trimmed.length === 0 ? "- [ ] " : trimmed.endsWith("\n") ? "- [ ] " : "\n- [ ] ";
    onChangeText(note.id, `${trimmed}${prefix}`);
    onStartEdit(note.id);
  }, [note.id, note.text, onChangeText, onStartEdit]);

  const handleArticleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (editing) return;
    if (e.target !== articleRef.current) return;

    if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      onStartEdit(note.id);
      return;
    }

    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      onDelete(note.id);
      return;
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

  const firstLine = note.text.split("\n")[0]?.trim() || "Empty note";
  const accessibleName = firstLine.length > 48 ? `${firstLine.slice(0, 48)}…` : firstLine;

  return (
    <article
      ref={setRef}
      className="wereqet-note"
      style={{
        width: `${note.width}px`,
        zIndex: note.zOrder + (dragging ? 1000 : selected ? 500 : 0),
      }}
      data-note-id={note.id}
      data-tone={note.tone}
      data-selected={selected ? "true" : "false"}
      data-editing={editing ? "true" : "false"}
      data-dragging={dragging ? "true" : "false"}
      data-pinned={note.pinned ? "true" : "false"}
      tabIndex={0}
      aria-label={`Paper note: ${accessibleName}`}
      onPointerDown={(e) => {
        if (editing) return;
        onPointerDown(note.id, e);
      }}
      onFocus={() => {
        if (!selected) onSelect(note.id);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStartEdit(note.id);
      }}
      onKeyDown={handleArticleKeyDown}
    >
      {note.pinned ? <span className="wereqet-pinhead" aria-hidden="true" /> : null}

      {selected && !dragging ? (
        <div
          className="wereqet-note-toolbar"
          role="toolbar"
          aria-label="Note formatting and actions"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {PAPER_TONES.map((tone) => (
            <button
              key={tone.id}
              type="button"
              className="wereqet-swatch"
              style={{ backgroundColor: tone.dayFill }}
              aria-label={`${tone.label} paper`}
              aria-pressed={note.tone === tone.id}
              onClick={() => onChangeTone(note.id, tone.id)}
            />
          ))}

          <span className="wereqet-hud-sep" aria-hidden="true" />

          <button
            type="button"
            className="wereqet-note-tool-btn"
            aria-label={note.pinned ? "Unpin note" : "Pin note to desk"}
            aria-pressed={note.pinned}
            onClick={() => onTogglePin(note.id)}
            title={note.pinned ? "Unpin" : "Pin to desk"}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 17v5" />
              <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
            </svg>
          </button>

          <button
            type="button"
            className="wereqet-note-tool-btn"
            aria-label="Add checklist item"
            onClick={handleInsertChecklist}
            title="Add checklist item"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="5" width="6" height="6" rx="1" />
              <path d="m4.5 8 1 1 2-2" />
              <path d="M13 8h8" />
              <path d="M13 16h8" />
              <rect x="3" y="13" width="6" height="6" rx="1" />
            </svg>
          </button>

          {isClustered ? (
            <button
              type="button"
              className="wereqet-note-tool-btn"
              aria-label="Peel note from cluster"
              onClick={() => onPeel(note.id)}
              title="Peel free (or Alt+drag)"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 15 3 21" />
                <path d="M15 3h6v6" />
                <path d="m21 3-7 7" />
                <path d="M3 16v5h5" />
              </svg>
            </button>
          ) : null}

          <button
            type="button"
            className="wereqet-note-tool-btn"
            aria-label="Duplicate note"
            onClick={() => onDuplicate(note.id)}
            title="Duplicate"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="8" y="8" width="12" height="12" rx="2" />
              <path d="M4 16V6a2 2 0 0 1 2-2h10" />
            </svg>
          </button>

          <button
            type="button"
            className="wereqet-note-tool-btn"
            data-danger="true"
            aria-label="Delete note"
            onClick={() => onDelete(note.id)}
            title="Delete"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 6h18" />
              <path d="M8 6V4h8v2" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            </svg>
          </button>
        </div>
      ) : null}

      {editing ? (
        <textarea
          ref={textareaRef}
          className="wereqet-note-textarea"
          value={note.text}
          aria-label="Edit paper note text"
          placeholder="Write a thought... (use - [ ] for checklists)"
          onChange={(e) => onChangeText(note.id, e.target.value)}
          onBlur={() => onStopEdit(note.id)}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onStopEdit(note.id);
              articleRef.current?.focus();
            } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              onStopEdit(note.id);
              articleRef.current?.focus();
            }
          }}
        />
      ) : (
        <div className="wereqet-note-body">
          {renderNoteLines(note.text, note.id, handleToggleCheckbox)}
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
