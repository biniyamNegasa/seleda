import type { LayoutProps, Metadata } from "@farm.js/core";
import "./globals.css";

const siteOrigin =
  process.env.SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : undefined) ??
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined);

export const metadata: Metadata = {
  ...(siteOrigin ? { metadataBase: new URL(siteOrigin) } : {}),
  title: "Seleda (ሰሌዳ) — Paper-in-Air Spatial Thinking Board",
  description:
    "A local-first infinite spatial desk where lightweight matte paper notes glide through the air when flicked and magnetically snap together into organic clusters.",
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml", sizes: "any" }],
  },
  openGraph: {
    title: "Seleda (ሰሌዳ) — Paper-in-Air Spatial Thinking Board",
    description:
      "A local-first infinite spatial desk where lightweight matte paper notes glide through the air when flicked and magnetically snap together into organic clusters.",
    siteName: "Seleda",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Seleda (ሰሌዳ) — Paper-in-Air Spatial Thinking Board",
    description:
      "A local-first infinite spatial desk where lightweight matte paper notes glide through the air when flicked and magnetically snap together into organic clusters.",
  },
};

const COLOR_SCHEME_INIT_SCRIPT = `try{var s=localStorage.getItem("seleda-color-scheme")||localStorage.getItem("wereqet-color-scheme");var m=document.querySelector('meta[name="color-scheme"]');if(m){m.content=(s==="light"||s==="dark")?s:"light dark";}var d=(s==="light"||s==="dark")?s:(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=d;}catch(e){}`;

export default function RootLayout({ children }: LayoutProps) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" suppressHydrationWarning />
        <meta name="theme-color" content="#f5f1e8" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#1e1b18" media="(prefers-color-scheme: dark)" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <script dangerouslySetInnerHTML={{ __html: COLOR_SCHEME_INIT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
