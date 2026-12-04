// 👋 Introductions: now and then a character you're getting close to wants you to meet someone of
// hers — her sister, cousin, best friend, roommate or coworker (her girlfriend, if she's "kinda lesbian
// leaning"). The new person is always a woman, written by the app with a headshot from Atlas made
// FIRST; only then does the card pop up (name, age, photo). Accept → she's yours (private to you), on
// your list, and she and her introducer know each other. Up to 5 accepted introductions; then it stops.
import { after } from "next/server";
import { sql } from "./db";
import { checkPortrait, getCharacter, startPortrait, type Character } from "./characters";
import { closeness, type Closeness } from "./momentPics";
import { makeCharacter } from "./makeCharacter";
import { scrub } from "./secrets";
import { homeOf, livesNote } from "./where";
import { writeText } from "./llm";
import { brainFor } from "./whichBrain";

export const MAX_INTROS = 5;
const RANGE: Record<Closeness, [number, number] | null> = { new: null, warm: [70, 120], close: [45, 90] };
const pick = ([a, b]: [number, number]) => a + Math.floor(Math.random() * (b - a + 1));
const FAMILY = ["sister", "cousin"];

async function acceptedCount(userId: string) {
  const [r] = await sql()`select count(*)::int as n from chat_intros where user_id = ${userId} and status = 'accepted'`;
  return Number(r?.n || 0);
}

/** One more chat exchange with her. If it's time (and there's room), an introduction starts and its kind is returned. */
export async function tickIntro(userId: string, ch: Character, adult: boolean): Promise<string | null> {
  const level = await closeness(userId, ch);
  const range = RANGE[level];
  if (!range || (await acceptedCount(userId)) >= MAX_INTROS) return null;
  const [open] = await sql()`select 1 from chat_intros where user_id = ${userId} and status in ('making', 'portrait', 'ready') limit 1`;
  if (open) return null;
  const [r] = await sql()`insert into chat_relationships (user_id, character_id, intro_count, intro_at) values (${userId}, ${ch.id}, 1, ${pick(range)})
    on conflict (user_id, character_id) do update set intro_count = chat_relationships.intro_count + 1, intro_at = coalesce(chat_relationships.intro_at, ${pick(range)})
    returning intro_count, intro_at`;
  if (Number(r.intro_count) < Number(r.intro_at)) return null;
  await sql()`update chat_relationships set intro_count = 0, intro_at = ${pick(range)} where user_id = ${userId} and character_id = ${ch.id}`;
  const kinds = ["sister", "cousin", "best friend", "roommate", "coworker", ...(adult && ch.romantic && ch.sapphic ? ["girlfriend"] : [])];
  const kind = kinds[Math.floor(Math.random() * kinds.length)];
  const [intro] = await sql()`insert into chat_intros (user_id, introducer_id, kind) values (${userId}, ${ch.id}, ${kind}) returning id`;
  // Written and pictured after her reply goes out; the card shows once the headshot is ready.
  after(() => makeIntro(userId, String(intro.id), ch, kind).catch(e => console.error("intros:", e instanceof Error ? e.message : e)));
  return kind;
}

/** For her reply: she brings it up. */
export const introNote = (kind: string) => `👋 INTRODUCTION: you'd love for them to meet your ${kind} — bring it up naturally in this reply ("you HAVE to meet my ${kind}…"), say a little about her and that you'll send her pic. Don't give her name yet; it comes with the photo.`;

/** Writes the new character (private, hidden until accepted) and starts her headshot. */
export async function makeIntro(userId: string, introId: string, ch: Character, kind: string) {
  try {
    const names = (await sql()`select name from chat_characters where owner_id is null or owner_id = ${userId}`).map(r => String(r.name));
    const fam = FAMILY.includes(kind);
    const d = await makeCharacter({
      userId,
      vibe: `${ch.name}'s ${kind}. ${fam ? `A family resemblance to ${ch.name} (${ch.appearance || "similar coloring"}) and the same hometown, but her own personality.` : `Knows ${ch.name} well, but has her own personality.`}`,
      romantic: !!ch.romantic, male: false, avoidNames: names, lives: livesNote(await homeOf(userId)),
    });
    const relation = `${ch.name}'s ${kind} — ${ch.name} introduced you`;
    const [c] = await sql()`insert into chat_characters (created_by, owner_id, intro_status, name, personality, backstory, relation, appearance, job, casual_wear, hobbies, voice, voice_name, voice_kind, romantic, romance_arc, traits, birthday, time_zone, work_attire, work_days, work_start, work_end, part_time)
      values (${userId}, ${userId}, 'pending', ${d.name}, ${d.personality}, ${d.backstory}, ${scrub(relation)}, ${d.appearance}, ${d.job}, ${d.casual_wear}, ${d.hobbies}, ${d.voice}, ${d.voice_name}, ${d.voice_kind}, ${d.romantic}, ${d.romance_arc}, ${JSON.stringify(d.traits)}::jsonb, ${d.birthday}, ${ch.time_zone || ""},
        ${d.work_attire}, ${d.work_days}::int[], ${d.work_start}, ${d.work_end}, ${d.part_time}) returning id`;
    const job = await startPortrait(d.name, d.appearance);
    await sql()`update chat_characters set portrait_job = ${job} where id = ${c.id}`;
    await sql()`update chat_intros set character_id = ${c.id}, age = ${d.age}, status = 'portrait' where id = ${introId}`;
  } catch (e) {
    await sql()`update chat_intros set status = 'failed' where id = ${introId}`;
    throw e;
  }
}

