import {
  computeConnectorGeometry,
  drawConnectorArrow,
  drawSmoothStroke,
} from "./air-renderer.ts";
import { parseNoteSegments, renderPeleDiagramForCanvas } from "./pele.ts";
import {
  PAPER_TONE_MAP,
  sanitizeFilenameSegment,
  type Board,
  type Note,
} from "./types.ts";

const CHECK_RE = /^(\s*-\s*\[)([ xX])(\]\s*)(.*)$/;

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): Array<{ text: string; checkbox?: boolean; checked?: boolean }> {
  const result: Array<{ text: string; checkbox?: boolean; checked?: boolean }> = [];
  const rawLines = text.split("\n");

  for (const raw of rawLines) {
    const match = CHECK_RE.exec(raw);
    const isCheck = Boolean(match);
    const checked = match ? match[2].toLowerCase() === "x" : false;
    const content = match ? match[4] : raw;
    const availWidth = isCheck ? maxWidth - 22 : maxWidth;

    if (!content) {
      result.push({ text: "", checkbox: isCheck, checked });
      continue;
    }

    const words = content.split(/(\s+)/);
    let current = "";
    let firstLine = true;

    for (const word of words) {
      const candidate = current + word;
      if (ctx.measureText(candidate).width <= availWidth || current === "") {
        current = candidate;
      } else {
        result.push({
          text: current.trimEnd(),
          checkbox: firstLine && isCheck,
          checked,
        });
        firstLine = false;
        current = word.trimStart();
      }
    }
    if (current || firstLine) {
      result.push({
        text: current.trimEnd(),
        checkbox: firstLine && isCheck,
        checked,
      });
    }
  }

  return result;
}

