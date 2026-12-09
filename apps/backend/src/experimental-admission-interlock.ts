import { constants } from "node:fs";
import { mkdir, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const identitySchema = z.strictObject({
  version: z.literal(1),
  storeId: z.string().uuid(),
  dbEpoch: z.string().uuid(),
});
const unavailable = { status: "unavailable" } as const;

/** Experimental local primitive. All participants must use this exact store.
 * The callback must settle all work and report clear only after authoritative
 * reconciliation and durable completion, including the database commit. */
export class ExperimentalAdmissionInterlock {
  private markerIdentity: { dev: number; ino: number } | undefined;
  private constructor(
    private readonly directory: string,
    private readonly storeId: string,
    private readonly dbEpoch: string,
  ) {}

  static async openExisting(options: {
    directory: string;
    expectedStoreId: string;
    expectedDbEpoch: string;
  }): Promise<
    { status: "ok"; value: ExperimentalAdmissionInterlock } | typeof unavailable
  > {
    try {
      if (process.platform !== "linux" || !constants.O_NOFOLLOW)
        return unavailable;
      const interlock = new ExperimentalAdmissionInterlock(
        options.directory,
        z.string().uuid().parse(options.expectedStoreId),
        z.string().uuid().parse(options.expectedDbEpoch),
      );
      await interlock.validate();
      return { status: "ok", value: interlock };
    } catch {
      return unavailable;
    }
  }

  private async directoryHandle() {
    const dir = await open(
      this.directory,
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
    );
    try {
      const stat = await dir.stat();
      if (
        !stat.isDirectory() ||
        (stat.mode & 0o7777) !== 0o700 ||
        stat.uid !== process.getuid?.()
      )
        throw new Error("Unsafe interlock directory");
      return dir;
    } catch (error) {
      await dir.close();
      throw error;
    }
  }

  private async validate() {
    const dir = await this.directoryHandle();
    try {
      const file = await open(
        join(this.directory, "identity.json"),
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      try {
        const stat = await file.stat();
        if (
          !stat.isFile() ||
          (stat.mode & 0o7777) !== 0o600 ||
          stat.uid !== process.getuid?.() ||
          stat.nlink !== 1 ||
          stat.size > 4096
        )
          throw new Error("Unsafe interlock identity");
        const identity = identitySchema.parse(
          JSON.parse(await file.readFile("utf8")),
        );
        if (
          identity.storeId !== this.storeId ||
          identity.dbEpoch !== this.dbEpoch
        )
          throw new Error("Interlock identity mismatch");
      } finally {
        await file.close();
      }
      const names = await readdir(this.directory);
      if (names.some((name) => name !== "identity.json" && name !== "armed"))
        throw new Error("Unexpected interlock entry");
    } finally {
      await dir.close();
    }
  }

  /** Detect loss of the local marker; this is not a distributed fence. */
  async verifyArmed(): Promise<boolean> {
    try {
      await this.validate();
      const marker = await open(
        join(this.directory, "armed"),
        constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
      );
      try {
        const info = await marker.stat();
        return (
          this.markerIdentity !== undefined &&
          info.isDirectory() &&
          (info.mode & 0o7777) === 0o700 &&
          info.uid === process.getuid?.() &&
          info.nlink >= 2 &&
          info.dev === this.markerIdentity.dev &&
          info.ino === this.markerIdentity.ino
        );
      } finally {
        await marker.close();
      }
    } catch {
      return false;
    }
  }

  async run<T>(
    work: () => Promise<
      { status: "clear"; value: T } | { status: "uncertain" }
    >,
  ): Promise<
    | { status: "ok"; value: T }
    | { status: "blocked" | "unavailable" | "indeterminate" }
  > {
    let acquired = false;
    let admitted = false;
    try {
      await this.validate();
      const dir = await this.directoryHandle();
      try {
        try {
          await mkdir(join(this.directory, "armed"), { mode: 0o700 });
          acquired = true;
        } catch (error) {
          if (
            error instanceof Error &&
            "code" in error &&
            error.code === "EEXIST"
          )
            return { status: "blocked" };
          throw error;
        }
        // The directory entry is the dirty marker and the cross-process exclusion.
        // Never invoke work before its existence is durably synchronized.
        const marker = await open(
          join(this.directory, "armed"),
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
        );
        try {
          const info = await marker.stat();
          if (
            !info.isDirectory() ||
            (info.mode & 0o7777) !== 0o700 ||
            info.uid !== process.getuid?.()
          )
            throw new Error("Unsafe marker");
          await marker.sync();
          this.markerIdentity = { dev: info.dev, ino: info.ino };
        } finally {
          await marker.close();
        }
        await dir.sync();
        await this.validate();
        if (!(await this.verifyArmed())) throw new Error("Lost marker");
        admitted = true;
        const outcome = await work();
        if (outcome.status !== "clear") return { status: "indeterminate" };
        // Deliberately retain the marker even on success. Removing it here
        // could expose admission before a failed directory sync is resolved.
        // Only an independent offline recovery procedure may clear it.
        if (!(await this.verifyArmed())) throw new Error("Lost marker");
        return { status: "ok", value: outcome.value };
      } finally {
        await dir.close();
      }
    } catch {
      return { status: admitted || acquired ? "indeterminate" : "unavailable" };
    }
  }
}
