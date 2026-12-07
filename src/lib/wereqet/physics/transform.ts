import type { BodyState } from "./types.ts";

export function computePaperShadow(z: number, isNight: boolean): string {
  const clamped = Math.max(0, Math.min(1.15, z));
  const rgb = isNight ? "8, 6, 4" : "58, 44, 28";
  const lx = isNight ? 0.25 : 1.0;
  const ly = isNight ? 1.35 : 1.15;

  const contactAlpha = (isNight ? 0.34 : 0.11) * Math.max(0.18, 1 - clamped * 0.72);
  const contactBlur = 2 + clamped * 4;
  const contactY = 1 + clamped * 2;

  const ox = lx * (1.8 + clamped * 26);
  const oy = ly * (3.2 + clamped * 32);
  const blur = 8 + clamped * 34;
  const spread = -1 + clamped * 2.5;
  const elevAlpha = isNight ? 0.36 + clamped * 0.22 : 0.1 + clamped * 0.12;

  return `0 ${contactY.toFixed(1)}px ${contactBlur.toFixed(1)}px rgba(${rgb}, ${contactAlpha.toFixed(3)}), ${ox.toFixed(1)}px ${oy.toFixed(1)}px ${blur.toFixed(1)}px ${spread.toFixed(1)}px rgba(${rgb}, ${elevAlpha.toFixed(3)})`;
}

export function formatPaperTransform(
  body: BodyState,
  reducedMotion: boolean,
): string {
  const scale = 1 + Math.min(1, body.z) * 0.045;
  const yaw = body.angle + (reducedMotion ? 0 : body.flutterYaw);

  if (
    body.z < 0.002 &&
    Math.abs(body.vx) < 0.5 &&
    Math.abs(body.vy) < 0.5 &&
    Math.abs(body.rx) < 0.05 &&
    Math.abs(body.ry) < 0.05
  ) {
    return `translate(${Math.round(body.x)}px, ${Math.round(body.y)}px) rotate(${yaw.toFixed(2)}deg)`;
  }

  if (reducedMotion || (Math.abs(body.rx) < 0.05 && Math.abs(body.ry) < 0.05)) {
    return `translate3d(${body.x.toFixed(2)}px, ${body.y.toFixed(2)}px, 0) rotate(${yaw.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
  }

  return `translate3d(${body.x.toFixed(2)}px, ${body.y.toFixed(2)}px, ${(body.z * 28).toFixed(1)}px) rotateX(${body.rx.toFixed(2)}deg) rotateY(${body.ry.toFixed(2)}deg) rotateZ(${yaw.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
}
