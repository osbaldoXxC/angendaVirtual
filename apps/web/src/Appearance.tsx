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

export function usePalette(night: boolean) {
  const [colors, setColors] = useState(defaults);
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
  const reset = useCallback(() => setColors(defaults), []);
  const clearOverrides = useCallback(
    () =>
      setColors((current) =>
        current.overrides.size ? { ...current, overrides: new Map() } : current,
      ),
    [],
  );
  return { colors, setColors, style, reset, clearOverrides };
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

function Picker({
  label,
  color,
  onChange,
}: {
  label: string;
  color: string;
  onChange: (hex: string) => void;
}) {
  return (
    <input
      className="palette-picker"
      type="color"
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
    palette.setColors((current) => {
      const overrides = new Map(current.overrides);
      if (value) overrides.set(id, value);
      else overrides.delete(id);
      return { ...current, overrides };
    });
  const label = es ? "Color de esta cita" : "This appointment’s color";
  return (
    <div className="appointment-color">
      <Picker
        label={label}
        color={override ?? palette.colors[kind]}
        onChange={change}
      />
      <span>{label}</span>
      {override && (
        <>
          <button type="button" onClick={() => change()}>
            {es ? "Usar color del grupo" : "Use group color"}
          </button>
          <small>
            {es
              ? "El color individual se borra al ocultar la pestaña."
              : "Individual colors clear when you hide the tab."}
          </small>
        </>
      )}
    </div>
  );
}

export function AppearancePanel({ locale }: { locale: Locale }) {
  const palette = useContext(PaletteContext);
  if (!palette) return null;
  const { colors, setColors, reset } = palette;
  const es = locale === "es-MX";
  function update(patch: Partial<Palette>) {
    setColors((current) => ({ ...current, ...patch }));
  }
  return (
    <section className="palette-panel">
      <header>
        <h2>{es ? "Apariencia" : "Appearance"}</h2>
        <button type="button" disabled={colors === defaults} onClick={reset}>
          {es ? "Restablecer colores" : "Reset colors"}
        </button>
      </header>
      <p>
        {es
          ? "Los cambios se ven al instante y duran hasta recargar o cerrar sesión."
          : "Changes appear immediately and last until you reload or sign out."}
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
                onClick={() => update({ accent: hex })}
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
              onChange={(accent) => update({ accent })}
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
              onChange={(event) => update({ wash: event.target.valueAsNumber })}
            />
          </label>
        </div>
        <div>
          <h3>{es ? "Colores de las citas" : "Appointment colors"}</h3>
          {kinds.map(([key, spanish, english]) => (
            <div key={key} className="palette-row">
              <span className="palette-example" style={eventStyle(colors, key)}>
                {es ? spanish : english}
              </span>
              <Picker
                label={es ? spanish : english}
                color={colors[key]}
                onChange={(hex) => update({ [key]: hex })}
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
