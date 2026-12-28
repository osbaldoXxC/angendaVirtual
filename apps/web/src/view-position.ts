import { createContext } from "react";

// Only navigation choices survive a tab lock. Never store results or forms here.
export type ViewPosition = {
  calendar?: { mode: "day" | "week" | "month"; anchor: Date };
  team?: "requests" | "links" | "invitations";
  alerts?: "inbox" | "reminders";
  filter?: "all" | "unread";
  settings?:
    | "profile"
    | "general"
    | "appearance"
    | "reminders"
    | "catalogs"
    | "security";
};
export const ViewPositionContext = createContext<ViewPosition | null>(null);
