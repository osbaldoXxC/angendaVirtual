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
