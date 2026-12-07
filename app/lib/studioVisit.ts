// 🚪 Someone turns up while there's a shoot in the studio at your house.
//  • A live-in who's marked 🏠 home: 7% a shot she walks in, sees what's going on, and meets whoever is there.
//  • A neighbour: 4% a shot she knocks on the studio door and meets them — only if she's free (not at work or
//    class, or she skipped, which is rare unless you asked her to). Neighbours never walk in, and they only
//    know there's a shoot, not what's in it.
// One caller per person per shoot, and a visit is always written into everyone's chat so they all know.
import { sql } from "./db";
import { getCharacterFor } from "./characters";
import { isHome } from "./inPerson";
import { free } from "./neighbor";
import { setLink } from "./friends";

export const WALK_IN = 0.07;
export const KNOCK = 0.04;
const SKIP = /\b(skip(ping)?|ditch(ing)?|bunk(ing)?|cut(ting)?|call(ing)? in sick|take (the day|today) off)\b.{0,20}\b(work|class|school|lecture|shift|it)\b/i;

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= sql()`create table if not exists chat_studio_visits (
    id uuid primary key default gen_random_uuid(), user_id uuid not null, session_start timestamptz not null, character_id uuid not null,
    kind text not null, created_at timestamptz not null default now())`.then(() => undefined).catch(() => { ready = null; }));

const knowEachOther = async (a: string, b: string) =>
  (await sql()`select 1 from chat_character_links where (knower_id = ${a} and known_id = ${b}) or (knower_id = ${b} and known_id = ${a}) limit 1`).length > 0;

async function asked(userId: string, characterId: string): Promise<boolean> {
  const rows = await sql()`select content from velo_messages where user_id = ${userId} and character_id = ${characterId} and role = 'user' and created_at > now() - interval '4 hours' order by created_at desc limit 20`;
  return rows.some(r => SKIP.test(String(r.content || "")));
}

const say = (userId: string, characterId: string, content: string) =>
  sql()`insert into velo_messages (user_id, role, content, character_id) values (${userId}, 'user', ${content.slice(0, 1500)}, ${characterId})`;

/**
 * Called after a shot is taken. `present` = the characters in the studio; `shots` = what's been shot so far.
 * Returns the line to show in the chat (or null when nobody came). `walkIn`/`knock` are for tests.
 */
export async function studioVisitor(userId: string, present: string[], session: string, shots: string[], personName: string, walkIn = WALK_IN, knock = KNOCK): Promise<{ text: string; visitorId: string; kind: "walk-in" | "knock" } | null> {
  const wantWalk = Math.random() < walkIn, wantKnock = Math.random() < knock;
  if (!wantWalk && !wantKnock) return null;
  await ensure();
  const done = (await sql()`select character_id from chat_studio_visits where user_id = ${userId} and session_start = ${session}::timestamptz`).map(r => String(r.character_id));
  const skip = new Set([...present, ...done]);
  const rows = await sql()`select c.id, c.live_in, c.neighbor from chat_characters c where c.created_by = ${userId} and (c.owner_id is null or c.intro_status = 'accepted') and (c.live_in or c.neighbor)`;
  const pool = rows.filter(r => !skip.has(String(r.id))).sort(() => Math.random() - 0.5);
  let visitor = null as Awaited<ReturnType<typeof getCharacterFor>> | null, kind: "walk-in" | "knock" = "walk-in";
  if (wantWalk) for (const r of pool.filter(r => r.live_in)) {
    const c = await getCharacterFor(userId, String(r.id)).catch(() => null);
    if (c && await isHome(userId, c).catch(() => false)) { visitor = c; break; } // only if she's marked 🏠 home
  }
  if (!visitor && wantKnock) for (const r of pool.filter(r => r.neighbor && !r.live_in)) {
    const c = await getCharacterFor(userId, String(r.id)).catch(() => null);
    if (!c) continue;
    // Free as usual; at work or in class only if they skipped — which is rare unless they were asked to.
    const ok = (await free(userId, c).catch(() => false))
      || (await free(userId, c, true).catch(() => false) && ((await asked(userId, c.id).catch(() => false)) || Math.random() < 0.04));
    if (ok) { visitor = c; kind = "knock"; break; }
  }
  if (!visitor) return null;
  const people = (await Promise.all(present.map(id => getCharacterFor(userId, id).catch(() => null)))).filter((c): c is NonNullable<typeof c> => !!c);
  if (!people.length) return null;
  const names = people.map(p => p.name).join(" and ");
  const me = personName || "them";
  await sql()`insert into chat_studio_visits (user_id, session_start, character_id, kind) values (${userId}, ${session}::timestamptz, ${visitor.id}, ${kind})`;
  // 🤝 They meet — unless they already know each other.
  for (const p of people) if (!(await knowEachOther(visitor.id, p.id))) {
    const how = kind === "walk-in" ? "met when one walked in on a photo shoot in the studio at the house" : "met when one knocked on the studio door during a photo shoot";
    await setLink(visitor.id, p.id, "met", `You met ${p.name}: ${how}.`).catch(() => {});
    await setLink(p.id, visitor.id, "met", `You met ${visitor.name}: ${how}.`).catch(() => {});
  }
  const list = shots.filter(Boolean).slice(-6).map((s, i) => `${i + 1}. ${s}`).join(" ");
  if (kind === "walk-in") {
    await say(userId, visitor.id, `🧍 You live here, and you just walked into the studio while ${me} was in the middle of a photo shoot with ${names}. You saw exactly what was going on${list ? ` — the shots so far: ${list}` : ""} — and you met ${names} just now. React the way you really would.`);
    for (const p of people) await say(userId, p.id, `🧍 ${visitor.name}, who lives here, just walked into the studio in the middle of the shoot, saw what was going on, and you met.`);
    return { text: `🧍 ${visitor.name} (who lives here) just walked in on the shoot and met ${names}`, visitorId: visitor.id, kind };
  }
  await say(userId, visitor.id, `🧍 You knocked on the studio door at ${me}'s and they let you in for a minute — you met ${names}. You can tell they're doing some kind of photo shoot, but you didn't see what's in it or how it's going. Be a neighbour about it.`);
  for (const p of people) await say(userId, p.id, `🧍 ${visitor.name}, a neighbour, knocked on the studio door and you met. She only knows there's a shoot, not what's in it.`);
  return { text: `🧍 ${visitor.name} (a neighbour) knocked on the studio door and met ${names}`, visitorId: visitor.id, kind };
}
