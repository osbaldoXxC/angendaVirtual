import { useId } from "react";
import { AppointmentIcon } from "./AppointmentIcon";
import { editorMessages } from "./editor-messages";
import type { Locale } from "./messages";

export function AppointmentVisibilityButton({
  locale,
  shared,
  onClick,
  disabled,
  expanded,
  controls,
  dialog,
}: {
  locale: Locale;
  shared: boolean;
  onClick(): void;
  disabled?: boolean;
  expanded?: boolean;
  controls?: string;
  dialog?: boolean;
}) {
  const statusId = useId();
  const es = locale === "es-MX";
  const action = shared
    ? es
      ? "Hacer privada"
      : "Make private"
    : es
      ? "Compartir cita"
      : "Share appointment";
  return (
    <button
      type="button"
      className="av-appointment-visibility"
      data-visibility={shared ? "shared" : "private"}
      aria-label={action}
      aria-describedby={statusId}
      aria-expanded={expanded}
      aria-controls={controls}
      aria-haspopup={dialog ? "dialog" : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="av-visibility-icon">
        <AppointmentIcon name={shared ? "share" : "lock"} />
      </span>
      <span className="av-visibility-copy">
        <span id={statusId}>
          {editorMessages[locale][shared ? "shared" : "private"]}
        </span>
        <strong>{action}</strong>
      </span>
      <AppointmentIcon name="forward" />
    </button>
  );
}
