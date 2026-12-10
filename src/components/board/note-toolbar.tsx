"use client";

import * as React from "react";
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import type { MarkdownFormatAction } from "../../lib/seleda/markdown";
import { noteHasPeleDiagram } from "../../lib/seleda/pele";
import { PAPER_TONES, type Note, type PaperTone } from "../../lib/seleda/types";
import { Icon } from "../icons";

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
      <TooltipContent className="seleda-tooltip" side={side} sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

export interface SelectedNoteToolbarProps {
  note: Note;
  editing: boolean;
  isClustered: boolean;
  anchorRect: {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
  viewport: { width: number; height: number };
  preferBottom: boolean;
  onChangeTone: (noteId: string, tone: PaperTone) => void;
  onStartEdit: (noteId: string) => void;
  onStopEdit: (noteId: string) => void;
  onTogglePin: (noteId: string) => void;
  onInsertChecklist: (noteId: string) => void;
  onInsertDiagram: (noteId: string) => void;
  onFormatMarkdown: (noteId: string, action: MarkdownFormatAction) => void;
  onResetHeight: (noteId: string) => void;
  onPeel: (noteId: string) => void;
  onDuplicate: (noteId: string) => void;
  onDelete: (noteId: string) => void;
}

/**
 * Viewport-clamped floating contextual toolbar for the selected note.
 * Always stays within `[8px .. vw-8px]` horizontally and safely clear of top/bottom HUD chrome.
 */
export const SelectedNoteToolbar = React.memo(function SelectedNoteToolbar({
  note,
  editing,
  isClustered,
  anchorRect,
  viewport,
  preferBottom,
  onChangeTone,
  onStartEdit,
  onStopEdit,
  onTogglePin,
  onInsertChecklist,
  onInsertDiagram,
  onFormatMarkdown,
  onResetHeight,
  onPeel,
  onDuplicate,
  onDelete,
}: SelectedNoteToolbarProps) {
  const toolbarRef = React.useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = React.useState(392);
  const [measuredHeight, setMeasuredHeight] = React.useState(42);

  const isDiagramCode = React.useMemo(() => noteHasPeleDiagram(note.text), [note.text]);

  React.useLayoutEffect(() => {
    const el = toolbarRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const w = Math.ceil(rect.width);
    const h = Math.ceil(rect.height);
    if (w > 40 && Math.abs(w - measuredWidth) > 2) {
      setMeasuredWidth(w);
    }
    if (h > 20 && Math.abs(h - measuredHeight) > 2) {
      setMeasuredHeight(h);
    }
  }, [editing, isClustered, isDiagramCode, measuredHeight, measuredWidth, note.height, viewport.width]);

  const margin = 8;
  const topSafe = 66;
  const bottomSafe = viewport.height - 104;
  const barH = measuredHeight;
  const gap = 10;

  const canPlaceAbove = anchorRect.top - gap - barH >= topSafe;
  const canPlaceBelow = anchorRect.bottom + gap + barH <= bottomSafe;
  const side: "top" | "bottom" =
    preferBottom && canPlaceBelow
      ? "bottom"
      : canPlaceAbove
        ? "top"
        : canPlaceBelow
          ? "bottom"
          : "top";

  const rawTop = side === "top" ? anchorRect.top - gap - barH : anchorRect.bottom + gap;
  const clampedTop = Math.max(topSafe, Math.min(bottomSafe - barH, Math.round(rawTop)));

  const effectiveWidth = Math.min(measuredWidth, Math.max(120, viewport.width - margin * 2));
  const rawLeft = anchorRect.left + anchorRect.width * 0.5 - effectiveWidth * 0.5;
  const clampedLeft = Math.max(
    margin,
    Math.min(viewport.width - margin - effectiveWidth, Math.round(rawLeft)),
  );

  const tooltipSide = side === "bottom" ? "bottom" : "top";
  const preventToolbarBlur = (e: React.PointerEvent | React.MouseEvent) => {
    e.stopPropagation();
    if (editing) e.preventDefault();
  };

  return (
    <div
      className="seleda-note-toolbar-layer"
      role="region"
      aria-label="Selected note controls"
      style={{ transform: `translate3d(${clampedLeft}px, ${clampedTop}px, 0)` }}
    >
      <div ref={toolbarRef} className="seleda-inline-flex">
        <Toolbar
          className="seleda-note-toolbar"
          data-side={side}
          aria-label="Note formatting and actions"
          orientation="horizontal"
          onPointerDown={preventToolbarBlur}
          onMouseDown={preventToolbarBlur}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {PAPER_TONES.map((tone) => (
            <NoteToolTip key={tone.id} label={`${tone.label} paper`} side={tooltipSide}>
              <ToolbarButton
                className="seleda-swatch"
                aria-label={`${tone.label} paper`}
                aria-pressed={note.tone === tone.id}
                onClick={() => onChangeTone(note.id, tone.id)}
              >
                <span
                  className="seleda-swatch-dot"
                  style={{ backgroundColor: `var(--tone-${tone.id})` }}
                  aria-hidden="true"
                />
              </ToolbarButton>
            </NoteToolTip>
          ))}

          <ToolbarSeparator className="seleda-hud-sep" />

          <NoteToolTip label={editing ? "Finish editing" : "Edit text"} side={tooltipSide}>
            <ToolbarButton
              className="seleda-note-tool-btn"
              aria-label="Edit note text"
              aria-pressed={editing}
              onClick={() => (editing ? onStopEdit(note.id) : onStartEdit(note.id))}
            >
              <Icon name="edit" size={14} />
            </ToolbarButton>
          </NoteToolTip>

          <NoteToolTip
            label={note.pinned ? "Unpin note (P)" : "Pin note to desk (P)"}
            side={tooltipSide}
          >
            <ToolbarButton
              className="seleda-note-tool-btn"
              aria-label="Pin note to desk"
              aria-pressed={note.pinned}
              onClick={() => onTogglePin(note.id)}
            >
              <Icon name="pin" size={14} />
            </ToolbarButton>
          </NoteToolTip>

          <NoteToolTip label="Add checklist item" side={tooltipSide}>
            <ToolbarButton
              className="seleda-note-tool-btn"
              aria-label="Add checklist item"
              onClick={() => onInsertChecklist(note.id)}
            >
              <Icon name="checklist" size={14} />
            </ToolbarButton>
          </NoteToolTip>

          {editing ? (
            <>
              <ToolbarSeparator className="seleda-hud-sep" />
              <NoteToolTip label="Heading (##)" side={tooltipSide}>
                <ToolbarButton
                  className="seleda-note-tool-btn seleda-md-btn"
                  aria-label="Toggle heading"
                  onClick={() => onFormatMarkdown(note.id, "heading")}
                >
                  H
                </ToolbarButton>
              </NoteToolTip>
              <NoteToolTip label="Bold (Cmd/Ctrl+B)" side={tooltipSide}>
                <ToolbarButton
                  className="seleda-note-tool-btn seleda-md-btn"
                  aria-label="Bold text"
                  onClick={() => onFormatMarkdown(note.id, "bold")}
                >
                  <strong>B</strong>
                </ToolbarButton>
              </NoteToolTip>
              <NoteToolTip label="Italic (Cmd/Ctrl+I)" side={tooltipSide}>
                <ToolbarButton
                  className="seleda-note-tool-btn seleda-md-btn"
                  aria-label="Italic text"
                  onClick={() => onFormatMarkdown(note.id, "italic")}
                >
                  <em>I</em>
                </ToolbarButton>
              </NoteToolTip>
              <NoteToolTip label="Inline code (Cmd/Ctrl+E)" side={tooltipSide}>
                <ToolbarButton
                  className="seleda-note-tool-btn seleda-md-btn seleda-md-btn-mono"
                  aria-label="Inline code"
                  onClick={() => onFormatMarkdown(note.id, "code")}
                >
                  {"</>"}
                </ToolbarButton>
              </NoteToolTip>
              <NoteToolTip label="Bullet list" side={tooltipSide}>
                <ToolbarButton
                  className="seleda-note-tool-btn seleda-md-btn"
                  aria-label="Toggle bullet list"
                  onClick={() => onFormatMarkdown(note.id, "bullet")}
                >
                  •
                </ToolbarButton>
              </NoteToolTip>
              <NoteToolTip label="Blockquote" side={tooltipSide}>
                <ToolbarButton
                  className="seleda-note-tool-btn seleda-md-btn"
                  aria-label="Toggle quote"
                  onClick={() => onFormatMarkdown(note.id, "quote")}
                >
                  “
                </ToolbarButton>
              </NoteToolTip>
            </>
          ) : null}

          {typeof note.height === "number" ? (
            <NoteToolTip label="Reset height to auto-fit" side={tooltipSide}>
              <ToolbarButton
                className="seleda-note-tool-btn"
                aria-label="Reset note height to auto-fit"
                onClick={() => onResetHeight(note.id)}
              >
                Auto
              </ToolbarButton>
            </NoteToolTip>
          ) : null}

          {!isDiagramCode ? (
            <NoteToolTip label="Insert Pele diagram" side={tooltipSide}>
              <ToolbarButton
                className="seleda-note-tool-btn"
                aria-label="Insert Pele diagram"
                onClick={() => onInsertDiagram(note.id)}
              >
                <Icon name="diagram" size={14} />
              </ToolbarButton>
            </NoteToolTip>
          ) : null}

          {isClustered ? (
            <NoteToolTip label="Peel free (E or Alt+drag)" side={tooltipSide}>
              <ToolbarButton
                className="seleda-note-tool-btn"
                aria-label="Peel note from cluster"
                onClick={() => onPeel(note.id)}
              >
                <Icon name="peel" size={14} />
              </ToolbarButton>
            </NoteToolTip>
          ) : null}

          <NoteToolTip label="Duplicate note" side={tooltipSide}>
            <ToolbarButton
              className="seleda-note-tool-btn"
              aria-label="Duplicate note"
              onClick={() => onDuplicate(note.id)}
            >
              <Icon name="duplicate" size={14} />
            </ToolbarButton>
          </NoteToolTip>

          <NoteToolTip label="Delete note" side={tooltipSide}>
            <ToolbarButton
              className="seleda-note-tool-btn"
              data-danger="true"
              aria-label="Delete note"
              onClick={() => onDelete(note.id)}
            >
              <Icon name="trash" size={14} />
            </ToolbarButton>
          </NoteToolTip>
        </Toolbar>
      </div>
    </div>
  );
});
