import { PAPER_TONE_MAP, type Board, type Note } from "./types";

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

export function exportBoardPng(
  board: Board,
  measuredHeights: Map<string, number>,
  isNight: boolean,
): void {
  const notes = board.notes;
  const padding = 96;

  let minX = -320;
  let minY = -200;
  let maxX = 320;
  let maxY = 200;

  if (notes.length > 0) {
    minX = Infinity;
    minY = Infinity;
    maxX = -Infinity;
    maxY = -Infinity;
    for (const n of notes) {
      const h = measuredHeights.get(n.id) ?? 136;
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y - 40);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + h);
    }
  }

  const worldW = Math.max(640, maxX - minX + padding * 2);
  const worldH = Math.max(420, maxY - minY + padding * 2);
  const scale = Math.min(2, 3200 / Math.max(worldW, worldH));

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(worldW * scale);
  canvas.height = Math.round(worldH * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.scale(scale, scale);

  // Desk background
  ctx.fillStyle = isNight ? "#181613" : "#f5f1e8";
  ctx.fillRect(0, 0, worldW, worldH);

  // Subtle sunlight / desk lamp vignette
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

  const offsetX = padding - minX;
  const offsetY = padding - minY;

  // Draw cluster labels
  const clusterGroups = new Map<string, Note[]>();
  for (const n of notes) {
    if (!n.clusterId) continue;
    const arr = clusterGroups.get(n.clusterId) ?? [];
    arr.push(n);
    clusterGroups.set(n.clusterId, arr);
  }

  ctx.font = '500 12px "Geist Variable", "Noto Sans Ethiopic", system-ui, sans-serif';
  for (const [clusterId, members] of clusterGroups) {
    if (members.length < 2) continue;
    const label = board.clusters[clusterId]?.label?.trim();
    if (!label) continue;
    const cx = Math.min(...members.map((m) => m.x)) + offsetX;
    const cy = Math.min(...members.map((m) => m.y)) + offsetY - 26;
    ctx.fillStyle = isNight ? "#a4998a" : "#6c6256";
    ctx.fillText(`${label} (${members.length})`, cx, cy);
  }

  // Draw notes sorted by zOrder
  const sorted = [...notes].sort((a, b) => a.zOrder - b.zOrder);
  for (const note of sorted) {
    const tone = PAPER_TONE_MAP[note.tone] ?? PAPER_TONE_MAP.parchment;
    const h = measuredHeights.get(note.id) ?? 136;
    const nx = note.x + offsetX;
    const ny = note.y + offsetY;

    ctx.save();
    ctx.translate(nx + note.width * 0.5, ny + h * 0.5);
    ctx.rotate((note.angle * Math.PI) / 180);
    ctx.translate(-note.width * 0.5, -h * 0.5);

    // Physical cast shadow
    ctx.shadowColor = isNight ? "rgba(8, 6, 4, 0.44)" : "rgba(58, 44, 28, 0.14)";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = isNight ? 1 : 3;
    ctx.shadowOffsetY = 5;

    ctx.fillStyle = isNight ? tone.nightFill : tone.dayFill;
    ctx.beginPath();
    ctx.roundRect(0, 0, note.width, h, 5);
    ctx.fill();

    // Clear shadow for crisp border & typography
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = tone.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Pushpin if pinned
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

    // Text & checklist rendering
    ctx.font = '400 15px "Geist Variable", "Noto Sans Ethiopic", system-ui, sans-serif';
    ctx.textBaseline = "top";
    const lines = wrapTextLines(ctx, note.text, note.width - 32);
    let ty = 16;
    const lineHeight = 21.75;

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

    ctx.restore();
  }

  // Subtle corner mark
  ctx.font = '600 11px "Geist Mono Variable", monospace';
  ctx.fillStyle = isNight ? "rgba(242, 236, 225, 0.42)" : "rgba(36, 31, 26, 0.42)";
  ctx.fillText(`WEREQET (ወረቀት) · ${board.name}`, 24, worldH - 22);

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName =
      board.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "board";
    a.href = url;
    a.download = `wereqet-${safeName}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, "image/png");
}
