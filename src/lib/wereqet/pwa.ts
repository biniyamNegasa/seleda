export type ServiceWorkerState = "active" | "registering" | "unsupported" | "inactive";

let swRegistered = false;

export function registerServiceWorker(): void {
  if (swRegistered || typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const proto = window.location.protocol;
  if (proto !== "https:" && proto !== "http:") return;
  swRegistered = true;

  const register = () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .catch(() => {
        // Silently ignore in restricted sandboxes, self-signed local certs, or blocked routes
      });
  };

  if (document.readyState === "complete") {
    register();
  } else {
    window.addEventListener("load", register, { once: true });
  }
}

export async function getServiceWorkerState(): Promise<ServiceWorkerState> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return "unsupported";
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    if (!reg) return "inactive";
    if (reg.active) return "active";
    if (reg.installing || reg.waiting) return "registering";
    return "inactive";
  } catch {
    return "inactive";
  }
}
