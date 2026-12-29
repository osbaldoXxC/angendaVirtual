import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import sharp from "sharp";
import express from "express";
import { once } from "node:events";
import { ACCESS_COOKIE_NAME } from "../src/auth-http-boundary.js";
import {
  createUserProfileRouter,
  readProfile,
  updateProfile,
} from "../src/user-profile.js";
import { listOwnAssistantLinks } from "../src/collaboration-queries.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "scopes profiles to the owner and active links; preserves uniqueness and rejects stale edits",
  async () => {
    await withSyntheticCustody(async (db) => {
      const clock = () => new Date();
      async function account() {
        return db.$transaction(async (tx) => {
          const id = randomUUID();
          await tx.user.create({
            data: { id, calendar: { create: { id: randomUUID() } } },
          });
          const session = await issueAuthenticatedSession(
            tx,
            id,
            null,
            clock(),
          );
          if (session.status !== "issued")
            throw Error("Missing synthetic session");
          return { id, ...session };
        });
      }
      const a = await account(),
        b = await account(),
        c = await account();
      const username = "demo_" + randomUUID().slice(0, 8);
      const photo = (
        await sharp({
          create: {
            width: 512,
            height: 512,
            channels: 3,
            background: "#122358",
          },
        })
          .webp()
          .toBuffer()
      ).toString("base64");
      const change = { username, photo, version: 0, sessionId: a.sessionId };
      const links = async (user: typeof a) => {
        const result = await listOwnAssistantLinks(
          db,
          user.accessToken,
          null,
          clock,
        );
        if (result.status !== "ok") throw Error(result.status);
        return result.items;
      };
      expect(await readProfile(db, "bad", clock)).toBeNull();
      expect(
        await updateProfile(db, b.accessToken, change, clock),
      ).toMatchObject({ status: "unauthorized" });
      const origin = "https://profile.test";
      const server = express()
        .use(
          "/api/v1/profile",
          createUserProfileRouter({
            prisma: db,
            clock,
            channel: { kind: "web", origin },
          }),
        )
        .listen(0, "127.0.0.1");
      try {
        await once(server, "listening");
        const address = server.address();
        if (!address || typeof address === "string") throw Error();
        const url = "http://127.0.0.1:" + address.port + "/api/v1/profile/";
        const headers = {
          Origin: origin,
          Cookie: ACCESS_COOKIE_NAME + "=" + a.accessToken,
          "Content-Type": "application/json",
        };
        expect((await fetch(url, { headers: { Origin: origin } })).status).toBe(
          401,
        );
        const save = { method: "POST", headers, body: JSON.stringify(change) };
        expect((await fetch(url + "update", save)).status).toBe(403);
        expect(
          (
            await fetch(url + "update", {
              ...save,
              headers: { ...headers, "X-Agenda-CSRF": "1" },
            })
          ).status,
        ).toBe(204);
        const read = await fetch(url, { headers });
        expect(read.status).toBe(200);
        expect(read.headers.get("cache-control")).toBe("no-store");
        expect(await read.json()).toMatchObject({
          version: 1,
          username,
          sessionId: a.sessionId,
        });
      } finally {
        server.close();
        server.closeAllConnections();
      }
      expect(
        await updateProfile(db, a.accessToken, change, clock),
      ).toMatchObject({ status: "stale" });
      expect(
        await updateProfile(
          db,
          b.accessToken,
          {
            username: username.toUpperCase(),
            sessionId: b.sessionId,
            version: 0,
          },
          clock,
        ),
      ).toMatchObject({ status: "taken" });
      expect(await readProfile(db, b.accessToken, clock)).toMatchObject({
        username: null,
        photo: null,
      });
      expect(await links(b)).toEqual([]);
      const id = randomUUID();
      await db.ownerAssistantLink.create({
        data: {
          id,
          ownerId: a.id,
          assistantId: b.id,
          status: "ACTIVE",
          revision: 1,
        },
      });
      expect(await links(c)).toEqual([]);
      const [visible] = await links(b);
      expect(visible).toMatchObject({
        alias: "@" + username,
        thumbnail: expect.any(String),
      });
      expect(visible).not.toHaveProperty("photo");
      expect(visible).not.toHaveProperty("email");
      expect((await links(a))[0].alias).not.toContain("@");
      expect(
        await updateProfile(
          db,
          a.accessToken,
          { username, version: 1, sessionId: a.sessionId },
          clock,
        ),
      ).toMatchObject({ status: "ok" });
      expect((await readProfile(db, a.accessToken, clock))?.photo).toBeTruthy();
      await db.ownerAssistantLink.update({
        where: { id },
        data: { status: "REVOKED", revision: 2 },
      });
      expect(await links(b)).toEqual([]);
      expect(
        await updateProfile(
          db,
          a.accessToken,
          { ...change, version: 2, photo: null },
          clock,
        ),
      ).toMatchObject({ status: "ok" });
      expect(await readProfile(db, a.accessToken, clock)).toMatchObject({
        version: 3,
        username,
        photo: null,
      });
    });
  },
  30000,
);
