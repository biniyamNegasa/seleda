import { defineConfig } from "@farm.js/core";
import { devtools } from "@farm.js/devtools";

const isProd = process.env.NODE_ENV === "production";

export default defineConfig({
  plugins: isProd ? [] : [devtools()],
  images: {
    provider: "none",
  },
  deploy: {
    target: "vercel",
  },
  docs: {
    enabled: false,
  },
});
