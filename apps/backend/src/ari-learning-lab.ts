import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { parseArgs, promisify } from "node:util";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { createAriLabSnapshots } from "./ari-learning-snapshot.js";

const execute = promisify(execFile);
const pythonSource = resolve(__dirname, "../../../packages/agenda_nlu/src");

async function run() {
  const { values: options } = parseArgs({
    options: {
      checkpoint: { type: "string" },
      threshold: { type: "string", default: "3" },
      "interval-seconds": { type: "string", default: "60" },
      watch: { type: "boolean" },
      force: { type: "boolean" },
    },
  });
  const checkpoint = options.checkpoint;
  const python = process.env.AGENDA_NLU_PYTHON_PATH;
  const approvedSite = process.env.AGENDA_ARI_LAB_PYTHON_SITE;
  const connection = process.env.DATABASE_URL;
  const keyHex = process.env.AGENDA_ARI_LAB_SNAPSHOT_KEY ?? "";
  const threshold = Number(options.threshold);
  const interval = Number(options["interval-seconds"]);
  if (
    !checkpoint ||
    !isAbsolute(checkpoint) ||
    !python ||
    !isAbsolute(python) ||
    (approvedSite !== undefined && !isAbsolute(approvedSite)) ||
    !connection ||
    !/^[0-9a-f]{64}$/iu.test(keyHex) ||
    !Number.isInteger(threshold) ||
    threshold < 1 ||
    threshold > 700 ||
    !Number.isInteger(interval) ||
    interval < 10 ||
    interval > 3600 ||
    (options.force && options.watch)
  )
    throw new Error("Invalid isolated Ari laboratory configuration");
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: connection }),
  });
  const snapshots = createAriLabSnapshots(
    db,
    Date.now,
    Buffer.from(keyHex, "hex"),
  );
  const stop = new AbortController();
  const cancel = () => stop.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    await mkdir(dirname(checkpoint), { recursive: true });
    do {
      const current = await snapshots.capture();
      const { version, expiresAt } = current;
      const categories = Object.fromEntries(
        Object.entries(current.categories).map(([category, count]) => [
          category,
          Math.min(count, 100),
        ]),
      );
      const directory = await mkdtemp(
        join(dirname(checkpoint), "ari-learning-"),
      );
      const source = join(directory, "aggregate.json");
      const staged = join(directory, "checkpoint.json");
      try {
        await writeFile(
          source,
          JSON.stringify({ version, expiresAt, categories }),
          { flag: "wx" },
        );
        const previous = await readFile(checkpoint).catch(
          (error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") return undefined;
            throw error;
          },
        );
        if (previous) await writeFile(staged, previous, { flag: "wx" });
        const { stdout } = await execute(
          python,
          [
            "-s",
            "-B",
            "-m",
            "agenda_nlu.voice_learning_scheduler",
            "--synthetic-fixture",
            source,
            "--checkpoint",
            staged,
            "--threshold",
            String(threshold),
            "--once",
            ...(options.force ? ["--force"] : []),
          ],
          {
            timeout: 240_000,
            signal: stop.signal,
            maxBuffer: 4096,
            windowsHide: true,
            env: {
              PATH: process.env.PATH,
              SystemRoot: process.env.SystemRoot,
              TEMP: process.env.TEMP,
              TMP: process.env.TMP,
              TMPDIR: process.env.TMPDIR,
              PYTHONPATH: approvedSite
                ? pythonSource + delimiter + approvedSite
                : pythonSource,
            },
          },
        );
        const report = JSON.parse(stdout) as { status?: string };
        const valid = await snapshots.isCurrent(current);
        if (
          report.status === "evaluated_discarded" &&
          valid &&
          !stop.signal.aborted
        )
          await rename(staged, checkpoint);
        else if (
          valid &&
          !stop.signal.aborted &&
          (report.status === "invalidated" ||
            Object.values(categories).every((count) => count === 0))
        )
          await unlink(checkpoint).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "ENOENT") throw error;
          });
        console.log(
          JSON.stringify({ status: valid ? report.status : "invalidated" }),
        );
        if (report.status === "unavailable" && !options.watch)
          throw new Error("Ari candidate evaluation unavailable");
      } finally {
        for (const path of [source, staged])
          await unlink(path).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "ENOENT") throw error;
          });
        await rmdir(directory);
      }
      if (!options.watch || stop.signal.aborted) break;
      await setTimeout(interval * 1000, undefined, { signal: stop.signal });
    } while (!stop.signal.aborted);
  } catch (error) {
    if (!stop.signal.aborted) throw error;
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
    await db.$disconnect();
  }
}

void run().catch(() => {
  console.error("Ari laboratory evaluation unavailable");
  process.exitCode = 1;
});
