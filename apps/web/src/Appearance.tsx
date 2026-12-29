import { LoadingSkeleton } from "./LoadingSkeleton";
import { brand, cssName, paletteFor } from "../../../config/brand-palette";
import {
  createContext,
  useContext,
  useCallback,
  useMemo,
  useEffect,
  useState,
  type CSSProperties,
} from "react";
import { useAppointmentColors } from "./appointment-colors";
import type { Locale } from "./messages";

const swatches = [
  [brand.swatches.blue, "Azul", "Blue"],
  [brand.swatches.teal, "Turquesa", "Teal"],
  [brand.swatches.forest, "Bosque", "Forest"],
  [brand.swatches.violet, "Violeta", "Violet"],
  [brand.swatches.berry, "Frambuesa", "Berry"],
  [brand.swatches.tangerine, "Mandarina", "Tangerine"],
] as const;
const kinds = [
  ["timed", "Con horario", "Timed"],
  ["shared", "Compartidas", "Shared"],
  ["civil", "Sin hora y todo el día", "Untimed and all-day"],
  ["urgent", "Urgentes", "Urgent"],
] as const;
type Kind = (typeof kinds)[number][0];
const defaults = {
  accent: brand.accent,
  wash: brand.wash,
  timed: brand.accent,
  shared: brand.shared,
  civil: brand.civil,
  urgent: brand.urgent,
  overrides: new Map<string, string>(),
};
type Palette = typeof defaults;
type Variables = CSSProperties & Record<`--${string}`, string>;

