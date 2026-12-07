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
import { parseNoteSegments, renderPeleDiagramForCanvasAsync } from "./pele.ts";
import { triggerBlobDownload } from "./storage/exporters.ts";
import { PAPER_TONE_MAP, sanitizeFilenameSegment, type Board } from "./types.ts";

const CHECK_RE = /^(\s*-\s*\[)([ xX])(\]\s*)(.*)$/;

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): Array<{ text: string; checkbox?: boolean; checked?: boolean }> {
  const result: Array<{ text: string; checkbox?: boolean; checked?: boolean }> = [];
  for (const raw of text.split("\n")) {
    const match = CHECK_RE.exec(raw);
    const isCheck = Boolean(match);
    const checked = match ? match[2].toLowerCase() === "x" : false;
    const content = match ? match[4] : raw;
    const availWidth = isCheck ? maxWidth - 22 : maxWidth;

    if (!content) {
      result.push({ text: "", checkbox: isCheck, checked });
      continue;
    }

    let current = "";
    let firstLine = true;
    for (const word of content.split(/(\s+)/)) {
      const candidate = current + word;
      if (ctx.measureText(candidate).width <= availWidth || current === "") {
        current = candidate;
      } else {
        result.push({ text: current.trimEnd(), checkbox: firstLine && isCheck, checked });
        firstLine = false;
        current = word.trimStart();
      }
    }
    if (current || firstLine) {
      result.push({ text: current.trimEnd(), checkbox: firstLine && isCheck, checked });
    }
  }
  return result;
}

function loadSvgImage(svg: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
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
    const h = getNoteHeight(note.id, measuredHeights);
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

    ctx.font = '400 15px "Geist Variable", "Noto Sans Ethiopic", system-ui, sans-serif';
    ctx.textBaseline = "top";
    let ty = 16;
    const lineHeight = 21.75;
    const innerW = note.width - 32;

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

      for (const line of wrapTextLines(ctx, seg.text, innerW)) {
        if (ty + lineHeight > h - 6) break;
        let tx = 16;
        if (line.checkbox) {
          ctx.strokeStyle = line.checked ? "#b85a3a" : "rgba(36, 31, 26, 0.5)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(tx, ty + 3, 13, 13, 2.5);
          if (line.checked) {
            ctx.fillStyle = "#b85a3a";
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
          tx += 21;
        }

        ctx.fillStyle = line.checked ? "rgba(36, 31, 26, 0.55)" : "#241f1a";
        ctx.fillText(line.text, tx, ty);
        if (line.checked && line.text) {
          const w = ctx.measureText(line.text).width;
          ctx.strokeStyle = "rgba(36, 31, 26, 0.45)";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(tx, ty + 9.5);
          ctx.lineTo(tx + w, ty + 9.5);
          ctx.stroke();
        }
        ty += lineHeight;
      }
    }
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
