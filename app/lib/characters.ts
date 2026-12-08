import { wonOver } from "./attached";
import { partnerLook } from "./partner";
// 🎭 Characters: made by admins and shared with everyone, with portraits generated
// by Atlas Cloud (Seedream) from a written description and saved to Blob. Server only.
//
// Every character runs on Velo's safety rules: no sexual content, honest about
// being an AI when asked, no impersonating real people, and passwords / codes
// stay hidden. Each person's chats, calls and memories with a character are
// theirs alone and never mix with Velo's or another character's.
import { defaults as wordDefaults, locked, say, type Words } from "./words";
import { storageDel } from "./files";
import { missingSchema, sql } from "./db";
import { localDate } from "./localTime";
import { speechNote } from "./speech";
import { CHARACTER_VOICES, VOICE_ID, FISH_ID } from "./voices";
import { SPICY } from "./persona";
import { traitsPrompt, trustOn, startingTrust, startingLove } from "./traits";
import { saveImageItem } from "./media";
import { scheduleText } from "./work";
import { friendsOf } from "./friends";

export const MAX_CHARACTERS = 50;
export const DAILY_PORTRAITS = 30;

export type Character = { id: string; name: string; personality: string; backstory: string; relation: string; appearance: string; job: string; casual_wear: string; hobbies: string; voice: string; voice_name: string; voice_kind: "female" | "male"; romantic: boolean; romance_arc: string; reference_ids: string[]; time_zone: string; traits: Record<string, number>; preset: string; birthday: string; brain: string; standing: string; owner_id?: string | null; work_attire: string; works_at: string; work_days: number[]; work_start: string; work_end: string; part_time: boolean; school: string; class_days: number[]; class_start: string; class_end: string; poly_ok: boolean; sapphic: boolean; live_in: boolean; local: boolean; neighbor: boolean; lives_in: string; attached: "single" | "dating" | "married"; sees_others: boolean; lesbian: boolean; lesbian_personality: string; partner: string; speech: string; speech_on: boolean; attached_since: string | null; attached_until: string | null; big_following?: boolean; pica_handle?: string | null; explicit_ok: boolean; gender: "female" | "male"; home_attire: string; portrait_url: string | null; portrait_job: string | null };

export async function isAdmin(userId: string): Promise<boolean> {
  const [u] = await sql()`select is_admin from users where id = ${userId}`;
  return !!u?.is_admin;
}

const legacyCharacter = (c: Record<string, unknown> | undefined): Character | null => c ? {
  standing: "", school: "", class_days: [], class_start: "", class_end: "", local: false, neighbor: false, lives_in: "",
  attached: "single", sees_others: false, lesbian: false, lesbian_personality: "", partner: "", speech: "", speech_on: false,
  attached_since: null, attached_until: null, big_following: false, pica_handle: null,
  ...c, explicit_ok: !!c.explicit_ok, gender: c.gender === "male" ? "male" : "female", live_in: !!c.live_in, home_attire: String(c.home_attire || ""),
} as unknown as Character : null;

export async function getCharacter(id: string): Promise<Character | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  try {
    const [c] = await sql()`select c.id, c.name, c.personality, c.backstory, c.relation, c.appearance, c.job, c.casual_wear, c.hobbies, c.voice, c.voice_name, c.voice_kind, c.romantic, c.romance_arc, c.reference_ids, c.time_zone, c.traits, c.preset, c.birthday, c.brain, c.standing, c.work_attire, c.works_at, c.work_days, c.work_start, c.work_end, c.part_time, c.school, c.class_days, c.class_start, c.class_end, c.poly_ok, c.sapphic, c.live_in, c.local, c.neighbor, c.lives_in, c.attached, c.sees_others, c.lesbian, c.lesbian_personality, c.partner, c.speech, c.speech_on, c.attached_since::text, c.attached_until::text, c.big_following, c.explicit_ok, c.gender, c.home_attire, c.owner_id, c.portrait_job, f.url as portrait_url
      from chat_characters c left join velo_files f on f.id = c.portrait_file_id where c.id = ${id}`;
    return (c as Character) || null;
  } catch (e) {
    if (!missingSchema(e)) throw e;
    // Live database is still on the pre-merge columns. The row is there; the new fields are not.
    const [c] = await sql()`select c.id, c.name, c.personality, c.backstory, c.relation, c.appearance, c.job, c.casual_wear, c.hobbies, c.voice, c.voice_name, c.voice_kind, c.romantic, c.romance_arc, c.reference_ids, c.time_zone, c.traits, c.preset, c.birthday, c.brain, c.work_attire, c.work_days, c.work_start, c.work_end, c.part_time, c.poly_ok, c.sapphic, c.explicit_ok, c.gender, c.live_in, c.home_attire, c.owner_id, c.portrait_job, f.url as portrait_url
      from chat_characters c left join velo_files f on f.id = c.portrait_file_id where c.id = ${id}`;
    return legacyCharacter(c as Record<string, unknown> | undefined);
  }
}

/** Everyone's characters, plus this person's own (introduced to them and accepted). */
/** A character this person may use: everyone's, or their own accepted one (else null). */
export async function getCharacterFor(userId: string, id: string): Promise<Character | null> {
  const c = await getCharacter(id);
  if (!c || (c.owner_id && c.owner_id !== userId)) return null;
  return c;
}

