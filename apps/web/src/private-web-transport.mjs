/** Transport for private web representations. The server must authorize each
 * request, including conditional requests, before returning any response. */
export function createPrivateWebTransport({
  baseUrl,
  fetchImpl = globalThis.fetch,
}) {
  const base = new URL(baseUrl);
  if (base.protocol !== "https:" || typeof fetchImpl !== "function") {
    throw new TypeError(
      "An HTTPS origin and fetch implementation are required",
    );
  }
  return async ({ scope, etag, signal }) => {
    const url = new URL(scope.representation, base);
    if (
      url.origin !== base.origin ||
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      typeof scope.parameters !== "string"
    ) {
      throw new TypeError(
        "Private requests must stay within the configured origin",
      );
    }
    url.search = scope.parameters;
    const headers = new Headers({ Accept: "application/json" });
    if (etag !== undefined) headers.set("If-None-Match", etag);
    const response = await fetchImpl(url, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      redirect: "error",
      headers,
      signal,
    });
    if (response.status === 304) {
      return { status: 304, etag: response.headers.get("etag") ?? etag };
    }
    if (response.status !== 200) return { status: response.status };
    const responseTag = response.headers.get("etag");
    if (
      !responseTag ||
      !/^application\/json(?:\s*;|\s*$)/i.test(
        response.headers.get("content-type") ?? "",
      )
    ) {
      throw new Error(
        "Private representation is missing its validator or JSON content type",
      );
    }
    return { status: 200, etag: responseTag, body: await response.json() };
  };
}
