// Only owned calendar pages. No keys, dates, titles or cursors in storage keys.
type Context = { session: string; key: CryptoKey };
type Entry = {
  id: string;
  iv: Uint8Array<ArrayBuffer>;
  payload: ArrayBuffer;
  time: number;
};
let active: Context | undefined;
let epoch = 0;
let database: Promise<IDBDatabase> | undefined;
const encoder = new TextEncoder();
const lifetime = 24 * 60 * 60 * 1000;
function open() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("agenda-private-pages", 1);
    request.onupgradeneeded = () =>
      request.result
        .createObjectStore("pages", { keyPath: "id" })
        .createIndex("time", "time");
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        database = undefined;
      };
      resolve(db);
    };
    request.onerror = request.onblocked = () =>
      reject(Error("Cache unavailable"));
  }));
}
function store(db: IDBDatabase, mode: IDBTransactionMode = "readonly") {
  return db.transaction("pages", mode).objectStore("pages");
}
function read(db: IDBDatabase, id: string) {
  return new Promise<Entry | undefined>((resolve, reject) => {
    const q = store(db).get(id);
    q.onsuccess = () => resolve(q.result);
    q.onerror = () => reject(Error("Cache read failed"));
  });
}
export function forgetCalendar(purge = false) {
  active = undefined;
  ++epoch;
  if (purge && typeof indexedDB !== "undefined")
    void open()
      .then((db) => store(db, "readwrite").clear())
      .catch(() => undefined);
}
export async function unlockCalendar(session: string, encoded: unknown) {
  forgetCalendar();
  const turn = epoch;
  if (typeof encoded !== "string" || typeof indexedDB === "undefined") return;
  try {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    if (bytes.length !== 32) return;
    const key = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
    bytes.fill(0);
    if (turn === epoch) active = { session, key };
  } catch {
    /* Private browsing or unavailable WebCrypto: use network only. */
  }
}
async function save(
  ctx: Context,
  db: IDBDatabase,
  id: string,
  revision: string,
  response: Response,
) {
  const text = await response.text();
  if (text.length > 2_000_000 || !Array.isArray(JSON.parse(text)?.items))
    return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(id) },
    ctx.key,
    encoder.encode(JSON.stringify({ revision, text })),
  );
  if (active !== ctx) return;
  const pages = store(db, "readwrite");
  pages.put({ id, iv, payload, time: Date.now() });
  let count = 0;
  const cursor = pages.index("time").openCursor(null, "prev");
  cursor.onsuccess = () => {
    const row = cursor.result;
    if (!row) return;
    if (++count > 32 || Number(row.key) < Date.now() - lifetime) row.delete();
    row.continue();
  };
}

export async function calendarRead(
  path: string,
  body: object | undefined,
  request: (headers: Record<string, string>) => Promise<Response>,
) {
  const ctx = active;
  if (!ctx) return request({});
  const headers: Record<string, string> = { "X-Agenda-Session": ctx.session };
  let cached: { revision: string; text: string } | undefined;
  let db: IDBDatabase | undefined;
  let id = "";
  try {
    const hash = await crypto.subtle.digest(
      "SHA-256",
      encoder.encode(JSON.stringify([ctx.session, path, body])),
    );
    id = Array.from(new Uint8Array(hash), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    db = await open();
    const row = await read(db, id);
    if (row && row.time > Date.now() - lifetime) {
      const bytes = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: row.iv, additionalData: encoder.encode(id) },
        ctx.key,
        row.payload,
      );
      const data = JSON.parse(new TextDecoder().decode(bytes));
      if (
        /^[a-f0-9]{64}$/.test(data.revision) &&
        typeof data.text === "string"
      ) {
        cached = data;
        headers["X-Agenda-Revision"] = data.revision;
      }
    }
  } catch {
    /* Corruption, key rotation and storage denial are ordinary misses. */
  }
  if (active !== ctx) throw Error("Session changed");
  const response = await request(headers);
  if (active !== ctx) throw Error("Session changed");
  if (response.status === 403) {
    forgetCalendar(true);
    return response;
  }
  const revision = response.headers.get("X-Agenda-Revision");
  if (
    (response.status === 304 || response.status === 204) &&
    cached &&
    revision === cached.revision
  )
    return new Response(cached.text, {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  if (
    response.status === 200 &&
    db &&
    revision &&
    /^[a-f0-9]{64}$/.test(revision)
  )
    void save(ctx, db, id, revision, response.clone()).catch(() => undefined);
  return response;
}
