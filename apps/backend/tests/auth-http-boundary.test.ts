import { Router } from "express";
import { expect, it } from "vitest";
import {
  createAuthHttpApp,
  handleAuthRouterError,
} from "../src/auth-http-boundary.js";

it("returns empty non-cacheable responses for router errors", async () => {
  const router = Router();
  router.get("/parameter-error", (_request, _response, next) =>
    next(
      Object.assign(new URIError("Synthetic decoding error"), { status: 400 }),
    ),
  );
  router.get("/internal-error", (_request, _response, next) =>
    next(new Error("Synthetic internal error")),
  );
  router.use(handleAuthRouterError);

  const app = createAuthHttpApp(router);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("No test address");
    const base = "http://127.0.0.1:" + address.port + "/api/v1/auth";
    for (const [path, status] of [
      ["parameter-error", 400],
      ["internal-error", 503],
    ] as const) {
      const response = await fetch(base + "/" + path);
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe("");
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
