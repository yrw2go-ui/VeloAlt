// 👀 Scene peeks: during a live scene, "*peek*" shows a photo of the moment — the place, her outfit
// for the outing, what she's doing right now — as if they were standing there looking. She never
// knows: no reply, and the peek and its picture are left out of everything she reads.
// Two steps: the description is shown first so they can fix it, then exactly that is made.
import { saveOutfit } from "./outfit";
import { sql } from "./db";
import { type Character, referenceUrls, type Scene } from "./characters";
import { startMedia, type Media } from "./media";
import { allowsSuggestive, mediaMood } from "./traits";
import { scrub } from "./secrets";
import { writeText } from "./llm";
import { brainFor } from "./whichBrain";
import { sceneTime } from "./sceneClock";
import { isValidTimeZone, formatClock, zonedParts } from "./localTime";
import { partOfDay } from "./calendar";
import { inPersonFor } from "./inPerson";
import { onTheClockAtMine } from "./whereabouts";
import { myRefs } from "./picagram";

// ⏱️ They're watching a spinner for this one: if a brain drags its feet, the plain description
// (the scene's own details and her usual clothes) goes in the box for them to edit instead.
const DRAFT_BUDGET = { ms: 25_000 };

export const PEEK = /^\s*\*?\s*pe(e|a)k\s*\*?\s*[.!]?\s*$/i;
// 👁️ "ICU": you're with her in person right now (no scene) — a picture of what you see.
export const ICU = /^\s*\*?\s*icu\s*\*?\s*[.!]?\s*$/i;

/** What the camera would see right now, written from the whole scene so far. Her outfit stays the
 *  same all scene (starting from the last peek), with only the changes that happened since. */
