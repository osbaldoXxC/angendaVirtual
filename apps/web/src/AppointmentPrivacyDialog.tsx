import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useState, type ReactNode } from "react";
import { AppointmentDetailDialog } from "./AppointmentDetailDialog";
import { AppointmentIcon } from "./AppointmentIcon";
import { getWithSession } from "./http";
import type { Locale } from "./messages";

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ViewerChoice = "all" | { linkId: string; revision: number }[];
type Assistant = {
  alias?: string;
  id: string;
  assistantId: string;
  revision: number;
};
type Access = {
  viewerLinks?: Record<string, number> | null;
  choice?: ViewerChoice;
  onChoose?(next: ViewerChoice): void;
};
function Audience({
  es,
  onUnauthorized,
  viewerLinks,
  choice = [],
  onChoose,
}: Access & {
  es: boolean;
  onUnauthorized(): void;
}) {
  const sharing = !!onChoose;
  const [assistants, setAssistants] = useState<Assistant[] | "error" | null>(
    null,
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      const ids = new Map<string, Assistant>();
      const cursors = new Set<string>();
      let path = "/api/v1/assistant-links/";
      while (active) {
        const response = await getWithSession(path);
        if (!active) return;
        if (response.status === 401) return onUnauthorized();
        if (!response.ok) throw Error();
        const { items, nextCursor } = await response.json();
        if (!active) return;
        if (!Array.isArray(items)) throw Error();
        for (const link of items) {
          if (
            (link?.role !== "OWNER" && link?.role !== "ASSISTANT") ||
            typeof link.ownerId !== "string" ||
            !uuid.test(link.ownerId) ||
            typeof link.assistantId !== "string" ||
            !uuid.test(link.assistantId)
          )
            throw Error();
          if (link.role === "OWNER") {
            if (
              typeof link.id !== "string" ||
              !uuid.test(link.id) ||
              !Number.isSafeInteger(link.revision) ||
              link.revision < 1
            )
              throw Error();
            if (!viewerLinks || viewerLinks[link.id] === link.revision)
              ids.set(link.id, link);
          }
        }
        if (nextCursor === null) {
          setAssistants([...ids.values()]);
          return;
        }
        if (
          typeof nextCursor !== "string" ||
          !uuid.test(nextCursor) ||
          cursors.has(nextCursor)
        )
          throw Error();
        cursors.add(nextCursor);
        path = "/api/v1/assistant-links/page/" + nextCursor;
      }
    }
    void load().catch(() => {
      if (active) setAssistants("error");
    });
    return () => {
      active = false;
    };
  }, [attempt, onUnauthorized, viewerLinks]);
  const access = es
    ? "Quién podrá ver los detalles"
    : "Who will see the details";
  const removed = sharing
    ? es
      ? "Elige quién podrá verla"
      : "Choose who can see it"
    : es
      ? "Perderán acceso a los detalles"
      : "Will lose access to details";
  return (
    <>
      {!sharing && (
        <div className="av-privacy-owner">
          <AppointmentIcon name="lock" />
          <div>
            <span>{access}</span>
            <ul aria-label={access}>
              <li>
                {es
                  ? "Solo tú, titular de la agenda"
                  : "Only you, the calendar owner"}
              </li>
            </ul>
          </div>
        </div>
      )}
      {assistants === null ? (
        <p role="status">
          <LoadingSkeleton shape="detail" />
          {es ? "Consultando accesos…" : "Checking access…"}
        </p>
      ) : assistants === "error" ? (
        <div>
          <p role="alert">
            {sharing
              ? es
                ? "No se pudo consultar la lista de asistentes."
                : "Could not load assistants."
              : es
                ? "No se pudo consultar la lista. Todos los asistentes perderán acceso a los detalles."
                : "Could not load the list. All assistants will lose access to details."}
          </p>
          <button
            type="button"
            onClick={() => {
              setAssistants(null);
              setAttempt((n) => n + 1);
            }}
          >
            {es ? "Reintentar lista" : "Retry list"}
          </button>
        </div>
      ) : assistants.length ? (
        <div>
          <strong>
            {removed} ({assistants.length})
          </strong>
          <ul aria-label={removed} className="av-privacy-assistants">
            {assistants.map(({ id: linkId, alias, revision }) => (
              <li key={linkId}>
                {onChoose ? (
                  <label className="av-choice-row">
                    <input
                      type="checkbox"
                      disabled={choice === "all"}
                      checked={
                        choice === "all" ||
                        choice.some((v) => v.linkId === linkId)
                      }
                      onChange={(e) => {
                        if (choice !== "all")
                          onChoose(
                            e.target.checked
                              ? [...choice, { linkId, revision }]
                              : choice.filter((v) => v.linkId !== linkId),
                          );
                      }}
                    />
                    <span>{alias || (es ? "Asistente" : "Assistant")}</span>
                  </label>
                ) : (
                  <strong>{alias || (es ? "Asistente" : "Assistant")}</strong>
                )}
              </li>
            ))}
          </ul>
          {!sharing && (
            <p>
              {es
                ? "El horario puede seguir apareciendo como ocupado."
                : "The time may still appear as busy."}
            </p>
          )}
        </div>
      ) : (
        <p>
          {viewerLinks
            ? es
              ? "Ningún asistente conserva acceso."
              : "No assistant still has access."
            : es
              ? "No hay asistentes vinculados."
              : "No linked assistants."}
        </p>
      )}
      {onChoose && Array.isArray(assistants) && (
        <label className="av-choice-row">
          <input
            type="checkbox"
            checked={choice === "all"}
            onChange={(e) => onChoose(e.target.checked ? "all" : [])}
          />
          {es
            ? "Todos los asistentes actuales y futuros"
            : "All current and future assistants"}
          {choice === "all" && (
            <small>
              {es
                ? "También podrán verla quienes acepten una invitación más adelante."
                : "Anyone who accepts a later invitation will also see it."}
            </small>
          )}
        </label>
      )}
    </>
  );
}

export function AppointmentPrivacyDialog({
  viewerLinks,
  choice,
  onChoose,
  locale,
  title,
  onClose,
  onUnauthorized,
  locked,
  showAudience,
  children,
}: Access & {
  locale: Locale;
  title?: string;
  onClose(): void;
  onUnauthorized(): void;
  locked: boolean;
  showAudience: boolean;
  children: ReactNode;
}) {
  const sharing = !!onChoose;
  const es = locale === "es-MX";
  return (
    <AppointmentDetailDialog
      compact
      locale={locale}
      title={
        sharing
          ? es
            ? "Compartir cita"
            : "Share appointment"
          : es
            ? "¿Hacer privada esta cita?"
            : "Make this appointment private?"
      }
      closeDisabled={locked}
      onClose={onClose}
    >
      <div className="av-privacy-content">
        {title && <strong>{title}</strong>}
        {showAudience && (
          <Audience
            es={es}
            choice={choice}
            onChoose={onChoose}
            viewerLinks={viewerLinks}
            onUnauthorized={onUnauthorized}
          />
        )}
        {children}
      </div>
    </AppointmentDetailDialog>
  );
}
