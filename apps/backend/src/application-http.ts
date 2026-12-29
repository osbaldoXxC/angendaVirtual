import { createUserProfileRouter } from "./user-profile.js";
import { createAppointmentColorsRouter } from "./appointment-colors.js";
import express from "express";
import { createIdentityHttpApp } from "./identity-http.js";
import { createOwnedAgendaRouter } from "./owned-agenda-http.js";
import { createCivilSeriesDraftRouter } from "./civil-series-drafts-http.js";
import { createAppointmentChangeRequestRouter } from "./appointment-change-requests-http.js";
import {
  createTimedAppointmentRouter,
  type TimedAppointmentHttpDependencies,
} from "./timed-appointment-http.js";
import {
  createAssistantInvitationRouter,
  type InvitationHttpDependencies,
} from "./assistant-invitations-http.js";
import { createAssistantLinkRouter } from "./assistant-link-http.js";
import { createAssignmentRouter } from "./assignment-http.js";
import { createAssignedAgendaRouter } from "./assigned-agenda-http.js";
import { createSharedAgendaRouter } from "./shared-agenda-http.js";
import { createAppointmentCommentsRouter } from "./appointment-comments-http.js";
import { createReminderRouter } from "./reminder-http.js";
import { createGeneralReminderPreferencesRouter } from "./general-reminder-preferences-http.js";
import { createInternalNotificationsRouter } from "./internal-notifications-http.js";
import { createCategoriesRouter } from "./categories-http.js";
import { createCustomModalitiesRouter } from "./custom-modalities-http.js";
import { createOwnedAppointmentSearchRouter } from "./owned-appointment-search-http.js";
import { createAvailabilityRouter } from "./availability-http.js";
import { createTolerantSearchRouter } from "./tolerant-search-http.js";
import { createPushDevicesRouter } from "./push-devices-http.js";
import { createApprovalRouter } from "./approval-http.js";
import { createSyncRouter } from "./sync-http.js";
import { createMlCoordinatorRouter } from "./ml-coordinator-http.js";

type IdentityDependencies = Parameters<typeof createIdentityHttpApp>[0];

/** Application factory only: the caller controls startup and supplies every
 * infrastructure dependency. Without a recoverability verifier writes fail closed. */
export function createApplicationHttpApp(deps: {
  identity: IdentityDependencies;
  appointments: Omit<TimedAppointmentHttpDependencies, "channel">;
  invitationDelivery?: InvitationHttpDependencies["delivery"];
  pushDevices?: { encryptionKey: Uint8Array; digestKey: Uint8Array };
  approval?: Parameters<typeof createApprovalRouter>[0]["service"];
  mlTextRuntime?: NonNullable<
    Parameters<typeof createMlCoordinatorRouter>[0]["textRuntime"]
  >;
}) {
  const app = express();
  app.disable("x-powered-by");
  app.enable("case sensitive routing");
  if (deps.mlTextRuntime)
    app.use(
      "/api/v1/ml",
      createMlCoordinatorRouter({
        prisma: deps.appointments.prisma,
        clock: deps.appointments.clock,
        channel: deps.identity.channel,
        textRuntime: deps.mlTextRuntime,
      }),
    );
  if (deps.identity.channel.kind === "mobile")
    app.use(
      "/api/v1/sync",
      createSyncRouter({
        prisma: deps.appointments.prisma,
        clock: deps.appointments.clock,
        channel: deps.identity.channel,
      }),
    );
  if (deps.approval)
    app.use(
      "/api/v1/approval",
      createApprovalRouter({
        channel: deps.identity.channel,
        service: deps.approval,
      }),
    );
  app.use(
    "/api/v1/civil-series-drafts",
    createCivilSeriesDraftRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/appointments",
    createOwnedAgendaRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/appointments",
    createAppointmentCommentsRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/appointments",
    createTimedAppointmentRouter({
      ...deps.appointments,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/change-requests",
    createAppointmentChangeRequestRouter({
      ...deps.appointments,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/assistant-invitations",
    createAssistantInvitationRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
      delivery: deps.invitationDelivery,
    }),
  );
  app.use(
    "/api/v1/assistant-links",
    createAssistantLinkRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/assignments",
    createAssignmentRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/reminders",
    createReminderRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  if (deps.identity.channel.kind === "web")
    app.use(
      "/api/v1/profile",
      createUserProfileRouter({
        prisma: deps.appointments.prisma,
        clock: deps.appointments.clock,
        channel: deps.identity.channel,
      }),
    );
  app.use(
    "/api/v1/appointment-colors",
    createAppointmentColorsRouter({
      ...deps.appointments,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/reminder-preferences",
    createGeneralReminderPreferencesRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/notifications",
    createInternalNotificationsRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  if (deps.identity.channel.kind === "mobile" && deps.pushDevices) {
    app.use(
      "/api/v1/push-devices",
      createPushDevicesRouter({
        prisma: deps.appointments.prisma,
        clock: deps.appointments.clock,
        channel: deps.identity.channel,
        ...deps.pushDevices,
      }),
    );
  }
  app.use(
    "/api/v1/custom-modalities",
    createCustomModalitiesRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/categories",
    createCategoriesRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/appointment-search/tolerant",
    createTolerantSearchRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/appointment-search",
    createOwnedAppointmentSearchRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/availability",
    createAvailabilityRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/assigned-appointments",
    createAssignedAgendaRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(
    "/api/v1/shared-agendas",
    createSharedAgendaRouter({
      prisma: deps.appointments.prisma,
      clock: deps.appointments.clock,
      channel: deps.identity.channel,
    }),
  );
  app.use(createIdentityHttpApp(deps.identity));
  return app;
}
