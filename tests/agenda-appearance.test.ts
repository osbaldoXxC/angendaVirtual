import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { designTokens as palette } from "../apps/mobile/src/theme-tokens.js";
import { paletteFor } from "../config/brand-palette.js";
import { agendaAmbience } from "../config/agenda-ambience.js";

function luminance(hex: string) {
  const rgb = [1, 3, 5].map((offset) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrast(a: string, b: string) {
  const values = [luminance(a), luminance(b)];
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
}

describe("agenda appearance", () => {
  it("keeps the generated themes, icon URLs and WebP assets in sync", () => {
    execFileSync(process.execPath, [
      fileURLToPath(
        new URL("../scripts/generate-design-tokens.mjs", import.meta.url),
      ),
      "--check",
    ]);
    for (const dir of ["web/public", "mobile/assets"]) {
      const root = new URL("../apps/" + dir + "/", import.meta.url);
      for (const file of readdirSync(root, {
        recursive: true,
        withFileTypes: true,
      })) {
        if (!file.isFile() || file.name === "site.webmanifest") continue;
        if (/\.(?:svg|ico|png|avif|gif|bmp|jpe?g|webp)$/i.test(file.name)) {
          expect(file.name).toMatch(/\.webp$/);
          const data = readFileSync(file.parentPath + "/" + file.name);
          expect(data.toString("ascii", 0, 4)).toBe("RIFF");
          expect(data.toString("ascii", 8, 12)).toBe("WEBP");
        }
      }
    }
  });

  it.each([
    [0, "dawn"],
    [5, "dawn"],
    [6, "morning"],
    [11, "morning"],
    [12, "afternoon"],
    [18, "afternoon"],
    [19, "night"],
    [23, "night"],
  ])("selects the correct landscape at %i:00 local", (hour, expected) => {
    expect(agendaAmbience(new Date(2026, 11, 22, hour))).toBe(expected);
  });

  it.each(Object.entries(palette.color))(
    "keeps labels, controls and actions distinguishable in %s",
    (_name, colors) => {
      expect(colors).toEqual(paletteFor(_name as "claro" | "oscuro"));
      const textPairs = [
        [colors.text, colors.canvas],
        [colors.text, colors.surface],
        [colors.text, colors.elevated],
        [colors.text, colors.rail],
        [colors.muted, colors.surface],
        [colors.muted, colors.canvas],
        [colors.onPrimary, colors.primary],
        [colors.onPrimary, colors.primaryGradient],
        [colors.onPrimary, colors.primaryHover],
        [colors.onPrimary, colors.primaryActive],
        [colors.onSecondary, colors.secondary],
        [colors.onSecondary, colors.secondaryHover],
        [colors.onSecondary, colors.secondaryActive],
        [colors.onSelection, colors.selection],
        [colors.success, colors.successSurface],
        [colors.warning, colors.warningSurface],
        [colors.error, colors.errorSurface],
        [colors.info, colors.infoSurface],
        [colors.disabled, colors.disabledSurface],
      ];
      for (const [fg, bg] of textPairs) {
        expect(contrast(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const target of [colors.canvas, colors.surface, colors.elevated]) {
        expect(contrast(colors.border, target)).toBeGreaterThanOrEqual(3);
        expect(contrast(colors.focus, target)).toBeGreaterThanOrEqual(3);
      }
    },
  );
});
