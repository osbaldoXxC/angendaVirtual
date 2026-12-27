import { lazy } from "react";

const team = () => import("./Collaboration");
const shared = () => import("./SharedAgenda");
const inbox = () => import("./NotificationInbox");
export const Collaboration = lazy(async () => ({
  default: (await team()).Collaboration,
}));
export const SharedAgenda = lazy(async () => ({
  default: (await shared()).SharedAgenda,
}));
export const NotificationInbox = lazy(async () => ({
  default: (await inbox()).NotificationInbox,
}));

// Dynamic imports share the browser's module map with the lazy components.
export const preloadSections = () =>
  Promise.allSettled([team(), shared(), inbox()]);
