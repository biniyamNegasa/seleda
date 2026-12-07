import {
  computeConnectorGeometry,
  drawConnectorArrow,
  drawSmoothStroke,
} from "./air-renderer.ts";
import {
  computeCollapsedStacks,
  computeContentBounds,
  getNoteHeight,
} from "./board-geometry.ts";
import { parseMarkdownBlocks, stripInlineMarkdown } from "./markdown.ts";
import { parseNoteSegments, renderPeleDiagramForCanvasAsync } from "./pele.ts";
import { getAssetBlob } from "./storage/assets.ts";
import { triggerBlobDownload } from "./storage/exporters.ts";
import { PAPER_TONE_MAP, sanitizeFilenameSegment, type Board } from "./types.ts";

const BASE_FONT = '400 15px "Geist Variable", "Noto Sans Ethiopic", system-ui, sans-serif';
const MONO_FONT = '400 12.5px "Geist Mono Variable", ui-monospace, monospace';

function wrapPlainLine(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  if (!text) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(/(\s+)/)) {
    const candidate = current + word;
    if (ctx.measureText(candidate).width <= maxWidth || current === "") {
      current = candidate;
    } else {
      lines.push(current.trimEnd());
      current = word.trimStart();
    }
  }
  if (current || lines.length === 0) lines.push(current.trimEnd());
  return lines;
}

