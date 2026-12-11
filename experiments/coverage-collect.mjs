import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, lstatSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative, isAbsolute } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { validateFile } from "./coverage-aggregate.mjs";
import {
  createCoverageSnapshot,
  verifyCoverageSnapshot,
} from "./coverage-source-snapshot.mjs";

/** Bind a fresh report to unchanged committed sources; not a coverage gate. */
export async function collectCoverageReport(root, provider, measure) {
  if (provider !== "v8" && provider !== "istanbul")
    throw new Error("Unsupported coverage provider");
  const before = createCoverageSnapshot(root);
  const directory = mkdtempSync(join(tmpdir(), "agenda-coverage-report-"));
  try {
    await measure(directory);
    const reportPath = join(directory, "coverage-final.json");
    if (!lstatSync(reportPath).isFile())
      throw new Error("Coverage report must be a regular file");
    const bytes = readFileSync(reportPath);
    const files = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
    if (!files || typeof files !== "object" || Array.isArray(files))
      throw new Error("Coverage report must contain a file map");
    const sources = Object.entries(files).map(([key, file]) => {
      if (typeof file?.path !== "string")
        throw new Error("Coverage file has no source path");
      const path = relative(
        before.root,
        resolve(before.root, file.path),
      ).replaceAll("\\", "/");
      if (!path || path.startsWith("../") || path === ".." || isAbsolute(path))
        throw new Error("Coverage source escapes repository");
      if (resolve(before.root, key) !== resolve(before.root, file.path))
        throw new Error("Coverage file key and source path disagree");
      validateFile(file);
      return path;
    });
    if (
      !isDeepStrictEqual(
        sources.sort(),
        Object.keys(before.sourceDigests).sort(),
      )
    )
      throw new Error(
        "Coverage report sources differ from application manifest",
      );
    verifyCoverageSnapshot(before);
    return {
      ...before,
      provider,
      files,
      reportDigest: createHash("sha256").update(bytes).digest("hex"),
    };
  } finally {
    // directory is exclusively created above, never supplied by a caller.
    rmSync(directory, { recursive: true, force: true });
  }
}
