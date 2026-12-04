import {
  mkdtempSync,
  existsSync,
  writeFileSync,
  unlinkSync,
  rmdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { expect, it } from "vitest";

it.skipIf(process.platform !== "win32")(
  "preserves untrusted arguments through a Windows batch forwarder",
  () => {
    const requireFromEslint = createRequire(
      createRequire(import.meta.url).resolve("eslint/package.json"),
    );
    const spawn = requireFromEslint("cross-spawn");
    const dir = mkdtempSync(join(tmpdir(), "agenda-spawn-test-"));
    const batch = join(dir, "forward.cmd");
    const helper = join(dir, "argv.cjs");
    const marker = join(dir, "injected.txt");
    try {
      writeFileSync(
        helper,
        "process.stdout.write(JSON.stringify(process.argv.slice(2)))",
      );
      writeFileSync(
        batch,
        `@echo off\r\n"${process.execPath}" "${helper}" %*\r\n`,
      );
      for (const value of [
        'x\\\\" --evil',
        `" & echo injected > "${marker}" & "`,
      ]) {
        const result = spawn.sync(batch, [value], { encoding: "utf8" });
        expect(result.error).toBeFalsy();
        expect(result.status).toBe(0);
        expect(JSON.parse(result.stdout)).toEqual([value]);
        expect(existsSync(marker)).toBe(false);
      }
    } finally {
      for (const file of [marker, batch, helper]) {
        if (existsSync(file)) unlinkSync(file);
      }
      rmdirSync(dir);
    }
  },
);
