// 🏐 Her practices and events (team practice, choir, a weekly game night, a gallery opening…).
// Each has a start and an end and is either sporadic — now and then, no fixed day — or recurring
// on set days each week. She knows them: where she is right now, what's coming up today, and what
// her week looks like, so she texts and plans like it.
import { sql } from "./db";
import { scrub } from "./secrets";
import { zonedParts } from "./localTime";
import { DAYS, clock12, dayList } from "./work";

export type Activity = { id?: string; kind: "practice" | "event"; name: string; start: string; end: string; recurring: boolean; days: number[] };
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const mins = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
export const MAX_ACTIVITIES = 20;

/** What a card sends, made safe: a name, valid times, and — only when it's recurring — real days. */
export function cleanActivities(raw: unknown): Activity[] {
  const out: Activity[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const name = scrub(String(o.name ?? "").replace(/\s+/g, " ").trim()).slice(0, 80);
    if (!name) continue;
    const start = HHMM.test(String(o.start)) ? String(o.start) : "", end = HHMM.test(String(o.end)) ? String(o.end) : "";
    const recurring = o.recurring === true;
    const days = recurring ? [...new Set((Array.isArray(o.days) ? o.days : []).map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
    out.push({ kind: o.kind === "event" ? "event" : "practice", name, start: start && end ? start : "", end: start && end ? end : "", recurring: recurring && days.length > 0, days: recurring ? days : [] });
    if (out.length >= MAX_ACTIVITIES) break;
  }
  return out;
}

export async function listActivities(characterId: string): Promise<Activity[]> {
  const rows = await sql()`select id, kind, name, start_time, end_time, recurring, days from chat_activities where character_id = ${characterId} order by position, name`;
  return rows.map(r => ({ id: String(r.id), kind: r.kind === "event" ? "event" : "practice", name: String(r.name), start: String(r.start_time || ""), end: String(r.end_time || ""), recurring: !!r.recurring, days: Array.isArray(r.days) ? r.days.map(Number) : [] }));
}

/** Replaces her whole list with what the card sent. */
export async function saveActivities(characterId: string, raw: unknown): Promise<Activity[]> {
  const items = cleanActivities(raw);
  await sql()`delete from chat_activities where character_id = ${characterId}`;
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    await sql()`insert into chat_activities (character_id, kind, name, start_time, end_time, recurring, days, position)
      values (${characterId}, ${a.kind}, ${a.name}, ${a.start}, ${a.end}, ${a.recurring}, ${a.days}, ${i})`;
  }
  return listActivities(characterId);
}

const span = (a: Activity) => (a.start && a.end ? `${clock12(a.start)}–${clock12(a.end)}` : "");

/** What she knows about them, for her prompt: right now, later today, and the shape of her week. */
export async function activitiesNote(characterId: string, zone: string, now = Date.now()): Promise<string> {
  const items = await listActivities(characterId).catch(() => [] as Activity[]);
  if (!items.length) return "";
  const p = zonedParts(now, zone), today = DAYS.indexOf(p.weekday), t = p.hour * 60 + p.minute;
  const lines = items.map(a => `• ${a.name} (${a.kind})${a.recurring ? ` — every ${dayList(a.days)}` : " — now and then, no fixed day"}${span(a) ? `, ${span(a)}` : ""}`);
  const now1 = items.find(a => a.recurring && a.days.includes(today) && a.start && a.end && t >= mins(a.start) && t < mins(a.end));
  const later = items.filter(a => a.recurring && a.days.includes(today) && a.start && t < mins(a.start));
  return [
    `YOUR PRACTICES AND EVENTS (part of your life — bring them up naturally when it fits, don't recite them):\n${lines.join("\n")}`,
    now1 ? `RIGHT NOW YOU'RE AT ${now1.name.toUpperCase()} (until ${clock12(now1.end)}): you can still text, but short and distracted — say where you are when it fits.` : "",
    later.length ? `LATER TODAY: ${later.map(a => `${a.name} at ${clock12(a.start)}`).join("; ")}.` : "",
  ].filter(Boolean).join("\n");
}
