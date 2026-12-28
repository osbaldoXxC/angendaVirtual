import { images } from "./brand-assets";

// Only versioned public assets belong here. No user input, cookies or API routes.
self.onmessage = ({ data }) => {
  const assets = Object.values(images).filter(
    (url) => url !== images.ari && url !== images.mark && url !== data,
  );
  async function warm() {
    let done = 0;
    await Promise.all(
      assets.map(async (url) => {
        try {
          const response = await fetch(url, {
            cache: "force-cache",
            credentials: "omit",
            mode: "same-origin",
            redirect: "error",
          });
          if (
            !response.ok ||
            !response.headers.get("content-type")?.startsWith("image/")
          )
            throw Error();
          await response.blob();
        } catch {
          // A failed illustration must not prevent access to the agenda.
        } finally {
          self.postMessage({ done: ++done, total: assets.length });
        }
      }),
    );
  }
  void warm();
};
