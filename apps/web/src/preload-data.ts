// Only the first authenticated entry. Reloads and tab restores stay demand-driven.
let first = false;
let pending: Set<Promise<unknown>> | undefined;
export function enableInitialData() {
  first = true;
}
export function beginInitialData() {
  if (!first) return false;
  first = false;
  pending = new Set();
  return true;
}
export function trackRead<T>(operation: Promise<T>) {
  const group = pending;
  if (group) {
    group.add(operation);
    const done = () => group.delete(operation);
    void operation.then(done, done);
  }
  return operation;
}
export async function initialDataReady() {
  const group = pending;
  if (!group) return;
  // Effects can launch a dependent read (for example the selected chat).
  // Allow React to commit the lazy views, and never hang on a stalled transport.
  let timer: number | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = window.setTimeout(resolve, 15000);
  });
  const settle = async () => {
    await import("./sections").then((m) => m.preloadSections());
    while (group === pending) {
      await new Promise((resolve) => window.setTimeout(resolve, 50));
      if (!group.size) return;
      await Promise.allSettled([...group]);
    }
  };
  try {
    await Promise.race([settle(), limit]);
  } finally {
    window.clearTimeout(timer);
    if (pending === group) pending = undefined;
  }
}
export function cancelInitialData() {
  pending = undefined;
}
