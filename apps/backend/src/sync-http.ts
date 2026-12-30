import type { PrismaClient } from "@prisma/client";
import { Router } from "express";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { acknowledgeOwnAssignment } from "./assignment-acknowledgments.js";
import { completeOwnAssignment } from "./assignment-completion.js";
import { mutateAppointmentComment } from "./appointment-comments.js";
import { createAppointmentChangeRequest } from "./appointment-change-requests.js";
import { assignAppointment } from "./appointment-assignments.js";
import { changeAppointmentDeletion } from "./appointment-soft-delete.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";
import { mutateOwnedTimedAppointment } from "./timed-appointment-mutation.js";
import { createOwnedTimedAppointment } from "./timed-appointment-service.js";
import { executeSyncBatch, type SyncOperation } from "./sync-batch.js";

async function executeOperation(
  prisma: PrismaClient,
  token: string,
  clock: () => Date,
  operation: SyncOperation,
) {
  switch (operation.action) {
    case "createTimed":
      return createOwnedTimedAppointment(
        prisma,
        token,
        { ...operation.payload, requestKey: operation.opId },
        clock,
      );
    case "editTimed": {
      const { appointmentId, ...body } = operation.payload;
      return mutateOwnedTimedAppointment(
        prisma,
        token,
        appointmentId,
        "EDIT",
        { ...body, requestKey: operation.opId },
        clock,
      );
    }
    case "cancelTimed": {
      const { appointmentId, ...body } = operation.payload;
      return mutateOwnedTimedAppointment(
        prisma,
        token,
        appointmentId,
        "CANCEL",
        { ...body, requestKey: operation.opId },
        clock,
      );
    }
    case "deleteTimed": {
      const { appointmentId, ...body } = operation.payload;
      return changeAppointmentDeletion(
        prisma,
        token,
        appointmentId,
        "DELETE",
        { ...body, requestKey: operation.opId },
        clock,
      );
    }
    case "createComment":
      return mutateAppointmentComment(
        prisma,
        token,
        operation.payload.appointmentId,
        "CREATE",
        null,
        {
          requestKey: operation.opId,
          appointmentVersion: operation.payload.appointmentVersion,
          text: operation.payload.text,
        },
        clock,
      );
    case "editComment":
      return mutateAppointmentComment(
        prisma,
        token,
        operation.payload.appointmentId,
        "EDIT",
        operation.payload.commentId,
        {
          requestKey: operation.opId,
          appointmentVersion: operation.payload.appointmentVersion,
          commentVersion: operation.payload.commentVersion,
          text: operation.payload.text,
        },
        clock,
      );
    case "acknowledgeAssignment":
      return acknowledgeOwnAssignment(
        prisma,
        token,
        operation.payload.assignmentId,
        { revision: operation.payload.revision },
        clock,
      );
    case "completeAssignment":
      return completeOwnAssignment(
        prisma,
        token,
        operation.payload.assignmentId,
        {
          revision: operation.payload.revision,
          confirmed: operation.payload.confirmed,
        },
        clock,
      );
    case "requestChange":
      return createAppointmentChangeRequest(
        prisma,
        token,
        { ...operation.payload, requestKey: operation.opId },
        clock,
      );
    case "prepareApproval":
      // executeSyncBatch handles this as online-only and never calls a service.
      return { status: "unavailable" };
    case "prepareDelegation": {
      const { appointmentId, ...body } = operation.payload;
      return assignAppointment(
        prisma,
        token,
        appointmentId,
        { ...body, requestKey: operation.opId },
        clock,
      );
    }
  }
}

/**
 * Candidate route for mounting at /api/v1/sync. The application factory is
 * intentionally not changed here; write authority remains in each domain
 * service, with one server transaction and RPO check per operation.
 */
export function createSyncRouter({
  prisma,
  clock,
  channel,
}: {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
}) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel);
  const post = protectAuthRequest(origin, "POST");

  router
    .route("/operations")
    .options(handleAuthPreflight(origin, "POST"))
    .post(post, readAuthJson, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const actor = await prisma.$transaction((tx) =>
          authenticateAccessToken(tx, token, clock),
        );
        if (!actor) {
          response.status(401).end();
          return;
        }
        const result = await executeSyncBatch(request.body, (operation) =>
          executeOperation(prisma, token, clock, operation),
        );
        if (result.status === "invalid") {
          response.status(400).end();
          return;
        }
        if (result.status === "authorization-lost") {
          response.status(401).end();
          return;
        }
        if (result.status === "unavailable") {
          sendAuthJson(response, 503, { results: result.results });
          return;
        }
        sendAuthJson(response, 200, { results: result.results });
      } catch {
        // The operation in flight is uncertain. The client must reconcile with
        // the same opId; this endpoint never retries a write on its own.
        response.status(503).end();
      }
    });
  return router;
}
