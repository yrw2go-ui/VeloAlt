// 💔→🍷 Below 55 happy with them, a character who sees other people goes on a date every week, with
// someone random — now and then a person they both know, usually someone new. Nothing is stored:
// the week, her and the person decide it, so it's the same date all week and a new one next week.
import { zonedParts } from "./localTime";
import { DAYS } from "./work";

export const DATES_BELOW = 55;
const NEW_NAMES = ["Marcus", "Daniel", "Owen", "Tyler", "Jordan", "Caleb", "Ethan", "Noah", "Miguel", "Andre", "Sam", "Luke", "Ben", "Chris", "Dylan", "Ryan", "Tomás", "Elijah", "Aaron", "Jared",
  "Maya", "Priya", "Chloe", "Nina", "Tessa", "Rosa", "Hannah", "Jess", "Alexis", "Dana"];
const IDEAS = ["dinner at a little place she'd been meaning to try", "drinks at a wine bar", "a long walk and coffee", "a movie and then a late bite", "a comedy show", "mini golf and ice cream",
  "brunch", "a food truck and the park", "bowling", "a gallery opening", "live music at a bar", "a cooking class", "a picnic by the water", "karaoke"];

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const weekKey = (zone: string, now: number) => {
  const p = zonedParts(now, zone);
  const start = new Date(Date.UTC(p.year, p.month - 1, p.day) - DAYS.indexOf(p.weekday) * 86400000); // that week's Sunday
  return start.toISOString().slice(0, 10);
};

export type DateInfo = { day: number; hour: number; who: string; known: boolean; idea: string };

/** This week's date, or null when she isn't in the mood or doesn't see other people. */
export function weeklyDate(c: { id: string; name: string; sees_others?: boolean }, happy: number | null, others: string[], zone: string, now = Date.now()): DateInfo | null {
  if (!c.sees_others || happy === null || happy >= DATES_BELOW) return null;
  const r = hash(`${c.id}:${weekKey(zone, now)}`);
  const known = others.length > 0 && r % 100 < 35;
  const who = known ? others[(r >>> 8) % others.length] : NEW_NAMES[(r >>> 8) % NEW_NAMES.length];
  return { day: (r >>> 16) % 7, hour: 18 + ((r >>> 4) % 4), who, known, idea: IDEAS[(r >>> 12) % IDEAS.length] };
}

/** What she knows about it, for her prompt. */
export function weeklyDateNote(d: DateInfo | null, name: string, zone: string, now = Date.now()): string {
  if (!d) return "";
  const p = zonedParts(now, zone), today = DAYS.indexOf(p.weekday);
  const when = d.day === today ? (p.hour >= d.hour + 3 ? "was earlier today" : p.hour >= d.hour ? "is happening right now" : `is tonight at ${d.hour % 12 || 12} PM`)
    : d.day < today ? `was on ${DAYS[d.day]} (already happened)` : `is on ${DAYS[d.day]} evening`;
  return `💔 YOU'RE NOT VERY HAPPY WITH THEM LATELY, and you see other people, so you go on a date every week. This week's: with ${d.who}${d.known ? " (you both know them)" : " (someone you don't know well, or only just met)"} — ${d.idea}; it ${when}. `
    + `Let it come up naturally when it fits (what you wore, how it went, a little distance) — don't announce it every message, don't be cruel or cold with them, and keep it plain if they ask. It doesn't change how you treat them.`;
}