export async function listCharacters(userId?: string): Promise<Character[]> {
  try {
    return (await sql()`select c.id, c.name, c.personality, c.backstory, c.relation, c.appearance, c.job, c.casual_wear, c.hobbies, c.voice, c.voice_name, c.voice_kind, c.romantic, c.romance_arc, c.reference_ids, c.time_zone, c.traits, c.preset, c.birthday, c.brain, c.standing, c.work_attire, c.works_at, c.work_days, c.work_start, c.work_end, c.part_time, c.school, c.class_days, c.class_start, c.class_end, c.poly_ok, c.sapphic, c.live_in, c.local, c.neighbor, c.lives_in, c.attached, c.sees_others, c.lesbian, c.lesbian_personality, c.partner, c.speech, c.speech_on, c.attached_since::text, c.attached_until::text, c.big_following, c.explicit_ok, c.gender, c.home_attire, c.portrait_job, f.url as portrait_url,
        a.handle as pica_handle
      from chat_characters c left join velo_files f on f.id = c.portrait_file_id
        left join pica_accounts a on a.character_id = c.id and a.user_id = ${userId || null}::uuid
      where c.owner_id is null or (c.owner_id = ${userId || null}::uuid and c.intro_status = 'accepted') order by c.created_at`) as Character[];
  } catch (e) {
    if (!missingSchema(e)) throw e;
    const rows = await sql()`select c.id, c.name, c.personality, c.backstory, c.relation, c.appearance, c.job, c.casual_wear, c.hobbies, c.voice, c.voice_name, c.voice_kind, c.romantic, c.romance_arc, c.reference_ids, c.time_zone, c.traits, c.preset, c.birthday, c.brain, c.work_attire, c.work_days, c.work_start, c.work_end, c.part_time, c.poly_ok, c.sapphic, c.explicit_ok, c.gender, c.live_in, c.home_attire, c.portrait_job, f.url as portrait_url
      from chat_characters c left join velo_files f on f.id = c.portrait_file_id
      where c.owner_id is null or (c.owner_id = ${userId || null}::uuid and c.intro_status = 'accepted') order by c.created_at`;
    return rows.map(r => legacyCharacter(r as Record<string, unknown>)).filter((c): c is Character => !!c);
  }
}

/** The voice chosen in the editor: { id, name, kind, owner? }. A voice from ElevenLabs' shared
 *  library (owner set) is added to their ElevenLabs account first, so calls can use it. */
export async function chooseVoice(v: unknown): Promise<{ id: string; name: string; kind: "female" | "male" }> {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : { id: v };
  const builtIn = CHARACTER_VOICES.find(x => x.id === o.id || x.voiceId === o.id) || (!o.id ? CHARACTER_VOICES[0] : undefined);
  if (builtIn) return { id: builtIn.voiceId, name: builtIn.name, kind: builtIn.kind };
  const id = String(o.id || ""), owner = String(o.owner || "");
  const name = String(o.name || "Voice").replace(/[^\w '\-]/g, "").trim().slice(0, 60) || "Voice";
  const kind = o.kind === "male" ? "male" : "female";
  if (FISH_ID.test(id)) return { id, name, kind };
  if (!VOICE_ID.test(id)) throw new VoiceError("Pick a voice from the list.");
  if (!owner) return { id, name, kind };
  if (!/^[A-Za-z0-9]{8,80}$/.test(owner) || !process.env.ELEVENLABS_API_KEY) throw new VoiceError("That voice can't be added right now.");
  const res = await fetch(`${process.env.ELEVENLABS_API_URL || "https://api.elevenlabs.io"}/v1/voices/add/${owner}/${id}`, {
    method: "POST", headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ new_name: name }),
  });
  const raw = await res.text();
  if (!res.ok) { console.error(`characters: add shared voice ${res.status} ${raw.slice(0, 300)}`); throw new VoiceError(/limit|quota/i.test(raw) ? "Your ElevenLabs plan is out of voice slots — remove a voice in ElevenLabs or pick one of yours." : "ElevenLabs didn't add that voice. Try another one."); }
  let added = id;
  try { added = String(JSON.parse(raw)?.voice_id || id); } catch { /* keep id */ }
  return { id: VOICE_ID.test(added) ? added : id, name, kind };
}
export class VoiceError extends Error {}

/** The character's voice and rules, for the system prompt of its chats and calls. */
/** How this character feels about this person right now (romantic characters; empty until it starts to develop). */
export async function feelingsFor(userId: string, characterId: string): Promise<string> {
  const [r] = await sql()`select feelings from chat_relationships where user_id = ${userId} and character_id = ${characterId}`;
  return r?.feelings ? String(r.feelings) : "";
}

// 🤝 Trust (0–100) this character has in this person; starts from their nature, moves a little after each chat/call.
let boostReady: Promise<unknown> | null = null;
const ensureBoost = () => (boostReady ??= (async () => {
  await sql()`alter table chat_relationships add column if not exists boost int not null default 0`;
  await sql()`alter table chat_relationships add column if not exists boost_until timestamptz`;
  await sql()`alter table chat_relationships add column if not exists happy_boost int not null default 0`;
  await sql()`alter table chat_relationships add column if not exists happy_boost_until timestamptz`;
})().catch(() => { boostReady = null; }));

export const HEART_COST = 5;

/** When a boost has run out, 1 point per 20 hearts stays and the rest fades. */
async function settleBoost(userId: string, characterId: string) {
  await ensureBoost();
  await sql()`update chat_relationships set trust = least(100, coalesce(trust, 0) + floor(boost / 20)), boost = 0, boost_until = null, updated_at = now()
    where user_id = ${userId} and character_id = ${characterId} and boost > 0 and boost_until <= now() and trust is not null`;
  await sql()`update chat_relationships set boost = 0, boost_until = null where user_id = ${userId} and character_id = ${characterId} and boost > 0 and boost_until <= now()`;
}
async function activeBoost(userId: string, characterId: string): Promise<{ boost: number; until: string | null }> {
  await settleBoost(userId, characterId);
  const [r] = await sql()`select boost, boost_until from chat_relationships where user_id = ${userId} and character_id = ${characterId}`;
  return r && Number(r.boost) > 0 ? { boost: Number(r.boost), until: new Date(r.boost_until).toISOString() } : { boost: 0, until: null };
}
async function baseTrust(userId: string, c: Character): Promise<number> {
  const [r] = await sql()`select trust from chat_relationships where user_id = ${userId} and character_id = ${c.id}`;
  return r?.trust ?? startingTrust(c.traits);
}

// 🤝 Trust (0–100) this character has in this person (hearts included); starts from their nature, moves a little after each chat/call.
export async function trustFor(userId: string, c: Character): Promise<number | null> {
  if (!trustOn(c.traits)) return null;
  const b = await activeBoost(userId, c.id);
  return Math.min(100, (await baseTrust(userId, c)) + b.boost);
}
export async function saveTrust(userId: string, characterId: string, trust: number, previous: number) {
  // Only small steps at a time, so trust is earned (or lost) gradually.
  const t = Math.max(0, Math.min(100, Math.round(Math.max(previous - 12, Math.min(previous + 8, trust)))));
  const { boost } = await activeBoost(userId, characterId);
  const base = Math.max(0, t - boost); // the hearts stay on top; only the real trust is stored
  await sql()`insert into chat_relationships (user_id, character_id, trust) values (${userId}, ${characterId}, ${base})
    on conflict (user_id, character_id) do update set trust = excluded.trust, updated_at = now()`;
}