async function describeMoment(ch: Character, scene: Scene, lines: { role: string; content: string; peek?: boolean }[], romantic: boolean, lastPeek: string, time: string, writer: string, us = false): Promise<string> {
  const all = lines.map(l => (l.peek ? "— (your last peek was here) —" : `${l.role === "assistant" ? ch.name : "Them"}: ${l.content}`)).join("\n");
  const transcript = all.length > 12000 ? "…" + all.slice(-12000) : all;
  const raw = await writeText(writer, `You write the description for ONE photo for an image generator. ${ch.name} and the person are on a VIDEO CHAT together right now (below). ${us
  ? `The photo is a screenshot of the call with BOTH of them in it — two windows side by side, each in their own place: ${ch.name} on her camera wherever she is, and the person on theirs wherever they are. Describe both: each one's place, time of day and lighting, what each is wearing, what each is doing, and both their expressions as they look at each other on screen.`
  : `The photo is what the person sees of her on their screen this moment — her camera's view of her, wherever she is: they are not in the picture, and nothing of their place is either. Describe ${ch.name} in this exact moment: where they are (the place, time of day, lighting), what she is wearing, what she is doing, her pose and expression — either candid and unaware, or glancing at them.`}
OUTFIT CONTINUITY: she wears ONE outfit for the whole video chat. ${lastPeek ? "Start from exactly what she wore in THE LAST PEEK" : `Start from the outfit in the scene's details or what she said she's wearing (else what fits the outing and her usual style${ch.casual_wear ? `: ${ch.casual_wear}` : ""})`}, then apply only the changes that actually happened during the video chat, in order${lastPeek ? " (especially after the last peek)" : ""}: took off a jacket → no jacket from then on, until she puts it back on; same for shoes, a hat, glasses, hair up or down, a spill, getting wet. Keep every other detail identical — the same colors, items and accessories. Nothing changes just because time passed. The same goes for the place: stay wherever she is on her end, as the chat says.
${ch.explicit_ok && romantic ? "Nudity is fine when it fits." : romantic ? "Flattering and flirty is fine; swimwear at the beach or pool is okay; no nudity or lingerie." : "Family-friendly, fully clothed."} One or two sentences, under 300 characters, no names of real people, output only the description.`, `VIDEO CHAT: ${scene.title}${scene.details ? ` — ${scene.details}` : ""}\nTIME RIGHT NOW: ${time} (match the light and sky to it)\nHER LOOK: ${ch.appearance || "(see reference pictures)"}${lastPeek ? `\nTHE LAST PEEK: ${lastPeek}` : ""}\n\nTHE VIDEO CHAT SO FAR:\n${transcript || "(it just started)"}`, 300, DRAFT_BUDGET);
  const text = raw.replace(/\s+/g, " ").trim();
  // If no AI could write it, still give them something real to edit: the scene's own details, outfit and time.
  return text.slice(0, 380) || sceneFallback(ch.name, scene.title, scene.details, time, lastPeek);
}

/** Step 1: the description of the moment, for them to check (and tweak) before anything is made. */
export async function draftPeek(userId: string, ch: Character, scene: Scene, adult: boolean, writer?: string, us = false): Promise<string> {
  const rows = (await sql()`select msg.role, msg.content, msg.peek, m.description from velo_messages msg left join velo_media m on m.id = msg.media_id
    where msg.user_id = ${userId} and msg.character_id = ${ch.id} and msg.scene_id = ${scene.id} and (not msg.peek or (msg.media_id is not null and m.status = 'done'))
    order by msg.created_at desc limit 120`).reverse();
  const lastPeek = String([...rows].reverse().find(r => r.peek)?.description || "");
  // Only the latest peek marks a spot in the transcript; older ones don't matter.
  const lastIdx = rows.map(r => !!r.peek).lastIndexOf(true);
  const lines = rows.filter((r, i) => !r.peek || i === lastIdx).map(r => ({ role: String(r.role), content: String(r.content), peek: !!r.peek }));
  const [u] = await sql()`select time_zone from users where id = ${userId}`;
  const time = sceneTime(scene, isValidTimeZone(u?.time_zone) ? u.time_zone : "America/Chicago").label;
  return describeMoment(ch, scene, lines, romanticFor(ch, adult), lastPeek, time, writer ?? ch.brain, us);
}

const romanticFor = (ch: Character, adult: boolean) => adult && !!ch.romantic && allowsSuggestive(ch.traits);

/** Step 2: make the picture from their (possibly edited) description, with her chosen reference pictures. */
export async function peekAt(userId: string, ch: Character, scene: Scene | null, adult: boolean, description: string, us = false, placePhotoId = "", asOutfit = false, outfitFull = false): Promise<{ media: Media; userMsgId: string; mediaMsgId: string }> {
  const romantic = romanticFor(ch, adult);
  const desc = scrub(description.replace(/\s+/g, " ").trim()).slice(0, 1500);
  // 📸 The two of you in it: your own photos come along as well, and the picture service is told
  // which reference is whose — the same way a group photo works. Your words still go through as written.
  const [u] = us ? await sql()`select name from users where id = ${userId}` : [];
  const mineRefs = us ? await myRefs(userId).catch(() => []) : [];
  const hers = await referenceUrls(ch);
  const media = await startMedia(userId, { kind: "image", with_me: true, they_asked: true, description: desc },
    { characterId: ch.id, who: ch.name, appearance: ch.appearance, refs: us ? hers.slice(0, 2) : hers, romantic, mood: mediaMood(ch.traits), offer: false, other: null, peek: true, raw: true, ...(placePhotoId ? { placePhotoId } : {}),
      ...(us ? { mine: true, people: [{ name: String(u?.name || "me"), refs: mineRefs.slice(0, 2), appearance: "" }] } : {}) });
  if (asOutfit) await saveOutfit(userId, ch.id, scene?.id || null, desc, outfitFull).catch(() => {}); // 👗 the prompt becomes what she's wearing
  const [mine] = await sql()`insert into velo_messages (user_id, role, content, character_id, scene_id, peek) values (${userId}, 'user', ${us ? "*us*" : scene ? "*peek*" : "*ICU*"}, ${ch.id}, ${scene?.id || null}, true) returning id`;
  const [pic] = await sql()`insert into velo_messages (user_id, role, content, media_id, character_id, scene_id, peek, created_at)
    values (${userId}, 'assistant', '(peek)', ${media.id}, ${ch.id}, ${scene?.id || null}, true, now() + interval '5 milliseconds') returning id`;
  return { media, userMsgId: String(mine.id), mediaMsgId: String(pic.id) };
}

/** A peek description built straight from the scene (when no AI could write one). */
export function sceneFallback(who: string, title: string, details: string, time: string, lastPeek = ""): string {
  if (lastPeek) return `${lastPeek.replace(/\.$/, "")} — ${time.split(" — ")[1] || time}, candid, glancing at the camera`.slice(0, 380);
  return `${who} during ${title}${details ? `: ${details.replace(/\.$/, "")}` : ""}. ${time.split(" — ")[1] || time} light, candid, glancing at the camera`.slice(0, 380);
}

/** 👁️ ICU, step 1: you're with her in person (not in a scene) — what you'd see right now, from the chat so far,
 *  the real time of day and what she'd be wearing (her last ICU look from the last few hours, else work or casual clothes). */
export async function draftIcu(userId: string, ch: Character, adult: boolean, writer?: string, us = false): Promise<string> {
  const together = await inPersonFor(userId, ch.id);
  // 🏠 Working at your house on the clock counts as being there.
  const onClockHere = !together && await onTheClockAtMine(userId, ch.id).catch(() => false);
  const rows = (await sql()`select msg.role, msg.content from velo_messages msg
    where msg.user_id = ${userId} and msg.character_id = ${ch.id} and not msg.peek and msg.media_id is null and msg.scene_id is null
    order by msg.created_at desc limit 40`).reverse();
  const [last] = await sql()`select m.description from velo_messages msg join velo_media m on m.id = msg.media_id
    where msg.user_id = ${userId} and msg.character_id = ${ch.id} and msg.peek and msg.scene_id is null and m.status = 'done' and msg.created_at > now() - interval '4 hours'
    order by msg.created_at desc limit 1`;
  const lastLook = String(last?.description || "");
  const [u] = await sql()`select time_zone from users where id = ${userId}`;
  const tz = isValidTimeZone(u?.time_zone) ? u.time_zone : "America/Chicago";
  const now = Date.now(), p = zonedParts(now, tz);
  const time = `${formatClock(now, tz)} — ${partOfDay(p.hour)}`;
  const hm = `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
  const dow = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  const atWork = !!(ch.work_attire && ch.work_start && ch.work_end && (ch.work_days || []).includes(dow) && hm >= ch.work_start && hm < ch.work_end);
  const romantic = romanticFor(ch, adult);
  const transcript = rows.map(r => `${r.role === "assistant" ? ch.name : "Them"}: ${r.content}`).join("\n");
  const raw = await writeText(writer ?? await brainFor(userId), `You write the description for ONE photo for an image generator. ${us
  ? `The person is with ${ch.name} in person right now (not a planned outing — just together, wherever the chat says they are) and the two of them are having a photo taken OF THEM BOTH: both are in the picture, together — side by side, an arm round each other, leaning in, or a selfie held out at arm's length. Describe the two of them in this exact moment: where they are (the place, time of day, lighting), what each of them is wearing, what they are doing and how they are standing or sitting together, and both their expressions.`
  : `The person is with ${ch.name} in person right now (not a planned outing — just together, wherever the chat says they are) and is looking at her: the photo is exactly what they see from where they are; they are behind the camera and NOT in the picture. Describe ${ch.name} in this exact moment: where they are (the place, time of day, lighting), what she is wearing, what she is doing, her pose and expression — candid and unaware, or glancing at them.`}
WHERE: what the recent chat says (her place, his place, the car, a store…); if it doesn't say, somewhere that fits the time of day and her life.
OUTFIT: ${lastLook ? "exactly what she wore in THE LAST LOOK (same colors and items), plus only changes the chat mentions since" : `what she said she's wearing, else ${atWork ? `her work clothes (${ch.work_attire})` : `what fits the time and place in her usual style${ch.casual_wear ? ` (${ch.casual_wear})` : ""}`}`}.
${ch.explicit_ok && romantic ? "Nudity is fine when it fits." : romantic ? "Flattering and flirty is fine; swimwear at the beach or pool is okay; no nudity or lingerie." : "Family-friendly, fully clothed."} One or two sentences, under 300 characters, no names of real people, output only the description.`,
    `${onClockHere ? "WHERE YOU ARE TOGETHER: at the person's house — she's there working, on the clock, so somewhere in the house that fits her job\n" : together?.place === "home" && ch.live_in ? "WHERE YOU ARE TOGETHER: at home — the house you share, so somewhere in it (the kitchen, the sofa, her room, the back step)\n" : together?.place ? `WHERE YOU ARE TOGETHER: ${together.place}\n` : ""}TIME NOW: ${time} (match the light and sky to it)${atWork ? `\nSHE'S AT WORK HOURS (${ch.job || "work"})` : ""}\nHER LOOK: ${ch.appearance || "(see reference pictures)"}${lastLook ? `\nTHE LAST LOOK: ${lastLook}` : ""}\n\nRECENT CHAT:\n${transcript.slice(-8000) || "(nothing yet)"}`, 300, DRAFT_BUDGET);
  const text = raw.replace(/\s+/g, " ").trim();
  if (text) return text.slice(0, 380);
  // No AI answer: still something real to edit.
  const outfit = lastLook ? "" : atWork ? `, in her work clothes (${ch.work_attire})` : ch.casual_wear ? `, wearing ${ch.casual_wear}` : "";
  if (us) return `${ch.name} and me together${outfit}, close in beside each other, both looking at the camera. ${partOfDay(p.hour)} light`;
  return lastLook ? `${lastLook.replace(/\.$/, "")} — ${partOfDay(p.hour)}, candid, glancing at the camera` : `${ch.name} right here with me${outfit}. ${partOfDay(p.hour)} light, candid, glancing at the camera`;
}