export type IntroCard = { id: string; name: string; age: number | null; kind: string; introducer: string; about: string; portrait_url: string | null };

/** Introductions from this character whose headshot is ready (checks the ones still being pictured). */
export async function readyIntros(userId: string, introducerId: string): Promise<IntroCard[]> {
  const rows = await sql()`select i.id, i.character_id, i.kind, i.age, i.status from chat_intros i where i.user_id = ${userId} and i.introducer_id = ${introducerId} and i.status in ('portrait', 'ready') order by i.created_at`;
  const out: IntroCard[] = [];
  const intro = await getCharacter(introducerId);
  for (const r of rows) {
    const c = r.character_id ? await getCharacter(String(r.character_id)) : null;
    if (!c) continue;
    if (r.status === "portrait") {
      const st = await checkPortrait(userId, c).catch(() => "working" as const);
      if (st === "failed") { await sql()`update chat_intros set status = 'failed' where id = ${r.id}`; await sql()`delete from chat_characters where id = ${c.id} and intro_status = 'pending'`; continue; }
      if (st !== "done") continue;
      await sql()`update chat_intros set status = 'ready' where id = ${r.id}`;
    }
    const fresh = await getCharacter(c.id);
    if (!fresh?.portrait_url) continue;
    out.push({ id: String(r.id), name: fresh.name, age: r.age ?? null, kind: String(r.kind), introducer: intro?.name || "", about: (fresh.personality.split(/(?<=[.!?])\s/)[0] || "").slice(0, 200), portrait_url: fresh.portrait_url });
  }
  return out;
}

/** 🛎️ Background: collect the headshots of introductions still waiting on one, so the card is ready (or the introduction cleared
 *  if the picture service lost it) without anyone having to open the introducer's chat. A few at a time. */
export async function sweepIntros(max = 5): Promise<number> {
  const rows = await sql()`select i.id, i.user_id, i.character_id from chat_intros i join users u on u.id = i.user_id
    where i.status = 'portrait' and not u.paused order by i.created_at limit ${max}`;
  let done = 0;
  for (const r of rows) {
    const c = r.character_id ? await getCharacter(String(r.character_id)) : null;
    if (!c) { await sql()`update chat_intros set status = 'failed' where id = ${r.id}`; continue; }
    const st = await checkPortrait(String(r.user_id), c).catch(() => "working" as const);
    if (st === "failed") { await sql()`update chat_intros set status = 'failed' where id = ${r.id}`; await sql()`delete from chat_characters where id = ${c.id} and intro_status = 'pending'`; continue; }
    if (st === "done") { await sql()`update chat_intros set status = 'ready' where id = ${r.id}`; done++; }
  }
  return done;
}

/** Meet her: she's on their list (private to them), and she and her introducer know each other. */
export async function acceptIntro(userId: string, introId: string): Promise<Character> {
  const [i] = await sql()`select id, introducer_id, character_id, kind from chat_intros where id = ${introId} and user_id = ${userId} and status = 'ready'`;
  if (!i?.character_id) throw new IntroError("That introduction isn't open anymore.");
  if ((await acceptedCount(userId)) >= MAX_INTROS) throw new IntroError(`You've already met ${MAX_INTROS} new people this way.`);
  await sql()`update chat_characters set intro_status = 'accepted', updated_at = now() where id = ${i.character_id} and owner_id = ${userId}`;
  const [a, b] = String(i.introducer_id) < String(i.character_id) ? [i.introducer_id, i.character_id] : [i.character_id, i.introducer_id];
  const intro = await getCharacter(String(i.introducer_id)), c = await getCharacter(String(i.character_id));
  const story = `${c?.name} is ${intro?.name}'s ${i.kind}.`;
  await sql()`insert into chat_bonds (user_id, a_id, b_id, story, kind, messages, occasions) values (${userId}, ${a}, ${b}, ${story}, ${String(i.kind)}, 200, 10)
    on conflict (user_id, a_id, b_id) do update set kind = excluded.kind, story = excluded.story`;
  await sql()`update chat_intros set status = 'accepted' where id = ${introId}`;
  return c!;
}

