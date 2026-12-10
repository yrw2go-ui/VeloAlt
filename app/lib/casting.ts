// 📣 Casting calls. A post from your agency says what the shoot is (title, attire, how daring the look is, pay).
// Each of your characters sees it and decides for herself from her own sliders and personality — some sign up,
// some pass — and says why in her own words. You see who signed up, book the ones you want and pay them.
// You can raise/lower pay after posting (everyone reconsiders), and set how many models you need (1–8; blank = up to 8).
import { sql } from "./db";
import { scrub } from "./secrets";
import { writeText } from "./llm";
import { brainForCharacter } from "./whichBrain";
import { getCharacterFor, type Character } from "./characters";
import { cleanTraits } from "./traits";
import { brainFor } from "./whichBrain";
import { studioName, payModels, BizError, MAX_FEE, GIG_FLOW } from "./shootBiz";
import { bringTogether, getGroup, endGroupInPerson } from "./groups";
import { awayFor, awayText } from "./picagram";
import { clock12, DAYS, type Work } from "./work";

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= (async () => {
  await sql()`create table if not exists pica_castings (id uuid primary key default gen_random_uuid(), user_id uuid not null, post_id uuid, title text not null, attire text not null default '', details text not null default '', fee int not null default 0, boldness int not null default 3, created_at timestamptz not null default now())`;
  await sql()`create table if not exists pica_casting_apps (id uuid primary key default gen_random_uuid(), casting_id uuid not null, user_id uuid not null, character_id uuid, decision text not null, reason text not null default '', status text not null default 'applied', paid boolean not null default false, created_at timestamptz not null default now())`;
  await sql()`alter table pica_casting_apps alter column character_id drop not null`;
  await sql()`alter table pica_casting_apps add column if not exists account_id uuid`;
  await sql()`alter table pica_castings add column if not exists day date`;
  await sql()`alter table pica_castings add column if not exists at_time text not null default ''`;
  await sql()`alter table pica_castings add column if not exists event_id uuid`;
  await sql()`alter table pica_castings add column if not exists started_group uuid`;
  await sql()`alter table pica_castings add column if not exists closed_at timestamptz`;
  await sql()`alter table pica_castings add column if not exists cancelled boolean not null default false`;
  await sql()`alter table pica_castings add column if not exists who text not null default 'any'`;
  await sql()`alter table pica_castings add column if not exists slots int not null default 0`;
  // One app per character / per account on a casting — stops duplicate signups
  await sql()`create unique index if not exists pica_casting_apps_cast_char on pica_casting_apps (casting_id, character_id) where character_id is not null`.catch(() => {});
  await sql()`create unique index if not exists pica_casting_apps_cast_acct on pica_casting_apps (casting_id, account_id) where account_id is not null`.catch(() => {});
})().catch(() => { ready = null; }));

/** Insert or update one applicant — never a second row for the same person on the same call. */
async function upsertApp(
  castingId: string,
  userId: string,
  who: { characterId?: string | null; accountId?: string | null },
  decision: "yes" | "no",
  reason: string,
): Promise<"inserted" | "updated" | "skipped"> {
  const charId = who.characterId || null;
  const acctId = who.accountId || null;
  if (!charId && !acctId) return "skipped";
  const [existing] = charId
    ? await sql()`select id, decision, status, paid from pica_casting_apps where casting_id = ${castingId} and character_id = ${charId} and user_id = ${userId}`.catch(() => [])
    : await sql()`select id, decision, status, paid from pica_casting_apps where casting_id = ${castingId} and account_id = ${acctId} and user_id = ${userId}`.catch(() => []);
  if (existing) {
    // Never downgrade booked/paid; never create a second row
    if (existing.status === "booked" || existing.paid) return "skipped";
    await sql()`update pica_casting_apps set decision = ${decision}, reason = ${reason}, status = 'applied' where id = ${existing.id}`;
    return "updated";
  }
  try {
    if (charId) await sql()`insert into pica_casting_apps (casting_id, user_id, character_id, decision, reason) values (${castingId}, ${userId}, ${charId}, ${decision}, ${reason})`;
    else await sql()`insert into pica_casting_apps (casting_id, user_id, account_id, decision, reason) values (${castingId}, ${userId}, ${acctId}, ${decision}, ${reason})`;
    return "inserted";
  } catch {
    // Unique race — treat as already there
    return "skipped";
  }
}

// Keep in sync with BOLD in app/casting.tsx. High end is fully explicit — characters must understand that.
export const BOLD_LABELS = [
  "fully modest",
  "modest",
  "casual and covered",
  "everyday fashion",
  "fitted and stylish",
  "swimwear / athletic",
  "swimwear, a bit daring",
  "daring",
  "very daring, partial nudity possible",
  "bold / nude possible",
  "boldest (explicit nudity and sexuality possible)",
];

/** Plain-language note for high boldness so models know what they are agreeing to. */
function boldNote(boldness: number): string {
  if (boldness >= 10) return "This shoot is EXPLICIT: full nudity and sexual content are on the table. Anyone who signs up is agreeing to that.";
  if (boldness >= 9) return "This shoot may include full nudity. Anyone who signs up is agreeing that nude photos are possible.";
  if (boldness >= 8) return "This shoot may include partial nudity. Anyone who signs up is aware of that.";
  return "";
}

const money = (n: number) => `$${n.toLocaleString("en-US")}`;
/** slots 0 = open (cap 8 booked); 1–8 = that many needed. */
const clampSlots = (n: number) => Math.max(0, Math.min(8, Math.round(Number(n) || 0)));
const maxBook = (slots: number) => (slots > 0 ? slots : 8);

export type CastIn = { title: string; attire: string; details: string; fee: number; boldness: number; slots?: number; who?: "any" | "female" | "male"; day?: string; time?: string };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const SHOOT_MINS = 180; // a shoot is blocked out for about three hours
const mins = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
/** "Sat, Dec 12 at 2:00 PM" */
export const whenText = (day?: string, time?: string) => day ? `${new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}${time ? ` at ${clock12(time)}` : ""}` : "";

/** Does the shoot land on her work or her class? (Her own weekly hours, for about three hours from the start.) */
export function clashOf(w: Work, day?: string, time?: string): "work" | "class" | null {
  if (!day || !time || !DAY_RE.test(day)) return null;
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  const a = mins(time), b = a + SHOOT_MINS;
  const hit = (ds: unknown, s?: string, e?: string) => {
    if (!Array.isArray(ds) || !s || !e || !ds.includes(dow)) return false;
    const x = mins(s), y = mins(e) <= x ? 24 * 60 : mins(e);
    return a < y && b > x;
  };
  if (hit(w.class_days, w.class_start, w.class_end)) return "class";
  if (hit(w.work_days, w.work_start, w.work_end)) return "work";
  return null;
}

/** ✈️ Someone who doesn't live nearby only signs up for a shoot that pays enough to fly in for. */
export const FLY_IN_FEE = 2000;
export const isFar = (c: { local?: boolean; live_in?: boolean; neighbor?: boolean }) => !c.local && !c.live_in && !c.neighbor;
const FLY_NOTE = " You don't live nearby, so you'd fly into town for it — and it's the pay that makes that worth it; say so in your own way.";

/** 🗓️ Can she make it? "work" / "class" = it clashes (she'd have to call off or skip), "away" = out of town. */
async function conflictFor(userId: string, c: Character, call: CastIn): Promise<"work" | "class" | "away" | null> {
  const gone = await awayFor(userId, c.id).catch(() => null);
  if (gone && call.day && gone.until >= call.day) return "away";
  return clashOf(c, call.day, call.time);
}
export type CastTag = { id: string; title: string; attire: string; fee: number; boldness: number; slots: number; signed: number; booked: number; when?: string };

