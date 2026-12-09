// 💌 What happens the moment a present lands.
//
// She doesn't wait to be asked about it: she messages straight back, in her own voice, and more
// often than not sends a photo with it — wearing it, holding it, fanning the cash about. How the
// photo looks is hers: her own face, what she'd actually have on, and her sliders.
import { sql } from "./db";
import { writeText } from "./llm";
import { askVelo, type Turn } from "./brain";
import { brainFor } from "./whichBrain";
import { scrub } from "./secrets";
import { startMedia, mediaNote, MediaError } from "./media";
import { mediaMood, allowsSuggestive, cleanTraits } from "./traits";
import { referenceUrls, getCharacter, type Character } from "./characters";
import { workNow } from "./work";
import { offToday } from "./life";
import { isValidTimeZone } from "./localTime";
import { sendPush } from "./push";
import { takeOn, photoOk, discreetNote } from "./discreet";
import { giftById, photoBrief, giftFace, wearOdds, isDiscreetGift, PHOTO_ODDS } from "./gifts";


/** 💬 She writes back about it, straight away, and usually sends a picture with it. */
export async function thankThem(userId: string, ch: Character, what: string, kind: "gift" | "money", giftId: string, note: string, adult: boolean, closeness = 50, big = false, later = false) {
  // 🎓 In class or on shift she can't open it: the chat just says what turned up, and the rest waits until she's free
  // (deliverHeldGifts, every 15 minutes) — same words, photo and Pica odds as ever, only later.
  if (!later && (await busyNow(userId, ch))) {
    const line = `🎁 Received: ${what}`;
    const [mark] = await sql()`insert into velo_messages (user_id, role, content, character_id) values (${userId}, 'user', ${line}, ${ch.id}) returning id, created_at::text as at`;
    await heldTable();
    await sql()`insert into gift_held (user_id, character_id, what, kind, gift_id, note, adult, closeness, big)
      values (${userId}, ${ch.id}, ${what}, ${kind}, ${giftId}, ${note}, ${adult}, ${Math.round(closeness)}, ${big})`;
    return { marker: { id: String(mark.id), at: String(mark.at), role: "user" as const, content: line }, id: "", at: String(mark.at), content: "", media: null, held: true as const };
  }
  const g = giftId ? giftById(giftId) : null;
  const [u] = await sql()`select name from users where id = ${userId}`;
  const them = String(u?.name || "they");
  const t = cleanTraits(ch.traits);
  const romantic = adult && !!ch.romantic;
  // 🤫 A private, personal present only reads as romantic if the two of you are. To a friend — or
  // to someone who barely knows you yet — it's a surprise, and she says so.
  const discreet = isDiscreetGift(g);
  const take = discreet ? takeOn({ romantic, closeness, flirty: t.flirty || 0, happy: 60 }) : null;
  const privately = take ? discreetNote(take, them, romantic) : "";
  const system = `You are ${ch.name}. ${ch.personality || ""}
${them} has just sent you ${what}${g?.team ? " — gear for the team you actually follow or play for, whichever that is from who you are" : ""}${g?.theirs ? " — and it's YOUR usual: the exact drink or the exact food you actually order, name it, not a stock answer and not tacos unless tacos are genuinely your thing" : ""}${note ? ` with a note: "${note}"` : ""}. Write the message you'd send them the second it arrived — on your phone, straight away, nothing else going on.
${later ? "You saw the notification earlier but couldn't open it while you were busy — now you're free and finally looking at it, so say that naturally (without making a thing of it).\n" : ""}One or two short lines, your own voice, the way you actually text. Be pleased in the way YOU would be (delighted, winding them up, playing it cool, a bit overwhelmed, teasing them for spoiling you). Say something about the thing itself, not "thank you for the gift". Never mention a price, never call it a transaction, never grovel.${romantic && t.flirty >= 4 ? " Flirty is fine." : ""}${privately ? `\n${privately}` : ""}
Reply with the message only — no quotes, no name, no stage directions.`;
  // 🎭 She answers the way she answers everything else: through her whole self — her voice, how she texts, what she remembers of
  // them and what you two have been saying — not a one-off line written from a few lines of description. The gift instructions
  // ride along as an extra note, and the recent chat comes first so it carries on from there.
  const [who] = await sql()`select u.email, u.time_zone from users u where u.id = ${userId}`;
  const lately = await sql()`select role, content from velo_messages where user_id = ${userId} and character_id = ${ch.id} and role in ('user', 'assistant') order by created_at desc limit 16`;
  const turns: Turn[] = [...lately].reverse().map(r => ({ role: r.role === "assistant" ? "assistant" as const : "user" as const, content: String(r.content || "") })).filter(x => x.content.trim());
  turns.push({ role: "user", content: `🎁 Received: ${what}` });
  let text = await askVelo({ userId, email: String(who?.email || "") }, { mode: "chat", messages: turns, timeZone: who?.time_zone, name: them, character: ch, extra: system.replace(/^You are [\s\S]*?\n/, "") })
    .then(r => String(r.reply || "")).catch(e => { console.error("thanks: in her voice", e instanceof Error ? e.message : e); return ""; });
  // 🔁 Nothing back (her brain is down): the plainer one-off line, so a present never goes unanswered.
  if (!text.trim()) text = await writeText(await brainFor(userId), system, `WHAT ARRIVED: ${what}`, 200).catch(() => "");
  const words = scrub(String(text || "").replace(/^["']|["']$/g, "").replace(/\s+/g, " ").trim()).slice(0, 400)
    || (kind === "money" ? `okay WHAT 😳 ${what}?? you didn't have to do that` : `it came!! ${what} 😍 you're ridiculous`);
  // 🎁 The chat says what turned up before she says anything about it — the way the other markers
  // do (🎥 video chat ended, 🏠 she's home).
  const line = `🎁 Received: ${what}`;
  const [mark] = later ? [null] : await sql()`insert into velo_messages (user_id, role, content, character_id) values (${userId}, 'user', ${line}, ${ch.id}) returning id, created_at::text as at`;
  const [msg] = await sql()`insert into velo_messages (user_id, role, content, character_id) values (${userId}, 'assistant', ${words}, ${ch.id}) returning id, created_at::text as at`;

  // 📸 And usually a picture of her with it.
  let media = null;
  if ((!take || photoOk(take)) && Math.random() < PHOTO_ODDS) {
    // 👗 On her, or held up to the camera: how close you are and who she is decide which.
    const { brief, wearing } = photoBrief(what, kind, g, wearOdds(t, closeness));
    // 🏟️ Team gear: her own team, so whatever her description says she follows or plays for goes in.
    // 🏟️☕ Team gear and the edible ones are whatever is genuinely hers, so she's described to the
    // picture: her hobbies, her life, where she is.
    const who = g?.team || g?.theirs ? ` ${ch.hobbies || ""} ${ch.lives_in || ""} ${ch.backstory || ""}`.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    // 😊 Her face is hers: her sliders, and how close the two of you are.
    const face = giftFace(t, closeness, big);
    // 📸 with_me is what makes her OWN reference photos go to the picture service (the same flag a
    // peek and a Picagram DM use). Without it her references are fetched and then thrown away, the
    // picture is drawn from words alone, and it doesn't look like her.
    media = await startMedia(userId, { kind: "image", with_me: true, they_asked: true, description: `${brief}. ${face}${who ? ` About her: ${who}` : ""} ${ch.casual_wear && !wearing ? `Wearing ${ch.casual_wear}.` : ""} It is clearly the same woman as in the reference pictures — her face, her hair, her build. Taken on her own phone where she is, candid and real.` },
      { characterId: ch.id, who: ch.name, appearance: ch.appearance, refs: await referenceUrls(ch).catch(() => []),
        romantic: romantic && allowsSuggestive(ch.traits), mood: mediaMood(ch.traits), offer: false })
      .catch(e => { console[e instanceof MediaError ? "warn" : "error"]("thanks: photo", e instanceof Error ? e.message : e); return null; });
    // 📷 The picture rides in on a message of its own, with the same "sending a photo" line every
    // other picture in the chat has — so you see it being made, then it turns up.
    if (media && media.status !== "failed") await sql()`insert into velo_messages (user_id, role, content, character_id, media_id, created_at)
      values (${userId}, 'assistant', ${mediaNote(media.kind, media.status, media.description, null, null)}, ${ch.id}, ${media.id}, now() + interval '1 second')`;
  }
  // 📣 Now and then she shows it off on Pica with that same picture (no new image to pay for) —
  // never the personal sort, and never saying who it was from.
  if (media && media.status !== "failed" && kind === "gift" && !discreet && Math.random() < 0.25) {
    const { postGiftPhoto } = await import("./picagram");
    await postGiftPhoto(userId, ch, media.id).catch(e => console.error("thanks: pica post", e instanceof Error ? e.message : e));
  }
  return { marker: { id: String(mark?.id || ""), at: String(mark?.at || msg.at), role: "user" as const, content: line },
    id: String(msg.id), at: String(msg.at), content: words, media, held: false as const };
}

/** Is she in class or on shift right now (and hasn't skipped it)? */
async function busyNow(userId: string, ch: Character): Promise<boolean> {
  try {
    const [u] = await sql()`select time_zone from users where id = ${userId}`;
    const zone = ch.time_zone && isValidTimeZone(ch.time_zone) ? ch.time_zone : isValidTimeZone(u?.time_zone) ? String(u.time_zone) : "America/Chicago";
    return workNow(ch, zone, Date.now(), await offToday(userId, ch.id, zone).catch(() => false), ch.id).atWork;
  } catch (e) { console.error("thanks: busy?", e instanceof Error ? e.message : e); return false; }
}

let heldReady = false;
async function heldTable() {
  if (heldReady) return;
  await sql()`create table if not exists gift_held (id uuid primary key default gen_random_uuid(), user_id uuid not null, character_id uuid not null, what text not null, kind text not null,
    gift_id text not null default '', note text not null default '', adult boolean not null default false, closeness int not null default 50, big boolean not null default false,
    status text not null default 'held', created_at timestamptz not null default now())`;
  heldReady = true;
}

/** 🎁 Presents that arrived while she was in class or at work: once she's free she looks at them and writes back
 *  (and sends / posts a photo by the usual odds). Run every 15 minutes. */
export async function deliverHeldGifts(): Promise<number> {
  await heldTable();
  const rows = await sql()`select id, user_id, character_id, what, kind, gift_id, note, adult, closeness, big from gift_held
    where status = 'held' and created_at > now() - interval '3 days' order by created_at limit 20`;
  let done = 0;
  for (const r of rows) {
    try {
      const ch = await getCharacter(String(r.character_id));
      if (!ch) { await sql()`update gift_held set status = 'gone' where id = ${r.id}`; continue; }
      if (await busyNow(String(r.user_id), ch)) continue;
      const [claim] = await sql()`update gift_held set status = 'sending' where id = ${r.id} and status = 'held' returning id`;
      if (!claim) continue;
      try {
        const said = await thankThem(String(r.user_id), ch, String(r.what), r.kind === "money" ? "money" : "gift", String(r.gift_id), String(r.note), !!r.adult, Number(r.closeness), !!r.big, true);
        await sql()`update gift_held set status = 'done' where id = ${r.id}`;
        await sendPush(String(r.user_id), { title: ch.name, body: String(said.content || "").slice(0, 180), url: `/?chat=${ch.id}`, icon: ch.portrait_url || "/icon-192.png", tag: `gift-${ch.id}` }).catch(() => {});
        done++;
      } catch (e) { await sql()`update gift_held set status = 'held' where id = ${r.id}`; throw e; }
    } catch (e) { console.error("gifts held:", e instanceof Error ? e.message : e); }
  }
  return done;
}
