import { once } from "node:events";
import express from "express";
import { describe, it, expect } from "vitest";
import { protectAuthRequest, readAuthJson } from "../src/auth-http-boundary.js";
import { validJsonText, validRouteParameters } from "../src/request-text.js";

describe("Shared request text contract", () => {
  it("preserves international text, formatted notes, codes and password bytes", () => {
    const body = {
      name: "Zoë 🗓️ 李",
      notes: "Primera línea\r\n\tSegunda",
      password: "  Sin modificar\u0001 ",
    };
    const before = JSON.stringify(body);
    expect(validJsonText(body)).toBe(true);
    expect(JSON.stringify(body)).toBe(before);
    expect(validRouteParameters({ id: "sesión-1" })).toBe(true);
  });
  it("validates fields and keys at every depth and finite numbers", () => {
    for (const item of [
      "\u0000",
      "\u0007",
      "\u007f",
      "\u0085",
      "\ud800",
      "\udc00",
    ]) {
      expect(validJsonText({ operations: [{ title: "Cita" + item }] })).toBe(
        false,
      );
      expect(validJsonText({ [item]: true })).toBe(false);
      expect(validRouteParameters({ id: item })).toBe(false);
    }
    expect(validJsonText({ password: "\ud800" })).toBe(false);
    expect(validJsonText({ offset: Infinity })).toBe(false);
    expect(validRouteParameters({ id: "a\nb" })).toBe(false);
  });
  it("rejects malformed bytes and decoded parameters before dispatch on the web", async () => {
    const app = express();
    const origin = "https://fixture.invalid";
    let calls = 0;
    app.post(
      "/form/:id",
      protectAuthRequest(origin, "POST"),
      readAuthJson,
      (_req, res) => {
        calls++;
        res.sendStatus(204);
      },
    );
    const server = app.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const endpoint = server.address();
      if (!endpoint || typeof endpoint === "string")
        throw Error("Missing endpoint");
      const send = (id: string, body: Buffer | string) =>
        fetch("http://127.0.0.1:" + endpoint.port + "/form/" + id, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Agenda-CSRF": "1",
            Origin: origin,
          },
          body,
        });
      expect(
        (await send("a", Buffer.from([123, 34, 120, 34, 58, 34, 255, 34, 125])))
          .status,
      ).toBe(400);
      expect(
        (await send("a", JSON.stringify({ notes: ["\u0000"] }))).status,
      ).toBe(400);
      expect((await send("a%0A", "{}")).status).toBe(400);
      expect(calls).toBe(0);
      expect(
        (await send("a", JSON.stringify({ title: "Revisión 📆" }))).status,
      ).toBe(204);
      expect(calls).toBe(1);
    } finally {
      server.close();
    }
  });
});