/** Who the listing is open to — explicit who field, or phrases like "females only" in the text. */
export function wantedGender(c: { title?: string; attire?: string; details?: string; who?: string }): "any" | "female" | "male" {
  if (c.who === "female" || c.who === "male") return c.who;
  const s = `${c.title || ""} ${c.attire || ""} ${c.details || ""}`.toLowerCase();
  if (/\b(females?\s+only|women\s+only|girls?\s+only|female\s+models?\s+only|looking\s+for\s+(a\s+)?(female|woman|girl)|women'?s?\s+(only|shoot)|no\s+men)\b/.test(s)) return "female";
  if (/\b(males?\s+only|men\s+only|guys?\s+only|male\s+models?\s+only|looking\s+for\s+(a\s+)?(male|man|guy)|men'?s?\s+(only|shoot)|no\s+women)\b/.test(s)) return "male";
  // Soft cues: "female models" without "only" still usually means women
  if (/\bfemale\s+models?\b|\bwomen\s+models?\b|\bgirl\s+models?\b/.test(s) && !/\bmale|\bmen\b|\bguys?\b/.test(s)) return "female";
  if (/\bmale\s+models?\b|\bmen\s+models?\b/.test(s) && !/\bfemale|\bwomen\b|\bgirls?\b/.test(s)) return "male";
  return "any";
}

/** True if this character/account gender is allowed on the call. */
/** A character counts as male if EITHER her gender setting or her voice says so (the gender setting defaults to female, so a man made with a male voice would otherwise slip into women-only calls). */
export const genderOfChar = (c: { gender?: string | null; voice_kind?: string | null }): "male" | "female" => (c.gender === "male" || c.voice_kind === "male" ? "male" : "female");

export function genderOk(wanted: "any" | "female" | "male", gender?: string | null): boolean {
  if (wanted === "any") return true;
  const g = String(gender || "").toLowerCase();
  if (!g) return false; // unknown gender → not eligible for women-only / men-only
  return g === wanted;
}

/** 🙅 Who signs up by themselves: women for women-only or open calls; a man only for a call that says men-only. Anyone else gets added by hand. */
export const signsUpAlone = (wanted: "any" | "female" | "male", g: "male" | "female") => (g === "male" ? wanted === "male" : genderOk(wanted, g));

/** How comfortable she is with a daring look, 0–10, from her own sliders. */
export function comfortOf(traits: unknown): number {
  const t = cleanTraits(traits);
  return t.suggestive * 0.35 + t.flirty * 0.25 + (10 - t.coldness) * 0.2 + t.energetic * 0.1 + t.humor * 0.1;
}

/** True if bio/personality reads like someone already public with adult content (OnlyFans-style). */
function isAdultContentOpen(bio = ""): boolean {
  const s = bio.toLowerCase();
  return /\bonly\s*fans\b|\bof\b.*\b(creator|model|girl)\b|\bnsfw\b|\badult content\b|\bexplicit content\b|\bsex work\b|\bporn\b|\bescort\b|\bsugarbab|\bcontent creator\b.*\b(18\+|adult|nsfw)\b/.test(s)
    || (/\bnude\b|\bnudes\b|\bexplicit\b/.test(s) && /\b(post|sell|share|content|subscribe)\b/.test(s));
}

/**
 * Would she sign up?
 * Public posts + high boldness make most people hesitate.
 * Boldest (10) needs ~$1000+ before a majority of open types say yes; $2k sways more to try once.
 * OnlyFans / sexually public bios skip a lot of that hesitation.
 */
export function wouldApply(traits: unknown, c: { fee: number; boldness: number }, roll = Math.random(), bio = "", clash = 0): boolean {
  const t = cleanTraits(traits);
  const of = isAdultContentOpen(bio);
  const fee = c.fee;
  const b = c.boldness;

  let score = comfortOf(traits) - b - clash;

  if (b >= 10) score -= of ? 1 : 4.5;
  else if (b >= 9) score -= of ? 0.5 : 3;
  else if (b >= 8) score -= of ? 0 : 2;
  else if (b >= 6) score -= of ? 0 : 0.8;

  if (b >= 10) {
    if (fee >= 2000) score += of ? 5 : 4;
    else if (fee >= 1000) score += of ? 4 : 2.5;
    else if (fee >= 700) score += of ? 2 : 0.3;
    else if (fee >= 500) score += of ? 1 : -1;
    else score += of ? 0 : -2.5;
  } else if (b >= 9) {
    if (fee >= 2000) score += 3.5;
    else if (fee >= 1000) score += 2.5;
    else if (fee >= 500) score += 1;
    else if (fee > 0) score += 0.3;
  } else {
    if (fee >= 1000) score += 3;
    else if (fee >= 500) score += 2;
    else if (fee >= 250) score += 1;
    else if (fee > 0) score += 0.5;
  }

  if (b >= 10 && !of) {
    if (t.suggestive < 6) score -= 3;
    if (t.suggestive < 4) return false;
    if (fee < 500) return false;
  } else if (b >= 9 && !of && t.suggestive < 3) {
    return false;
  } else if (b >= 8 && !of && t.suggestive < 2) {
    return false;
  }

  if (t.love >= 7) score += 0.8;
  if (t.submissive >= 7) score += 0.6;
  if (of) score += 1.5;

  score += roll * 2.4 - 1.2;
  return score >= 0.5;
}

const plain = (yes: boolean, boldness: number) => yes
  ? [boldness >= 9 ? "I'm in — I know it's explicit and I'm fine with that." : "I'm in 🙂", "Count me in!", "Sounds fun — sign me up."][Math.floor(Math.random() * 3)]
  : boldness >= 6 ? ["That's more than I'm comfortable with, sorry.", "Not my thing — pass.", "Hard no on that look 🙈"][Math.floor(Math.random() * 3)] : ["Not for me this time.", "I'll pass on this one.", "Can't make it work, sorry."][Math.floor(Math.random() * 3)];

async function reasonFor(c: Character, yes: boolean, call: CastIn, agency: string, who: string, clash: "work" | "class" | "away" | null = null, flying = false): Promise<string> {
  const explicit = boldNote(call.boldness);
  const publicNote = call.boldness >= 8
    ? "This will be posted publicly on Picagram. Most people hesitate about public explicit work unless the pay is high or they already do adult content."
    : "";
  const raw = await writeText(await brainForCharacter(c.id), `You are ${c.name}. ${c.personality || ""}
You just saw a casting call from ${agency}, the modeling agency run by ${who || "someone you know"}: "${call.title}" — the look is ${call.attire || "not specified"}, rated ${BOLD_LABELS[call.boldness] || ""}, and it pays ${call.fee ? money(call.fee) : "nothing"}. The shoot is ${whenText(call.day, call.time)}.${clash === "work" ? " That is during your work shift." : clash === "class" ? " That is during your class." : clash === "away" ? " You're out of town then." : ""}
${explicit ? explicit + "\n" : ""}${publicNote ? publicNote + "\n" : ""}${flying ? FLY_NOTE.trim() + "\n" : ""}You have decided to ${yes ? `SIGN UP for it${clash === "work" ? " — you'd call off work for it, and you say so" : clash === "class" ? " — you'd skip class for it, and you say so" : ""}` : `PASS on it${clash === "work" ? " (you can't get out of work)" : clash === "class" ? " (you can't miss class)" : clash === "away" ? " (you're away)" : ""}`}. Write what you would say about it in ONE short line (under 140 characters), in your own voice and the way you really text — ${yes ? "excited, nervous, cheeky, professional or about the money, whatever fits you" : "polite, blunt, embarrassed or joking — hesitation about public/explicit is normal"}. If the shoot is explicit and you signed up, it is fine to acknowledge that you know what you are agreeing to. No quotation marks, no stock phrases. Output only the line.`,
    "Write your line.", 80, { ms: 15_000 }).catch(() => "");
  return scrub(raw.replace(/\s+/g, " ").replace(/^["']|["']$/g, "").trim()).slice(0, 220) || plain(yes, call.boldness);
}

/** Land a line in her chat. Use assistant for HER words so the brain treats them as hers. */
const say = (userId: string, characterId: string, role: "user" | "assistant", content: string) =>
  sql()`insert into velo_messages (user_id, role, content, character_id) values (${userId}, ${role}, ${content.slice(0, 1500)}, ${characterId})`;

function captionFor(call: CastIn, explicit: string): string {
  const need = call.slots && call.slots > 0 ? `Need: ${call.slots} model${call.slots === 1 ? "" : "s"}` : "";
  return [`📣 CASTING CALL — ${call.title}`, call.attire && `Look: ${call.attire} (${BOLD_LABELS[call.boldness]})`, explicit, call.day ? `When: ${whenText(call.day, call.time)}` : "", `Pay: ${call.fee ? `${money(call.fee)} per model` : "unpaid"}`, need, call.details].filter(Boolean).join("\n");
}

/** 📣 Post the casting call to Pica under your agency, and let each character decide.
 *  mediaId (optional 4th arg): example-look photo from the gallery, already consented in the route. */
export async function createCasting(userId: string, input: CastIn, personName = "", mediaId = ""): Promise<{ postId: string; castingId: string; signed: number; passed: number }> {
  await ensure();
  const title = scrub(input.title).replace(/\s+/g, " ").trim().slice(0, 100);
  if (title.length < 3) throw new BizError("Give the casting call a title.");
  const call: CastIn = {
    title,
    attire: scrub(input.attire).replace(/\s+/g, " ").trim().slice(0, 80),
    details: scrub(input.details).trim().slice(0, 600),
    fee: Math.max(0, Math.min(MAX_FEE, Math.round(Number(input.fee) || 0))),
    boldness: Math.max(0, Math.min(10, Math.round(Number(input.boldness) || 0))),
    slots: clampSlots(input.slots ?? 0),
    who: input.who === "female" || input.who === "male" ? input.who : "any",
    day: String(input.day || "").trim(), time: String(input.time || "").trim(),
  };
  if (!DAY_RE.test(call.day!) || Number.isNaN(Date.parse(call.day!))) throw new BizError("Pick the day of the shoot.");
  if (!TIME_RE.test(call.time!)) throw new BizError("Pick what time it starts.");
  // 💵 Same title still open with a different pay: that's a price change — update the existing call, never a new one.
  const [open] = await sql()`select id, post_id, fee from pica_castings where user_id = ${userId} and lower(title) = ${title.toLowerCase()} and closed_at is null and created_at > now() - interval '30 days' order by created_at desc limit 1`.catch(() => []);
  if (open && Number(open.fee) !== call.fee) {
    const r = await updateCastingFee(userId, String(open.id), call.fee, personName);
    return { postId: String(open.post_id), castingId: String(open.id), signed: r.signed, passed: 0 };
  }
  // Block duplicate casting posts (same title + pay + boldness within 24h — stops double-taps and repeats)
  const [dup] = await sql()`select id, post_id from pica_castings
    where user_id = ${userId}
      and lower(title) = ${title.toLowerCase()}
      and fee = ${call.fee}
      and boldness = ${call.boldness}
      and created_at > now() - interval '24 hours'
    order by created_at desc limit 1`.catch(() => []);
  if (dup) throw new BizError("You already posted this casting call. Open the existing one instead of posting again.");

  const who = wantedGender(call);
  call.who = who;
  const agency = await studioName(userId);
  const explicit = boldNote(call.boldness);
  const mid = /^[0-9a-f-]{36}$/i.test(mediaId) ? mediaId : null;
  const whoLine = who === "female" ? "Women only" : who === "male" ? "Men only" : "";
  const cap = [captionFor(call, explicit), whoLine].filter(Boolean).join("\n");
  const [post] = await sql()`insert into pica_posts (user_id, author_id, kind, caption, photo, media_id, likes_target, seen_at) values (${userId}, null, ${mid ? "photo" : "text"}, ${cap.slice(0, 2100)}, '', ${mid}, ${80 + Math.floor(Math.random() * 400)}, now()) returning id`;
  await sql()`insert into pica_pro_posts (post_id, user_id, studio, models, paid) values (${post.id}, ${userId}, ${agency}, '{}'::text[], 0)`;
  const [row] = await sql()`insert into pica_castings (user_id, post_id, title, attire, details, fee, boldness, slots, day, at_time, who) values (${userId}, ${post.id}, ${call.title}, ${call.attire}, ${call.details}, ${call.fee}, ${call.boldness}, ${call.slots ?? 0}, ${String(call.day)}::date, ${String(call.time)}, ${who}) returning id`;
  const ids = (await sql()`select id from chat_characters where created_by = ${userId} and (owner_id is null or intro_status = 'accepted')`).map(r => String(r.id)).sort(() => Math.random() - 0.5).slice(0, 12);
  const chars = (await Promise.all(ids.map(id => getCharacterFor(userId, id).catch(() => null)))).filter((c): c is Character => !!c);
  let signed = 0;
  let responded = 0; // people who actually replied (yes or spoken no)
  await Promise.all(chars.map(async c => {
    // Females-only / males-only listings: wrong gender never signs up (silent skip)
    if (!signsUpAlone(who, genderOfChar(c))) return; // a man never signs up to a women's or open call by himself — you add him by hand
    const openText = `${c.explicit_ok ? "onlyfans adult content nsfw explicit" : ""} ${c.personality || ""} ${c.backstory || ""}`;
    const far = isFar(c);
    if (far && call.fee < FLY_IN_FEE) return; // too far to come for that money
    const clash = await conflictFor(userId, c, call);
    // Out of town: no. A work or class clash: she'd have to call off or skip, so only if she really wants it.
    // Flying in is a hassle on top: a little harder to say yes to, so it's down to her and her schedule.
    const yes = clash === "away" ? false : wouldApply(c.traits, call, Math.random(), openText, (clash ? 3 : 0) + (far ? 1 : 0));
    // ~50% of rejections are silent: no AI call, no row — saves credits (a clash is always worth saying)
    if (!yes && !clash && Math.random() < 0.5) return;
    const reason = await reasonFor(c, yes, call, agency, personName, clash, far);
    await sql()`insert into pica_casting_apps (casting_id, user_id, character_id, decision, reason) values (${row.id}, ${userId}, ${c.id}, ${yes ? "yes" : "no"}, ${reason})`;
    responded++;
    if (yes) {
      signed++;
      // Context as user + HER own signup line as assistant so the brain owns the decision
      await say(userId, c.id, "user", `📣 Casting call from ${agency} on Pica: "${call.title}" — look: ${call.attire || "not specified"} (${BOLD_LABELS[call.boldness]}); pay: ${call.fee ? money(call.fee) : "none"}; when: ${whenText(call.day, call.time)}${clash === "work" ? " — that's during your work, so you'd have to call off" : clash === "class" ? " — that's during your class, so you'd have to skip" : ""}. ${explicit ? explicit + " " : ""}${personName || "They"} runs the agency. You chose to sign up. ${GIG_FLOW} Reply as yourself.`);
      if (far) await say(userId, c.id, "user", `✈️${FLY_NOTE}`);
      await say(userId, c.id, "assistant", reason);
    }
  }));
  const accts = await sql()`select id, name, bio, personality, traits from pica_accounts where user_id = ${userId} and character_id is null order by random() limit 6`.catch(() => []);
  await Promise.all(accts.map(async a => {
    const yes = wouldApply(a.traits, call, Math.random(), `${a.personality || ""} ${a.bio || ""}`);
    // ~50% of rejections are silent: no AI call, no row
    if (!yes && Math.random() < 0.5) return;
    let reason = "";
    if (yes) {
      const raw = await writeText(await brainFor(userId), `You are ${a.name}, a regular person on a photo-sharing app. ${a.personality || a.bio || ""}
You just saw a casting call from ${agency}, a modeling agency: "${call.title}" — the look is ${call.attire || "not specified"}, rated ${BOLD_LABELS[call.boldness]}, paying ${call.fee ? money(call.fee) : "nothing"}, on ${whenText(call.day, call.time)}.
${explicit ? explicit + "\n" : ""}You decided to SIGN UP. Write what you'd message the agency in ONE short line (under 140 characters), in your own voice. No quotation marks. Output only the line.`,
        "Write your line.", 80, { ms: 15_000 }).catch(() => "");
      reason = scrub(raw.replace(/\s+/g, " ").replace(/^["']|["']$/g, "").trim()).slice(0, 220) || plain(true, call.boldness);
    } else {
      // Spoken pass: use free stock line — no AI spend
      reason = plain(false, call.boldness);
    }
    await sql()`insert into pica_casting_apps (casting_id, user_id, account_id, decision, reason) values (${row.id}, ${userId}, ${a.id}, ${yes ? "yes" : "no"}, ${reason})`;
    responded++;
    if (yes) {
      signed++;
      await sql()`insert into pica_dms (user_id, account_id, role, content) values (${userId}, ${a.id}, 'assistant', ${`Hi! I saw your casting call for "${call.title}". ${reason}`.slice(0, 1000)})`.catch(() => {});
    }
  }));
  return { postId: String(post.id), castingId: String(row.id), signed, passed: Math.max(0, responded - signed) };
}

/**
 * 💵 Change pay after posting. Only people who passed (or never said yes) reconsider.
 * Anyone already signed up or booked stays in — no extra AI reply.
 */
export async function updateCastingFee(userId: string, castingId: string, feeIn: number, personName = ""): Promise<{ fee: number; signed: number; changed: number }> {
  await ensure();
  if (!/^[0-9a-f-]{36}$/i.test(castingId)) throw new BizError("That casting call wasn't found.");
  const fee = Math.max(0, Math.min(MAX_FEE, Math.round(Number(feeIn) || 0)));
  const [c] = await sql()`select id, post_id, title, attire, details, fee, boldness, slots, day::text as day, at_time from pica_castings where id = ${castingId} and user_id = ${userId}`;
  if (!c) throw new BizError("That casting call wasn't found.");
  if (Number(c.fee) === fee) return { fee, signed: 0, changed: 0 };

  await sql()`update pica_castings set fee = ${fee} where id = ${c.id}`;
  const call: CastIn = {
    title: String(c.title),
    attire: String(c.attire || ""),
    details: String(c.details || ""),
    fee,
    boldness: Number(c.boldness) || 0,
    slots: clampSlots(c.slots),
    day: c.day ? String(c.day) : undefined, time: String(c.at_time || ""),
  };
  const agency = await studioName(userId);
  const explicit = boldNote(call.boldness);
  const cap = captionFor(call, explicit);
  if (c.post_id) await sql()`update pica_posts set caption = ${cap.slice(0, 2100)} where id = ${c.post_id} and user_id = ${userId}`.catch(() => {});

  // Reconsider only passers — signed-up / booked stay put
  const apps = await sql()`select id, character_id, account_id, decision, status, paid from pica_casting_apps where casting_id = ${c.id} and user_id = ${userId}`;
  let changed = 0;
  let signed = 0;
  for (const a of apps) {
    if (a.status === "booked" || a.paid || a.decision === "yes") {
      if (a.decision === "yes" || a.status === "booked") signed++;
      continue;
    }
    let yes = false;
    let reason = "";
    if (a.character_id) {
      const ch = await getCharacterFor(userId, String(a.character_id)).catch(() => null);
      if (!ch) continue;
      if (!signsUpAlone(wantedGender({ title: String(call.title), attire: String(call.attire || ""), details: String(call.details || ""), who: String((call as { who?: string }).who || "any") }), genderOfChar(ch))) continue; // never talked round on his own
      const openText = `${ch.explicit_ok ? "onlyfans adult content nsfw explicit" : ""} ${ch.personality || ""} ${ch.backstory || ""}`;
      yes = wouldApply(ch.traits, call, Math.random(), openText);
      // AI only when signing up (or flipping off a prior yes). Still-no stays cheap/silent.
      if (yes || a.decision === "yes") {
        reason = await reasonFor(ch, yes, call, agency, personName);
      } else {
        reason = plain(false, call.boldness);
      }
      if (yes && a.decision !== "yes") {
        await say(userId, ch.id, "user", `📣 ${agency} updated the pay on "${call.title}" to ${fee ? money(fee) : "unpaid"}. You reconsidered and signed up.`);
        await say(userId, ch.id, "assistant", reason);
      } else if (!yes && a.decision === "yes") {
        await say(userId, ch.id, "user", `📣 ${agency} updated the pay on "${call.title}" to ${fee ? money(fee) : "unpaid"}. You reconsidered and decided to pass.`);
        await say(userId, ch.id, "assistant", reason);
      } else if (yes) {
        await say(userId, ch.id, "user", `📣 ${agency} updated the pay on "${call.title}" to ${fee ? money(fee) : "unpaid"}. You're still signed up.`);
        await say(userId, ch.id, "assistant", reason);
      }
    } else if (a.account_id) {
      const [ac] = await sql()`select id, name, bio, personality, traits from pica_accounts where id = ${a.account_id} and user_id = ${userId}`.catch(() => []);
      if (!ac) continue;
      yes = wouldApply(ac.traits, call, Math.random(), `${ac.personality || ""} ${ac.bio || ""}`);
      if (yes) {
        const raw = await writeText(await brainFor(userId), `You are ${ac.name}, a regular person on a photo-sharing app. ${ac.personality || ac.bio || ""}
The agency updated pay on casting "${call.title}" to ${fee ? money(fee) : "nothing"} (look: ${BOLD_LABELS[call.boldness]}). You decided to SIGN UP. ONE short line under 140 characters. No quotes.`,
          "Write your line.", 80, { ms: 15_000 }).catch(() => "");
        reason = scrub(raw.replace(/\s+/g, " ").replace(/^["']|["']$/g, "").trim()).slice(0, 220) || plain(true, call.boldness);
        await sql()`insert into pica_dms (user_id, account_id, role, content) values (${userId}, ${ac.id}, 'assistant', ${`Saw the updated pay for "${call.title}" (${fee ? money(fee) : "unpaid"}). ${reason}`.slice(0, 1000)})`.catch(() => {});
      } else {
        reason = plain(false, call.boldness);
      }
    } else continue;

    const prev = a.decision === "yes";
    if (prev !== yes || reason) {
      await sql()`update pica_casting_apps set decision = ${yes ? "yes" : "no"}, reason = ${reason}, status = ${yes ? "applied" : "applied"} where id = ${a.id}`;
      if (prev !== yes) changed++;
    }
    if (yes) signed++;
  }
  // ✈️ The pay now clears the bar for flying in: the ones who live far away hadn't been asked, so they are now.
  const flown = await askFlyIns(userId, String(c.id), call, agency, personName).catch(() => 0);
  return { fee, signed: signed + flown, changed: changed + flown };
}

async function askFlyIns(userId: string, castingId: string, call: CastIn, agency: string, personName: string): Promise<number> {
  if (call.fee < FLY_IN_FEE) return 0;
  const have = new Set((await sql()`select character_id from pica_casting_apps where casting_id = ${castingId} and user_id = ${userId} and character_id is not null`).map(r => String(r.character_id)));
  const ids = (await sql()`select id from chat_characters where created_by = ${userId} and (owner_id is null or intro_status = 'accepted')`).map(r => String(r.id)).filter(id => !have.has(id)).slice(0, 12);
  const chars = (await Promise.all(ids.map(id => getCharacterFor(userId, id).catch(() => null)))).filter((c): c is Character => !!c && isFar(c));
  const want = wantedGender({ title: call.title, attire: call.attire, details: call.details });
  let n = 0;
  for (const c of chars) {
    if (!signsUpAlone(want, genderOfChar(c))) continue;
    const openText = `${c.explicit_ok ? "onlyfans adult content nsfw explicit" : ""} ${c.personality || ""} ${c.backstory || ""}`;
    const clash = await conflictFor(userId, c, call);
    const yes = clash === "away" ? false : wouldApply(c.traits, call, Math.random(), openText, (clash ? 3 : 0) + 1);
    const reason = await reasonFor(c, yes, call, agency, personName, clash, true);
    await sql()`insert into pica_casting_apps (casting_id, user_id, character_id, decision, reason) values (${castingId}, ${userId}, ${c.id}, ${yes ? "yes" : "no"}, ${reason})`;
    if (yes) {
      n++;
      await say(userId, c.id, "user", `📣 Casting call from ${agency} on Pica: "${call.title}" — pay: ${money(call.fee)}; when: ${whenText(call.day, call.time)}.${FLY_NOTE}`);
      await say(userId, c.id, "assistant", reason);
    }
  }
  return n;
}

export type App = { id: string; characterId: string | null; accountId: string | null; name: string; portrait: string | null; decision: "yes" | "no"; reason: string; status: string; paid: boolean };

export async function castingFor(userId: string, postId: string): Promise<{ casting: CastTag; apps: App[] } | null> {
  await ensure();
  const [c] = await sql()`select id, title, attire, fee, boldness, slots, day::text as day, at_time from pica_castings where post_id = ${postId} and user_id = ${userId}`;
  if (!c) return null;
  // Booked first (always visible after refresh), then signed-up, then passed
  const rows = await sql()`select a.id, a.character_id, a.account_id, a.decision, a.reason, a.status, a.paid, coalesce(ch.name, ac.name, 'Unknown') as name, coalesce(f.url, af.url) as portrait
    from pica_casting_apps a left join chat_characters ch on ch.id = a.character_id left join velo_files f on f.id = ch.portrait_file_id
      left join pica_accounts ac on ac.id = a.account_id left join velo_media am on am.id = ac.avatar_media_id left join velo_files af on af.id = am.file_id
    where a.casting_id = ${c.id} and a.user_id = ${userId}
    order by case when a.status = 'booked' then 0 when a.decision = 'yes' then 1 else 2 end, name`;
  const apps = rows.map(r => ({
    id: String(r.id),
    characterId: r.character_id ? String(r.character_id) : null,
    accountId: r.account_id ? String(r.account_id) : null,
    name: String(r.name || "Unknown"),
    portrait: r.portrait ? String(r.portrait) : null,
    // Booked always counts as yes so they stay in the signed/booked lists after refresh
    decision: (r.decision === "yes" || r.status === "booked") ? "yes" as const : "no" as const,
    reason: String(r.reason || ""),
    status: String(r.status || "applied"),
    paid: !!r.paid,
  }));
  const booked = apps.filter(a => a.status === "booked").length;
  return {
    casting: {
      id: String(c.id),
      title: String(c.title),
      attire: String(c.attire),
      fee: Number(c.fee),
      boldness: Number(c.boldness),
      when: whenText(c.day ? String(c.day) : undefined, String(c.at_time || "")),
      slots: clampSlots(c.slots),
      signed: apps.filter(a => a.decision === "yes").length,
      booked,
    },
    apps,
  };
}

/** User is pushing them toward a casting call / shoot signup. */
function userWantsSignup(text: string): boolean {
  const s = text.toLowerCase();
  return /\b(sign\s*up|signed\s*up|apply|applied|casting(\s*call)?|the\s+shoot|this\s+shoot|go\s+sign|go\s+apply|put\s+your\s+name|put\s+yourself|do\s+the\s+(shoot|job|casting))\b/.test(s)
    || (/\b(casting|shoot|pica|picagram)\b/.test(s) && /\b(please|just|come\s+on|do\s+it|try\s+it|say\s+yes|go\s+for\s+it)\b/.test(s));
}

/** Character clearly agrees in this reply. */
function replyAgreesSignup(text: string): boolean {
  const s = text.toLowerCase();
  if (/\b(not\s+signing|won'?t\s+sign|not\s+applying|i\s+won'?t|no\s+way|hard\s+pass|i'?m\s+not\s+doing)\b/.test(s)) return false;
  return /\b(i'?ll\s+sign\s*up|i\s+will\s+sign\s*up|signing\s*up|i'?ll\s+apply|i\s+will\s+apply|count\s+me\s+in|i'?m\s+in\b|fine[,\s]+i'?ll\s+(do|sign|apply)|ok(ay)?[,\s]+i'?ll\s+(do|sign|apply)|i'?ll\s+do\s+it|i'?ll\s+go\s+(sign|apply)|you\s+win|alright[,\s]+i'?ll)\b/.test(s)
    || (/\b(sign(ed|ing)?\s*up|applied)\b/.test(s) && /\b(ok|okay|fine|sure|alright|yes|yeah|yep)\b/.test(s));
}

/**
 * If they talked her into an open casting call in chat, auto-add her as signed up.
 * Returns the casting title when it worked, else null.
 */
export async function maybeSignUpFromChat(userId: string, characterId: string, userText: string, replyText: string): Promise<string | null> {
  await ensure();
  if (!userWantsSignup(userText) || !replyAgreesSignup(replyText)) return null;
  const ch = await getCharacterFor(userId, characterId).catch(() => null);
  if (!ch) return null;

  // Most recent casting (last 14 days) they aren't already yes/booked on
  const [c] = await sql()`
    select c.id, c.title, c.attire, c.fee, c.boldness, c.details, c.who
    from pica_castings c
    where c.user_id = ${userId}
      and c.created_at > now() - interval '14 days'
      and not exists (
        select 1 from pica_casting_apps a
        where a.casting_id = c.id and a.character_id = ${characterId}
          and (a.decision = 'yes' or a.status = 'booked')
      )
    order by c.created_at desc
    limit 1`.catch(() => []);
  if (!c) return null;
  // Respect females-only / males-only
  if (!signsUpAlone(wantedGender({ title: String(c.title), attire: String(c.attire || ""), details: String(c.details || ""), who: String(c.who || "any") }), genderOfChar(ch))) return null;

  const reason = scrub(replyText.replace(/\s+/g, " ").trim()).slice(0, 220) || "Okay — I'm in.";
  const [existing] = await sql()`select id, decision from pica_casting_apps where casting_id = ${c.id} and character_id = ${characterId} and user_id = ${userId}`.catch(() => []);
  if (existing) {
    await sql()`update pica_casting_apps set decision = 'yes', reason = ${reason}, status = 'applied' where id = ${existing.id}`;
  } else {
    await sql()`insert into pica_casting_apps (casting_id, user_id, character_id, decision, reason) values (${c.id}, ${userId}, ${characterId}, 'yes', ${reason})`;
  }
  const agency = await studioName(userId);
  await say(userId, characterId, "user", `📣 You signed up for "${c.title}" at ${agency} (from this chat). You're on the list — not booked until they pick you.`);
  await say(userId, characterId, "assistant", reason);
  return String(c.title);
}

/** ✅ Book one who signed up — only if slots (or open max of 8) are not full. You pick who when too many signed up. */
export async function bookApplicant(userId: string, appId: string, personName = "", manual = false): Promise<boolean> {
  await ensure();
  const [a] = await sql()`select a.id, a.character_id, a.account_id, a.status, a.decision, a.casting_id from pica_casting_apps a where a.id = ${appId} and a.user_id = ${userId}`;
  if (!a || a.decision !== "yes" || a.status !== "applied") return false;
  const [c] = await sql()`select title, attire, details, who, fee, boldness, slots, day::text as day, at_time from pica_castings where id = ${a.casting_id}`;
  if (!c) return false;
  // 🚫 A women-only / men-only call can't book someone who doesn't fit (even one who signed up before this check existed).
  if (a.character_id && !manual) { // adding someone by hand is your call
    const who = wantedGender({ title: String(c.title), attire: String(c.attire || ""), details: String(c.details || ""), who: String(c.who || "any") });
    const ch = await getCharacterFor(userId, String(a.character_id)).catch(() => null);
    if (ch && !genderOk(who, genderOfChar(ch))) throw new BizError(`This casting call is ${who === "female" ? "women" : "men"} only, so ${ch.name} can't be booked.`);
  }
  const [cnt] = await sql()`select count(*)::int as n from pica_casting_apps where casting_id = ${a.casting_id} and status = 'booked'`;
  const limit = maxBook(clampSlots(c.slots));
  if (Number(cnt?.n || 0) >= limit) throw new BizError(limit < 8 || Number(c.slots) > 0 ? `You only need ${limit} for this shoot — unbook someone or raise the limit.` : "You can book up to 8 people on one casting call.");

  const [upd] = await sql()`update pica_casting_apps set status = 'booked' where id = ${a.id} and user_id = ${userId} and decision = 'yes' and status = 'applied' returning character_id, account_id, casting_id`;
  if (!upd) return false;
  const explicit = boldNote(Number(c.boldness) || 0);
  const when = whenText(c.day ? String(c.day) : undefined, String(c.at_time || ""));
  if (!upd.character_id) {
    await sql()`insert into pica_dms (user_id, account_id, role, content) values (${userId}, ${upd.account_id}, 'assistant', ${`Just saw I'm booked for "${c?.title}"${when ? ` on ${when}` : ""}${Number(c?.fee) ? ` — ${money(Number(c.fee))}` : ""}! So excited.${when ? "" : " When do you want me?"}`})`.catch(() => {});
    return true;
  }
  // Remind them they already signed up, then that they were booked — so they don't deny the signup
  await say(userId, String(upd.character_id), "user", `📣 You're booked. You already signed up for "${c?.title}" at ${await studioName(userId)}${when ? `, ${when}` : ""}${Number(c?.fee) ? ` (${money(Number(c.fee))})` : ""}, and ${personName || "they"} just picked you. It's on your Today list with anyone else who's booked. ${explicit ? explicit + " " : ""}This is real — you applied and got the job. ${GIG_FLOW} React the way you really would.`);
  await addToShootEvent(userId, String(upd.casting_id), String(upd.character_id), personName).catch(() => {});
  return true;
}

/** ➕ Sign a Pica person up for one of your casting calls yourself (you talked her into it in the DMs), and book her. */
export async function signUpPerson(userId: string, accountId: string, castingId: string, personName = ""): Promise<boolean> {
  await ensure();
  const [c] = await sql()`select id, closed_at, cancelled from pica_castings where id = ${castingId} and user_id = ${userId}`;
  if (!c) throw new BizError("That casting call wasn't found.");
  if (c.closed_at || c.cancelled) throw new BizError("That casting call is closed.");
  const [acct] = await sql()`select id from pica_accounts where id = ${accountId} and user_id = ${userId} and character_id is null`;
  if (!acct) throw new BizError("She wasn't found.");
  const [have] = await sql()`select id, status from pica_casting_apps where casting_id = ${castingId} and user_id = ${userId} and account_id = ${accountId} order by created_at desc limit 1`.catch(() => []);
  if (have?.status === "booked") throw new BizError("She's already booked on that one.");
  let appId = have && have.status !== "cancelled" ? String(have.id) : "";
  if (appId) await sql()`update pica_casting_apps set decision = 'yes', status = 'applied', reason = 'Talked into it in the DMs' where id = ${appId}`;
  else appId = String((await sql()`insert into pica_casting_apps (casting_id, user_id, account_id, decision, reason) values (${castingId}, ${userId}, ${accountId}, 'yes', 'Talked into it in the DMs') returning id`)[0].id);
  return bookApplicant(userId, String(appId), personName);
}

/** ➕ Sign a character up for one of your casting calls yourself (you talked her into it in the chat), and book her. */
export async function signUpCharacter(userId: string, characterId: string, castingId: string, personName = ""): Promise<boolean> {
  await ensure();
  const [c] = await sql()`select id, closed_at, cancelled from pica_castings where id = ${castingId} and user_id = ${userId}`;
  if (!c) throw new BizError("That casting call wasn't found.");
  if (c.closed_at || c.cancelled) throw new BizError("That casting call is closed.");
  const who = await getCharacterFor(userId, characterId).catch(() => null);
  if (!who) throw new BizError("She wasn't found.");
  const [have] = await sql()`select id, status from pica_casting_apps where casting_id = ${castingId} and user_id = ${userId} and character_id = ${characterId} order by created_at desc limit 1`.catch(() => []);
  if (have?.status === "booked") throw new BizError(`${who.name} is already booked on that one.`);
  let appId = "";
  if (have && have.status !== "cancelled") {
    appId = String(have.id);
    await sql()`update pica_casting_apps set decision = 'yes', status = 'applied', reason = 'Talked into it in the chat' where id = ${appId}`;
  } else {
    appId = String((await sql()`insert into pica_casting_apps (casting_id, user_id, character_id, decision, reason) values (${castingId}, ${userId}, ${characterId}, 'yes', 'Talked into it in the chat') returning id`)[0].id);
  }
  return bookApplicant(userId, appId, personName, true); // added by hand: no gender check
}

/** 💵 Pay a booked model the casting call's fee. */
export async function payApplicant(userId: string, appId: string, personName = ""): Promise<number> {
  await ensure();
  const [a] = await sql()`select a.character_id, a.account_id, a.status, a.paid, c.fee, c.title from pica_casting_apps a join pica_castings c on c.id = a.casting_id where a.id = ${appId} and a.user_id = ${userId}`;
  if (!a || a.status !== "booked") throw new BizError("Book her first.");
  if (a.paid) throw new BizError("She's already been paid for this one.");
  if (Number(a.fee) <= 0) throw new BizError("This casting call doesn't pay anything.");
  if (!a.character_id) {
    const [ac] = await sql()`select id, name from pica_accounts where id = ${a.account_id} and user_id = ${userId}`;
    if (!ac) throw new BizError("They weren't found.");
    const t = await payModels(userId, [{ id: String(ac.id), name: String(ac.name) }], Number(a.fee), await studioName(userId), personName, true);
    await sql()`update pica_casting_apps set paid = true where id = ${appId}`;
    // 📷 …and an open photoshoot with her in the DMs counts it as paid too.
    await sql()`update pica_dm_shoots set paid = paid + ${t} where user_id = ${userId} and account_id = ${ac.id} and ended_at is null`.catch(() => {});
    await sql()`insert into pica_dms (user_id, account_id, role, content) values (${userId}, ${ac.id}, 'assistant', ${`Got the payment — thank you!! 🙏`})`.catch(() => {});
    return t;
  }
  const ch = await getCharacterFor(userId, String(a.character_id));
  if (!ch) throw new BizError("She wasn't found.");
  const total = await payModels(userId, [{ id: ch.id, name: ch.name }], Number(a.fee), await studioName(userId), personName);
  await sql()`update pica_casting_apps set paid = true where id = ${appId}`;
  return total;
}

/** Casting info for a page of posts (shown on the post). */
export async function castingTags(postIds: string[]): Promise<Map<string, CastTag>> {
  const out = new Map<string, CastTag>();
  if (!postIds.length) return out;
  await ensure();
  const rows = await sql()`select c.post_id, c.id, c.title, c.attire, c.fee, c.boldness, c.slots,
      (select count(*)::int from pica_casting_apps a where a.casting_id = c.id and a.decision = 'yes') as signed,
      (select count(*)::int from pica_casting_apps a where a.casting_id = c.id and a.status = 'booked') as booked
    from pica_castings c where c.post_id = any(${postIds}::uuid[])`.catch(() => []);
  for (const r of rows) out.set(String(r.post_id), {
    id: String(r.id),
    title: String(r.title),
    attire: String(r.attire),
    fee: Number(r.fee),
    boldness: Number(r.boldness),
    slots: clampSlots(r.slots),
    signed: Number(r.signed),
    booked: Number(r.booked),
  });
  return out;
}

/** 📅 Everyone booked on a casting call shares ONE group event on the Today tab; later sign-ups are added to it. */
/** 🧍 The shoot is already going (started, group still together in person): the group, or null. */
async function runningShoot(userId: string, castingId: string) {
  const [c] = await sql()`select started_group from pica_castings where id = ${castingId} and user_id = ${userId}`;
  const g = c?.started_group ? await getGroup(userId, String(c.started_group)).catch(() => null) : null;
  return g && g.in_person_place != null ? g : null;
}
/** ➕ Bring late bookings into the shoot that's already running: they join the group in person. */
async function joinRunningShoot(userId: string, castingId: string, characterIds: string[], personName: string): Promise<boolean> {
  const g = await runningShoot(userId, castingId);
  if (!g) return false;
  const have = new Set((g.member_ids as string[]).map(String));
  const late = characterIds.filter(id => !have.has(id));
  if (late.length) {
    const next = await bringTogether(userId, String(g.member_ids[0]), [...(g.member_ids as string[]).slice(1).map(String), ...late], g.in_person_place || "", personName);
    await sql()`update pica_castings set started_group = ${next.id} where id = ${castingId} and user_id = ${userId}`;
  }
  return true;
}
async function addToShootEvent(userId: string, castingId: string, characterId: string, personName = ""): Promise<void> {
  // 📸 Booked after the shoot began: she joins the group that's already together, no new event.
  if (await joinRunningShoot(userId, castingId, [characterId], personName).catch(() => false)) return;
  const [c] = await sql()`select title, details, fee, day::text as day, at_time, event_id from pica_castings where id = ${castingId} and user_id = ${userId}`;
  if (!c?.day) return;
  if (c.event_id) {
    const r = await sql()`update todo_events set character_ids = case when ${characterId}::uuid = any(character_ids) then character_ids else array_append(character_ids, ${characterId}::uuid) end where id = ${c.event_id} and user_id = ${userId} returning id`;
    if (r.length) return;
  }
  const details = [`📸 Casting-call photoshoot at ${await studioName(userId)}.`, Number(c.fee) ? `Pays ${money(Number(c.fee))}.` : "", "Tap Start when it begins — then you pick who's in each shot.", String(c.details || "")].filter(Boolean).join(" ").slice(0, 600);
  const [ev] = await sql()`insert into todo_events (user_id, title, details, day, at_time, character_ids) values (${userId}, ${`📸 ${String(c.title)}`.slice(0, 120)}, ${details}, ${c.day}::date, ${String(c.at_time || "")}, ${[characterId]}::uuid[]) returning id`;
  await sql()`update pica_castings set event_id = ${ev.id} where id = ${castingId}`;
}

/** Is this Today event a casting-call shoot? (so the Today tab can offer Start) */
export async function castingEvents(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  await ensure();
  const rows = await sql()`select event_id from pica_castings where event_id = any(${ids}::uuid[])`.catch(() => []);
  return new Set(rows.map(r => String(r.event_id)));
}

/** ▶ The day has come: everyone booked is brought together at the studio as one group shoot, and the event is done. */
export async function startCastingShoot(userId: string, eventId: string, personName: string): Promise<{ groupId?: string; characterId?: string }> {
  await ensure();
  const [c] = await sql()`select id, title, started_group from pica_castings where event_id = ${eventId} and user_id = ${userId}`;
  if (!c) throw new BizError("That isn't a casting-call shoot.");
  const [ev] = await sql()`select character_ids, day::text as day from todo_events where id = ${eventId} and user_id = ${userId}`;
  if (!ev && c.started_group) return { groupId: String(c.started_group) }; // already started (a second tap): just open it
  if (!ev) throw new BizError("That event wasn't found.");
  // Only the people booked on this call are ever in its shoot, whoever else got added to the event.
  const booked = new Set((await sql()`select character_id from pica_casting_apps where casting_id = ${c.id} and user_id = ${userId} and status = 'booked' and character_id is not null`).map(r => String(r.character_id)));
  const ids = ((ev.character_ids as string[]) || []).map(String).filter(id => booked.has(id));
  if (!ids.length) throw new BizError("Nobody is booked yet.");
  const tellFlow = () => Promise.all(ids.map(id => say(userId, id, "user", `📸 The shoot "${String(c.title)}" is starting. ${GIG_FLOW}`).catch(() => {})));
  // 🧍 Late bookings on a shoot that's already running: tapping Start brings them into that group.
  if (await joinRunningShoot(userId, String(c.id), ids, personName).catch(() => false)) {
    await tellFlow();
    await sql()`delete from todo_events where id = ${eventId} and user_id = ${userId}`;
    const [now] = await sql()`select started_group from pica_castings where id = ${c.id}`;
    return { groupId: String(now.started_group) };
  }
  for (const id of ids) {
    const gone = await awayFor(userId, id).catch(() => null);
    if (gone) { const [ch] = await sql()`select name from chat_characters where id = ${id}`; throw new BizError(awayText(String(ch?.name || "She"), gone)); }
  }
  await tellFlow();   // goes in before they're brought together, so the group catch-up carries it
  const finish = (gid?: string) => sql()`delete from todo_events where id = ${eventId} and user_id = ${userId}`.then(() => sql()`update pica_castings set started_group = ${gid || null} where id = ${c.id}`);
  if (ids.length < 2) { await finish(); return { characterId: ids[0] }; } // just one booked: it's her chat
  const g = await bringTogether(userId, ids[0], ids.slice(1), `${await studioName(userId)} studio — ${String(c.title)}`.slice(0, 120), personName);
  await finish(g.id);
  return { groupId: g.id };
}

export type CastRow = { id: string; postId: string | null; title: string; attire: string; fee: number; when: string; signed: number; booked: number; unpaid: number; closed: boolean; cancelled: boolean };

/** 📋 Every casting call you've posted, newest first, open ones on top. */
export async function castingList(userId: string): Promise<CastRow[]> {
  await ensure();
  const rows = await sql()`select c.id, c.post_id, c.title, c.attire, c.fee, c.day::text as day, c.at_time, c.closed_at, c.cancelled,
      (select count(*)::int from pica_casting_apps a where a.casting_id = c.id and a.decision = 'yes') as signed,
      (select count(*)::int from pica_casting_apps a where a.casting_id = c.id and a.status = 'booked') as booked,
      (select count(*)::int from pica_casting_apps a where a.casting_id = c.id and a.status = 'booked' and not a.paid) as unpaid
    from pica_castings c where c.user_id = ${userId} order by (c.closed_at is null) desc, c.created_at desc limit 100`;
  return rows.map(r => ({ id: String(r.id), postId: r.post_id ? String(r.post_id) : null, title: String(r.title), attire: String(r.attire || ""), fee: Number(r.fee), when: whenText(r.day ? String(r.day) : undefined, String(r.at_time || "")),
    signed: Number(r.signed), booked: Number(r.booked), unpaid: Number(r.unpaid), closed: !!r.closed_at, cancelled: !!r.cancelled }));
}

/** 🧹 The shoot is over (closed or cancelled): everything that said it was on comes down together. The in-person banner
 *  (the group at the studio, or a one-on-one visit there), the appointments on Today, and anyone who signed up but was
 *  never booked is told she wasn't part of it. Only the people booked were ever in the shoot. */
async function wrapUpShoot(userId: string, c: { id: string; title: unknown; day: unknown }, bookedIds: string[], how: "closed" | "cancelled"): Promise<void> {
  const title = String(c.title || ""), day = c.day ? String(c.day) : "";
  const studio = await studioName(userId).catch(() => "");
  // 🧍 The group is still together at the studio: send everyone home, and say why.
  const [row] = await sql()`select started_group from pica_castings where id = ${c.id} and user_id = ${userId}`.catch(() => []);
  const g = row?.started_group ? await getGroup(userId, String(row.started_group)).catch(() => null) : null;
  if (g && g.in_person_place != null) {
    await endGroupInPerson(userId, g).catch(() => null);
    await sql()`insert into chat_group_messages (group_id, user_id, content) values (${g.id}, ${userId}, ${how === "closed" ? `📸 The "${title}" shoot is over.` : `🚫 The "${title}" shoot was cancelled.`})`.catch(() => {});
  }
  if (bookedIds.length) {
    // 🧍 A one-on-one visit at the studio ends too.
    await sql()`update chat_in_person set ended_at = now() where user_id = ${userId} and character_id = any(${bookedIds}::uuid[]) and ended_at is null
      and (place ilike '%studio%' or place ilike '%shoot%' or place ilike ${`%${title.replace(/[%_]/g, "")}%`} or (${studio} <> '' and place ilike ${`%${studio.replace(/[%_]/g, "")}%`}))`.catch(() => {});
    // 📅 Their appointments for this shoot come off Today.
    await sql()`update chat_plans set status = ${how === "closed" ? "done" : "skipped"} where user_id = ${userId} and character_id = any(${bookedIds}::uuid[]) and status = 'planned'
      and (${day || null}::date is null or day = ${day || null}::date)
      and (title ilike '%shoot%' or details ilike '%shoot%' or title ilike '%casting%' or title ilike ${`%${title.replace(/[%_]/g, "")}%`} or (${studio} <> '' and (title ilike ${`%${studio.replace(/[%_]/g, "")}%`} or details ilike ${`%${studio.replace(/[%_]/g, "")}%`})))`.catch(() => {});
  }
  // 📅 Any leftover event for it (a copy made when someone was added late) goes too.
  await sql()`delete from todo_events where user_id = ${userId} and title = ${`📸 ${title}`.slice(0, 120)} and (${day || null}::date is null or day = ${day || null}::date)`.catch(() => {});
  // 🙅 She signed up but was never booked: she was not in it, and she knows.
  const left = await sql()`select character_id from pica_casting_apps where casting_id = ${c.id} and user_id = ${userId} and character_id is not null and decision = 'yes' and status = 'applied'`.catch(() => []);
  for (const a of left) {
    await say(userId, String(a.character_id), "user", `📸 The "${title}" casting call has ${how === "closed" ? "closed and the shoot is done" : "been cancelled"}. You signed up but you were never booked, so you were NOT part of that shoot: you weren't there, you didn't model, and you weren't paid. Don't talk as if you were.`).catch(() => {});
  }
  await sql()`update pica_casting_apps set status = 'cancelled' where casting_id = ${c.id} and user_id = ${userId} and status = 'applied' and decision = 'yes'`.catch(() => {});
}

/** ✅ Close a casting call: everyone booked who hasn't been paid is paid, its Today event is cleared, and everyone
 *  booked is told the shoot happened — whether or not it really did. */
export async function closeCasting(userId: string, castingId: string, personName = ""): Promise<{ paid: number; people: number }> {
  await ensure();
  const [c] = await sql()`select id, title, fee, day::text as day, at_time, event_id, closed_at from pica_castings where id = ${castingId} and user_id = ${userId}`;
  if (!c) throw new BizError("That casting call wasn't found.");
  if (c.closed_at) throw new BizError("That casting call is already closed.");
  const apps = await sql()`select id, character_id, account_id, paid from pica_casting_apps where casting_id = ${c.id} and user_id = ${userId} and status = 'booked'`;
  let total = 0;
  for (const a of apps) {
    if (a.paid || Number(c.fee) <= 0) continue;
    total += await payApplicant(userId, String(a.id), personName); // stops with a clear message if the money isn't there
  }
  await sql()`update pica_castings set closed_at = now(), event_id = null where id = ${c.id}`;
  if (c.event_id) await sql()`delete from todo_events where id = ${c.event_id} and user_id = ${userId}`.catch(() => {});
  const when = whenText(c.day ? String(c.day) : undefined, String(c.at_time || ""));
  const agency = await studioName(userId);
  for (const a of apps) {
    const line = `📸 The "${c.title}" shoot at ${agency}${when ? ` (${when})` : ""} is done — it happened and it went well. ${Number(c.fee) ? `You've been paid ${money(Number(c.fee))}. ` : ""}Talk about it the way you would after a real shoot.`;
    if (a.character_id) await say(userId, String(a.character_id), "user", line).catch(() => {});
    else if (a.account_id) await sql()`insert into pica_dms (user_id, account_id, role, content) values (${userId}, ${a.account_id}, 'assistant', ${`Thanks for the shoot${Number(c.fee) ? " and the payment" : ""}! It was great. 🙏`})`.catch(() => {});
  }
  await wrapUpShoot(userId, { id: String(c.id), title: c.title, day: c.day }, apps.map(a => (a.character_id ? String(a.character_id) : "")).filter(Boolean), "closed");
  return { paid: total, people: apps.length };
}

/** 🚫 Cancel a shoot. Nobody booked → nobody is told. Anyone booked gets a note (no reply needed — they react when you next talk);
 *  anyone already paid owes 50% of it back, which comes back to your spending money. */
export async function cancelCasting(userId: string, castingId: string, personName = ""): Promise<{ told: number; refund: number }> {
  await ensure();
  const [c] = await sql()`select id, title, fee, day::text as day, at_time, event_id, closed_at from pica_castings where id = ${castingId} and user_id = ${userId}`;
  if (!c) throw new BizError("That casting call wasn't found.");
  if (c.closed_at) throw new BizError("That casting call is already closed.");
  const apps = await sql()`select id, character_id, account_id, paid from pica_casting_apps where casting_id = ${c.id} and user_id = ${userId} and status = 'booked'`;
  const back = Math.floor(Number(c.fee) / 2);
  let refund = 0;
  const agency = await studioName(userId);
  const when = whenText(c.day ? String(c.day) : undefined, String(c.at_time || ""));
  for (const a of apps) {
    const owes = !!a.paid && back > 0;
    if (owes) refund += back;
    // Cancelling is always a third party's call (the client or the studio behind the shoot), never theirs.
    const by = `a third party (the client behind the shoot), not ${personName || "them"}: ${personName || "they"} had no say in it`;
    const note = `🚫 The "${c.title}" shoot at ${agency}${when ? ` (${when})` : ""} was cancelled by ${by}. ${owes ? `You'd already been paid in advance, so you give back half of it (${money(back)}) — it's been taken care of. ` : "You hadn't been paid yet, so you owe nothing and give nothing back. "}Nobody asked you to answer. Only if they bring it up or you talk, react the way you really would — upset, disappointed or indifferent, depending on your personality and how you feel about them. Don't blame ${personName || "them"} for it.`;
    if (a.character_id) await say(userId, String(a.character_id), "user", note).catch(() => {});
    else if (a.account_id) {
      const [ac] = await sql()`select traits from pica_accounts where id = ${a.account_id} and user_id = ${userId}`.catch(() => []);
      const cold = Number(cleanTraits(ac?.traits).coldness) >= 6;
      await sql()`insert into pica_dms (user_id, account_id, role, content) values (${userId}, ${a.account_id}, 'assistant', ${cold ? `Okay, saw the shoot was cancelled by the client. Fine.${owes ? ` I'll send back half of what I was paid in advance (${money(back)}).` : ""}` : `Oh no, the "${c.title}" shoot got cancelled by the client? That's disappointing.${owes ? ` I'll send half of my advance back (${money(back)}).` : ""}`})`.catch(() => {});
    }
  }
  await sql()`update pica_casting_apps set status = 'cancelled' where casting_id = ${c.id} and user_id = ${userId} and status = 'booked'`;
  await sql()`update pica_castings set closed_at = now(), cancelled = true, event_id = null where id = ${c.id}`;
  if (c.event_id) await sql()`delete from todo_events where id = ${c.event_id} and user_id = ${userId}`.catch(() => {});
  if (refund > 0) await sql()`update users set wallet = wallet + ${refund} where id = ${userId}`;
  await wrapUpShoot(userId, { id: String(c.id), title: c.title, day: c.day }, apps.map(a => (a.character_id ? String(a.character_id) : "")).filter(Boolean), "cancelled");
  return { told: apps.length, refund };
}