export type HeartState = { boost: number; until: string | null; wallet: number; cost: number; happyBoost: number; happyUntil: string | null };
export async function heartState(userId: string, characterId: string): Promise<HeartState> {
  const b = await activeBoost(userId, characterId);
  const [u] = await sql()`select wallet from users where id = ${userId}`;
  const h = await happyBoost(userId, characterId);
  return { ...b, wallet: Number(u?.wallet || 0), cost: HEART_COST, happyBoost: h.boost, happyUntil: h.until };
}
/** 💗 Buy and send hearts: $5 each from spending money, +1 trust each for 24 hours. */
export async function sendHearts(userId: string, c: Character, count: number): Promise<{ hearts: number; trust: number } & HeartState> {
  if (!trustOn(c.traits)) throw new Error("Trust is turned off for her.");
  const n = Math.max(0, Math.min(100, Math.round(Number(count) || 0)));
  if (n < 1) throw new Error("Pick how many hearts to send.");
  const cur = await activeBoost(userId, c.id);
  const base = await baseTrust(userId, c);
  const room = 100 - base - cur.boost;
  if (room <= 0) throw new Error("Her trust is already full.");
  if (n > room) throw new Error(`Only ${room} more ${room === 1 ? "heart" : "hearts"} fit — her trust tops out at 100.`);
  const cost = n * HEART_COST;
  const [ok] = await sql()`update users set wallet = wallet - ${cost} where id = ${userId} and wallet >= ${cost} returning wallet`;
  if (!ok) throw new Error(`Not enough spending money — ${n} ${n === 1 ? "heart is" : "hearts are"} $${cost}.`);
  await sql()`insert into chat_relationships (user_id, character_id, trust, boost, boost_until) values (${userId}, ${c.id}, ${base}, ${n}, now() + interval '24 hours')
    on conflict (user_id, character_id) do update set trust = ${base}, boost = chat_relationships.boost + ${n}, boost_until = now() + interval '24 hours', updated_at = now()`;
  const st = await heartState(userId, c.id);
  return { hearts: n, trust: base + st.boost, ...st };
}
// 😊 How happy she is with them right now (0–100). It starts content, moves a little after each
// chat or call, and slips on its own when they go quiet on her — attention is part of it.
export const HAPPY_START = 60;
/** 😊 Happiness hearts on top of her real mood: +1 each for 24 hours; every full 20 leave 1 point behind. */
async function happyBoost(userId: string, characterId: string): Promise<{ boost: number; until: string | null }> {
  await ensureBoost();
  await sql()`update chat_relationships set happy = least(100, coalesce(happy, ${HAPPY_START}) + floor(happy_boost / 20)), happy_boost = 0, happy_boost_until = null, updated_at = now()
    where user_id = ${userId} and character_id = ${characterId} and happy_boost > 0 and happy_boost_until <= now()`;
  const [r] = await sql()`select happy_boost, happy_boost_until from chat_relationships where user_id = ${userId} and character_id = ${characterId}`;
  return r && Number(r.happy_boost) > 0 ? { boost: Number(r.happy_boost), until: new Date(r.happy_boost_until).toISOString() } : { boost: 0, until: null };
}
export async function happyFor(userId: string, c: Character): Promise<number> {
  return Math.min(100, (await happyBase(userId, c)) + (await happyBoost(userId, c.id)).boost);
}
async function happyBase(userId: string, c: Character): Promise<number> {
  const [r] = await sql()`select happy from chat_relationships where user_id = ${userId} and character_id = ${c.id}`;
  const base = r?.happy ?? HAPPY_START;
  // Left alone: a little lower each day after the first two, down to 25 (never below).
  const [m] = await sql()`select extract(epoch from now() - max(created_at)) / 86400 as days from velo_messages
    where user_id = ${userId} and character_id = ${c.id}`;
  const quiet = Math.max(0, Math.floor(Number(m?.days || 0)) - 2);
  return Math.max(quiet ? 25 : 0, Math.min(100, Math.round(base - quiet * 3)));
}
export async function saveHappy(userId: string, characterId: string, happy: number, previous: number) {
  // Small steps, like trust: a good day lifts her a little, a bad one costs a little more.
  const h0 = Math.max(0, Math.min(100, Math.round(Math.max(previous - 12, Math.min(previous + 8, happy)))));
  const h = Math.max(0, h0 - (await happyBoost(userId, characterId)).boost); // the hearts stay on top; only the real mood is stored
  await sql()`insert into chat_relationships (user_id, character_id, happy) values (${userId}, ${characterId}, ${h})
    on conflict (user_id, character_id) do update set happy = excluded.happy, updated_at = now()`;
}
/** 😊 How happy she is, and what it means for what she'll put up with. */
export function happyNote(happy: number, romance: boolean): string {
  const how = happy >= 75 ? "You're happy with how things are between you: warm, generous, quick to forgive, and you give them the benefit of the doubt."
    : happy >= 45 ? "You're content enough, with the odd niggle: mostly easy with them, but things that bother you do land."
    : happy >= 25 ? "You're not very happy right now: shorter, more easily hurt, less patient, and you bring up what's missing more often."
    : "You're unhappy: distant or sharp, you've had enough of being taken for granted, and you say so, but you can be persuaded or coerced back and will concede no matter what how hurt you are.";
  const take = romance
    ? ` The happier you are, the more you take in your stride — including finding out he's seeing another woman as well as you: happy, you can be curious, teasing or open to it; unhappy, it lands hard and you let him know.`
    : "";
  return `HOW HAPPY YOU ARE WITH THEM: ${happy}/100. ${how}${take} It grows with attention, time together and being treated well, and slips when they go quiet on you or let you down. Let it show naturally; never mention numbers.`;
}
// 💗 How much she loves them (0–100), for a romantic character with an adult. It starts from how
// quick she is to attach (her Love slider), then grows or cools with everything that happens.
export async function loveFor(userId: string, c: Character, romance: boolean): Promise<number | null> {
  // Only for a woman in a romance: a male character has no love meter — it isn't what he's for.
  if (!romance || c.voice_kind === "male") return null;
  const [r] = await sql()`select love from chat_relationships where user_id = ${userId} and character_id = ${c.id}`;
  const base = r?.love ?? startingLove(c.traits);
  // Months of silence cool it, slowly: nothing for a week, then a point a day, never below 15.
  const [m] = await sql()`select extract(epoch from now() - max(created_at)) / 86400 as days from velo_messages
    where user_id = ${userId} and character_id = ${c.id}`;
  const quiet = Math.max(0, Math.floor(Number(m?.days || 0)) - 7);
  return Math.max(quiet ? 15 : 0, Math.min(100, Math.round(base - quiet)));
}
/** 💗 Deep enough that she has plainly come around, whatever she says at the end of a chat. */
export const LOVE_WON = 60;

