import { afterEach, describe, expect, it, vi } from "vitest";
import { createMobileSession } from "./mobile-session.js";

const origin = "https://agenda.example.invalid";
const privatePath = "/api/v1/appointments/mine";
const accessToken = "A".repeat(43);
const refreshToken = "B".repeat(42) + "E";
const nextRefreshToken = "C".repeat(42) + "I";
const loginProof = {
  challengeId: "synthetic-challenge",
  attemptToken: "synthetic-attempt",
  code: "ABCDEFGH",
};

function fixture() {
  const store = {
    read: vi.fn(async () => refreshToken),
    write: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
  };
  const request = vi.fn(async (input: string, _options?: RequestInit) => {
    if (input.endsWith("/auth/refresh") || input.endsWith("/login/verify")) {
      return Response.json({ accessToken, refreshToken: nextRefreshToken });
    }
    return Response.json({ calendarId: "synthetic-calendar" });
  });
  vi.stubGlobal("fetch", request);
  return { store, request, session: createMobileSession(origin, store) };
}

afterEach(() => vi.unstubAllGlobals());

describe("mobile private transport lock", () => {
  it("does not read the stored credential or request data while initially locked", async () => {
    const { session, request, store } = fixture();

    await expect(session.read(privatePath)).resolves.toBeNull();
    await expect(session.write(privatePath, {})).resolves.toBeNull();
    expect(store.read).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("does not refresh or read after a completed LOGIN is locked", async () => {
    const { session, request, store } = fixture();
    await session.verify(loginProof);
    await expect(session.read(privatePath)).resolves.toBeInstanceOf(Response);
    expect(store.write).toHaveBeenCalledWith(nextRefreshToken);

    session.lock();
    request.mockClear();
    await expect(session.read(privatePath)).resolves.toBeNull();
    await expect(session.write(privatePath, {})).resolves.toBeNull();
    expect(store.read).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("resumes reads only after an explicit device authentication and refresh", async () => {
    const { session, request, store } = fixture();

    await expect(session.resumeAfterDeviceAuthentication()).resolves.toBe(true);
    await expect(session.read(privatePath)).resolves.toBeInstanceOf(Response);
    expect(store.read).toHaveBeenCalledTimes(1);
    expect(store.write).toHaveBeenCalledWith(nextRefreshToken);
    expect(request).toHaveBeenLastCalledWith(
      origin + privatePath,
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer " + accessToken,
        }),
      }),
    );
  });

  it("does not resume after a new lock interrupts the refresh", async () => {
    const { session, request, store } = fixture();
    let respond!: (value: Response) => void;
    request.mockReturnValueOnce(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );
    const pending = session.resumeAfterDeviceAuthentication();

    // Let the asynchronous SecureStore read finish and the refresh reach fetch.
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(1);
    session.lock();
    respond(Response.json({ accessToken, refreshToken: nextRefreshToken }));

    await expect(pending).resolves.toBe(false);
    await expect(session.read(privatePath)).resolves.toBeNull();
    expect(store.write).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("rejects a LOGIN response that arrives after the app locks", async () => {
    const { session, request, store } = fixture();
    let respond!: (value: Response) => void;
    request.mockReturnValueOnce(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );
    const pendingLogin = session.verify(loginProof);
    session.lock();
    respond(Response.json({ accessToken, refreshToken: nextRefreshToken }));

    await expect(pendingLogin).rejects.toThrow("Session unavailable");
    await expect(session.read(privatePath)).resolves.toBeNull();
    expect(store.write).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("discards an in-flight private response after locking", async () => {
    const { session, request } = fixture();
    await session.verify(loginProof);
    let respond!: (value: Response) => void;
    request.mockReturnValueOnce(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );

    const pending = session.read(privatePath);
    session.lock();
    respond(Response.json({ calendarId: "synthetic-calendar" }));
    await expect(pending).resolves.toBeNull();
  });
});

describe("T-015: return to foreground and credential errors", () => {
  it("rejects origins with credentials, subpaths or plaintext transport", () => {
    const { store } = fixture();
    for (const url of [
      "http://agenda.example.invalid",
      origin + "/api",
      "https://user@agenda.example.invalid",
    ])
      expect(() => createMobileSession(url, store)).toThrow(
        "HTTPS API origin required",
      );
  });
  it("keeps private data locked when device authentication was cancelled in SecureStore", async () => {
    const { store, session, request } = fixture();
    store.read.mockRejectedValueOnce(new Error("cancelled"));
    await expect(session.resumeAfterDeviceAuthentication()).rejects.toThrow(
      "cancelled",
    );
    await expect(session.read(privatePath)).resolves.toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
  it("requires a new login after the server revokes the stored refresh", async () => {
    const { store, session, request } = fixture();
    request.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(session.resumeAfterDeviceAuthentication()).resolves.toBe(
      false,
    );
    expect(store.remove).toHaveBeenCalledOnce();
    expect(store.write).not.toHaveBeenCalled();
    await expect(session.read(privatePath)).resolves.toBeNull();
  });
  it("does not install access if a rotated refresh could not be saved", async () => {
    const { store, session } = fixture();
    store.write.mockRejectedValueOnce(new Error("locked"));
    await expect(session.resumeAfterDeviceAuthentication()).rejects.toThrow(
      "locked",
    );
    await expect(session.write(privatePath, {})).resolves.toBeNull();
  });
  it("retries an authorized read once after rotation and never retries a write", async () => {
    const { session, request, store } = fixture();
    await session.verify(loginProof);
    request.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await session.read(privatePath))?.ok).toBe(true);
    expect(store.read).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledTimes(4);
    request.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await session.write(privatePath, {}))?.status).toBe(401);
    expect(request).toHaveBeenCalledTimes(5);
    await expect(session.read(privatePath, {})).rejects.toThrow("Invalid read");
    await expect(session.read(privatePath + "?private")).rejects.toThrow(
      "Invalid API path",
    );
  });
  it("discards a private write response arriving in the background", async () => {
    const { session, request } = fixture();
    await session.verify(loginProof);
    let reply!: (value: Response) => void;
    request.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        reply = resolve;
      }),
    );
    const pending = session.write(privatePath, {});
    session.lock();
    reply(Response.json({ version: 2 }));
    await expect(pending).resolves.toBeNull();
    await expect(session.read(privatePath)).resolves.toBeNull();
  });
  it("locks before removing a credential even when local cleanup fails", async () => {
    const { session, store } = fixture();
    await session.verify(loginProof);
    store.remove.mockRejectedValueOnce(new Error("remove failed"));
    await expect(session.purge()).rejects.toThrow("remove failed");
    await expect(session.read(privatePath)).resolves.toBeNull();
    await session.purge();
    expect(store.remove).toHaveBeenCalledTimes(2);
  });
  it("removes local credentials without claiming remote logout if reading fails", async () => {
    const { session, store, request } = fixture();
    store.read.mockRejectedValueOnce(new Error("invalidated"));
    await expect(session.signOut()).resolves.toBe(false);
    expect(store.remove).toHaveBeenCalledOnce();
    expect(request).not.toHaveBeenCalled();
  });
  it.each([true, false])(
    "only reports server-confirmed revocation after local removal (%s)",
    async (online) => {
      const { session, store, request } = fixture();
      request.mockImplementationOnce(async () => {
        expect(store.remove).toHaveBeenCalledOnce();
        if (!online) throw new Error("offline");
        return new Response(null, { status: 204 });
      });
      await expect(session.signOut()).resolves.toBe(online);
      expect(request).toHaveBeenCalledTimes(1);
      expect(store.remove.mock.invocationCallOrder[0]).toBeLessThan(
        request.mock.invocationCallOrder[0],
      );
      await expect(session.read(privatePath)).resolves.toBeNull();
    },
  );
});

