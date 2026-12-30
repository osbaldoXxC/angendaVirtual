import { getWithSession } from "./http";
export type Reminder = {
  id: string;
  appointmentId: string;
  dueAt: string;
  startsAt: string;
  title: string;
  revision: number;
  owner?: string;
  alias?: string;
};
type Link = { role: "OWNER" | "ASSISTANT"; ownerId: string; alias: string };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function pages<T>(
  path: string,
  valid: (item: T) => boolean,
  current: () => boolean,
) {
  const items: T[] = [];
  const visited = new Set<string>();
  let cursor: string | null = null;
  do {
    if (!current()) throw Error();
    const response = await getWithSession(
      cursor
        ? path.replace(/\/$/, "") + "/page/" + encodeURIComponent(cursor)
        : path,
    );
    if (!response.ok) throw response.status;
    const data = await response.json();
    if (!Array.isArray(data.items) || !data.items.every(valid)) throw Error();
    items.push(...data.items);
    cursor = data.nextCursor;
    if (cursor !== null) {
      if (
        typeof cursor !== "string" ||
        !uuid.test(cursor) ||
        visited.has(cursor)
      )
        throw Error();
      visited.add(cursor);
    }
  } while (cursor);
  return items;
}
const valid = (r: Reminder) =>
  typeof r?.id === "string" &&
  uuid.test(r.id) &&
  typeof r.appointmentId === "string" &&
  uuid.test(r.appointmentId) &&
  typeof r.title === "string" &&
  typeof r.dueAt === "string" &&
  typeof r.startsAt === "string" &&
  Date.parse(r.dueAt) < Date.parse(r.startsAt) &&
  Number.isInteger(r.revision) &&
  r.revision > 0;

export async function readReminders(current: () => boolean) {
  const mine = await pages<Reminder>("/api/v1/reminders/mine", valid, current);
  const links = await pages<Link>(
    "/api/v1/assistant-links/",
    (l) =>
      l?.role === "OWNER" ||
      (l?.role === "ASSISTANT" &&
        uuid.test(l.ownerId) &&
        typeof l.alias === "string" &&
        !!l.alias.trim()),
    current,
  );
  const owners = links.filter((l) => l.role === "ASSISTANT");
  const items: Reminder[] = mine.map((r) => ({
    ...r,
    owner: undefined,
    alias: undefined,
  }));
  const available: Link[] = [];
  for (const link of owners) {
    try {
      const rows = await pages<Reminder>(
        "/api/v1/reminders/received/owner/" + link.ownerId,
        valid,
        current,
      );
      available.push(link);
      items.push(
        ...rows.map((r) => ({ ...r, owner: link.ownerId, alias: link.alias })),
      );
    } catch (error) {
      if (error !== 404) throw error;
    }
  }
  return {
    owners: available,
    items: items.sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt)),
  };
}

export function dayLabel(date: string, locale: string, now = new Date()) {
  const es = locale === "es-MX";
  const day = new Date(date);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  return day.toDateString() === now.toDateString()
    ? es
      ? "Hoy"
      : "Today"
    : day.toDateString() === tomorrow.toDateString()
      ? es
        ? "Mañana"
        : "Tomorrow"
      : es
        ? "Próximamente"
        : "Upcoming";
}

export function leadTime(item: Reminder, es: boolean) {
  const n = Math.round(
    (Date.parse(item.startsAt) - Date.parse(item.dueAt)) / 1000,
  );
  const parts = [
    Math.floor(n / 86400),
    Math.floor(n / 3600) % 24,
    Math.floor(n / 60) % 60,
    n % 60,
  ];
  const units = ["d", "h", "min", "s"];
  const duration = parts
    .map((part, i) => (part ? part + " " + units[i] : ""))
    .filter(Boolean)
    .join(" ");
  return duration + (es ? " antes" : " before");
}
