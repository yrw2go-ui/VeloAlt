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
import { studioName, payModels, BizError, MAX_FEE } from "./shootBiz";

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= (async () => {
  await sql()`create table if not exists pica_castings (id uuid primary key default gen_random_uuid(), user_id uuid not null, post_id uuid, title text not null, attire text not null default '', details text not null default '', fee int not null default 0, boldness int not null default 3, created_at timestamptz not null default now())`;
  await sql()`create table if not exists pica_casting_apps (id uuid primary key default gen_random_uuid(), casting_id uuid not null, user_id uuid not null, character_id uuid, decision text not null, reason text not null default '', status text not null default 'applied', paid boolean not null default false, created_at timestamptz not null default now())`;
  await sql()`alter table pica_casting_apps alter column character_id drop not null`;
  await sql()`alter table pica_casting_apps add column if not exists account_id uuid`;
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

export type CastIn = { title: string; attire: string; details: string; fee: number; boldness: number; slots?: number; who?: "any" | "female" | "male" };
export type CastTag = { id: string; title: string; attire: string; fee: number; boldness: number; slots: number; signed: number; booked: number };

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
export function genderOk(wanted: "any" | "female" | "male", gender?: string | null): boolean {
  if (wanted === "any") return true;
  const g = String(gender || "").toLowerCase();
  if (!g) return false; // unknown gender → not eligible for women-only / men-only
  return g === wanted;
}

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
export function wouldApply(traits: unknown, c: { fee: number; boldness: number }, roll = Math.random(), bio = ""): boolean {
  const t = cleanTraits(traits);
  const of = isAdultContentOpen(bio);
  const fee = c.fee;
  const b = c.boldness;

  let score = comfortOf(traits) - b;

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

async function reasonFor(c: Character, yes: boolean, call: CastIn, agency: string, who: string): Promise<string> {
  const explicit = boldNote(call.boldness);
  const publicNote = call.boldness >= 8
    ? "This will be posted publicly on Picagram. Most people hesitate about public explicit work unless the pay is high or they already do adult content."
    : "";
  const raw = await writeText(await brainForCharacter(c.id), `You are ${c.name}. ${c.personality || ""}
You just saw a casting call from ${agency}, the modeling agency run by ${who || "someone you know"}: "${call.title}" — the look is ${call.attire || "not specified"}, rated ${BOLD_LABELS[call.boldness] || ""}, and it pays ${call.fee ? money(call.fee) : "nothing"}.
${explicit ? explicit + "\n" : ""}${publicNote ? publicNote + "\n" : ""}You have decided to ${yes ? "SIGN UP for it" : "PASS on it"}. Write what you would say about it in ONE short line (under 140 characters), in your own voice and the way you really text — ${yes ? "excited, nervous, cheeky, professional or about the money, whatever fits you" : "polite, blunt, embarrassed or joking — hesitation about public/explicit is normal"}. If the shoot is explicit and you signed up, it is fine to acknowledge that you know what you are agreeing to. No quotation marks, no stock phrases. Output only the line.`,
    "Write your line.", 80, { ms: 15_000 }).catch(() => "");
  return scrub(raw.replace(/\s+/g, " ").replace(/^["']|["']$/g, "").trim()).slice(0, 220) || plain(yes, call.boldness);
}

/** Land a line in her chat. Use assistant for HER words so the brain treats them as hers. */
const say = (userId: string, characterId: string, role: "user" | "assistant", content: string) =>
  sql()`insert into velo_messages (user_id, role, content, character_id) values (${userId}, ${role}, ${content.slice(0, 1500)}, ${characterId})`;

function captionFor(call: CastIn, explicit: string): string {
  const need = call.slots && call.slots > 0 ? `Need: ${call.slots} model${call.slots === 1 ? "" : "s"}` : "";
  return [`📣 CASTING CALL — ${call.title}`, call.attire && `Look: ${call.attire} (${BOLD_LABELS[call.boldness]})`, explicit, `Pay: ${call.fee ? `${money(call.fee)} per model` : "unpaid"}`, need, call.details].filter(Boolean).join("\n");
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
  };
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
  const [row] = await sql()`insert into pica_castings (user_id, post_id, title, attire, details, fee, boldness, slots) values (${userId}, ${post.id}, ${call.title}, ${call.attire}, ${call.details}, ${call.fee}, ${call.boldness}, ${call.slots ?? 0}) returning id`;
  const ids = (await sql()`select id from chat_characters where created_by = ${userId} and (owner_id is null or intro_status = 'accepted')`).map(r => String(r.id)).sort(() => Math.random() - 0.5).slice(0, 12);
  const chars = (await Promise.all(ids.map(id => getCharacterFor(userId, id).catch(() => null)))).filter((c): c is Character => !!c);
  let signed = 0;
  let responded = 0; // people who actually replied (yes or spoken no)
  await Promise.all(chars.map(async c => {
    // Females-only / males-only listings: wrong gender never signs up (silent skip)
    if (!genderOk(who, c.gender)) return;
    const openText = `${c.explicit_ok ? "onlyfans adult content nsfw explicit" : ""} ${c.personality || ""} ${c.backstory || ""}`;
    const yes = wouldApply(c.traits, call, Math.random(), openText);
    // ~50% of rejections are silent: no AI call, no row — saves credits
    if (!yes && Math.random() < 0.5) return;
    const reason = await reasonFor(c, yes, call, agency, personName);
    await sql()`insert into pica_casting_apps (casting_id, user_id, character_id, decision, reason) values (${row.id}, ${userId}, ${c.id}, ${yes ? "yes" : "no"}, ${reason})`;
    responded++;
    if (yes) {
      signed++;
      // Context as user + HER own signup line as assistant so the brain owns the decision
      await say(userId, c.id, "user", `📣 Casting call from ${agency} on Pica: "${call.title}" — look: ${call.attire || "not specified"} (${BOLD_LABELS[call.boldness]}); pay: ${call.fee ? money(call.fee) : "none"}. ${explicit ? explicit + " " : ""}${personName || "They"} runs the agency. You chose to sign up. Reply as yourself.`);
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
You just saw a casting call from ${agency}, a modeling agency: "${call.title}" — the look is ${call.attire || "not specified"}, rated ${BOLD_LABELS[call.boldness]}, paying ${call.fee ? money(call.fee) : "nothing"}.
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
  const [c] = await sql()`select id, post_id, title, attire, details, fee, boldness, slots from pica_castings where id = ${castingId} and user_id = ${userId}`;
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
  return { fee, signed, changed };
}

export type App = { id: string; characterId: string | null; accountId: string | null; name: string; portrait: string | null; decision: "yes" | "no"; reason: string; status: string; paid: boolean };

export async function castingFor(userId: string, postId: string): Promise<{ casting: CastTag; apps: App[] } | null> {
  await ensure();
  const [c] = await sql()`select id, title, attire, fee, boldness, slots from pica_castings where post_id = ${postId} and user_id = ${userId}`;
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
    select c.id, c.title, c.attire, c.fee, c.boldness, c.details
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
  if (!genderOk(wantedGender({ title: String(c.title), attire: String(c.attire || ""), details: String(c.details || "") }), ch.gender)) return null;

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
export async function bookApplicant(userId: string, appId: string, personName = ""): Promise<boolean> {
  await ensure();
  const [a] = await sql()`select a.id, a.character_id, a.account_id, a.status, a.decision, a.casting_id from pica_casting_apps a where a.id = ${appId} and a.user_id = ${userId}`;
  if (!a || a.decision !== "yes" || a.status !== "applied") return false;
  const [c] = await sql()`select title, fee, boldness, slots from pica_castings where id = ${a.casting_id}`;
  if (!c) return false;
  const [cnt] = await sql()`select count(*)::int as n from pica_casting_apps where casting_id = ${a.casting_id} and status = 'booked'`;
  const limit = maxBook(clampSlots(c.slots));
  if (Number(cnt?.n || 0) >= limit) throw new BizError(limit < 8 || Number(c.slots) > 0 ? `You only need ${limit} for this shoot — unbook someone or raise the limit.` : "You can book up to 8 people on one casting call.");

  const [upd] = await sql()`update pica_casting_apps set status = 'booked' where id = ${a.id} and user_id = ${userId} and decision = 'yes' and status = 'applied' returning character_id, account_id, casting_id`;
  if (!upd) return false;
  const explicit = boldNote(Number(c.boldness) || 0);
  if (!upd.character_id) {
    await sql()`insert into pica_dms (user_id, account_id, role, content) values (${userId}, ${upd.account_id}, 'assistant', ${`Just saw I'm booked for "${c?.title}"${Number(c?.fee) ? ` — ${money(Number(c.fee))}` : ""}! So excited. When do you want me?`})`.catch(() => {});
    return true;
  }
  // Remind them they already signed up, then that they were booked — so they don't deny the signup
  await say(userId, String(upd.character_id), "user", `📣 You're booked. You already signed up for "${c?.title}" at ${await studioName(userId)}${Number(c?.fee) ? ` (${money(Number(c.fee))})` : ""}, and ${personName || "they"} just picked you. ${explicit ? explicit + " " : ""}This is real — you applied and got the job. React the way you really would.`);
  return true;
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
