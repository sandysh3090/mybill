import fs from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

function manifestType(): Plugin {
  return {
    name: "manifest-type",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split("?")[0] !== "/manifest.webmanifest") return next();
        res.setHeader("Content-Type", "application/manifest+json");
        res.end(fs.readFileSync(path.resolve("web/public/manifest.webmanifest")));
      });
    },
  };
}

export default defineConfig({
  root: path.resolve("web"),
  plugins: [react(), manifestType()],
  server: {
    host: true,
    allowedHosts: true,
    port: 5173,
    strictPort: true,
    fs: { allow: [path.resolve(".")] },
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
  resolve: {
    alias: { "@shared": path.resolve("shared/bill.mjs") },
  },
});
