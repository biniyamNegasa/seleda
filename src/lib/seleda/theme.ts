const STORAGE_KEY = "seleda-color-scheme";
const LEGACY_STORAGE_KEY = "wereqet-color-scheme";

export type ResolvedTheme = "light" | "dark";
export type StoredTheme = "light" | "dark" | null;

export function getStoredTheme(): StoredTheme {
  if (typeof window === "undefined") return null;
  try {
    const val =
      window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    return val === "light" || val === "dark" ? val : null;
  } catch {
    return null;
  }
}

export function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function getResolvedTheme(): ResolvedTheme {
  return getStoredTheme() ?? getSystemTheme();
}

export function applyColorSchemeMeta(stored: StoredTheme): void {
  if (typeof document === "undefined") return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "color-scheme";
    document.head.appendChild(meta);
  }
  meta.content = stored ?? "light dark";
  const resolved = stored ?? getSystemTheme();
  document.documentElement.dataset.theme = resolved;
}

/**
 * Two-state theme toggle following the modern-web-guidance dark-mode-toggle model:
 * - Target = opposite of currently rendered scheme
 * - If target matches current system preference, remove stored value so site follows OS again
 * - If target differs from system preference, persist literally
 * - Never retroactively clear stored value when OS changes
 */
export function toggleThemeScheme(): ResolvedTheme {
  const rendered = getResolvedTheme();
  const target: ResolvedTheme = rendered === "dark" ? "light" : "dark";
  const system = getSystemTheme();

  let nextStored: StoredTheme;
  if (target === system) {
    nextStored = null;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  } else {
    nextStored = target;
    try {
      window.localStorage.setItem(STORAGE_KEY, target);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  applyColorSchemeMeta(nextStored);
  return target;
}

export function subscribeThemeChanges(onChange: (resolved: ResolvedTheme) => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      const stored = getStoredTheme();
      applyColorSchemeMeta(stored);
      onChange(stored ?? getSystemTheme());
    }
  };

  const media =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)")
      : null;

  const handleMedia = () => {
    // Only updates resolved theme when following system; never clears explicit stored override
    if (getStoredTheme() === null) {
      const next = getSystemTheme();
      if (typeof document !== "undefined") {
        document.documentElement.dataset.theme = next;
      }
      onChange(next);
    }
  };

  window.addEventListener("storage", handleStorage);
  media?.addEventListener("change", handleMedia);

  return () => {
    window.removeEventListener("storage", handleStorage);
    media?.removeEventListener("change", handleMedia);
  };
}
