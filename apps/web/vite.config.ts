import { defineConfig, type Plugin } from "vite";
import { readFileSync } from "node:fs";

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
  plugins: [unavailableApi],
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