describe("T-015: current session validation after LOGIN", () => {
  it.each([
    ["network", "offline"],
    ["json", "error"],
    ["empty", "error"],
    ["unavailable", "offline"],
    ["unauthorized", "login"],
  ])(
    "locks reads and writes when validation fails (%s)",
    async (failure, status) => {
      const { session, request } = fixture();
      await session.verify(loginProof);
      if (failure === "network")
        request.mockRejectedValueOnce(new Error("offline"));
      if (failure === "json") request.mockResolvedValueOnce(new Response("{"));
      if (failure === "empty")
        request.mockResolvedValueOnce(Response.json({ currentSessionId: "" }));
      if (failure === "unavailable")
        request.mockResolvedValueOnce(new Response(null, { status: 503 }));
      if (failure === "unauthorized") {
        request
          .mockResolvedValueOnce(new Response(null, { status: 401 }))
          .mockResolvedValueOnce(new Response(null, { status: 401 }));
      }
      await expect(session.loadCurrentSession()).resolves.toEqual({ status });
      request.mockClear();
      await expect(session.read(privatePath)).resolves.toBeNull();
      await expect(session.write(privatePath, {})).resolves.toBeNull();
      expect(request).not.toHaveBeenCalled();
    },
  );

  it("accepts the current session after device authentication", async () => {
    const { session, request } = fixture();
    await session.resumeAfterDeviceAuthentication();
    request.mockResolvedValueOnce(
      Response.json({ currentSessionId: "synthetic" }),
    );
    await expect(session.loadCurrentSession()).resolves.toEqual({
      status: "active",
      id: "synthetic",
    });
    await expect(session.read(privatePath)).resolves.toBeInstanceOf(Response);
  });

  it("does not lock a newer LOGIN on a late validation error", async () => {
    const { session, request } = fixture();
    await session.verify(loginProof);
    let fail!: (error: Error) => void;
    request.mockReturnValueOnce(
      new Promise<Response>((_, reject) => {
        fail = reject;
      }),
    );
    const pending = session.loadCurrentSession();
    session.lock();
    await session.verify(loginProof);
    fail(new Error("stale"));
    await expect(pending).resolves.toEqual({ status: "stale" });
    await expect(session.read(privatePath)).resolves.toBeInstanceOf(Response);
  });
});

it("remembers registration separately and rotates the secure device proof on password login", async () => {
  const { store, request } = fixture();
  const proof = "D".repeat(42) + "A";
  const replacement = "E".repeat(42) + "A";
  const writeDevice = vi.fn(async (_value: string) => {});
  const session = createMobileSession(origin, {
    ...store,
    readDevice: async () => proof,
    writeDevice,
  });
  request
    .mockResolvedValueOnce(
      new Response(null, {
        status: 204,
        headers: { "X-Agenda-Device": proof },
      }),
    )
    .mockResolvedValueOnce(
      Response.json(
        { accessToken, refreshToken },
        { headers: { "X-Agenda-Device": replacement } },
      ),
    );
  await session.verifyRegistration(
    "synthetic@example.invalid",
    loginProof.code,
    "synthetic",
  );
  expect(writeDevice).toHaveBeenCalledWith(proof);
  expect(store.write).not.toHaveBeenCalled();
  await session.start("synthetic@example.invalid", "synthetic");
  const options = request.mock.calls[1]?.[1];
  expect(options?.headers).toMatchObject({
    "X-Agenda-Device": proof,
    "X-Agenda-Remember": "1",
  });
  expect(options?.body).not.toContain(proof);
  expect(writeDevice).toHaveBeenLastCalledWith(replacement);
  expect(store.write).toHaveBeenCalledWith(refreshToken);
});
