import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// Only files produced by this build and the explicit public app shell are cached.
function offlineShell(): Plugin {
  let root = process.cwd();
  return {
    name: "network-studio-offline-shell",
    apply: "build",
    enforce: "post",
    configResolved(config) { root = config.root; },
    generateBundle(_, bundle) {
      const files = Object.values(bundle).filter((file) => !file.fileName.endsWith(".map"));
      const hash = createHash("sha256");
      for (const file of files) {
        hash.update(file.fileName);
        hash.update(file.type === "chunk" ? file.code : file.source);
      }
      for (const path of ["index.html", "public/manifest.webmanifest", "public/icon-192.png", "public/icon-512.png"]) {
        hash.update(readFileSync(resolve(root, path)));
      }
      const paths = [...new Set(["index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png", ...files.map((file) => file.fileName)])];
      const version = hash.digest("hex").slice(0, 16);
      const worker = `
const scope = self.registration.scope;
const prefix = "network-studio-shell:" + scope + ":";
const cacheName = prefix + "${version}";
const paths = ${JSON.stringify(paths)};
const urls = paths.map(path => new URL(path, scope).href);
const allowed = new Set(urls);
self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(urls.map(url => new Request(url, { cache: "reload", credentials: "same-origin" })))));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== new URL(scope).origin || url.search || url.hash) return;
  const key = request.mode === "navigate" && url.href === scope ? new URL("index.html", scope).href : url.href;
  if (!allowed.has(key)) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await (await caches.open(cacheName)).match(key)) || Response.error()));
    return;
  }
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(key)) || fetch(request)));
});
`;
      this.emitFile({ type: "asset", fileName: "sw.js", source: worker });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), offlineShell()],
});