export function useDarkTheme(theme: "auto" | "light" | "dark") {
  const [media] = useState(() =>
    globalThis.matchMedia?.("(prefers-color-scheme: dark)"),
  );
  const [systemDark, setSystemDark] = useState(media?.matches ?? false);
  useEffect(() => {
    if (!media) return;
    const sync = () => setSystemDark(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [media]);
  return theme === "auto" ? systemDark : theme === "dark";
}

export function usePalette(night: boolean, sessionId: string) {
  const [local, setColors] = useState(defaults);
  const preferences = useAppointmentColors(sessionId);
  const { values } = preferences;
  const colors = useMemo(() => {
    const wash = values.get("visual-wash");
    const merged = {
      ...local,
      accent: values.get("visual-accent") ?? local.accent,
      wash: wash ? parseInt(wash.slice(-2), 16) : local.wash,
      overrides: values,
    };
    for (const [kind] of kinds)
      merged[kind] = values.get(kind) ?? defaults[kind];
    return merged;
  }, [local, values]);
  const { accent, wash } = colors;
  const style = useMemo(() => {
    const palette = paletteFor(night ? "oscuro" : "claro", accent, wash);
    const vars: Variables = {
      "--palette-accent": accent,
      "--palette-button": palette.primary,
      "--palette-wash": wash + "%",
    };
    // The generated sheet handles auto mode, including the nocturnal sign-in.
    if (accent !== brand.accent || wash !== brand.wash) {
      for (const [key, value] of Object.entries(palette)) {
        vars[("--ds-color-" + cssName(key)) as `--${string}`] = value;
      }
    }
    return vars;
  }, [accent, wash, night]);
  const resetLocal = useCallback(() => setColors(defaults), []);
  function reset() {
    resetLocal();
    if (values.size || preferences.status === "saving") preferences.reset();
  }
  return { ...preferences, colors, setColors, style, reset, resetLocal };
}
type Appearance = ReturnType<typeof usePalette>;
export const PaletteContext = createContext<Appearance | null>(null);

function eventStyle(colors: Palette, kind: Kind, id?: string): Variables {
  return { "--event-color": (id && colors.overrides.get(id)) || colors[kind] };
}

export function useEventStyle() {
  const colors = useContext(PaletteContext)?.colors ?? defaults;
  return (id: string, kind: Kind) => eventStyle(colors, kind, id);
}

function ColorStatus({
  locale,
  status,
}: {
  locale: Locale;
  status: Appearance["status"];
}) {
  const es = locale === "es-MX";
  if (status === "loading")
    return <LoadingSkeleton shape="field" locale={locale} />;
  if (status === "failed" || status === "unavailable")
    return (
      <small role="alert">
        {status === "failed"
          ? es
            ? "No se guardó el color. Vuelve a intentarlo."
            : "Color not saved. Try again."
          : es
            ? "No se pudieron cargar los colores de las citas."
            : "Appointment colors could not be loaded."}
      </small>
    );
  if (status === "saving")
    return (
      <small role="status">{es ? "Guardando color…" : "Saving color…"}</small>
    );
  return null;
}

function Picker({
  label,
  disabled,
  color,
  onChange,
}: {
  label: string;
  disabled?: boolean;
  color: string;
  onChange: (hex: string) => void;
}) {
  return (
    <input
      className="palette-picker"
      type="color"
      disabled={disabled}
      aria-label={label}
      title={label}
      value={color}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function AppointmentColor({
  locale,
  id,
  kind,
}: {
  locale: Locale;
  id: string;
  kind: Kind;
}) {
  const palette = useContext(PaletteContext);
  if (!palette) return null;
  const es = locale === "es-MX";
  const override = palette.colors.overrides.get(id);
  const change = (value?: string) =>
    void palette.save({ target: id, color: value ?? null });
  const label = es ? "Color de esta cita" : "This appointment’s color";
  return (
    <div className="appointment-color">
      <Picker
        label={label}
        color={override ?? palette.colors[kind]}
        disabled={palette.disabled}
        onChange={change}
      />
      <span>{label}</span>
      {override && (
        <button type="button" onClick={() => change()}>
          {es ? "Usar color del grupo" : "Use group color"}
        </button>
      )}
      <ColorStatus locale={locale} status={palette.status} />
    </div>
  );
}

export function AppearancePanel({ locale }: { locale: Locale }) {
  const palette = useContext(PaletteContext);
  if (!palette) return null;
  const { colors, reset, saveVisual } = palette;
  const es = locale === "es-MX";
  function updateAccent(accent: string) {
    saveVisual("visual-accent", accent);
  }
  return (
    <section className="palette-panel">
      <header>
        <h2>{es ? "Apariencia" : "Appearance"}</h2>
        <button
          type="button"
          disabled={palette.disabled || !palette.values.size}
          onClick={reset}
        >
          {es ? "Restablecer colores" : "Reset colors"}
        </button>
      </header>
      <p>
        {es
          ? "El color principal, el tinte de fondo y los colores de las citas se guardan en tu cuenta."
          : "Colors are saved to your account."}
      </p>
      <div className="palette-layout">
        <div>
          <h3>{es ? "Color principal" : "Accent color"}</h3>
          <div className="palette-swatches">
            {swatches.map(([hex, spanish, english]) => (
              <button
                key={hex}
                type="button"
                aria-pressed={colors.accent === hex}
                title={es ? spanish : english}
                aria-label={es ? spanish : english}
                disabled={palette.disabled}
                onClick={() => updateAccent(hex)}
              >
                <span style={{ backgroundColor: hex }}>
                  {colors.accent === hex ? "✓" : ""}
                </span>
              </button>
            ))}
          </div>
          <div className="palette-row">
            <span>{es ? "Color personalizado" : "Custom color"}</span>
            <Picker
              label={
                es ? "Color principal personalizado" : "Custom accent color"
              }
              color={colors.accent}
              disabled={palette.disabled}
              onChange={updateAccent}
            />
          </div>
          <label className="palette-range">
            <span>
              {es ? "Tinte del fondo" : "Background tint"} <b>{colors.wash}%</b>
            </span>
            <input
              type="range"
              min="0"
              max="12"
              value={colors.wash}
              disabled={palette.disabled}
              onChange={(event) =>
                palette.saveVisual(
                  "visual-wash",
                  "#0000" +
                    event.target.valueAsNumber.toString(16).padStart(2, "0"),
                )
              }
            />
          </label>
        </div>
        <div>
          <h3>{es ? "Colores de las citas" : "Appointment colors"}</h3>
          <ColorStatus locale={locale} status={palette.status} />
          {kinds.map(([key, spanish, english]) => (
            <div key={key} className="palette-row">
              <span className="palette-example" style={eventStyle(colors, key)}>
                {es ? spanish : english}
              </span>
              <Picker
                label={es ? spanish : english}
                color={colors[key]}
                disabled={palette.disabled}
                onChange={(hex) =>
                  void palette.save({ target: key, color: hex })
                }
              />
            </div>
          ))}
          <p>
            {es
              ? "Para cambiar una sola cita, ábrela en el calendario."
              : "To change a single appointment, open it in the calendar."}
          </p>
        </div>
      </div>
    </section>
  );
}