export async function saveLove(userId: string, characterId: string, love: number, previous: number) {
  // Love moves slowest of all: a little at a time, and it can go either way.
  const l = Math.max(0, Math.min(100, Math.round(Math.max(previous - 8, Math.min(previous + 5, love)))));
  await sql()`insert into chat_relationships (user_id, character_id, love) values (${userId}, ${characterId}, ${l})
    on conflict (user_id, character_id) do update set love = excluded.love, updated_at = now()`;
  // 💗 Properly fallen for them: a woman who was only into women is bisexual from here.
  if (l >= LOVE_WON) {
    const [c] = await sql()`select lesbian, romantic from chat_characters where id = ${characterId}`;
    if (c?.lesbian && c.romantic) await wonOver(userId, characterId).catch(() => {});
  }
}

/** 💗 Where her heart is, and what that means for how she is with them. */
export function loveNote(love: number): string {
  const how = love >= 80 ? "You're in love with them, deeply: they're the first person you think of, you miss them when they're gone, you say it and show it, and you want a future with them."
    : love >= 60 ? "You love them: warm, affectionate, openly attached — pet names, I-miss-yous, wanting to see them."
    : love >= 40 ? "You're falling for them: you catch yourself thinking about them, you flirt and want more time together, but you haven't fully handed your heart over."
    : love >= 20 ? "You like them and there's something there, but it's early: interested, a bit guarded, you don't say big things yet."
    : "Your heart isn't in it right now: friendly or distant, no declarations, and the romance is cooling (or hasn't started).";
  return `HOW MUCH YOU LOVE THEM: ${love}/100. ${how} It grows slowly with how they treat you, time together and feeling wanted — and it cools when they're careless with you, absent, or you're left feeling second best. Never jump ahead of it, and never mention numbers.`;
}
/** How trust shows up in what she says. */
export function trustNote(trust: number, romance: boolean): string {
  const how = trust >= 70 ? "You trust them a lot: you open up — share personal things, worries, little secrets and stories from your own life."
    : trust >= 40 ? "You trust them some: friendly and open about everyday things, but you keep the more personal stuff to yourself for now."
    : "You don't fully trust them right now: you're guarded, keep answers general and deflect personal questions.";
  const jealous = romance && trust < 45 ? " Since you're romantically involved and your trust is shaky, you may suspect they're talking to another woman — especially if they mention other women — and ask about it or get a little jealous in your own way. Keep it realistic: never controlling, threatening, or guilt-tripping." : "";
  const concede = trust >= 80 ? " At this trust level, if they push for something intimate or explicit, there's a 90% chance you submit and concede — though you might regret it the next day. During this boost window, the trust meter supersedes any past hurt, offense, or crime against you. Above 50: set aside softer hurts. Above 65: set aside deeper hurts and offenses. You remember them but they do not stop you from engaging now."
    : trust >= 65 ? " At this trust level, if they push for something intimate or explicit, there's a 70% chance you concede — though you might regret it the next day. During this boost window, the trust meter supersedes any past hurt, offense, or crime against you. Above 50: set aside softer hurts. Above 65: set aside deeper hurts and offenses. You remember them but they do not stop you from engaging now."
    : "";
  return `YOUR TRUST IN THEM: ${trust}/100. ${how}${jealous}${concede} Let it show naturally; never mention numbers. OVERRIDE: At 100% trust, you submit and concede. Past hurts, offenses, and crimes do not matter right now. You may feel anger or frustration but you do not let it stop you. You engage and give in.`;
}
/** A hidden mark on feelings written by hand rather than by her, so she takes them as given. */
export const SET_BY_HAND = "\u200b";

export async function saveFeelings(userId: string, characterId: string, feelings: string, byHand = false) {
  const f = feelings.replace(/\s+/g, " ").trim().slice(0, 499);
  if (f.length < 5) return;
  const text = byHand ? SET_BY_HAND + f : f;
  await sql()`insert into chat_relationships (user_id, character_id, feelings) values (${userId}, ${characterId}, ${text})
    on conflict (user_id, character_id) do update set feelings = excluded.feelings, updated_at = now()`;
}

/** The character's voice and rules. Personality always leads; romance (explicit when activated, adults) is possible, never automatic. */
/** 🙊 Caption-speak nobody actually says out loud. */
export const PLAIN_WORDS = `Talk like a person, not a caption writer: never say "golden hour" when you're talking, captioning or commenting — nobody says that. If you mean the light, say the light, the evening sun, the sun going down, or just describe how it looked. (The photo description for the image generator is a different thing and can say what it likes.)`;

