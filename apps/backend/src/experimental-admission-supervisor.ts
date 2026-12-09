import type { ExperimentalAdmissionInterlock } from "./experimental-admission-interlock.js";

type State = "COLD" | "ARMING" | "SERVING" | "DRAINING" | "POISONED" | "CLOSED";
type Outcome<T> = { status: "clear"; value: T } | { status: "uncertain" };
type Result<T> =
  | { status: "ok"; value: T }
  | { status: "busy" | "unavailable" | "indeterminate" };

/** Local experimental generation. Work must settle fully before it returns clear. */
export class ExperimentalAdmissionSupervisor {
  private state: State = "COLD";
  private busy = false;
  private finish?: () => void;
  private running?: Promise<void>;
  private active?: Promise<unknown>;

  constructor(private readonly interlock: ExperimentalAdmissionInterlock) {}

  getState(): State {
    return this.state;
  }

  async start(): Promise<{ status: "serving" | "unavailable" }> {
    if (this.state !== "COLD") return { status: "unavailable" };
    this.state = "ARMING";
    let ready!: (ok: boolean) => void;
    const started = new Promise<boolean>((resolve) => {
      ready = resolve;
    });
    this.running = this.interlock
      .run(async () => {
        if (this.state !== "ARMING") {
          ready(false);
          return { status: "uncertain" };
        }
        const finished = new Promise<void>((resolve) => {
          this.finish = resolve;
        });
        this.state = "SERVING";
        ready(true);
        await finished;
        if (this.active) await this.active;
        return { status: "uncertain" };
      })
      .then(
        () => {
          if (this.state === "ARMING") this.state = "POISONED";
          if (this.state === "DRAINING") this.state = "CLOSED";
        },
        () => {
          if (this.state !== "CLOSED") this.state = "POISONED";
        },
      )
      .finally(() => {
        // The interlock can finish without invoking the admission callback.
        ready(false);
      });
    return {
      status:
        (await started) && this.getState() === "SERVING"
          ? "serving"
          : "unavailable",
    };
  }

  run<T>(work: () => Promise<Outcome<T>>): Promise<Result<T>> {
    if (this.state !== "SERVING")
      return Promise.resolve({ status: "unavailable" });
    if (this.busy) return Promise.resolve({ status: "busy" });
    this.busy = true;
    const operation = this.execute(work);
    this.active = operation;
    return operation;
  }

  private async execute<T>(
    work: () => Promise<Outcome<T>>,
  ): Promise<Result<T>> {
    try {
      if (!(await this.interlock.verifyArmed())) {
        this.poison();
        return { status: "indeterminate" };
      }
      if (this.state !== "SERVING") return { status: "unavailable" };
      const result = await work();
      if (result?.status !== "clear" || !(await this.interlock.verifyArmed())) {
        this.poison();
        return { status: "indeterminate" };
      }
      if (this.state !== "SERVING") return { status: "indeterminate" };
      return { status: "ok", value: result.value };
    } catch {
      this.poison();
      return { status: "indeterminate" };
    } finally {
      this.busy = false;
    }
  }

  private poison(): void {
    if (this.state !== "CLOSED") this.state = "POISONED";
    this.finish?.();
  }

  stop(): Promise<void> {
    if (this.state === "COLD") {
      this.state = "CLOSED";
      return Promise.resolve();
    }
    if (this.state === "CLOSED") return this.running ?? Promise.resolve();
    if (this.state !== "POISONED") this.state = "DRAINING";
    this.finish?.();
    return (this.running ?? Promise.resolve()).then(() => {
      if (this.state === "DRAINING") this.state = "CLOSED";
    });
  }
}
