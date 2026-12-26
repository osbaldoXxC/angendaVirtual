import tokens from "./design-tokens.json" with { type: "json" };

export const { brand } = tokens;
export type Mode = keyof typeof tokens.color;

function channels(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function hex(values: number[]) {
  return (
    "#" +
    values
      .map((value) => Math.round(value).toString(16).padStart(2, "0"))
      .join("")
  );
}

function mix(base: string, tint: string, percent: number) {
  const overlay = channels(tint);
  return hex(
    channels(base).map((v, i) => v + ((overlay[i] - v) * percent) / 100),
  );
}

// White text needs 4.5:1 contrast, including on user-selected pastels.
function buttonColor(accent: string) {
  const rgb = channels(accent);
  const luminance = () =>
    rgb.reduce((sum, value, i) => {
      const c = value / 255;
      return (
        sum +
        [0.2126, 0.7152, 0.0722][i] *
          (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
      );
    }, 0);
  while (luminance() > 0.18) {
    for (let i = 0; i < 3; i++) rgb[i] = Math.floor(rgb[i] * 0.95);
  }
  return hex(rgb);
}

export function paletteFor(
  mode: Mode,
  accent = brand.accent,
  wash = brand.wash,
) {
  const base = tokens.color[mode];
  const dark = mode === "oscuro";
  const tint = (color: string, percent: number) => mix(color, accent, percent);
  const surface = dark ? tint(base.surface, 12) : base.surface;
  const primary = buttonColor(accent);
  const primaryHover = mix(primary, "#000000", 15);
  const info = dark ? tint("#ffffff", 24) : mix(primary, "#000000", 30);
  const secondary = tint(surface, 13);
  const bannerBase = tint("#000d1c", 20);
  return {
    ...base,
    canvas: tint(base.canvas, wash),
    surface,
    elevated: dark ? tint(base.elevated, 16) : base.elevated,
    rail: dark ? tint(base.rail, 6) : base.rail,
    muted: dark ? tint(base.muted, 22) : base.muted,
    divider: dark ? tint(base.divider, 38) : base.divider,
    border: dark ? tint(base.border, 35) : base.border,
    primary,
    onPrimary: "#ffffff",
    primaryHover,
    primaryActive: mix(primary, "#000000", 26),
    primaryGlow: accent,
    primaryGradient: primaryHover,
    secondary,
    onSecondary: info,
    secondaryHover: tint(surface, 18),
    secondaryActive: tint(surface, 22),
    focus: info,
    focusGap: surface,
    info,
    infoSurface: secondary,
    selection: primary,
    onSelection: "#ffffff",
    bannerBase,
    bannerText: "#ffffff",
    bannerMuted: tint("#ffffff", 12),
    bannerScrim: bannerBase + "e6",
    bannerEdge: bannerBase + "40",
    sceneMiddle: tint("#00122a", 65),
    sceneBright: tint("#b3f3ff", 48),
    sceneShadow: tint("#000919", 8),
    sceneLight: tint("#f5ffff", 20),
  };
}

export function cssName(name: string) {
  return name.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase());
}
