// 📅 The To-do list on the Today tab: every upcoming event — ones you add yourself (with any characters
// in them) and the plans you and a character made in chat — with the date it's on and who's in it.
import { sql } from "./db";
import { scrub } from "./secrets";
import { castingEvents } from "./casting";

export type Who = { id: string; name: string; portrait: string | null };
export type Ev = { id: string; source: "event" | "plan"; title: string; details: string; day: string; time: string; who: Who[]; shoot?: boolean };
export type EvForm = { title?: unknown; details?: unknown; day?: unknown; time?: unknown; characterIds?: unknown };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const UUID = /^[0-9a-f-]{36}$/i;

function parse(f: EvForm): { title: string; details: string; day: string; time: string; ids: string[] } {
  const title = scrub(String(f.title || "").replace(/\s+/g, " ").trim()).slice(0, 120);
  const details = scrub(String(f.details || "").replace(/\s+/g, " ").trim()).slice(0, 600);
  const day = String(f.day || "").trim();
  const time = String(f.time || "").trim();
  if (!title) throw new Error("Give the event a name.");
  if (!DAY.test(day) || Number.isNaN(Date.parse(day))) throw new Error("Pick the date it's on.");
  if (time && !TIME.test(time)) throw new Error("That time isn't valid.");
  const ids = [...new Set((Array.isArray(f.characterIds) ? f.characterIds : []).map(String).filter(x => UUID.test(x)))].slice(0, 8);
  return { title, details, day, time, ids };
}

async function whoOf(userId: string, ids: string[]): Promise<Map<string, Who>> {
  if (!ids.length) return new Map();
  const rows = await sql()`select c.id, c.name, f.url as portrait from chat_characters c left join velo_files f on f.id = c.portrait_file_id
    where c.id = any(${ids}::uuid[]) and (c.owner_id is null or (c.owner_id = ${userId} and c.intro_status = 'accepted'))`;
  return new Map(rows.map(r => [String(r.id), { id: String(r.id), name: String(r.name), portrait: r.portrait ? String(r.portrait) : null }]));
}

/** Everything coming up from `today` on, soonest first. */
export async function upcoming(userId: string, today: string): Promise<Ev[]> {
  const evs = await sql()`select id, title, details, day::text as day, at_time, character_ids from todo_events where user_id = ${userId} and day >= ${today}::date order by day, at_time limit 200`;
  const plans = await sql()`select id, title, details, day::text as day, at_time, character_id from chat_plans where user_id = ${userId} and status = 'planned' and day >= ${today}::date order by day limit 100`;
  const who = await whoOf(userId, [...new Set([...evs.flatMap(e => (e.character_ids as string[]) || []), ...plans.map(p => String(p.character_id))].map(String))]);
  const out: Ev[] = [
    ...evs.map(e => ({ id: String(e.id), source: "event" as const, title: String(e.title), details: String(e.details || ""), day: String(e.day), time: String(e.at_time || ""), who: ((e.character_ids as string[]) || []).map(i => who.get(String(i))).filter((x): x is Who => !!x) })),
    ...plans.map(p => ({ id: String(p.id), source: "plan" as const, title: String(p.title), details: String(p.details || ""), day: String(p.day), time: String(p.at_time || ""), who: [who.get(String(p.character_id))].filter((x): x is Who => !!x) })),
  ];
  const shoots = await castingEvents(evs.map(e => String(e.id))).catch(() => new Set<string>());
  for (const o of out) if (o.source === "event" && shoots.has(o.id)) o.shoot = true;
  return out.sort((a, b) => (a.day + (a.time || "99:99")).localeCompare(b.day + (b.time || "99:99")));
}

export async function addEvent(userId: string, f: EvForm): Promise<void> {
  const e = parse(f);
  const [{ n }] = await sql()`select count(*)::int as n from todo_events where user_id = ${userId} and day >= current_date - 1`;
  if (n >= 200) throw new Error("That's a lot of events — delete a few first.");
  const keep = [...(await whoOf(userId, e.ids)).keys()];
  await sql()`insert into todo_events (user_id, title, details, day, at_time, character_ids) values (${userId}, ${e.title}, ${e.details}, ${e.day}::date, ${e.time}, ${keep}::uuid[])`;
}

/** Edits one. An event can change anything, including who's in it; a plan made in chat changes its name, details, day and time. */
export async function updateEvent(userId: string, source: unknown, id: string, f: EvForm): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const e = parse(f);
  if (source === "plan") {
    const r = await sql()`update chat_plans set title = ${e.title}, details = ${e.details}, day = ${e.day}::date, at_time = ${e.time} where id = ${id} and user_id = ${userId} and status = 'planned' returning id`;
    return r.length > 0;
  }
  const keep = [...(await whoOf(userId, e.ids)).keys()];
  const r = await sql()`update todo_events set title = ${e.title}, details = ${e.details}, day = ${e.day}::date, at_time = ${e.time}, character_ids = ${keep}::uuid[] where id = ${id} and user_id = ${userId} returning id`;
  return r.length > 0;
}

/** Removes an event; a plan made in chat is called off instead. */
export async function deleteEvent(userId: string, source: unknown, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  if (source === "plan") return (await sql()`update chat_plans set status = 'skipped' where id = ${id} and user_id = ${userId} and status = 'planned' returning id`).length > 0;
  return (await sql()`delete from todo_events where id = ${id} and user_id = ${userId} returning id`).length > 0;
}

/** For the chat: events you added that this character is part of. */
export async function eventsNote(userId: string, characterId: string, today: string): Promise<string> {
  const rows = await sql()`select title, details, day::text as day, at_time from todo_events where user_id = ${userId} and day >= ${today}::date and ${characterId}::uuid = any(character_ids) order by day, at_time limit 8`;
  if (!rows.length) return "";
  return "EVENTS YOU'RE PART OF (the owner added these — you know about them and can look forward to them): " + rows.map(r => `${r.day === today ? "TODAY" : r.day}${r.at_time ? ` at ${r.at_time}` : ""}: ${r.title}${r.details ? ` (${String(r.details).slice(0, 160)})` : ""}`).join("; ") + ".";
}