/** Not now: she's gone (never shown anywhere). */
export async function declineIntro(userId: string, introId: string): Promise<void> {
  const [i] = await sql()`update chat_intros set status = 'declined' where id = ${introId} and user_id = ${userId} and status in ('portrait', 'ready') returning character_id`;
  if (i?.character_id) await sql()`delete from chat_characters where id = ${i.character_id} and owner_id = ${userId} and intro_status = 'pending'`;
}
export class IntroError extends Error {}

/** 💬 Once they say yes: she says WHY she wanted them to meet (a real, specific reason from who the two of them are
 *  and what you two talk about), and the new person texts hello knowing it. Both are saved into the right chats; the
 *  introducer's line comes back so it can show at once. */
export async function introWords(userId: string, introId: string): Promise<string | null> {
  const [i] = await sql()`select introducer_id, character_id, kind from chat_intros where id = ${introId} and user_id = ${userId} and status = 'accepted'`;
  if (!i?.character_id) return null;
  const ch = await getCharacter(String(i.introducer_id)), her = await getCharacter(String(i.character_id));
  if (!ch || !her) return null;
  const [u] = await sql()`select name from users where id = ${userId}`;
  const recent = (await sql()`select role, content from velo_messages where user_id = ${userId} and character_id = ${ch.id} and not peek and content not like '🧍 %' and content not like '🎬 %' and content not like '🎥 %'
    order by created_at desc limit 14`).reverse().map(r => `${r.role === "assistant" ? ch.name : (u?.name || "Them")}: ${String(r.content).slice(0, 220)}`).join("\n");
  const bio = (c: Character) => `${c.name} — ${[c.personality, c.backstory, c.job && `job: ${c.job}`, c.hobbies && `hobbies: ${c.hobbies}`].filter(Boolean).join("; ").slice(0, 600)}`;
  const raw = await writeText(await brainFor(userId),
    `You write two short texts for a chat app, for the moment ${u?.name || "the user"} said yes to meeting ${ch.name}'s ${i.kind} ${her.name}. Reply with ONLY JSON: {"from":"...","hers":"..."}.
"from" is ${ch.name} talking to ${u?.name || "them"}, in her own voice, now that they agreed: say WHY she wanted them two to meet — one specific, believable reason that comes from who these people are and what ${ch.name} and ${u?.name || "them"} have been talking about (something ${her.name} is like or good at, something going on in their life, something they'd get along over) — never a vague "you'd get along". 1-3 short sentences, you may add one *italic action*. Name ${her.name}.
"hers" is ${her.name}'s first text to ${u?.name || "them"}, in her own voice: she knows ${ch.name} sent her, and she nods to that same reason without repeating it. 1-2 short sentences. Neither text is generic, neither says "nice to meet you" in a stock way, and no emoji unless it fits her.`,
    `${ch.name}: ${bio(ch)}\nRelationship to ${u?.name || "them"}: ${ch.relation || "close"}\n${her.name} (${ch.name}'s ${i.kind}): ${bio(her)}\n\nRECENT CHAT:\n${recent || "(none yet)"}`, 400);
  let from = "", hers = "";
  try { const j = JSON.parse((raw.match(/\{[\s\S]*\}/) || ["{}"])[0]); from = String(j.from || ""); hers = String(j.hers || ""); } catch { return null; }
  from = scrub(from.replace(/\s+/g, " ").trim().slice(0, 500)); hers = scrub(hers.replace(/\s+/g, " ").trim().slice(0, 400));
  if (from.length < 8) return null;
  await sql()`insert into velo_messages (user_id, role, content, character_id) values (${userId}, 'assistant', ${from}, ${ch.id})`;
  if (hers.length >= 4) await sql()`insert into velo_messages (user_id, role, content, character_id) values (${userId}, 'assistant', ${hers}, ${her.id})`;
  return from;
}
