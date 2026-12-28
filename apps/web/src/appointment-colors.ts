import { useCallback, useEffect, useRef, useState } from "react";
import { getWithSession, postColorChange } from "./http";

type Change = { target: string; color: string | null } | { reset: true };
type Status = "loading" | "ready" | "saving" | "unavailable" | "failed";
const endpoint = "/api/v1/appointment-colors/";

function apply(previous: Map<string, string>, change: Change) {
  if ("reset" in change) return new Map<string, string>();
  const next = new Map(previous);
  if (change.color === null) next.delete(change.target);
  else next.set(change.target, change.color);
  return next;
}

function payload(sessionId: string, change: Change) {
  return "target" in change &&
    change.target === "visual-wash" &&
    change.color !== null
    ? {
        sessionId,
        target: change.target,
        wash: parseInt(change.color.slice(-2), 16),
      }
    : { sessionId, ...change };
}

async function read(sessionId: string) {
  const response = await getWithSession(endpoint);
  if (!response.ok) throw new Error();
  const data = await response.json();
  if (data?.sessionId !== sessionId || !Array.isArray(data.colors))
    throw new Error();
  const values = new Map<string, string>();
  for (const item of data.colors) {
    if (
      item?.target === "visual-wash" &&
      Number.isInteger(item.wash) &&
      item.wash >= 0 &&
      item.wash <= 12
    ) {
      values.set(
        item.target,
        "#0000" + item.wash.toString(16).padStart(2, "0"),
      );
      continue;
    }
    if (item?.target === "visual-wash") throw new Error();
    if (
      typeof item?.target !== "string" ||
      typeof item.color !== "string" ||
      !/^#[0-9a-f]{6}$/i.test(item.color)
    )
      throw new Error();
    values.set(item.target, item.color);
  }
  return values;
}

export function useAppointmentColors(sessionId: string) {
  const [values, setValues] = useState(new Map<string, string>());
  const [status, setStatus] = useState<Status>("loading");
  const timers = useRef(
    new Map<string, { timer: ReturnType<typeof setTimeout>; color: string }>(),
  );
  const active = useRef<{
    confirmed: Map<string, string>;
    pending: Change[];
    saving: boolean;
  } | null>(null);

  const clearOverrides = useCallback(() => {
    for (const timer of timers.current.values()) clearTimeout(timer.timer);
    timers.current.clear();
    active.current = null;
    setValues(new Map());
    setStatus("loading");
  }, []);

  useEffect(() => {
    if (!sessionId) return;
    let current = true;
    void read(sessionId).then(
      (confirmed) => {
        if (!current) return;
        active.current = { confirmed, pending: [], saving: false };
        setValues(confirmed);
        setStatus("ready");
      },
      () => {
        if (current) setStatus("unavailable");
      },
    );
    const flush = () => {
      const owner = active.current;
      if (!owner) return;
      const pending = owner.pending.splice(0);
      for (const [target, item] of timers.current) {
        clearTimeout(item.timer);
        const index = pending.findIndex(
          (change) => "target" in change && change.target === target,
        );
        if (index !== -1) pending.splice(index, 1);
        pending.push({ target, color: item.color });
      }
      timers.current.clear();
      if (!pending.length) return;
      void Promise.all(
        pending.map(async (change) => ({
          change,
          response: await postColorChange(payload(sessionId, change)).catch(
            () => null,
          ),
        })),
      ).then((results) => {
        if (active.current !== owner) return;
        let failed = false;
        for (const { change, response } of results) {
          if (response?.status === 204)
            owner.confirmed = apply(owner.confirmed, change);
          else failed = true;
        }
        if (!owner.saving && !timers.current.size) {
          setValues(owner.confirmed);
          setStatus(failed ? "failed" : "ready");
        }
      });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      current = false;
      for (const timer of timers.current.values()) clearTimeout(timer.timer);
      timers.current.clear();
      active.current = null;
    };
  }, [sessionId]);

  // Keep the preview responsive and serialize writes. A picker may emit many
  // intermediate shades while the preceding request is still in flight.
  async function save(change: Change) {
    const owner = active.current;
    if (!owner) return;
    setValues((previous) => apply(previous, change));
    setStatus("saving");
    if ("reset" in change) owner.pending = [];
    else
      owner.pending = owner.pending.filter(
        (item) => !("target" in item) || item.target !== change.target,
      );
    owner.pending.push(change);
    if (owner.saving) return;
    owner.saving = true;
    let failed = false;
    while (owner.pending.length) {
      const next = owner.pending.shift()!;
      const response = await postColorChange(payload(sessionId, next)).catch(
        () => null,
      );
      if (active.current !== owner) return;
      if (response?.status === 204)
        owner.confirmed = apply(owner.confirmed, next);
      else failed = true;
    }
    owner.saving = false;
    let preview = owner.confirmed;
    for (const [target, item] of timers.current)
      preview = apply(preview, { target, color: item.color });
    setValues(preview);
    setStatus(failed ? "failed" : timers.current.size ? "saving" : "ready");
  }

  function saveVisual(target: string, color: string) {
    if (!active.current) return;
    setValues((previous) => apply(previous, { target, color }));
    setStatus("saving");
    const previous = timers.current.get(target);
    if (previous) clearTimeout(previous.timer);
    const timer = setTimeout(() => {
      timers.current.delete(target);
      void save({ target, color });
    }, 350);
    timers.current.set(target, { timer, color });
  }

  function reset() {
    for (const timer of timers.current.values()) clearTimeout(timer.timer);
    timers.current.clear();
    void save({ reset: true });
  }

  return {
    values,
    status,
    save,
    saveVisual,
    reset,
    clearOverrides,
    disabled: status === "loading" || status === "unavailable",
  };
}
