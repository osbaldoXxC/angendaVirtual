/** Candidate TanStack Query options; the host supplies an authorized read-only transport.
 * Status mapping, cadence and expiry come from the host's approved contract.
 * Never persist this query or reuse its client across authenticated sessions.
 */
export type JobScope = {
  actor: string;
  owner: string;
  session: string;
  job: string;
};
export type JobPollingOptions<T> = {
  scope: JobScope;
  expiresAt: number;
  intervalMs: number;
  enabled: boolean;
  sessionSignal: AbortSignal;
  isCurrent: () => boolean;
  read: (signal: AbortSignal) => Promise<T>;
  isTerminal: (value: T) => boolean;
  now?: () => number;
};

export function jobPollingQuery<T>(options: JobPollingOptions<T>) {
  const {
    scope,
    expiresAt,
    intervalMs,
    sessionSignal,
    isCurrent,
    read,
    isTerminal,
  } = options;
  const now = options.now ?? Date.now;
  if (
    ![scope.actor, scope.owner, scope.session, scope.job].every(
      (x) => typeof x === "string" && x.length > 0,
    ) ||
    !Number.isFinite(expiresAt) ||
    !Number.isFinite(intervalMs) ||
    intervalMs < 1000 ||
    intervalMs > 5000
  ) {
    throw new Error("Invalid job polling configuration");
  }
  const active = () =>
    options.enabled &&
    !sessionSignal.aborted &&
    isCurrent() &&
    now() < expiresAt;
  return {
    queryKey: [
      "nlu-job",
      scope.actor,
      scope.owner,
      scope.session,
      scope.job,
    ] as const,
    enabled: active(),
    retry: false,
    gcTime: 0,
    refetchIntervalInBackground: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    refetchInterval: (query: { state: { data?: T; error?: unknown } }) =>
      active() &&
      !query.state.error &&
      (query.state.data === undefined || !isTerminal(query.state.data))
        ? intervalMs
        : false,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<T> => {
      if (!active() || signal.aborted)
        throw new Error("Job observation unavailable");
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal.addEventListener("abort", abort, { once: true });
      sessionSignal.addEventListener("abort", abort, { once: true });
      const timer = setTimeout(
        abort,
        Math.max(0, Math.min(expiresAt - now(), 2147483647)),
      );
      try {
        const value = await read(controller.signal);
        if (controller.signal.aborted || signal.aborted || !active())
          throw new Error("Job observation unavailable");
        return value;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        sessionSignal.removeEventListener("abort", abort);
      }
    },
  };
}
