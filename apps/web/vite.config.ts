import { defineConfig, type Plugin } from "vite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { images } from "./src/brand-assets";

// Only exact content-versioned brand URLs can receive immutable responses.
function publicArt(dir: string) {
  const files = new Map<string, Buffer>();
  for (const url of Object.values(images))
    files.set(url, readFileSync(join(dir, url.split("?")[0])));
  return (
    req: import("node:http").IncomingMessage,
    res: import("node:http").ServerResponse,
    next: () => void,
  ) => {
    const bytes = files.get(req.url ?? "");
    if (!bytes || (req.method !== "GET" && req.method !== "HEAD"))
      return next();
    res.writeHead(200, {
      "Content-Type": "image/webp",
      "Content-Length": bytes.length,
      "Cache-Control": "public, max-age=31536000, immutable",
    });
    res.end(req.method === "HEAD" ? undefined : bytes);
  };
}
const brandCache: Plugin = {
  name: "agenda-public-art",
  configureServer(server) {
    server.middlewares.use(publicArt(server.config.publicDir));
  },
  configurePreviewServer(server) {
    server.middlewares.use(
      publicArt(join(server.config.root, server.config.build.outDir)),
    );
  },
};

const configuredOrigin = process.env.AGENDA_DEV_API_ORIGIN;
const tlsKey = process.env.AGENDA_DEV_TLS_KEY;
const tlsCert = process.env.AGENDA_DEV_TLS_CERT;
if (
  Boolean(tlsKey) !== Boolean(tlsCert) ||
  (configuredOrigin && (!tlsKey || !tlsCert))
)
  throw new TypeError(
    "Local TLS key and certificate are required to connect an API",
  );
if (configuredOrigin) {
  const origin = new URL(configuredOrigin);
  if (
    origin.protocol !== "https:" ||
    origin.origin !== configuredOrigin ||
    origin.username ||
    origin.password
  )
    throw new TypeError("AGENDA_DEV_API_ORIGIN must be an exact HTTPS origin");
}

// A missing backend must never be served as the SPA HTML with an HTTP 200.
const unavailableApi: Plugin = {
  name: "agenda-unavailable-api",
  configureServer(server) {
    if (configuredOrigin) return;
    server.middlewares.use("/api", (_request, response) => {
      response.statusCode = 503;
      response.setHeader("Cache-Control", "no-store");
      response.end();
    });
  },
};

export default defineConfig({
  esbuild: { jsx: "automatic" },
  plugins: [unavailableApi, brandCache],
  build: {
    rollupOptions: {
      output: {
        // Keep the framework cacheable across UI changes. Vite preloads static
        // imports alongside main without mounting a second React tree.
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (/[/]node_modules[/](react|react-dom|scheduler)[/]/.test(id))
            return "react-runtime";
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    ...(tlsKey && tlsCert
      ? { https: { key: readFileSync(tlsKey), cert: readFileSync(tlsCert) } }
      : {}),
    ...(configuredOrigin
      ? {
          proxy: {
            "/api": {
              target: configuredOrigin,
              changeOrigin: false,
              secure: true,
            },
          },
        }
      : {}),
  },
});
