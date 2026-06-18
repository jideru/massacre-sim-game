import { defineConfig } from "vite";

// Honor a PORT injected by the environment (e.g. the preview harness),
// otherwise fall back to Vite's default.
export default defineConfig({
  server: {
    port: Number(process.env.PORT) || 5173,
    strictPort: false,
  },
});
