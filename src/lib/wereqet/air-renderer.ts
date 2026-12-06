import type { AirEffect, MagneticCandidate } from "./physics.ts";
import type { Camera } from "./types.ts";

export function renderAirLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: Camera,
  cue: MagneticCandidate | null,
  effects: AirEffect[],
  isNight: boolean,
  reducedMotion: boolean,
): void {
  ctx.clearRect(0, 0, width, height);

  if (!cue && effects.length === 0) {
    return;
  }

  const accentRgb = isNight ? "224, 139, 99" : "184, 90, 58";
  const windRgb = isNight ? "235, 222, 200" : "104, 88, 68";

  ctx.save();
  ctx.translate(width * 0.5 + camera.x, height * 0.5 + camera.y);
  ctx.scale(camera.zoom, camera.zoom);

  // 1. Pre-snap magnetic field cues (edge arcs OR overlap stack bond outline)
  if (cue) {
    if (cue.edge === "overlap" && cue.overlapRect) {
      const { x, y, w, h } = cue.overlapRect;
      const pad = 4 / camera.zoom;
      ctx.save();
      ctx.fillStyle = `rgba(${accentRgb}, 0.08)`;
      ctx.strokeStyle = `rgba(${accentRgb}, 0.72)`;
      ctx.lineWidth = 2 / camera.zoom;
      ctx.setLineDash([6 / camera.zoom, 5 / camera.zoom]);
      ctx.beginPath();
      ctx.roundRect(x - pad, y - pad, w + pad * 2, h + pad * 2, 6 / camera.zoom);
      ctx.fill();
      ctx.stroke();

      // Magnetic anchor dots on corners of overlap
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(${accentRgb}, 0.85)`;
      const r = 3 / camera.zoom;
      for (const [cx, cy] of [
        [x, y],
        [x + w, y],
        [x, y + h],
        [x + w, y + h],
      ]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else {
      const s = cue.strength;
      const isSnapReady = cue.gap <= 28;
      const alpha = 0.22 + s * (isSnapReady ? 0.62 : 0.36);

      ctx.save();
      ctx.strokeStyle = `rgba(${accentRgb}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = (isSnapReady ? 2.2 : 1.5) / camera.zoom;
      ctx.lineCap = "round";

      ctx.beginPath();
      ctx.moveTo(cue.bx1, cue.by1);
      ctx.lineTo(cue.bx2, cue.by2);
      ctx.stroke();

      const arcCount = 3;
      ctx.setLineDash([4 / camera.zoom, 5 / camera.zoom]);
      ctx.lineWidth = 1.4 / camera.zoom;
      for (let i = 0; i < arcCount; i++) {
        const t = (i + 0.5) / arcCount;
        const sx = cue.ax1 + (cue.ax2 - cue.ax1) * t;
        const sy = cue.ay1 + (cue.ay2 - cue.ay1) * t;
        const tx = cue.bx1 + (cue.bx2 - cue.bx1) * t;
        const ty = cue.by1 + (cue.by2 - cue.by1) * t;
        const mx = (sx + tx) * 0.5;
        const my = (sy + ty) * 0.5;
        const bend = (i - 1) * (reducedMotion ? 0 : 7 * (1 - s * 0.5));
        const nx = cue.edge === "left" || cue.edge === "right" ? 0 : bend;
        const ny = cue.edge === "left" || cue.edge === "right" ? bend : 0;

        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx + nx, my + ny, tx, ty);
        ctx.stroke();

        ctx.save();
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(${accentRgb}, ${Math.min(0.9, alpha + 0.15).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(tx, ty, (isSnapReady ? 2.8 : 2.1) / camera.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // 2. Active effects (edge snap shimmer, overlap bond pulse, peel ripple, Group swoop ribbons)
  for (const eff of effects) {
    const progress = Math.min(1, eff.age / eff.maxAge);

    if (eff.type === "snap") {
      const fade = 1 - progress;
      const midX = (eff.x1 + eff.x2) * 0.5;
      const midY = (eff.y1 + eff.y2) * 0.5;

      ctx.save();
      ctx.strokeStyle = `rgba(${accentRgb}, ${(fade * 0.72).toFixed(3)})`;
      ctx.lineWidth = (3.5 * fade + 1) / camera.zoom;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(eff.x1, eff.y1);
      ctx.lineTo(eff.x2, eff.y2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(${accentRgb}, ${(fade * 0.4).toFixed(3)})`;
      ctx.lineWidth = 1.5 / camera.zoom;
      ctx.beginPath();
      ctx.arc(midX, midY, 8 + progress * 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (eff.type === "bond") {
      const fade = 1 - progress;
      const expand = progress * 14;
      ctx.save();
      ctx.strokeStyle = `rgba(${accentRgb}, ${(fade * 0.65).toFixed(3)})`;
      ctx.lineWidth = (2.6 * fade + 0.8) / camera.zoom;
      ctx.beginPath();
      ctx.roundRect(
        eff.x - expand,
        eff.y - expand,
        eff.w + expand * 2,
        eff.h + expand * 2,
        8 / camera.zoom,
      );
      ctx.stroke();
      ctx.restore();
    } else if (eff.type === "peel") {
      const fade = 1 - progress;
      ctx.save();
      ctx.strokeStyle = `rgba(${accentRgb}, ${(fade * 0.45).toFixed(3)})`;
      ctx.lineWidth = 1.5 / camera.zoom;
      ctx.setLineDash([5 / camera.zoom, 6 / camera.zoom]);
      ctx.beginPath();
      ctx.arc(eff.x, eff.y, 20 + progress * 46, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (eff.type === "swoop" && !reducedMotion) {
      const env = Math.sin(progress * Math.PI);
      const speed = Math.hypot(eff.vx, eff.vy) || 1;
      const ux = eff.vx / speed;
      const uy = eff.vy / speed;
      const px = -uy;
      const py = ux;

      const tailX = eff.x - ux * eff.length;
      const tailY = eff.y - uy * eff.length;
      const wave = Math.sin(progress * 6 + eff.phase) * 8;
      const cpx = (eff.x + tailX) * 0.5 + px * wave;
      const cpy = (eff.y + tailY) * 0.5 + py * wave;

      ctx.save();
      const grad = ctx.createLinearGradient(tailX, tailY, eff.x, eff.y);
      grad.addColorStop(0, `rgba(${windRgb}, 0)`);
      grad.addColorStop(0.55, `rgba(${windRgb}, ${(env * 0.28).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${windRgb}, 0)`);

      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.8 / camera.zoom;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.quadraticCurveTo(cpx, cpy, eff.x, eff.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}