function loadBlobImage(blob: Blob): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function loadSvgImage(svg: string): Promise<HTMLImageElement | null> {
  return loadBlobImage(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
}

export interface ExportPngResult {
  ok: boolean;
  scale: number;
}

export async function exportBoardPng(
  board: Board,
  measuredHeights: Map<string, number>,
  isNight: boolean,
): Promise<ExportPngResult> {
  if (typeof document === "undefined") return { ok: false, scale: 1 };

  const strokes = board.strokes ?? [];
  const connectors = board.connectors ?? [];
  const padding = 96;

  const { clusterGroups, collapsedLeadByNoteId, stackLeadCounts, hiddenNoteIds } =
    computeCollapsedStacks(board.notes, board.clusters);
  const visibleNotes = board.notes.filter((n) => !hiddenNoteIds.has(n.id));

  const bounds = computeContentBounds(visibleNotes, strokes, {
    measuredHeights,
    noteTopPad: 44,
    strokePad: 12,
  }) ?? { minX: -320, minY: -200, maxX: 320, maxY: 200 };

  const worldW = Math.max(640, bounds.maxX - bounds.minX + padding * 2);
  const worldH = Math.max(420, bounds.maxY - bounds.minY + padding * 2);
  const scale = Math.max(1, Math.min(2, 3200 / Math.max(worldW, worldH)));

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(worldW * scale);
  canvas.height = Math.round(worldH * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return { ok: false, scale };
  ctx.scale(scale, scale);

  // Desk background + sunlight/lamp vignette
  ctx.fillStyle = isNight ? "#181613" : "#f5f1e8";
  ctx.fillRect(0, 0, worldW, worldH);

  const vx = isNight ? worldW * 0.5 : worldW * 0.18;
  const vy = isNight ? worldH * 0.18 : worldH * 0.12;
  const grad = ctx.createRadialGradient(vx, vy, 10, vx, vy, Math.max(worldW, worldH) * 0.65);
  grad.addColorStop(0, isNight ? "rgba(255, 206, 138, 0.09)" : "rgba(255, 250, 238, 0.65)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, worldW, worldH);

  // Architectural 24px dot grid
  ctx.fillStyle = isNight ? "rgba(235, 220, 196, 0.08)" : "rgba(92, 78, 58, 0.14)";
  for (let gx = 24; gx < worldW; gx += 24) {
    for (let gy = 24; gy < worldH; gy += 24) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const offsetX = padding - bounds.minX;
  const offsetY = padding - bounds.minY;

  // Elastic ink connectors UNDER paper notes
  ctx.save();
  ctx.translate(offsetX, offsetY);
  const noteRectById = new Map(
    visibleNotes.map((n) => [
      n.id,
      { x: n.x, y: n.y, w: n.width, h: getNoteHeight(n.id, measuredHeights) },
    ]),
  );
  const accentColor = isNight ? "rgba(224, 139, 99, 0.84)" : "rgba(184, 90, 58, 0.84)";
  const inkConnColor = isNight ? "rgba(228, 218, 202, 0.58)" : "rgba(58, 48, 38, 0.58)";

  for (const conn of connectors) {
    const fromId = collapsedLeadByNoteId.get(conn.fromId) ?? conn.fromId;
    const toId = collapsedLeadByNoteId.get(conn.toId) ?? conn.toId;
    if (fromId === toId) continue;
    const fromRect = noteRectById.get(fromId);
    const toRect = noteRectById.get(toId);
    if (!fromRect || !toRect) continue;
    const geom = computeConnectorGeometry(fromRect, toRect);
    drawConnectorArrow(ctx, geom, conn.color === "accent" ? accentColor : inkConnColor, 2);
    if (conn.label?.trim()) {
      ctx.save();
      ctx.font = '500 11.5px "Geist Variable", system-ui, sans-serif';
      const tw = ctx.measureText(conn.label).width;
      ctx.fillStyle = isNight ? "#231f1b" : "#faf7f0";
      ctx.strokeStyle = isNight ? "rgba(242,236,225,0.18)" : "rgba(64,52,38,0.16)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(geom.midX - tw * 0.5 - 8, geom.midY - 10, tw + 16, 20, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isNight ? "#f2ece1" : "#241f1a";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(conn.label, geom.midX, geom.midY);
      ctx.restore();
    }
  }
  ctx.restore();

  // Cluster labels
  ctx.font = '500 12px "Geist Variable", "Noto Sans Ethiopic", system-ui, sans-serif';
  for (const [clusterId, members] of clusterGroups) {
    if (members.length < 2) continue;
    const label = board.clusters[clusterId]?.label?.trim();
    if (!label) continue;
    const isCollapsed = Boolean(board.clusters[clusterId]?.collapsed);
    let lead = members[0];
    for (const m of members) if (m.zOrder > lead.zOrder) lead = m;
    const cx = (isCollapsed ? lead.x : Math.min(...members.map((m) => m.x))) + offsetX;
    const cy = (isCollapsed ? lead.y : Math.min(...members.map((m) => m.y))) + offsetY - 26;
    ctx.fillStyle = isNight ? "#a4998a" : "#6c6256";
    ctx.fillText(`${label} (${members.length})`, cx, cy);
  }

  // Visible notes sorted by zOrder
  for (const note of [...visibleNotes].sort((a, b) => a.zOrder - b.zOrder)) {
    const tone = PAPER_TONE_MAP[note.tone] ?? PAPER_TONE_MAP.parchment;
    const paperFill = isNight ? tone.nightFill : tone.dayFill;
    const h =
      typeof note.height === "number" ? note.height : getNoteHeight(note.id, measuredHeights);
    const nx = note.x + offsetX;
    const ny = note.y + offsetY;
    const stackCount = stackLeadCounts.get(note.id) ?? 0;

    const segments = parseNoteSegments(note.text);
    const renderedDiagrams = new Map<string, { img: HTMLImageElement; width: number; height: number }>();
    for (const seg of segments) {
      if (seg.kind !== "diagram") continue;
      const svgRes = await renderPeleDiagramForCanvasAsync(seg.code, paperFill, isNight);
      if (!svgRes) continue;
      const img = await loadSvgImage(svgRes.svg);
      if (img) renderedDiagrams.set(seg.key, { img, width: svgRes.width, height: svgRes.height });
    }
    const notePhotoImg = note.image
      ? await getAssetBlob(note.image.assetId).then((b) => (b ? loadBlobImage(b) : null))
      : null;

    ctx.save();
    ctx.translate(nx + note.width * 0.5, ny + h * 0.5);
    ctx.rotate((note.angle * Math.PI) / 180);
    ctx.translate(-note.width * 0.5, -h * 0.5);

    if (stackCount > 1) {
      for (const [dx, dy, deg] of [
        [-4, 10, -2.4],
        [5, 6, 2.1],
      ] as const) {
        ctx.save();
        ctx.translate(note.width * 0.5 + dx, h * 0.5 + dy);
        ctx.rotate((deg * Math.PI) / 180);
        ctx.translate(-note.width * 0.5, -h * 0.5);
        ctx.fillStyle = paperFill;
        ctx.beginPath();
        ctx.roundRect(0, 0, note.width, h, 5);
        ctx.fill();
        ctx.strokeStyle = tone.border;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.shadowColor = isNight ? "rgba(8, 6, 4, 0.44)" : "rgba(58, 44, 28, 0.14)";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = isNight ? 1 : 3;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = paperFill;
    ctx.beginPath();
    ctx.roundRect(0, 0, note.width, h, 5);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = tone.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    if (note.pinned) {
      ctx.fillStyle = "#b85a3a";
      ctx.beginPath();
      ctx.arc(note.width * 0.5, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255, 245, 232, 0.45)";
      ctx.beginPath();
      ctx.arc(note.width * 0.5 - 2, -2, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Clip inner content cleanly to card interior (especially important for fixed-height notes)
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(1, 1, note.width - 2, h - 2, 4);
    ctx.clip();

    ctx.font = BASE_FONT;
    ctx.textBaseline = "top";
    let ty = 16;
    const lineHeight = 21.75;
    const innerW = note.width - 32;

    if (notePhotoImg && note.image) {
      const framePad = 5;
      const imgAvailW = innerW - framePad * 2;
      const aspect = Math.max(1, note.image.height) / Math.max(1, note.image.width);
      const drawW = imgAvailW;
      const drawH = Math.min(340, Math.min(h - ty - 28, Math.round(drawW * aspect)));
      if (drawH > 16) {
        ctx.fillStyle = "rgba(255, 253, 248, 0.85)";
        ctx.strokeStyle = "rgba(64, 52, 38, 0.14)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(16, ty, innerW, drawH + framePad * 2, 4);
        ctx.fill();
        ctx.stroke();
        ctx.drawImage(notePhotoImg, 16 + framePad, ty + framePad, drawW, drawH);
        ty += drawH + framePad * 2 + 10;
      }
    }

    for (const seg of segments) {
      if (ty > h - 10) break;
      if (seg.kind === "diagram") {
        const diag = renderedDiagrams.get(seg.key);
        if (diag) {
          const fitScale = Math.min(1, innerW / Math.max(1, diag.width));
          const drawW = diag.width * fitScale;
          const drawH = Math.min(h - ty - 12, diag.height * fitScale);
          if (drawH > 8) {
            ctx.drawImage(diag.img, 16 + (innerW - drawW) * 0.5, ty, drawW, drawH);
            ty += drawH + 10;
          }
        }
        continue;
      }

      for (const block of parseMarkdownBlocks(seg.text, seg.startLine)) {
        if (ty > h - 8) break;

        if (block.kind === "blank") {
          ty += 12;
          continue;
        }

        if (block.kind === "hr") {
          ctx.strokeStyle = "rgba(64, 52, 38, 0.24)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(16, ty + 6);
          ctx.lineTo(16 + innerW, ty + 6);
          ctx.stroke();
          ty += 14;
          continue;
        }

        if (block.kind === "code-block") {
          ctx.font = MONO_FONT;
          const codeLines = block.code.split("\n");
          const codeLH = 17.5;
          const boxH = Math.min(h - ty - 10, codeLines.length * codeLH + 14);
          if (boxH > 16) {
            ctx.fillStyle = "rgba(36, 31, 26, 0.08)";
            ctx.strokeStyle = "rgba(64, 52, 38, 0.14)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(16, ty, innerW, boxH, 5);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#241f1a";
            let cy = ty + 7;
            for (const cl of codeLines) {
              if (cy + codeLH > ty + boxH) break;
              ctx.fillText(cl, 24, cy);
              cy += codeLH;
            }
            ty += boxH + 6;
          }
          ctx.font = BASE_FONT;
          continue;
        }

        if (block.kind === "heading") {
          const sz = block.level === 1 ? 19 : block.level === 2 ? 17 : 15.5;
          const lh = sz * 1.32;
          ctx.font = `700 ${sz}px "Geist Variable", "Noto Sans Ethiopic", system-ui, sans-serif`;
          ctx.fillStyle = "#241f1a";
          for (const wl of wrapPlainLine(ctx, stripInlineMarkdown(block.text), innerW)) {
            if (ty + lh > h - 4) break;
            ctx.fillText(wl, 16, ty);
            ty += lh;
          }
          ty += 2;
          ctx.font = BASE_FONT;
          continue;
        }

        if (block.kind === "quote") {
          ctx.font = 'italic 400 14.5px "Geist Variable", "Noto Sans Ethiopic", system-ui, sans-serif';
          const wrapped = wrapPlainLine(ctx, stripInlineMarkdown(block.text), innerW - 14);
          const startY = ty;
          ctx.fillStyle = "#5a5045";
          for (const wl of wrapped) {
            if (ty + lineHeight > h - 4) break;
            ctx.fillText(wl, 28, ty);
            ty += lineHeight;
          }
          ctx.fillStyle = "rgba(165, 76, 46, 0.55)";
          ctx.fillRect(16, startY + 2, 2.5, Math.max(14, ty - startY - 4));
          ctx.font = BASE_FONT;
          continue;
        }

        if (block.kind === "checklist") {
          const indentPx = block.indent * 16;
          const clean = stripInlineMarkdown(block.text);
          const wrapped = wrapPlainLine(ctx, clean, innerW - indentPx - 22);
          wrapped.forEach((wl, idx) => {
            if (ty + lineHeight > h - 4) return;
            const tx = 16 + indentPx;
            if (idx === 0) {
              ctx.strokeStyle = block.checked ? "#a54c2e" : "rgba(36, 31, 26, 0.5)";
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.roundRect(tx, ty + 3, 13, 13, 2.5);
              if (block.checked) {
                ctx.fillStyle = "#a54c2e";
                ctx.fill();
                ctx.strokeStyle = "#fbf7ec";
                ctx.beginPath();
                ctx.moveTo(tx + 3, ty + 9.5);
                ctx.lineTo(tx + 5.5, ty + 12);
                ctx.lineTo(tx + 10, ty + 6.5);
                ctx.stroke();
              } else {
                ctx.stroke();
              }
            }
            ctx.fillStyle = block.checked ? "rgba(36, 31, 26, 0.55)" : "#241f1a";
            ctx.fillText(wl, tx + 21, ty);
            if (block.checked && wl) {
              const w = ctx.measureText(wl).width;
              ctx.strokeStyle = "rgba(36, 31, 26, 0.45)";
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.moveTo(tx + 21, ty + 9.5);
              ctx.lineTo(tx + 21 + w, ty + 9.5);
              ctx.stroke();
            }
            ty += lineHeight;
          });
          continue;
        }

        if (block.kind === "bullet" || block.kind === "ordered") {
          const indentPx = block.indent * 16;
          const marker = block.kind === "bullet" ? "•" : block.marker;
          const markerW = block.kind === "bullet" ? 14 : 22;
          const wrapped = wrapPlainLine(ctx, stripInlineMarkdown(block.text), innerW - indentPx - markerW);
          wrapped.forEach((wl, idx) => {
            if (ty + lineHeight > h - 4) return;
            const tx = 16 + indentPx;
            if (idx === 0) {
              ctx.fillStyle = "#5a5045";
              ctx.fillText(marker, tx, ty);
            }
            ctx.fillStyle = "#241f1a";
            ctx.fillText(wl, tx + markerW, ty);
            ty += lineHeight;
          });
          continue;
        }

        // Plain line
        ctx.fillStyle = "#241f1a";
        for (const wl of wrapPlainLine(ctx, stripInlineMarkdown(block.text), innerW)) {
          if (ty + lineHeight > h - 4) break;
          ctx.fillText(wl, 16, ty);
          ty += lineHeight;
        }
      }
    }
    ctx.restore();
    ctx.restore();
  }

  // Freehand ink strokes OVER paper notes
  if (strokes.length > 0) {
    ctx.save();
    ctx.translate(offsetX, offsetY);
    for (const stroke of strokes) drawSmoothStroke(ctx, stroke, isNight);
    ctx.restore();
  }

  ctx.font = '600 11px "Geist Mono Variable", monospace';
  ctx.fillStyle = isNight ? "rgba(242, 236, 225, 0.42)" : "rgba(36, 31, 26, 0.42)";
  ctx.fillText(`WEREQET (ወረቀት) · ${board.name}`, 24, worldH - 22);

  return new Promise<ExportPngResult>((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve({ ok: false, scale });
        return;
      }
      triggerBlobDownload(blob, `wereqet-${sanitizeFilenameSegment(board.name)}.png`);
      resolve({ ok: true, scale });
    }, "image/png");
  });
}
