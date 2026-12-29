import { LoadingSkeleton } from "./LoadingSkeleton";
import { SeriesProjection } from "./SeriesProjection";
import { EditSeriesDraft } from "./EditSeriesDraft";
import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";
type Summary = {
  id: string;
  version: number;
  state: "DRAFT";
  template: { title: string; startDate: string };
  rule: { frequency: string; interval: number };
};
type Detail = Summary & {
  template: Summary["template"] & {
    reason: string;
    place: string;
    address?: string;
    modality: string;
    customModalityId?: string;
    meetingLink?: string | null;
    phoneNumber?: string | null;
    priority: string;
    visibility: string;
    type: "DATE_ONLY" | "ALL_DAY";
    endDate?: string;
    busy?: boolean;
    categoryIds?: string[];
  };
  rule: Summary["rule"] & {
    end: { type: "NEVER" | "UNTIL" | "COUNT"; date?: string; count?: number };
  };
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function isSummary(value: unknown): value is Summary {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Summary;
  return (
    typeof item.id === "string" &&
    uuid.test(item.id) &&
    item.state === "DRAFT" &&
    Number.isInteger(item.version) &&
    item.version > 0 &&
    !!item.template &&
    typeof item.template.title === "string" &&
    typeof item.template.startDate === "string" &&
    !!item.rule &&
    ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(item.rule.frequency) &&
    Number.isInteger(item.rule.interval) &&
    item.rule.interval >= 1
  );
}
function isDetail(value: unknown): value is Detail {
  if (!isSummary(value)) return false;
  const item = value as Detail,
    t = item.template,
    r = item.rule;
  const optionalText = (v: unknown) =>
    v === undefined || v === null || typeof v === "string";
  return (
    typeof t.reason === "string" &&
    typeof t.place === "string" &&
    optionalText(t.address) &&
    optionalText(t.customModalityId) &&
    optionalText(t.meetingLink) &&
    optionalText(t.phoneNumber) &&
    ["IN_PERSON", "VIRTUAL", "PHONE", "CUSTOM"].includes(t.modality) &&
    ["LOW", "NORMAL", "HIGH", "URGENT"].includes(t.priority) &&
    ["PRIVATE", "SHARED"].includes(t.visibility) &&
    (t.type === "DATE_ONLY" ||
      (t.type === "ALL_DAY" &&
        typeof t.endDate === "string" &&
        typeof t.busy === "boolean")) &&
    (t.categoryIds === undefined ||
      (Array.isArray(t.categoryIds) &&
        t.categoryIds.every(
          (id) => typeof id === "string" && uuid.test(id),
        ))) &&
    !!r.end &&
    (r.end.type === "NEVER" ||
      (r.end.type === "UNTIL" && typeof r.end.date === "string") ||
      (r.end.type === "COUNT" &&
        Number.isInteger(r.end.count) &&
        (r.end.count ?? 0) > 0))
  );
}
export function SavedSeriesDrafts({
  locale,
  onUnauthorized,
}: {
  locale: Locale;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX",
    generation = useRef(0),
    flight = useRef(false),
    detailGeneration = useRef(0);
  const [items, setItems] = useState<Summary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [editLocked, setEditLocked] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState(false);
  const [discard, setDiscard] = useState<{
    id: string;
    requestKey: string;
    baseVersion: number;
    sent: boolean;
  } | null>(null);
  const [discardBusy, setDiscardBusy] = useState(false);
  const [discardMessage, setDiscardMessage] = useState("");
  const [inspection, setInspection] = useState<string[] | null>(null);
  const [inspectionBusy, setInspectionBusy] = useState(false);
  const [inspectionError, setInspectionError] = useState(false);
  useEffect(() => {
    setItems([]);
    setCursor(null);
    setLoaded(false);
    setError(false);
    setDetail(null);
    setDetailBusy(false);
    setDetailError(false);
    setInspection(null);
    setInspectionBusy(false);
    setInspectionError(false);
    flight.current = false;
    return () => {
      generation.current++;
      detailGeneration.current++;
    };
  }, []);
  async function load(next?: string) {
    if (flight.current || discard || editLocked) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const path = next
        ? `/api/v1/civil-series-drafts/list/${encodeURIComponent(next)}`
        : "/api/v1/civil-series-drafts/list";
      const response = await getWithSession(path);
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        ) ||
        !data.items.every(isSummary)
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setLoaded(true);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      if (turn === generation.current) {
        flight.current = false;
        setBusy(false);
      }
    }
  }
  async function open(id: string) {
    if (discard || editLocked || !uuid.test(id)) return;
    const turn = ++detailGeneration.current;
    const sessionTurn = generation.current;
    setDetail(null);
    setDetailError(false);
    setDetailBusy(true);
    setInspection(null);
    setInspectionError(false);
    setInspectionBusy(false);
    try {
      const response = await getWithSession(
        `/api/v1/civil-series-drafts/${encodeURIComponent(id)}`,
      );
      if (
        turn !== detailGeneration.current ||
        sessionTurn !== generation.current
      )
        return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (
        turn !== detailGeneration.current ||
        sessionTurn !== generation.current
      )
        return;
      if (!isDetail(data) || data.id.toLowerCase() !== id.toLowerCase())
        throw Error();
      setDetail(data);
    } catch {
      if (
        turn === detailGeneration.current &&
        sessionTurn === generation.current
      )
        setDetailError(true);
    } finally {
      if (
        turn === detailGeneration.current &&
        sessionTurn === generation.current
      )
        setDetailBusy(false);
    }
  }
  const inspectionMessages: Record<string, string> = {
    INVALID_DRAFT: es
      ? "Los datos del borrador no son válidos."
      : "The draft data is invalid.",
    CATEGORY_UNAVAILABLE: es
      ? "Una categoría ya no está disponible."
      : "A category is no longer available.",
    MODALITY_UNAVAILABLE: es
      ? "La modalidad personalizada ya no está disponible."
      : "The custom modality is no longer available.",
    START_NOT_UNAMBIGUOUSLY_FUTURE: es
      ? "La fecha no es inequívocamente futura en todas las zonas."
      : "The date is not unambiguously future in all zones.",
  };
  async function inspect() {
    if (!detail || inspectionBusy) return;
    const selected = detail.id,
      turn = detailGeneration.current,
      sessionTurn = generation.current;
    setInspection(null);
    setInspectionError(false);
    setInspectionBusy(true);
    try {
      const response = await getWithSession(
        `/api/v1/civil-series-drafts/${encodeURIComponent(selected)}/inspection`,
      );
      if (
        turn !== detailGeneration.current ||
        sessionTurn !== generation.current
      )
        return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (
        turn !== detailGeneration.current ||
        sessionTurn !== generation.current
      )
        return;
      if (
        !data ||
        typeof data.id !== "string" ||
        data.id.toLowerCase() !== selected.toLowerCase() ||
        data.version !== detail.version ||
        data.activationAvailable !== false ||
        !Array.isArray(data.issues) ||
        !data.issues.every(
          (issue: unknown) =>
            typeof issue === "string" &&
            Object.prototype.hasOwnProperty.call(inspectionMessages, issue),
        )
      )
        throw Error();
      setInspection(data.issues);
    } catch {
      if (
        turn === detailGeneration.current &&
        sessionTurn === generation.current
      )
        setInspectionError(true);
    } finally {
      if (
        turn === detailGeneration.current &&
        sessionTurn === generation.current
      )
        setInspectionBusy(false);
    }
  }
  async function discardDraft() {
    if (!discard || discardBusy) return;
    const current = discard;
    const turn = generation.current;
    setDiscardBusy(true);
    setDiscardMessage("");
    setDiscard({ ...current, sent: true });
    try {
      const response = await post(
        `/api/v1/civil-series-drafts/${encodeURIComponent(current.id)}/discard`,
        {
          requestKey: current.requestKey,
          baseVersion: current.baseVersion,
          confirmed: true,
        },
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 204) {
        detailGeneration.current++;
        setDetail(null);
        setInspection(null);
        setItems((old) => old.filter((item) => item.id !== current.id));
        setCursor(null);
        setLoaded(false);
        setDiscard(null);
        setDiscardMessage(es ? "Borrador descartado." : "Draft discarded.");
        return;
      }
      if ([400, 404, 409].includes(response.status)) {
        setDiscard(null);
        setDetail(null);
        setInspection(null);
        setItems([]);
        setCursor(null);
        setLoaded(false);
        setDiscardMessage(
          es
            ? "El borrador cambió o ya no está disponible. Vuelve a consultar la lista."
            : "The draft changed or is unavailable. Reload the list.",
        );
        return;
      }
      setDiscardMessage(
        es
          ? "Resultado no confirmado. Reintenta la misma solicitud."
          : "Result unconfirmed. Retry the same request.",
      );
    } catch {
      if (turn === generation.current)
        setDiscardMessage(
          es
            ? "Resultado no confirmado. Reintenta la misma solicitud."
            : "Result unconfirmed. Retry the same request.",
        );
    } finally {
      if (turn === generation.current) setDiscardBusy(false);
    }
  }
  function close() {
    if (discard || editLocked) return;
    detailGeneration.current++;
    setDetail(null);
    setDetailError(false);
    setDetailBusy(false);
    setInspection(null);
    setInspectionError(false);
    setInspectionBusy(false);
  }
  const frequencies: Record<string, string> = {
    DAILY: es ? "Diaria" : "Daily",
    WEEKLY: es ? "Semanal" : "Weekly",
    MONTHLY: es ? "Mensual" : "Monthly",
    YEARLY: es ? "Anual" : "Yearly",
  };
  const end = detail?.rule.end;
  const endLabel = !end
    ? ""
    : end.type === "NEVER"
      ? es
        ? "Sin fecha final"
        : "No end date"
      : end.type === "UNTIL"
        ? (es ? "Hasta " : "Until ") + end.date
        : (es ? "Ocurrencias: " : "Occurrences: ") + end.count;
  return (
    <section>
      <h3>
        {es ? "Borradores de series (inactivos)" : "Series drafts (inactive)"}
      </h3>
      {(busy || inspectionBusy) && (
        <LoadingSkeleton shape="list" locale={locale} />
      )}
      <p>
        {es
          ? "Son borradores guardados: no crean citas ni generan recordatorios."
          : "Saved drafts do not create appointments or reminders."}
      </p>
      <button
        type="button"
        disabled={busy || !!discard || editLocked}
        onClick={() => void load()}
      >
        {es ? "Consultar borradores" : "Load drafts"}
      </button>
      {error && (
        <p role="alert">
          {es ? "No se pudieron cargar." : "Could not load drafts."}
        </p>
      )}
      {loaded && !items.length && (
        <p>{es ? "Sin borradores." : "No drafts."}</p>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              disabled={!!discard || editLocked}
              onClick={() => void open(item.id)}
            >
              {item.template.title}
            </button>{" "}
            · {item.template.startDate} · {frequencies[item.rule.frequency]} /{" "}
            {item.rule.interval}
          </li>
        ))}
      </ul>
      {cursor && (
        <button
          type="button"
          disabled={busy || !!discard || editLocked}
          onClick={() => void load(cursor)}
        >
          {es ? "Más borradores" : "More drafts"}
        </button>
      )}
      {discardMessage && <p role="status">{discardMessage}</p>}
      {detailBusy && (
        <p role="status">
          <LoadingSkeleton shape="detail" />
          {es ? "Cargando detalle…" : "Loading details…"}
        </p>
      )}
      {detailError && (
        <p role="alert">
          {es ? "El borrador no está disponible." : "The draft is unavailable."}
        </p>
      )}
      {detail && (
        <section aria-label={es ? "Detalle del borrador" : "Draft details"}>
          <h4>{detail.template.title}</h4>
          <p>
            {es
              ? "Inactivo: no hay citas programadas."
              : "Inactive: no appointments are scheduled."}
          </p>
          <dl>
            <dt>{es ? "Motivo" : "Reason"}</dt>
            <dd>{detail.template.reason}</dd>
            <dt>{es ? "Lugar" : "Place"}</dt>
            <dd>{detail.template.place}</dd>
            {detail.template.address && (
              <>
                <dt>{es ? "Dirección" : "Address"}</dt>
                <dd>{detail.template.address}</dd>
              </>
            )}
            <dt>{es ? "Modalidad" : "Modality"}</dt>
            <dd>{detail.template.modality}</dd>
            {detail.template.meetingLink && (
              <>
                <dt>{es ? "Enlace de reunión" : "Meeting link"}</dt>
                <dd>{detail.template.meetingLink}</dd>
              </>
            )}
            {detail.template.phoneNumber && (
              <>
                <dt>{es ? "Teléfono" : "Phone number"}</dt>
                <dd>{detail.template.phoneNumber}</dd>
              </>
            )}
            <dt>{es ? "Prioridad" : "Priority"}</dt>
            <dd>{detail.template.priority}</dd>
            <dt>{es ? "Visibilidad" : "Visibility"}</dt>
            <dd>{detail.template.visibility}</dd>
            <dt>{es ? "Tipo" : "Type"}</dt>
            <dd>
              {detail.template.type === "ALL_DAY"
                ? es
                  ? "Todo el día"
                  : "All day"
                : es
                  ? "Solo fecha"
                  : "Date only"}
            </dd>
            <dt>{es ? "Fecha inicial" : "Start date"}</dt>
            <dd>{detail.template.startDate}</dd>
            {detail.template.endDate && (
              <>
                <dt>{es ? "Fin exclusivo" : "Exclusive end"}</dt>
                <dd>{detail.template.endDate}</dd>
              </>
            )}
            {detail.template.type === "ALL_DAY" && (
              <>
                <dt>{es ? "Ocupado" : "Busy"}</dt>
                <dd>{detail.template.busy ? (es ? "Sí" : "Yes") : "No"}</dd>
              </>
            )}
            <dt>{es ? "Frecuencia" : "Frequency"}</dt>
            <dd>
              {frequencies[detail.rule.frequency]} ·{" "}
              {es ? "intervalo" : "interval"} {detail.rule.interval}
            </dd>
            <dt>{es ? "Final" : "End"}</dt>
            <dd>{endLabel}</dd>
            <dt>{es ? "Categorías" : "Categories"}</dt>
            <dd>{detail.template.categoryIds?.length ?? 0}</dd>
          </dl>
          <button
            type="button"
            disabled={inspectionBusy}
            onClick={() => void inspect()}
          >
            {es
              ? "Consultar comprobación orientativa"
              : "Check draft readiness"}
          </button>
          {inspectionError && (
            <p role="alert">
              {es
                ? "El borrador pudo cambiar o no se pudo realizar la consulta. Vuelve a cargarlo."
                : "The draft may have changed or could not be checked. Reload it."}
            </p>
          )}
          {inspection && (
            <div>
              <p>
                {es
                  ? "Comprobación orientativa; no activa la serie ni garantiza que pueda activarse."
                  : "Advisory only; this does not activate the series or guarantee activation."}
              </p>
              {inspection.length === 0 ? (
                <p>
                  {es
                    ? "Sin observaciones en esta consulta."
                    : "No issues found in this check."}
                </p>
              ) : (
                <ul>
                  {inspection.map((issue) => (
                    <li key={issue}>{inspectionMessages[issue]}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <SeriesProjection
            key={detail.id}
            locale={locale}
            draftId={detail.id}
            draftVersion={detail.version}
            onUnauthorized={onUnauthorized}
          />
          {!discard && (
            <EditSeriesDraft
              key={detail.id + ":" + detail.version}
              locale={locale}
              draft={detail}
              onUnauthorized={onUnauthorized}
              onLockChange={setEditLocked}
              onUpdated={() => {
                detailGeneration.current++;
                setDetail(null);
                setInspection(null);
                setItems([]);
                setCursor(null);
                setLoaded(false);
                setDiscardMessage(
                  es
                    ? "Borrador actualizado. Vuelve a consultar la lista."
                    : "Draft updated. Reload the list.",
                );
              }}
            />
          )}
          <p>
            {es
              ? "La activación aún no está disponible."
              : "Activation is not yet available."}
          </p>
          {!discard && !editLocked && (
            <button
              type="button"
              onClick={() => {
                if (globalThis.crypto?.randomUUID)
                  setDiscard({
                    id: detail.id,
                    requestKey: globalThis.crypto.randomUUID(),
                    baseVersion: detail.version,
                    sent: false,
                  });
              }}
            >
              {es ? "Descartar borrador" : "Discard draft"}
            </button>
          )}
          {discard && (
            <div>
              <p>
                {es
                  ? "¿Descartar este borrador inactivo? Se eliminará su contenido del registro activo."
                  : "Discard this inactive draft? Its content will be removed from the active record."}
              </p>
              <button
                type="button"
                disabled={discardBusy}
                onClick={() => void discardDraft()}
              >
                {discard.sent
                  ? es
                    ? "Reintentar"
                    : "Retry"
                  : es
                    ? "Confirmar descarte"
                    : "Confirm discard"}
              </button>
              {!discard.sent && (
                <button
                  type="button"
                  disabled={discardBusy}
                  onClick={() => setDiscard(null)}
                >
                  {es ? "Volver" : "Back"}
                </button>
              )}
            </div>
          )}
          <button
            type="button"
            disabled={!!discard || editLocked}
            onClick={close}
          >
            {es ? "Cerrar" : "Close"}
          </button>
        </section>
      )}
    </section>
  );
}