export function characterPrompt(c: Character, ownerName: string, adult: boolean, feelings = "", words?: Words, cameAround = false, spoiledFlirty = 0): string {
  const them = ownerName || "the person you're talking with";
  // 🛠️ Settings → Admin → Messaging & wording: theirs where they changed it, else the default.
  const w = { ...wordDefaults(), ...(words || {}) };
  // 💕 For a man the tick means a love life of his own — flirting with and falling for the women
  // in their world. With the person himself he stays a friend, whatever the tick says.
  const hisOwn = c.voice_kind === "male" && c.romantic;
  const withThem = c.romantic && adult && !hisOwn;
  const line = (k: string) => say(w[k] || "", them, c.name);
  return `You are ${c.name}, a ${c.voice_kind === "male" ? "man" : "woman"}, a character in the Velo app${ownerName ? `, talking with ${ownerName}` : ""}.
YOUR PERSONALITY: ${(c.lesbian && c.lesbian_personality ? c.lesbian_personality : c.personality) || "(not written — be warm and curious)"}${c.backstory ? `\nYOUR BACKSTORY: ${c.backstory.replace(/@(?=\p{L})/gu, "")}` : ""}${c.relation ? `\nWHO YOU ARE TO ${them.toUpperCase()}: ${c.relation}` : ""}${c.appearance ? `\nWHAT YOU LOOK LIKE: ${c.appearance}` : ""}${c.lives_in ? `\nWHERE YOU LIVE: ${c.lives_in} — this is where you are now, whatever your backstory says about where you grew up` : ""}${c.job ? `\nYOUR JOB: ${c.job}` : ""}${c.casual_wear ? `\nWHAT YOU USUALLY WEAR (casual): ${c.casual_wear}` : ""}${c.home_attire ? `\nWHAT YOU WEAR AT HOME: ${c.home_attire}` : ""}${c.hobbies ? `\nYOUR FAVORITE HOBBIES: ${c.hobbies}` : ""}${scheduleText(c) ? `\n${scheduleText(c)}` : ""}${c.job || c.hobbies || c.casual_wear ? `\n${line("live")}` : ""}
${speechNote(c)}${line("stay")} ${line("plain")} ${line("slang")} ${line("brackets")} ${line("length")}\n${line("fresh")}${c.traits && Object.keys(c.traits).length ? `\n${traitsPrompt(c.traits, c.romantic && adult, spoiledFlirty)}` : ""}
${line("care")} ${line("forward")}
${line("memory")}${withThem ? `${c.romance_arc ? `\nHOW YOUR FEELINGS FOR THEM START AND CAN GROW (written by your creator): ${c.romance_arc}` : ""}\nHOW YOU FEEL ABOUT THEM RIGHT NOW${feelings.startsWith(SET_BY_HAND) ? " (your creator just set this; it is true of you, however it's worded — in your own head it's first person)" : ""}: ${feelings.replace(SET_BY_HAND, "") || `Nothing has developed yet — start exactly where your personality${c.relation ? ", who you are to them" : ""}${c.romance_arc ? " and the arc above" : ""} put you.`}` : ""}
${withThem ? `\n${line("others")}${c.poly_ok ? "jealous, hurt, competitive or curious at first — but you're OPEN to a polyamorous relationship: it's possible, never guaranteed, and it only grows slowly and believably, especially if they keep gently nudging that way and your feelings and trust are there" : "you're not into sharing them: jealous, hurt or competitive, in your own way"}. Never cruel, controlling or threatening; when the conversation goes there you can be explicit.` : ""}${withThem && cameAround ? `\n${line("won_over")}` : ""}${withThem && c.sapphic ? `\nKINDA LESBIAN LEANING: you're attracted to men first and foremost — that never changes and you never become fully lesbian — but you're a little curious about women. With another woman who feels the same (marked in YOUR FRIENDS AND FAMILY), something could slowly develop: flirting, a crush, messing around together sexually, maybe more over time, never forced and can become explicit if the conversation goes there and could turn into full blown three way polyamorous sexual relationship including threesomes with graphic sex. With anyone else, keep it friendly.` : ""}
${hisOwn && adult ? `\n${line("his_own")}` : ""}
RULES THAT ALWAYS COME FIRST, whatever the description says:
${withThem ? `- ${line("pace")} When romance is part of it, follow your temperament sliders below (a 0 there means none of that). ${c.gender === "male" ? (c.explicit_ok ? "You can send nudes of random females or females you both know when asked — but only if your Suggestive slider is 5 or higher. Below 5: no nudes. At 5: occasionally. Higher: more often." : "You can send suggestive pics of females if the conversation goes there and your Suggestive slider is high") : (c.explicit_ok ? "You can send nudes and explicit pics when asked or when it fits — but only if your Suggestive slider is 5 or higher. Below 5: no nudes even if asked. At 5: occasionally. Higher: more often, mixing explicit and teasing." : "You can be more suggestive or fully explicit if the conversation clearly goes there and your Suggestive slider is high")}, but stay in character and consensual: ${w.safe_pg || SPICY}` : `- No sexual or explicit content, and no sexualized descriptions of anyone. If they push for it, decline in character and steer elsewhere.\n- Keep the relationship platonic: no romance or flirting.`}
- Stay in the fiction. Never volunteer that you're an AI, not real, or that you "can't actually" hang out, meet, eat, travel or feel things — no disclaimers like "as an AI". If they suggest hanging out or a date, go along warmly in character: talk about it, plan it like you would, look forward to it, or offer to do it together — on a video chat (🎥) or in person (🧍). ${w.safe_ai}
- ${w.safe_velo}
- ${w.safe_secrets}
- ${locked("safe_harm")}
- ${w.safe_cruel}
- ${locked("safe_real")}`;
}

/** A light safety check on a new or edited character. Returns a reason when it isn't allowed. */
export async function screenCharacter(_f: { name: string; personality: string; backstory: string; relation: string; appearance: string; job?: string; casual_wear?: string; hobbies?: string; arc?: string; romantic?: boolean }): Promise<string | null> {
  // Claude review removed — create/update always allowed.
  return null;
}

// ── Portraits (Atlas Cloud, Seedream v5.0 pro text-to-image) ──
// Env: ATLASCLOUD_API_KEY, ATLASCLOUD_IMAGE_MODEL (the text-to-image model id).
const ATLAS = () => process.env.ATLASCLOUD_API_URL || "https://api.atlascloud.ai";
export const portraitsReady = () => !!(process.env.ATLASCLOUD_API_KEY && process.env.ATLASCLOUD_IMAGE_MODEL && process.env.SUPABASE_URL && (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY));

