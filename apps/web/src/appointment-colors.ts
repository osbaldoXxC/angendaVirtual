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

async function read(sessionId: string) {
  const response = await getWithSession(endpoint);
  if (!response.ok) throw new Error();
  const data = await response.json();
  if (data?.sessionId !== sessionId || !Array.isArray(data.colors))
    throw new Error();
  const values = new Map<string, string>();
  for (const item of data.colors) {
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
  const active = useRef<{
    confirmed: Map<string, string>;
    pending: Change[];
    saving: boolean;
  } | null>(null);

  const clearOverrides = useCallback(() => {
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
    return () => {
      current = false;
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
      const response = await postColorChange({ sessionId, ...next }).catch(
        () => null,
      );
      if (active.current !== owner) return;
      if (response?.status === 204)
        owner.confirmed = apply(owner.confirmed, next);
      else failed = true;
    }
    owner.saving = false;
    setValues(owner.confirmed);
    setStatus(failed ? "failed" : "ready");
  }

  return {
    values,
    status,
    save,
    clearOverrides,
    disabled: status === "loading" || status === "unavailable",
  };
}
