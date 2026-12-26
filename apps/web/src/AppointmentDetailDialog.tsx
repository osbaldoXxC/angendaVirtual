import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { appointmentIconLabel } from "./AppointmentIcon";
import type { Locale } from "./messages";

export function AppointmentDetailDialog({
  children,
  locale,
  title,
  onClose,
  closeDisabled = false,
  active = true,
  compact = false,
}: {
  children: ReactNode;
  locale: Locale;
  title: string;
  onClose(): void;
  closeDisabled?: boolean;
  active?: boolean;
  compact?: boolean;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!active || !element) return;
    element.showModal();
    heading.current?.focus();
    return () => element.close();
  }, [active]);
  if (!active) return children;
  function close() {
    if (closeDisabled) return;
    dialog.current?.close();
    onClose();
  }
  return (
    <dialog
      ref={dialog}
      className="av-appointment-dialog"
      data-compact={compact || undefined}
      aria-labelledby={id}
      onCancel={(event) => {
        event.stopPropagation();
        event.preventDefault();
        close();
      }}
    >
      <header className="av-appointment-dialog-header">
        <h2 ref={heading} id={id} tabIndex={-1}>
          {title}
        </h2>
        {!compact && (
          <button
            className="av-detail-icon-button"
            type="button"
            title={locale === "es-MX" ? "Cerrar" : "Close"}
            disabled={closeDisabled}
            onClick={close}
          >
            {appointmentIconLabel(
              "close",
              locale === "es-MX" ? "Cerrar" : "Close",
            )}
          </button>
        )}
      </header>
      {children}
    </dialog>
  );
}