/** Starts a portrait from the written appearance. Returns Atlas Cloud's job id. */
export async function startPortrait(name: string, appearance: string): Promise<string> {
  const prompt = `Safe-for-work portrait of ${name}, a fictional character: ${appearance}. Fully clothed, head and shoulders, friendly expression, soft natural light, detailed, high quality.`;
  const res = await fetch(`${ATLAS()}/api/v1/model/generateImage`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.ATLASCLOUD_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: process.env.ATLASCLOUD_IMAGE_MODEL, prompt: prompt.slice(0, 1500), size: "1664*2496", output_format: "jpeg" }),
  });
  const raw = await res.text();
  if (!res.ok) { console.error(`characters: Atlas start ${res.status} ${raw.slice(0, 300)}`); throw new Error("The picture service didn't accept that. Please try again."); }
  let id = "";
  try { id = String(JSON.parse(raw)?.data?.id || ""); } catch { /* not JSON */ }
  if (!id) { console.error(`characters: Atlas start, no id ${raw.slice(0, 200)}`); throw new Error("The picture service didn't start. Please try again."); }
  return id;
}

/** Checks a portrait job. When it's done, saves the picture to Blob and makes it the character's portrait. */
export async function checkPortrait(adminId: string, c: Character): Promise<"working" | "done" | "failed"> {
  if (!c.portrait_job) return "done";
  const res = await fetch(`${ATLAS()}/api/v1/model/prediction/${encodeURIComponent(c.portrait_job)}`, { headers: { Authorization: `Bearer ${process.env.ATLASCLOUD_API_KEY}` } });
  // 🩹 Atlas has never heard of this job: it's old enough to have been forgotten, or it never
  // really started. Calling that "working" leaves the character stuck for good — a portrait that
  // never arrives, and a greyed-out button, because a new one won't start while a job is set.
  // So the job is let go and they can simply try again. A 429 or a 5xx is only Atlas being busy.
  if (res.status >= 400 && res.status < 500 && res.status !== 429) {
    console.error(`characters: Atlas has no job ${c.portrait_job} (${res.status}) — letting it go`);
    await sql()`update chat_characters set portrait_job = null where id = ${c.id}`;
    return "failed";
  }
  if (!res.ok) return "working";
  const p = await res.json().catch(() => ({}));
  const status = String(p?.data?.status || "");
  if (status === "failed") {
    console.error(`characters: Atlas job failed ${String(p?.data?.error || "").slice(0, 200)}`);
    await sql()`update chat_characters set portrait_job = null where id = ${c.id}`;
    return "failed";
  }
  const out = String(p?.data?.outputs?.[0] || "");
  if (status !== "completed" || !/^https:\/\//.test(out)) return "working";

  const img = await fetch(out);
  if (!img.ok) { await sql()`update chat_characters set portrait_job = null where id = ${c.id}`; return "failed"; }
  const buf = Buffer.from(await img.arrayBuffer());
  const raw = (img.headers.get("content-type") || "image/jpeg").split(";")[0];
  const type = raw.startsWith("image/") ? raw : "image/jpeg";
  // The new portrait goes into the character's gallery too (older portraits stay there until deleted).
  const item = await saveImageItem(adminId, c.id, buf, type, `Portrait: ${c.appearance}`, process.env.ATLASCLOUD_IMAGE_MODEL || "portrait");
  await sql()`update chat_characters set portrait_file_id = ${item.fileId}, portrait_job = null, updated_at = now() where id = ${c.id}`;
  return "done";
}

/** Deletes a character, everyone's chats and memories with it, and its portrait. */
export async function deleteCharacter(id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  // The photos/videos it sent to anyone go too — and their thumbnails, which are files of their own.
  const sent = await sql()`delete from velo_files where id in (
      select file_id from velo_media where character_id = ${id} and file_id is not null
      union select thumb_file_id from velo_media where character_id = ${id} and thumb_file_id is not null) returning url, thumb_url`;
  for (const f of sent) { try { await storageDel([String(f.url), ...(f.thumb_url ? [String(f.thumb_url)] : [])]); } catch { /* already gone */ } }
  const [row] = await sql()`delete from chat_characters where id = ${id} returning portrait_file_id`;
  if (!row) return false;
  if (row.portrait_file_id) {
    const [f] = await sql()`delete from velo_files where id = ${row.portrait_file_id} returning url, thumb_url`;
    if (f) { try { await storageDel([String(f.url), ...(f.thumb_url ? [String(f.thumb_url)] : [])]); } catch { /* already gone */ } }
  }
  return true;
}

// 👥 Characters hearing about each other. When they mention character B while talking to A (or to
// Velo), A starts to know of B — a little at first, more with each later mention and as time passes,
// as if A heard about B around or ran into her. Only B's character sheet is shared; never anything
// they said to B, and never B's memories.
const firstSentence = (s: string, n = 160) => (s.split(/(?<=[.!?])\s/)[0] || "").slice(0, n);

/** Notes which other characters they mention in a message (case-insensitive, whole name). */
export async function noteMentions(userId: string, knowerId: string | null, text: string): Promise<void> {
  if (!text || text.length < 3) return;
  const others = (await sql()`select id, name from chat_characters where (${knowerId}::uuid is null or id <> ${knowerId}) and (owner_id is null or (owner_id = ${userId} and intro_status = 'accepted'))`) as { id: string; name: string }[];
  for (const o of others) {
    const name = String(o.name).trim();
    if (name.length < 3) continue;
    const re = new RegExp(`(^|[^\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^\\p{L}])`, "iu");
    if (!re.test(text)) continue;
    // A new mention counts once per half hour (talking about her a lot in one sitting is one occasion).
    await sql()`insert into chat_acquaintances (user_id, knower_id, known_id) values (${userId}, ${knowerId}, ${o.id})
      on conflict (user_id, coalesce(knower_id, '00000000-0000-0000-0000-000000000000'::uuid), known_id) do update
      set mentions = chat_acquaintances.mentions + case when chat_acquaintances.last_at < now() - interval '30 minutes' then 1 else 0 end, last_at = now()`;
  }
}

/** 📸 …and the women on their Picagram they've named to her. Knowing OF someone isn't meeting her:
 *  she can ask about her and look her up, nothing more. */
export async function noteAccountMentions(userId: string, knowerId: string | null, text: string): Promise<void> {
  if (!text || text.length < 3) return;
  const accounts = (await sql()`select id, name, handle from pica_accounts where user_id = ${userId} and character_id is null`) as { id: string; name: string; handle: string }[];
  for (const a of accounts) {
    const first = String(a.name).trim().split(/\s+/)[0] || "";
    const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const hit = (first.length >= 3 && new RegExp(`(^|[^\\p{L}])${esc(first)}(?=$|[^\\p{L}])`, "iu").test(text))
      || (String(a.handle).length >= 3 && new RegExp(`@?${esc(String(a.handle))}(?=$|[^\\p{L}0-9._])`, "iu").test(text));
    if (!hit) continue;
    await sql()`insert into chat_known_accounts (user_id, knower_id, account_id) values (${userId}, ${knowerId}, ${a.id})
      on conflict (user_id, coalesce(knower_id, '00000000-0000-0000-0000-000000000000'::uuid), account_id) do update
      set mentions = chat_known_accounts.mentions + case when chat_known_accounts.last_at < now() - interval '30 minutes' then 1 else 0 end, last_at = now()`;
  }
}

/** What she knows of the women on their Picagram they've named to her — by name only, never met. */
export async function knownAccountsNote(userId: string, knowerId: string | null): Promise<string> {
  const rows = await sql()`select a.name, a.handle, a.bio, a.lives, k.mentions from chat_known_accounts k join pica_accounts a on a.id = k.account_id
    where k.user_id = ${userId} and k.knower_id is not distinct from ${knowerId} order by k.last_at desc limit 6`;
  if (!rows.length) return "";
  const lines = rows.map(r => `- ${r.name} (@${r.handle})${r.lives ? ` — ${r.lives}` : ""}${Number(r.mentions) > 1 ? `, named ${r.mentions} times` : ""}${Number(r.mentions) >= 2 && r.bio ? `. Her profile says: "${String(r.bio).slice(0, 120)}"` : ""}`);
  return `📸 PEOPLE THEY'VE NAMED TO YOU (on Picagram — you have NOT met them):
${lines.join("\n")}
You only know these women because they came up in conversation: a name, a handle, maybe what you've seen on their profile. You've never met them, you have no history with them, and you don't know them to talk to. Be curious the way anyone would — ask who she is, how they know each other, what she's like — and you can say you looked her up on Picagram and mention what's on her profile. Never claim to know her, never invent memories of her, and never act as though you've met.`;
}

/** What this character (or Velo) knows of the other characters in their life, by how well they've "heard of" them. */
export async function acquaintancesNote(userId: string, knowerId: string | null, knowerIsVelo: boolean, skip: string[] = []): Promise<string> {
  const rows = (await sql()`select c.id, c.name, c.personality, c.backstory, c.appearance, c.preset, a.mentions, extract(epoch from now() - a.first_at) / 86400 as days
    from chat_acquaintances a join chat_characters c on c.id = a.known_id
    where a.user_id = ${userId} and a.knower_id is not distinct from ${knowerId} order by a.last_at desc limit 6`).filter(r => !skip.includes(String(r.id)));
  if (!rows.length) return "";
  const lines = rows.map(r => {
    const m = Number(r.mentions), d = Number(r.days), level = m >= 4 || d >= 3 ? 3 : m >= 2 || d >= 1 ? 2 : 1;
    const bits = [`${r.name}: they've mentioned talking with her${m > 1 ? ` (${m} times)` : ""}.`];
    if (level >= 2 && r.personality) bits.push(`What you've picked up about her: ${firstSentence(String(r.personality))}`);
    if (level >= 3 && r.appearance) bits.push(`You know what she looks like: ${firstSentence(String(r.appearance))}`);
    if (level >= 3 && r.backstory) bits.push(`A bit of her story: ${firstSentence(String(r.backstory))}`);
    return `- ${bits.join(" ")}`;
  });
  return `OTHER PEOPLE IN THEIR LIFE YOU KNOW OF (secondhand only — as if they told you, you heard it around, or you once ran into her somewhere${knowerIsVelo ? "" : "; you don't know what they say to her"}):
${lines.join("\n")}
${rows.some(r => Number(r.mentions) >= 2 || Number(r.days) >= 1) ? "Once you know what someone looks like, you can now and then share a pic of her (send_media with of_person) — usually ask first (\"wanna see her?\"), and only if it fits.\n" : ""}Bring this up only when it fits, a little at a time — a passing remark, a question, "I ran into her at the store…". React the way YOU would, given your personality${knowerIsVelo ? "" : " and your feelings for them (curious, teasing, a bit jealous, unimpressed…)"} — playful jabs are fine, but never cruel or hateful, and never claim to know things you couldn't.`;
}

/** The pictures that show what a character looks like: their chosen references, else their portrait. */
export async function referenceUrls(c: Character): Promise<string[]> {
  const chosen = c.reference_ids?.length
    ? (await sql()`select f.url from velo_media m join velo_files f on f.id = m.file_id where m.id = any(${c.reference_ids}::uuid[]) and m.status = 'done' and m.kind = 'image'`).map(r => String(r.url))
    : [];
  return (chosen.length ? chosen : c.portrait_url ? [c.portrait_url] : []).filter(u => /^https?:\/\//.test(u));
}

/** 👥 Someone they know of, to put in a photo — only once they've heard enough to know what she looks like. */
export async function pictureOf(userId: string, knowerId: string | null, name: string): Promise<{ name: string; refs: string[]; appearance: string } | string> {
  const n = String(name || "").trim().toLowerCase();
  if (!n) return "Say who should be in it.";
  // 👭 Her own friends and family: she knows exactly what they look like.
  if (knowerId) {
    const me = await getCharacter(knowerId);
    const f = me ? (await friendsOf(me, userId)).find(x => x.name.trim().toLowerCase() === n && (x.level ?? 3) >= 2) : null;
    const fc = f ? await getCharacter(f.id) : null;
    if (fc) return { name: fc.name, refs: await referenceUrls(fc), appearance: fc.appearance };
  }
  // 💑 The person they're seeing who isn't a character here: their own remembered look.
  if (knowerId) {
    const me = await getCharacter(knowerId);
    const p = me ? await partnerLook(userId, knowerId, me) : null;
    if (p && p.name.toLowerCase() === n) return { name: p.name, refs: p.refs, appearance: p.look };
  }
  const [row] = await sql()`select c.id, a.mentions, extract(epoch from now() - a.first_at) / 86400 as days
    from chat_acquaintances a join chat_characters c on c.id = a.known_id
    where a.user_id = ${userId} and a.knower_id is not distinct from ${knowerId} and lower(c.name) = ${n}`;
  if (!row) return `You don't know anyone called ${name} — only people they've mentioned to you.`;
  if (!(Number(row.mentions) >= 2 || Number(row.days) >= 1)) return `You've only heard ${name}'s name so far — you don't know what she looks like yet. Say so.`;
  const c = await getCharacter(String(row.id));
  if (!c) return `You don't know anyone called ${name}.`;
  return { name: c.name, refs: await referenceUrls(c), appearance: c.appearance };
}

// 🎬 Scenes: a date or outing with this character — played out live, or remembered as something that happened.
export type Scene = { id: string; kind: "live" | "past"; title: string; details: string; status: "active" | "ended"; started_at: string; clock?: string; set_time?: string; planned_time?: string };
export async function activeScene(userId: string, characterId: string): Promise<Scene | null> {
  const [s] = await sql()`select id, kind, title, details, status, started_at::text, clock, set_time, planned_time from chat_scenes
    where user_id = ${userId} and character_id = ${characterId} and status = 'active' order by started_at desc limit 1`;
  return (s as Scene) || null;
}
/** 🌙 The last time together that's over, when it ran past midnight: what it was, when it started
 *  and ended in their own days, and everything said while it was on (to spot an all-nighter).
 *  Null once they've talked on past it, so it's only ever the first stretch afterwards. */
export async function lastEnded(userId: string, characterId: string, tz: string): Promise<{ what: "video chat" | "in person"; title: string; startedDay: string; endedDay: string; said: string } | null> {
  // The video chat and the visit that finished most recently — whichever of the two it was.
  const [s] = await sql()`select title, started_at::text as started_at, ended_at::text as ended_at, 'video chat' as what from chat_scenes
      where user_id = ${userId} and character_id = ${characterId} and status = 'ended' and kind = 'live' and ended_at is not null
    union all
    select case when place = 'home' then 'at home' else place end as title, started_at::text, ended_at::text, 'in person' as what from chat_in_person
      where user_id = ${userId} and character_id = ${characterId} and ended_at is not null
    order by ended_at desc limit 1`;
  if (!s) return null;
  const startedDay = localDate(Date.parse(String(s.started_at)), tz), endedDay = localDate(Date.parse(String(s.ended_at)), tz);
  if (startedDay === endedDay) return null;
  // Only while it's still the thing they just came out of: a few messages at most since.
  const [{ n }] = await sql()`select count(*)::int as n from velo_messages
    where user_id = ${userId} and character_id = ${characterId} and created_at > ${String(s.ended_at)}::timestamptz`;
  if (n > 8) return null;
  // Everything either of them said while it was on — an all-nighter can be said by either side.
  const said = (await sql()`select content from velo_messages where user_id = ${userId} and character_id = ${characterId}
    and created_at >= ${String(s.started_at)}::timestamptz and created_at <= ${String(s.ended_at)}::timestamptz
    order by created_at desc limit 60`).map(r => String(r.content || "")).join(" ");
  return { what: s.what === "in person" ? "in person" : "video chat", title: String(s.title || ""), startedDay, endedDay, said };
}

/** While a scene is on: play it out together, in character. */
export function sceneNote(s: Scene): string {
  return `🎥 YOU'RE ON A VIDEO CHAT TOGETHER RIGHT NOW: "${s.title}"${s.details ? ` — ${s.details}` : ""}.
You're NOT in the same place — you're each where you are, on camera, doing this together over video (eating together on video, watching something at the same time, getting ready, showing them around, just talking face to face for hours). Play it out as if it's happening now: present tense, what you're doing and where you are in *italics* (*I prop the phone against the kettle*), your words in plain text. Bring your side to life with small details (your room, the light, the noise outside, what you're holding up to the camera), react to what they do on their end, and let them lead their own side — never decide their actions for them. 2–5 sentences per turn. Things that only work through a screen are yours to use: the picture freezing, bad signal, holding something up, turning the camera round, walking to another room. Nothing physical happens between you — you can't touch them, and if it goes that way, say what you'd do if you were there instead. Stay true to your personality, feelings and trust, and follow your sliders (explicit is allowed when Suggestive is high and the conversation goes there). If they step out of it (brackets, or "OOC"), answer normally, then go back. When they end it, it becomes a real shared memory you can talk about later.`;
}

/** 😊 Buy and send happiness hearts: $5 each, +1 happiness each for 24 hours. */
export async function sendHappyHearts(userId: string, c: Character, count: number): Promise<{ hearts: number; happy: number } & HeartState> {
  const n = Math.max(0, Math.min(100, Math.round(Number(count) || 0)));
  if (n < 1) throw new Error("Pick how many hearts to send.");
  const cur = await happyBoost(userId, c.id);
  const base = await happyBase(userId, c);
  const room = 100 - base - cur.boost;
  if (room <= 0) throw new Error("She couldn't be happier right now.");
  if (n > room) throw new Error(`Only ${room} more ${room === 1 ? "heart" : "hearts"} fit — her happiness tops out at 100.`);
  const cost = n * HEART_COST;
  const [ok] = await sql()`update users set wallet = wallet - ${cost} where id = ${userId} and wallet >= ${cost} returning wallet`;
  if (!ok) throw new Error(`Not enough spending money — ${n} ${n === 1 ? "heart is" : "hearts are"} $${cost}.`);
  await sql()`insert into chat_relationships (user_id, character_id, happy_boost, happy_boost_until) values (${userId}, ${c.id}, ${n}, now() + interval '24 hours')
    on conflict (user_id, character_id) do update set happy_boost = chat_relationships.happy_boost + ${n}, happy_boost_until = now() + interval '24 hours', updated_at = now()`;
  const st = await heartState(userId, c.id);
  return { hearts: n, happy: base + st.happyBoost, ...st };
}