function loadSvgImage(svg: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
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

export interface ExportPngResult {
  ok: boolean;
  scale: number;
}

export async function exportBoardPng(
  board: Board,
  measuredHeights: Map<string, number>,
  isNight: boolean,
): Promise<ExportPngResult> {
  if (typeof document === "undefined") {
    return { ok: false, scale: 1 };
  }

  const notes = board.notes;
  const strokes = board.strokes ?? [];
  const connectors = board.connectors ?? [];
  const padding = 96;

  // Compute collapsed stack lead mapping so PNG export matches live folded stacks 1:1
  const clusterGroups = new Map<string, Note[]>();
  for (const n of notes) {
    if (!n.clusterId) continue;
    const arr = clusterGroups.get(n.clusterId) ?? [];
    arr.push(n);
    clusterGroups.set(n.clusterId, arr);
  }
  const collapsedLeadByNoteId = new Map<string, string>();
  const stackLeadCounts = new Map<string, number>();
  const hiddenNoteIds = new Set<string>();
  for (const [cid, members] of clusterGroups) {
    if (members.length < 2 || !board.clusters[cid]?.collapsed) continue;
    let lead = members[0];
    for (const m of members) {
      if (m.zOrder > lead.zOrder) lead = m;
    }
    stackLeadCounts.set(lead.id, members.length);
    for (const m of members) {
      collapsedLeadByNoteId.set(m.id, lead.id);
      if (m.id !== lead.id) hiddenNoteIds.add(m.id);
    }
  }
  const visibleNotes = notes.filter((n) => !hiddenNoteIds.has(n.id));

  let minX = -320;
  let minY = -200;
  let maxX = 320;
  let maxY = 200;

  if (visibleNotes.length > 0 || strokes.length > 0) {
    minX = Infinity;
    minY = Infinity;
    maxX = -Infinity;
    maxY = -Infinity;
    for (const n of visibleNotes) {
      const h = measuredHeights.get(n.id) ?? 136;
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y - 44);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + h);
    }
    for (const s of strokes) {
      for (const [px, py] of s.points) {
        minX = Math.min(minX, px - 12);
        minY = Math.min(minY, py - 12);
        maxX = Math.max(maxX, px + 12);
        maxY = Math.max(maxY, py + 12);
      }
    }
  }

  const worldW = Math.max(640, maxX - minX + padding * 2);
  const worldH = Math.max(420, maxY - minY + padding * 2);
  const scale = Math.max(1, Math.min(2, 3200 / Math.max(worldW, worldH)));

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(worldW * scale);
  canvas.height = Math.round(worldH * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return { ok: false, scale };

  ctx.scale(scale, scale);

  // Desk background
  ctx.fillStyle = isNight ? "#181613" : "#f5f1e8";
  ctx.fillRect(0, 0, worldW, worldH);

  // Subtle sunlight / desk lamp vignette
  const vx = isNight ? worldW * 0.5 : worldW * 0.18;
  const vy = isNight ? worldH * 0.18 : worldH * 0.12;
  const grad = ctx.createRadialGradient(
    vx,
    vy,
    10,
    vx,
    vy,
    Math.max(worldW, worldH) * 0.65,
  );
  grad.addColorStop(
    0,
    isNight ? "rgba(255, 206, 138, 0.09)" : "rgba(255, 250, 238, 0.65)",
  );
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

  const offsetX = padding - minX;
  const offsetY = padding - minY;

  // Draw elastic ink connectors UNDER paper notes (matching live air canvas z-layering)
  ctx.save();
  ctx.translate(offsetX, offsetY);
  const noteRectById = new Map<string, { x: number; y: number; w: number; h: number }>();
  for (const n of visibleNotes) {
    noteRectById.set(n.id, {
      x: n.x,
      y: n.y,
      w: n.width,
      h: measuredHeights.get(n.id) ?? 136,
    });
  }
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
    drawConnectorArrow(
      ctx,
      geom,
      conn.color === "accent" ? accentColor : inkConnColor,
      2,
    );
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

  // Draw cluster labels
  ctx.font = '500 12px "Geist Variable", "Noto Sans Ethiopic", system-ui, sans-serif';
  for (const [clusterId, members] of clusterGroups) {
    if (members.length < 2) continue;
    const label = board.clusters[clusterId]?.label?.trim();
    if (!label) continue;
    const isCollapsed = Boolean(board.clusters[clusterId]?.collapsed);
    let lead = members[0];
    for (const m of members) {
      if (m.zOrder > lead.zOrder) lead = m;
    }
    const cx = (isCollapsed ? lead.x : Math.min(...members.map((m) => m.x))) + offsetX;
    const cy = (isCollapsed ? lead.y : Math.min(...members.map((m) => m.y))) + offsetY - 26;
    ctx.fillStyle = isNight ? "#a4998a" : "#6c6256";
    ctx.fillText(`${label} (${members.length})`, cx, cy);
  }

  // Draw visible notes sorted by zOrder (including rasterized Pele SVG diagrams & stack decks!)
  const sorted = [...visibleNotes].sort((a, b) => a.zOrder - b.zOrder);
  for (const note of sorted) {
    const tone = PAPER_TONE_MAP[note.tone] ?? PAPER_TONE_MAP.parchment;
    const paperFill = isNight ? tone.nightFill : tone.dayFill;
    const h = measuredHeights.get(note.id) ?? 136;
    const nx = note.x + offsetX;
    const ny = note.y + offsetY;
    const stackCount = stackLeadCounts.get(note.id) ?? 0;

    // Pre-rasterize any Pele diagram blocks inside this note before rotating canvas
    const segments = parseNoteSegments(note.text);
    const renderedDiagrams = new Map<
      string,
      { img: HTMLImageElement; width: number; height: number }
    >();
    for (const seg of segments) {
      if (seg.kind !== "diagram") continue;
      const svgRes = renderPeleDiagramForCanvas(seg.code, paperFill, isNight);
      if (!svgRes) continue;
      const img = await loadSvgImage(svgRes.svg);
      if (img) {
        renderedDiagrams.set(seg.key, {
          img,
          width: svgRes.width,
          height: svgRes.height,
        });
      }
    }

    ctx.save();
    ctx.translate(nx + note.width * 0.5, ny + h * 0.5);
    ctx.rotate((note.angle * Math.PI) / 180);
    ctx.translate(-note.width * 0.5, -h * 0.5);

    // Draw fanned stack sheets behind a collapsed lead card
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

      const lines = wrapTextLines(ctx, seg.text, innerW);
      for (const line of lines) {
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

  // Draw freehand desk ink strokes OVER paper notes (matching live ink overlay canvas)
  if (strokes.length > 0) {
    ctx.save();
    ctx.translate(offsetX, offsetY);
    for (const stroke of strokes) {
      drawSmoothStroke(ctx, stroke, isNight);
    }
    ctx.restore();
  }

  // Subtle corner mark
  ctx.font = '600 11px "Geist Mono Variable", monospace';
  ctx.fillStyle = isNight ? "rgba(242, 236, 225, 0.42)" : "rgba(36, 31, 26, 0.42)";
  ctx.fillText(`WEREQET (ወረቀት) · ${board.name}`, 24, worldH - 22);

  return new Promise<ExportPngResult>((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve({ ok: false, scale });
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeName = sanitizeFilenameSegment(board.name);
      a.href = url;
      a.download = `wereqet-${safeName}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      resolve({ ok: true, scale });
    }, "image/png");
  });
}
