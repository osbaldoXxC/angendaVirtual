import type { BuildOptions, BuildResult } from "esbuild";
import type { Browser } from "playwright-core";

export function createEdgeCoverageCapture(directory: string): {
  instrument<T extends BuildOptions>(options: T): T;
  register<T extends BuildResult>(result: T, options: BuildOptions): T;
  wrapBrowser(browser: Browser): Browser;
  write(): void;
};
