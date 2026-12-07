import { createId, type NoteImage } from "../types.ts";
import { getAssetFromIdb, putAssetInIdb, type AssetRecord } from "./idb.ts";
import { isSafeKey } from "./sanitize.ts";

export const ALLOWED_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
]);

export const MAX_RAW_IMAGE_BYTES = 12 * 1024 * 1024; // 12 MB upload guard
export const MAX_IMAGE_EDGE_PX = 1200;

const memoryBlobs = new Map<string, Blob>();
const objectUrlCache = new Map<string, string>();

export function isAllowedRasterImageMime(mime: string): boolean {
  return ALLOWED_IMAGE_MIMES.has(mime.toLowerCase());
}

export function getCachedAssetUrl(assetId: string): string | null {
  return objectUrlCache.get(assetId) ?? null;
}

function cacheBlobAndUrl(assetId: string, blob: Blob): string {
  memoryBlobs.set(assetId, blob);
  const existing = objectUrlCache.get(assetId);
  if (existing) return existing;
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(assetId, url);
  return url;
}

function loadBlobAsImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image"));
    };
    img.src = url;
  });
}

async function compressRasterImage(
  file: Blob,
): Promise<{ blob: Blob; width: number; height: number; mimeType: string }> {
  const img = await loadBlobAsImage(file);
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);
  const scale = Math.min(1, MAX_IMAGE_EDGE_PX / Math.max(natW, natH));
  const targetW = Math.max(1, Math.round(natW * scale));
  const targetH = Math.max(1, Math.round(natH * scale));

  // Keep small animated GIFs intact if they already fit comfortably
  if (file.type === "image/gif" && scale === 1 && file.size <= 1.5 * 1024 * 1024) {
    return { blob: file, width: targetW, height: targetH, mimeType: "image/gif" };
  }

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { blob: file, width: targetW, height: targetH, mimeType: file.type || "image/png" };
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const tryEncode = (mime: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), mime, quality));

  const webp = await tryEncode("image/webp", 0.84);
  if (webp && webp.type === "image/webp") {
    return { blob: webp, width: targetW, height: targetH, mimeType: "image/webp" };
  }
  const png = await tryEncode("image/png", 0.92);
  if (png) {
    return { blob: png, width: targetW, height: targetH, mimeType: "image/png" };
  }
  return { blob: file, width: targetW, height: targetH, mimeType: file.type || "image/png" };
}

export async function ingestImageFile(file: File | Blob): Promise<NoteImage | null> {
  if (typeof document === "undefined") return null;
  if (!isAllowedRasterImageMime(file.type)) return null;
  if (file.size <= 0 || file.size > MAX_RAW_IMAGE_BYTES) return null;

  try {
    const { blob, width, height, mimeType } = await compressRasterImage(file);
    const assetId = createId("img");
    const record: AssetRecord = {
      id: assetId,
      blob,
      mimeType,
      width,
      height,
      createdAt: Date.now(),
    };
    cacheBlobAndUrl(assetId, blob);
    await putAssetInIdb(record);

    const rawName = file instanceof File ? file.name.replace(/\.[^.]+$/, "").trim() : "";
    const alt = rawName ? rawName.slice(0, 120) : "Pasted image";
    return { assetId, width, height, alt };
  } catch {
    return null;
  }
}

export async function getAssetBlob(assetId: string): Promise<Blob | null> {
  if (!isSafeKey(assetId)) return null;
  const cached = memoryBlobs.get(assetId);
  if (cached) return cached;
  const rec = await getAssetFromIdb(assetId);
  if (!rec || !(rec.blob instanceof Blob)) return null;
  memoryBlobs.set(assetId, rec.blob);
  return rec.blob;
}

export async function getAssetObjectUrl(assetId: string): Promise<string | null> {
  if (!isSafeKey(assetId)) return null;
  const cached = objectUrlCache.get(assetId);
  if (cached) return cached;
  const blob = await getAssetBlob(assetId);
  if (!blob) return null;
  return cacheBlobAndUrl(assetId, blob);
}

export async function exportAssetAsDataUrl(assetId: string): Promise<string | null> {
  const blob = await getAssetBlob(assetId);
  if (!blob) return null;
  return new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

const SAFE_DATA_URL_RE = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,([A-Za-z0-9+/=]+)$/;

export async function importAssetFromDataUrl(
  assetId: string,
  dataUrl: string,
): Promise<boolean> {
  if (!isSafeKey(assetId) || typeof dataUrl !== "string") return false;
  const match = SAFE_DATA_URL_RE.exec(dataUrl);
  if (!match) return false;
  const mimeType = match[1];
  const base64 = match[2];
  // Cap individual restored asset at ~5 MB decoded
  if (base64.length > 7_000_000) return false;

  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: mimeType });
    cacheBlobAndUrl(assetId, blob);
    await putAssetInIdb({
      id: assetId,
      blob,
      mimeType,
      width: 480,
      height: 360,
      createdAt: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}
