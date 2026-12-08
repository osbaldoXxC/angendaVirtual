import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { expect, it } from "vitest";
import { createAgendaIdentityHttpApp } from "../src/agenda-identity-http.js";
import { ACCESS_COOKIE_NAME } from "../src/auth-http-boundary.js";
import { hashPasswordBytes } from "../src/password-hash.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error("A synthetic database is required");
}
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test") {
  throw new Error(
    "Integration tests require the isolated local agenda_test database",
  );
}

it("uses an HTTP LOGIN session for agenda reads and CSRF-protected writes", async () => {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  const userId = randomUUID();
  const calendarId = randomUUID();
  const localPart = "agenda-login+" + randomUUID();
  const domainAscii = "example.invalid";
  const email = localPart + "@" + domainAscii;
  const password = "Synthetic agenda LOGIN 72!";
  const origin = "https://agenda.example.invalid";
  const clock = () => new Date("2026-12-07T12:00:00Z");
  const mail: { code: string }[] = [];
  const registrationMail: { code: string }[] = [];
  const app = createAgendaIdentityHttpApp({
    prisma,
    clock,
    transport: { kind: "web", origin, csrfKey: randomBytes(32) },
    isWriteProtected: async () => true,
    isCategoryColorAllowed: (color) => color === "fixture-color",
    privatizationEffects: {
      inspect: async () => ({
        fingerprint: "a".repeat(64),
        assignments: 0,
        requests: 0,
        reminders: 0,
      }),
      revoke: async () => true,
    },
    registration: {
      hmacKey: randomBytes(32),
      readVerifiedRange: async () => `${"A".repeat(35)}:1`,
      provider: async ({ code }) => {
        registrationMail.push({ code });
        return "accepted";
      },
    },
    conflictConfirmationKey: randomBytes(32),
    login: {
      hmacKey: randomBytes(32),
      issuanceIpKey: randomBytes(32),
      reserveAdmission: async () => true,
      admitResend: async () => true,
      provider: async ({ code }) => {
        mail.push({ code });
        return "accepted";
      },
    },
  });

  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing loopback address");
    const base = "http://127.0.0.1:" + address.port + "/api/v1";
    const registrationEmail = "register+" + randomUUID() + "@example.invalid";
    const registerUrl = base + "/auth/register";
    const registerBody = JSON.stringify({ email: registrationEmail });
    expect(
      (
        await fetch(registerUrl, {
          method: "POST",
          headers: { Origin: origin, "Content-Type": "application/json" },
          body: registerBody,
        })
      ).status,
    ).toBe(403);
    const registrationHeaders = {
      Origin: origin,
      "Content-Type": "application/json",
      "X-Agenda-CSRF": "1",
    };
    expect(
      (
        await fetch(registerUrl, {
          method: "OPTIONS",
          headers: {
            Origin: origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type,x-agenda-csrf",
          },
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await fetch(registerUrl, {
          method: "POST",
          headers: {
            ...registrationHeaders,
            Origin: "https://untrusted.example",
          },
          body: registerBody,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(registerUrl, {
          method: "POST",
          headers: { ...registrationHeaders, "Content-Type": "text/plain" },
          body: registerBody,
        })
      ).status,
    ).toBe(415);
    const registered = await fetch(registerUrl, {
      method: "POST",
      headers: registrationHeaders,
      body: registerBody,
    });
    expect(registered.status).toBe(202);
    expect(registered.headers.get("cache-control")).toBe("no-store");
    expect(registrationMail).toHaveLength(1);
    const verified = await fetch(base + "/auth/email/verify", {
      method: "POST",
      headers: registrationHeaders,
      body: JSON.stringify({
        email: registrationEmail,
        code: registrationMail[0].code,
        password: "Synthetic registration password 73!",
      }),
    });
    expect(verified.status).toBe(204);
    expect(verified.headers.getSetCookie()).toEqual([]);
    const events = base + "/calendars/" + calendarId + "/events";
    const passwordHash = await hashPasswordBytes(Buffer.from(password));
    await prisma.user.create({ data: { id: userId } });
    await prisma.userCredential.create({
      data: {
        userId,
        localPart,
        domainAscii,
        passwordHash,
        verifiedAt: clock(),
      },
    });
    await prisma.calendar.create({ data: { id: calendarId, ownerId: userId } });

    expect((await fetch(events, { headers: { Origin: origin } })).status).toBe(
      401,
    );
    const loginHeaders = {
      Origin: origin,
      "Content-Type": "application/json",
      "X-Agenda-CSRF": "1",
    };
    const challenge = await fetch(base + "/auth/login", {
      method: "POST",
      headers: loginHeaders,
      body: JSON.stringify({ email, password }),
    });
    expect(challenge.status).toBe(202);
    expect(mail).toHaveLength(1);
    const login = await fetch(base + "/auth/login/verify", {
      method: "POST",
      headers: loginHeaders,
      body: JSON.stringify({ ...(await challenge.json()), code: mail[0].code }),
    });
    expect(login.status).toBe(204);
    const accessCookie = login.headers
      .getSetCookie()
      .find((entry) => entry.startsWith(ACCESS_COOKIE_NAME + "="));
    if (!accessCookie) throw new Error("Missing HTTP access cookie");
    expect(accessCookie).toMatch(/; HttpOnly\b/i);
    expect(accessCookie).toMatch(/; Secure\b/i);
    const headers = { Origin: origin, Cookie: accessCookie.split(";")[0] };

    const contexts = await fetch(base + "/calendar-contexts", { headers });
    expect(contexts.status).toBe(200);
    expect(await contexts.json()).toEqual({
      contexts: [{ kind: "personal", calendarId }],
    });
    expect(contexts.headers.get("X-Agenda-CSRF")).toBeTruthy();
    expect(
      (
        await fetch(base + "/calendar-contexts", {
          headers: { Origin: origin },
        })
      ).status,
    ).toBe(401);

    const recovery = await fetch(base + "/auth/recovery-codes/status", {
      headers,
    });
    expect(recovery.status).toBe(200);
    expect(await recovery.json()).toEqual({ initialized: false });

    const loaded = await fetch(events, { headers });
    expect(loaded.status).toBe(200);
    expect(await loaded.json()).toEqual({ events: [] });
    const proof = loaded.headers.get("X-Agenda-CSRF");
    if (!proof) throw new Error("Missing agenda CSRF proof");
    const categories = base + "/calendars/" + calendarId + "/catalog/CATEGORY";
    expect(
      (
        await fetch(categories, {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Categoría ficticia",
            color: "fixture-color",
          }),
        })
      ).status,
    ).toBe(403);
    const categoryHeaders = {
      ...headers,
      "Content-Type": "application/json",
      "X-Agenda-CSRF": proof,
    };
    const createCategory = () =>
      fetch(categories, {
        method: "POST",
        headers: categoryHeaders,
        body: JSON.stringify({
          name: "Categoría ficticia",
          color: "fixture-color",
        }),
      });
    expect((await createCategory()).status).toBe(201);
    expect((await createCategory()).status).toBe(409);
    const listedCategories = await fetch(categories, { headers });
    expect(listedCategories.status).toBe(200);
    expect(await listedCategories.json()).toMatchObject({
      entries: [
        {
          kind: "CATEGORY",
          name: "Categoría ficticia",
          color: "fixture-color",
        },
      ],
    });
    for (let index = 1; index < 10; index += 1) {
      const response = await fetch(categories, {
        method: "POST",
        headers: categoryHeaders,
        body: JSON.stringify({
          name: `Categoría ${index}`,
          color: "fixture-color",
        }),
      });
      expect(response.status).toBe(201);
      if (index === 9) {
        const category = (await response.json()).entry;
        const categoryUrl = categories + "/" + category.id;
        const renamedBody = JSON.stringify({ name: "Categoría actualizada" });
        expect(
          (
            await fetch(categoryUrl, {
              method: "PATCH",
              headers: {
                ...headers,
                "Content-Type": "application/json",
                "If-Match": '"1"',
              },
              body: renamedBody,
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await fetch(categoryUrl, {
              method: "PATCH",
              headers: categoryHeaders,
              body: renamedBody,
            })
          ).status,
        ).toBe(428);
        expect(
          (
            await fetch(categoryUrl, {
              method: "PATCH",
              headers: { ...categoryHeaders, "If-Match": '"1"' },
              body: renamedBody,
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await fetch(categoryUrl, {
              method: "PATCH",
              headers: { ...categoryHeaders, "If-Match": '"1"' },
              body: renamedBody,
            })
          ).status,
        ).toBe(412);
      }
    }
    const overLimit = await fetch(categories, {
      method: "POST",
      headers: categoryHeaders,
      body: JSON.stringify({
        name: "Categoría adicional",
        color: "fixture-color",
      }),
    });
    expect(overLimit.status).toBe(409);
    expect(await overLimit.json()).toEqual({ status: "limit-reached" });
    const modalities = base + "/calendars/" + calendarId + "/catalog/MODALITY";
    const modalityResponse = await fetch(modalities, {
      method: "POST",
      headers: categoryHeaders,
      body: JSON.stringify({ name: "Primera modalidad" }),
    });
    expect(modalityResponse.status).toBe(201);
    const modality = (await modalityResponse.json()).entry;
    const modalityUrl = modalities + "/" + modality.id;
    const renameBody = JSON.stringify({ name: "Segunda modalidad" });
    expect(
      (
        await fetch(modalityUrl, {
          method: "PATCH",
          headers: {
            ...headers,
            "Content-Type": "application/json",
            "If-Match": '"1"',
          },
          body: renameBody,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(modalityUrl, {
          method: "PATCH",
          headers: categoryHeaders,
          body: renameBody,
        })
      ).status,
    ).toBe(428);
    expect(
      (
        await fetch(modalityUrl, {
          method: "PATCH",
          headers: { ...categoryHeaders, "If-Match": '"1"' },
          body: renameBody,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(modalityUrl, {
          method: "PATCH",
          headers: { ...categoryHeaders, "If-Match": '"1"' },
          body: renameBody,
        })
      ).status,
    ).toBe(412);
    const retireUrl = modalityUrl + "/retire";
    const restoreUrl = modalityUrl + "/restore";
    expect(
      (
        await fetch(retireUrl, {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": "application/json",
            "If-Match": '"2"',
          },
          body: "{}",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(retireUrl, {
          method: "POST",
          headers: categoryHeaders,
          body: "{}",
        })
      ).status,
    ).toBe(428);
    expect(
      (
        await fetch(retireUrl, {
          method: "POST",
          headers: { ...categoryHeaders, "If-Match": '"2"' },
          body: "{}",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(retireUrl, {
          method: "POST",
          headers: { ...categoryHeaders, "If-Match": '"2"' },
          body: "{}",
        })
      ).status,
    ).toBe(412);
    expect(
      (
        await fetch(restoreUrl, {
          method: "POST",
          headers: { ...categoryHeaders, "If-Match": '"3"' },
          body: "{}",
        })
      ).status,
    ).toBe(200);
    expect(
      (await fetch(modalities + "?includeRetired=true", { headers })).status,
    ).toBe(200);
    expect(
      (await fetch(modalities + "?includeRetired=invalid", { headers })).status,
    ).toBe(400);
    expect(
      (await fetch(categories, { headers: { Origin: origin } })).status,
    ).toBe(401);
    const created = await fetch(events, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "X-Agenda-CSRF": proof,
      },
      body: JSON.stringify({
        title: "Cita ficticia",
        reason: "Seguimiento",
        location: "Sala de pruebas",
        personName: "Ána ficticia",
        caseReference: "EXP-42",
        modality: "CUSTOM",
        customModalityId: modality.id,
        civilDate: "2026-12-08",
        timeZone: "America/Mexico_City",
        timeKind: "DATE_ONLY",
        visibility: "PRIVATE",
      }),
    });
    expect(created.status).toBe(201);
    const { event } = await created.json();
    const category = await prisma.agendaCatalogEntry.findFirstOrThrow({
      where: { calendarId, kind: "CATEGORY", name: "Categoría ficticia" },
    });
    const eventCategories = events + "/" + event.id + "/categories";
    const categoryBody = JSON.stringify({ categoryIds: [category.id] });
    expect(
      (
        await fetch(eventCategories, {
          method: "PATCH",
          headers: {
            ...headers,
            "Content-Type": "application/json",
            "If-Match": '"1"',
          },
          body: categoryBody,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(eventCategories, {
          method: "PATCH",
          headers: categoryHeaders,
          body: categoryBody,
        })
      ).status,
    ).toBe(428);
    expect(
      (
        await fetch(eventCategories, {
          method: "PATCH",
          headers: { ...categoryHeaders, "If-Match": '"1"' },
          body: categoryBody,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(eventCategories, {
          method: "PATCH",
          headers: { ...categoryHeaders, "If-Match": '"1"' },
          body: categoryBody,
        })
      ).status,
    ).toBe(412);
    const detail = await fetch(events + "/" + event.id, { headers });
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({
      event: {
        id: event.id,
        title: "Cita ficticia",
        personName: "Ána ficticia",
        caseReference: "EXP-42",
        customModalityId: modality.id,
        customModalityName: "Segunda modalidad",
        categoryIds: [category.id],
      },
    });
    expect(detail.headers.get("X-Agenda-CSRF")).toBeTruthy();
    await prisma.event.create({
      data: {
        id: randomUUID(),
        calendarId,
        createdById: userId,
        title: "Privada",
        reason: "Dato reservado",
        location: "Lugar",
        modality: "VIRTUAL",
        visibility: "PRIVATE",
        timeKind: "TIMED",
        civilDate: new Date("2026-12-09"),
        timeZone: "America/Mexico_City",
        startsAt: new Date("2026-12-09T15:00:00Z"),
        endsAt: new Date("2026-12-09T16:00:00Z"),
      },
    });
    const availabilityQuery = new URLSearchParams({
      start: "2026-12-09T00:00:00Z",
      end: "2026-12-10T00:00:00Z",
    });
    const availability = await fetch(
      base + "/calendars/" + calendarId + "/availability?" + availabilityQuery,
      { headers },
    );
    expect(availability.status).toBe(200);
    expect(await availability.json()).toEqual({
      occupied: [
        { start: "2026-12-09T15:00:00.000Z", end: "2026-12-09T16:00:00.000Z" },
      ],
    });
    expect(availability.headers.get("X-Agenda-CSRF")).toBeTruthy();
    const availabilityUrl =
      base + "/calendars/" + calendarId + "/availability?";
    expect(
      (
        await fetch(availabilityUrl + availabilityQuery + "&extra=1", {
          headers,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await fetch(availabilityUrl + availabilityQuery + "&pageSize=101", {
          headers,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await fetch(availabilityUrl + availabilityQuery + "&page=1&page=2", {
          headers,
        })
      ).status,
    ).toBe(400);
    const search = new URLSearchParams({
      title: "CÍTA   FICTICIA",
      reason: "seguimiento",
      location: "SALA DE PRUEBAS",
      personName: "ana ficticia",
      caseReference: "exp-42",
      date: "2026-12-08",
      page: "1",
      pageSize: "1",
    });
    const found = await fetch(`${events}?${search}`, { headers });
    expect(found.status).toBe(200);
    expect(await found.json()).toMatchObject({ events: [{ id: event.id }] });
    search.set("page", "2");
    const nextPage = await fetch(`${events}?${search}`, { headers });
    expect(nextPage.status).toBe(200);
    expect(await nextPage.json()).toEqual({ events: [] });
    search.set("page", "0");
    expect((await fetch(`${events}?${search}`, { headers })).status).toBe(400);
    search.delete("page");
    search.set("person", "no disponible");
    expect((await fetch(`${events}?${search}`, { headers })).status).toBe(400);

    expect((await fetch(events + "/" + randomUUID(), { headers })).status).toBe(
      404,
    );
    expect(
      (await fetch(events + "/" + event.id, { headers: { Origin: origin } }))
        .status,
    ).toBe(401);
    expect(
      await prisma.event.findUnique({ where: { id: event.id } }),
    ).toMatchObject({ calendarId, title: "Cita ficticia" });
    const completeUrl = events + "/" + event.id + "/complete";
    expect(
      (
        await fetch(completeUrl, {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": "application/json",
            "If-Match": '"2"',
          },
          body: "{}",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(completeUrl, {
          method: "POST",
          headers: categoryHeaders,
          body: "{}",
        })
      ).status,
    ).toBe(428);
    const completed = await fetch(completeUrl, {
      method: "POST",
      headers: { ...categoryHeaders, "If-Match": '"2"' },
      body: "{}",
    });
    expect(completed.status).toBe(200);
    expect(await completed.json()).toMatchObject({
      event: { revision: 3, completedById: userId },
    });
    const corrected = await fetch(
      events + "/" + event.id + "/historical-correction",
      {
        method: "PATCH",
        headers: { ...categoryHeaders, "If-Match": '"3"' },
        body: JSON.stringify({
          title: "Título corregido",
          reason: "Seguimiento",
          location: "Sala de pruebas",
          modality: "CUSTOM",
          customModalityId: modality.id,
          civilDate: "2026-12-08",
          timeZone: "America/Mexico_City",
          timeKind: "DATE_ONLY",
          visibility: "PRIVATE",
        }),
      },
    );
    expect(corrected.status).toBe(200);
    expect(await corrected.json()).toMatchObject({
      event: { title: "Título corregido", revision: 4, completedById: userId },
    });
    const shared = await fetch(events, {
      method: "POST",
      headers: categoryHeaders,
      body: JSON.stringify({
        title: "Compartida",
        reason: "Prueba",
        location: "Lugar",
        modality: "VIRTUAL",
        civilDate: "2026-12-15",
        timeZone: "America/Mexico_City",
        timeKind: "DATE_ONLY",
        visibility: "SHARED",
      }),
    });
    expect(shared.status).toBe(201);
    const sharedEvent = (await shared.json()).event;
    const privateUrl = events + "/" + sharedEvent.id + "/privatize";
    expect(
      (
        await fetch(privateUrl + "/preview", {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": "application/json",
            "If-Match": '"1"',
          },
          body: "{}",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(privateUrl + "/preview", {
          method: "POST",
          headers: categoryHeaders,
          body: "{}",
        })
      ).status,
    ).toBe(428);
    const privacyPreview = await fetch(privateUrl + "/preview", {
      method: "POST",
      headers: { ...categoryHeaders, "If-Match": '"1"' },
      body: "{}",
    });
    expect(privacyPreview.status).toBe(200);
    const previewBody = await privacyPreview.json();
    expect(previewBody.effects).toEqual({
      assignments: 0,
      requests: 0,
      reminders: 0,
    });
    expect(previewBody.fingerprint).toBeUndefined();
    expect(
      (
        await fetch(privateUrl, {
          method: "POST",
          headers: { ...categoryHeaders, "If-Match": '"1"' },
          body: JSON.stringify({ confirmation: "a".repeat(43) }),
        })
      ).status,
    ).toBe(409);
    const privatized = await fetch(privateUrl, {
      method: "POST",
      headers: { ...categoryHeaders, "If-Match": '"1"' },
      body: JSON.stringify({ confirmation: previewBody.confirmation }),
    });
    expect(privatized.status).toBe(200);
    expect(await privatized.json()).toMatchObject({
      event: { visibility: "PRIVATE", revision: 2 },
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await prisma.$disconnect();
  }
});
