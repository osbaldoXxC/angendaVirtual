import type { createMobileSession } from "../session/mobile-session";
import {
  offlineEditableTextFields,
  type QueuedOwnedAction,
} from "./sync-coordinator";

export type OfflineApproval = Extract<
  QueuedOwnedAction,
  { action: "prepareApproval" }
>;
type Session = ReturnType<typeof createMobileSession>;
const id =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function readApprovalPreview(
  session: Session,
  draft: OfflineApproval,
) {
  const response = await session.read(
    `/api/v1/change-requests/${draft.requestId}`,
  );
  if (!response?.ok) return null;
  const request = await response.json();
  if (
    request?.id !== draft.requestId ||
    request.appointmentId !== draft.appointmentId ||
    request.role !== "OWNER" ||
    request.ownerId !== draft.ownerId ||
    request.status !== "PENDING" ||
    request.versionMatches !== true ||
    request.baseVersion !== draft.baseVersion
  )
    return null;

  const changes = offlineEditableTextFields.flatMap((field) => {
    const proposed = request.patch?.[field];
    const current = request.current?.[field];
    return typeof proposed === "string" && typeof current === "string"
      ? [{ field, current, proposed }]
      : [];
  });
  return changes.length ? changes : null;
}

export async function startOnlineApproval(
  session: Session,
  draft: OfflineApproval,
  requestKey: string,
) {
  const response = await session.write(
    `/api/v1/approval/${draft.requestId}/start`,
    { requestKey },
  );
  if (response?.status !== 202) return null;
  const challenge = await response.json();
  return typeof challenge?.challengeId === "string" &&
    id.test(challenge.challengeId)
    ? (challenge.challengeId as string)
    : null;
}

export async function confirmOnlineApproval(
  session: Session,
  draft: OfflineApproval,
  input: {
    challengeId: string;
    requestKey: string;
    code: string;
  },
) {
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(input.code)) return "invalid";
  const response = await session.write(
    `/api/v1/approval/${draft.requestId}/approve`,
    input,
  );
  if (response?.status === 204) return "applied";
  return response && [400, 403, 404, 409, 412].includes(response.status)
    ? "invalid"
    : "uncertain";
}
