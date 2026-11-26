import { defineConfig } from "vite";

// Dev: the tunnel points at Vite (5173); Vite forwards /api and /ws to the Node server (3001).
export default defineConfig({
  root: "client",
  envDir: "..",
  build: { outDir: "../dist", emptyOutDir: true },
  server: {
    port: 5173,
    allowedHosts: [".trycloudflare.com", ".discordsays.com", "localhost"],
    proxy: {
      "/api": { target: "http://localhost:3001", changeOrigin: true },
      "/ws": { target: "ws://localhost:3001", ws: true },
    },
    // behind the cloudflared tunnel the HMR socket must use 443: TUNNEL=1 npm run dev
    hmr: process.env.TUNNEL ? { clientPort: 443 } : undefined,
  },
});
