import { saveOutfit } from "../../lib/outfit";
import { cleanCursor } from "../../lib/cursor";
import { NextRequest, NextResponse } from "next/server";
import { duePlans, setPlanStatus, planNow, planLater, arriving } from "../../lib/plans";
import { readyIntros, acceptIntro, introWords, declineIntro, IntroError } from "../../lib/intros";
import { peekAt, draftPeek, draftIcu } from "../../lib/peek";
import { studioVisitor } from "../../lib/studioVisit";
import { studioName, payModels, postShoot, BizError, agreedAmount } from "../../lib/shootBiz";
import { getGroup as getGroupFor } from "../../lib/groups";
import { walletFor } from "../../lib/giftsDb";
import { groupStudio, studioFor, shotsOf, studioRef, recordShot, studioDraft, keepFrom } from "../../lib/studio";
import { inPersonFor, startInPerson, endInPerson } from "../../lib/inPerson";
import { atHome, setAtHome, maybeDropIn, waitingDropIn, answerDropIn, ignoreDropIn } from "../../lib/neighbor";
import { canShe, sickFor, type Answer } from "../../lib/life";
import { setHome, isHome } from "../../lib/inPerson";
import { onTheClockAtMine } from "../../lib/whereabouts";
import { redoDraft, redoMake } from "../../lib/redo";
// 🎲 In tests the coin is pinned (set in the test environment only); in the app it's a real coin.
const luckOf = (b: Record<string, unknown>): "yes" | "no" | undefined =>
  (process.env.VELO_TEST_LUCK === "1" ? (b.luck === "ask" ? undefined : b.luck === "no" ? "no" : "yes") : undefined);
import { awayFor, awayText, myPhotos } from "../../lib/picagram";
import { cleanTags } from "../../lib/text";
import { deleteMessages } from "../../lib/forget";
import { missingSchema, sql } from "../../lib/db";
import { upcoming, addEvent, updateEvent, deleteEvent } from "../../lib/events";
import { startCastingShoot } from "../../lib/casting";
import { resolveCaller } from "../../lib/caller";
import { allow } from "../../lib/rateLimit";
import { isValidTimeZone, localDate, zonedParts } from "../../lib/localTime";
import { VELO_LOOKS } from "../../lib/veloAvatars";
import { toE164, showPhone, twilioReady, veloNumber } from "../../lib/twilio";
import { PHONE_MSG } from "../../lib/contact";
import { scrub } from "../../lib/secrets";
import { BIO_SECTIONS, BIO_MAX } from "../../lib/bioSections";
import { availableModels, availableBrains, CHAT_MODELS, MODEL_INFO, type ChatModel } from "../../lib/models";
import { brainFor } from "../../lib/whichBrain";
import { BACKUP_OPTIONS } from "../../lib/pickBrain";
import { PERSONALITIES } from "../../lib/persona";
import { deleteFile, ownFile } from "../../lib/files";
import { placesWithPhotos, dropPlacePhoto, setPlaceNote, spotFor, addCustomPlace, removeCustomPlace, renamePlace, hideBuiltinPlace, setPhotoLabel, PHOTO_LABEL_MAX, placePhotoMap, PLACE_NOTE_MAX } from "../../lib/placePhotos";
import { roomForMore } from "../../lib/together";
import { planLabel, isUrgent, tagged } from "../../lib/planTag";
import { maybeInvite } from "../../lib/meetups";
import { getCharacterFor, trustFor, heartState, sendHearts, sendHappyHearts, happyFor, loveFor, activeScene, saveFeelings, referenceUrls, pictureOf } from "../../lib/characters";
import { US_STATES } from "../../lib/states";
import { mediaMood, allowsSuggestive } from "../../lib/traits";
import { myRefs, myPhotoDraft, myPhotoMake } from "../../lib/picagram";
import { BITS, merge, keepEdits } from "../../lib/wording";
import { SECTIONS as TALK_SECTIONS, merge as talkMerge, keepEdits as talkKeep } from "../../lib/words";
import { imageModels, DEFAULT_IMAGE_MODEL, type ImageModel } from "../../lib/imageModels";
import { acceptMedia, cancelMedia, offerChoice, declineMedia, mediaNote, startMedia, checkMedia, retryMedia, retryDraft, sweepMedia, getMedia, listGallery, listMine, listAll, listGroupGallery, deleteMedia, VIDEO_MODELS, DEFAULT_VIDEO_MODEL, mediaReady, MediaError } from "../../lib/media";

// 📦 Everything the app reads and changes, for the signed-in person only.
// POST { action, ...args } → { ... }. Every query is scoped to their user_id.
import { COMMENT_CATS } from "../../lib/picaComments";
import { REACTIONS as REACTION_LIST } from "../../lib/reactions";
import { sceneTime, HHMM } from "../../lib/sceneClock";
const REACTIONS: string[] = [...REACTION_LIST];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// 🧩 jsonb comes back as an object from one driver and as a string from another, so a perfectly
// saved value was being read as nothing at all. Either shape is accepted here.
const asObject = (v: unknown): Record<string, string> => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, string>) : {};
};

const clean = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

// 🧠 Who writes a peek / ICU description: the brain they picked in the dropdown ('' or 'claude' = Claude),
// defaulting to hers. An unknown or unavailable brain falls back to hers, never to a stranger's model.
function writerBrain(picked: unknown, theirs: string): string {
  const p = typeof picked === "string" ? picked : "";
  return p === "claude" || p === "" || availableBrains().includes(p) ? p : theirs;
}

export async function POST(req: NextRequest) {
  try {
    const c = await resolveCaller(req);
    if (!c) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    const b = await req.json().catch(() => ({}));
    const db = sql(), me = c.userId;
    const id = String(b.id || "");
    const needId = () => UUID.test(id);

    switch (String(b.action || "")) {
      // 🛠️ Settings → Admin → Messaging & wording: every line that shapes how a character talks.
      case "talk.get": {
        const [u] = await db`select talk_words, is_admin from users where id = ${me}`;
        if (!u?.is_admin) return bad("That's for admins.");
        return NextResponse.json({ sections: talkSections(talkMerge(u?.talk_words)) });
      }
      case "talk.set": {
        const [u] = await db`select is_admin from users where id = ${me}`;
        if (!u?.is_admin) return bad("That's for admins.");
        await db`update users set talk_words = ${JSON.stringify(talkKeep(b.words))}::jsonb, updated_at = now() where id = ${me}`;
        const [after] = await db`select talk_words from users where id = ${me}`;
        return NextResponse.json({ sections: talkSections(talkMerge(after?.talk_words)) });
      }
      // 📍 Admin: make someone local ask you over right now, instead of waiting for the round.
      case "invite.now": {
        const [u] = await db`select is_admin from users where id = ${me}`;
        if (!u?.is_admin) return bad("That's for admins.");
        return NextResponse.json({ invite: await maybeInvite(me, true) });
      }
      // ⏰ A plan whose time has come: the pop-up that starts it.
      case "plan.now": {
        const [u] = await db`select time_zone from users where id = ${me}`;
        // 🚗 Coming over while you're not marked home: she texts rather than waiting in silence.
        await arriving(me).catch(e => console.error("plans: arriving", e instanceof Error ? e.message : e));
        return NextResponse.json({ plan: await planNow(me, String(u?.time_zone || "")) });
      }
      case "plan.later": return (await planLater(me, String(b.id || ""))) ? NextResponse.json({ ok: true }) : bad("That plan wasn't found.");
      // 📝 Settings → Photo wording: every standing line that goes on a picture, theirs to edit.
      case "wording.get": {
        const [u] = await db`select prompt_words from users where id = ${me}`;
        return NextResponse.json({ bits: withDefaults(merge(u?.prompt_words)) });
      }
      case "wording.set": {
        await db`update users set prompt_words = ${JSON.stringify(keepEdits(b.words))}::jsonb, updated_at = now() where id = ${me}`;
        const [u] = await db`select prompt_words from users where id = ${me}`;
        return NextResponse.json({ bits: withDefaults(merge(u?.prompt_words)) });
      }
      // 📊 What the AI has been asked: today and the last week, by feature and by model.
      case "usage.get": {
        const days = Math.min(30, Math.max(1, Number(b.days) || 7));
        try {
          const rows = await db`select source, model, sum(calls)::int as calls, sum(input_tokens)::bigint as input, sum(output_tokens)::bigint as output
            from llm_usage where day > current_date - ${days}::int group by source, model order by sum(input_tokens + output_tokens) desc limit 60`;
          const today = await db`select coalesce(sum(calls), 0)::int as calls, coalesce(sum(input_tokens), 0)::bigint as input, coalesce(sum(output_tokens), 0)::bigint as output from llm_usage where day = current_date`;
          const byDay = await db`select day::text as day, sum(calls)::int as calls, sum(input_tokens + output_tokens)::bigint as tokens from llm_usage where day > current_date - ${days}::int group by day order by day desc`;
          return NextResponse.json({ days, rows: rows.map(r => ({ source: String(r.source), model: String(r.model), calls: Number(r.calls), input: Number(r.input), output: Number(r.output) })),
            today: { calls: Number(today[0]?.calls || 0), input: Number(today[0]?.input || 0), output: Number(today[0]?.output || 0) },
            byDay: byDay.map(r => ({ day: String(r.day), calls: Number(r.calls), tokens: Number(r.tokens) })) });
        } catch { return NextResponse.json({ days, rows: [], today: { calls: 0, input: 0, output: 0 }, byDay: [], missing: true }); }
      }
      // 💬 Picagram comment lines: every built-in one by group, plus the ones you added.
      // 📍 Reference photos for the local spots.
      case "places.get": return NextResponse.json({ places: await placesWithPhotos(me) });
      case "places.note": {
        const p = await spotFor(me, b.placeId);
        if (!p) return bad("That place wasn't found.");
        await setPlaceNote(me, p.id, scrub(String(b.note || "").replace(/\s+/g, " ").trim()).slice(0, PLACE_NOTE_MAX));
        return NextResponse.json({ places: await placesWithPhotos(me) });
      }
      case "places.add": {
        try { await addCustomPlace(me, scrub(String(b.name || "")), String(b.emoji || "")); }
        catch (e) { return bad(e instanceof Error ? e.message : "Couldn't add it."); }
        return NextResponse.json({ places: await placesWithPhotos(me) });
      }
      case "places.rename": {
        try { await renamePlace(me, String(b.placeId || ""), scrub(String(b.name || ""))); }
        catch (e) { return bad(e instanceof Error ? e.message : "Couldn't rename it."); }
        return NextResponse.json({ places: await placesWithPhotos(me) });
      }
      case "places.hide": {
        if (!(await hideBuiltinPlace(me, String(b.placeId || ""), b.hidden !== false))) return bad("That place wasn't found.");
        return NextResponse.json({ places: await placesWithPhotos(me) });
      }
      case "places.label": {
        if (!(await setPhotoLabel(me, String(b.fileId || ""), scrub(String(b.label || "").replace(/\s+/g, " ").trim()).slice(0, PHOTO_LABEL_MAX)))) return bad("That photo wasn't found.");
        return NextResponse.json({ places: await placesWithPhotos(me) });
      }
      case "places.delete": {
        const id = String(b.placeId || "");
        for (const f of (await placePhotoMap(me))[id] || []) await deleteFile(me, f).catch(() => false);
        if (!(await removeCustomPlace(me, id))) return bad("That place wasn't found.");
        return NextResponse.json({ places: await placesWithPhotos(me) });
      }
      case "places.remove": {
        const placeId = String(b.placeId || ""), fileId = String(b.fileId || "");
        if (!(await dropPlacePhoto(me, placeId, fileId))) return bad("That photo wasn't found.");
        await deleteFile(me, fileId);
        return NextResponse.json({ places: await placesWithPhotos(me) });
      }
      case "comments.get": {
        const [u] = await db`select (to_jsonb(users)->>'pica_comments') as c from users where id = ${me}`;
        return NextResponse.json({ groups: COMMENT_CATS.map(g => ({ key: g.key, label: g.label, about: g.about, lines: g.lines })), mine: asObject(u?.c) });
      }
      case "comments.add":
      case "comments.remove": {
        const key = COMMENT_CATS.find(g => g.key === b.group)?.key;
        if (!key) return bad("That group wasn't found.");
        const line = clean(b.line, 200);
        if (!line) return bad("Write the line first.");
        const [u] = await db`select (to_jsonb(users)->>'pica_comments') as c from users where id = ${me}`;
        const all = asObject(u?.c) as unknown as Record<string, string[]>;
        const was = Array.isArray(all[key]) ? all[key].map(String) : [];
        const now = b.action === "comments.add"
          ? (was.includes(line) ? was : [...was, line]).slice(0, 300)
          : was.filter(x => x !== line);
        await db`update users set pica_comments = ${JSON.stringify({ ...all, [key]: now })}::jsonb, updated_at = now() where id = ${me}`;
        return NextResponse.json({ mine: { ...all, [key]: now } });
      }
      case "profile.get": {
        const [u] = await db`select paused, name, look, time_zone, plan, phone, phone_verified_at, chat_model, backup_brain, personality, adult_confirmed_at, video_model, image_model, image_models, reply_length, checkins, bio, birthday::text, age, (to_jsonb(users)->>'home_town') as home_town, home_state, (select url from velo_files where id = users.bio_photo_file_id) as bio_photo, (select thumb_url from velo_files where id = users.bio_photo_file_id) as bio_thumb, bio_photo_note, bio_more from users where id = ${me}`;
        const [{ n }] = await db`select count(*)::int as n from velo_memories where user_id = ${me} and kind = 'call' and character_id is null`;
        const [face] = await db`select url from velo_files where user_id = ${me} and kind = 'face' order by created_at desc limit 1`;
        return NextResponse.json({
          name: u?.name || "", look: u?.look === "custom" && !face ? "default" : u?.look || "default", customFace: face ? String(face.url) : "",
          timeZone: u?.time_zone || null, hadCall: n > 0,
          plan: u?.plan || "free", proForSale: !!process.env.STRIPE_PRICE_PRO && twilioReady(),
          phone: u?.phone ? showPhone(String(u.phone)) : "", phoneVerified: !!u?.phone_verified_at, veloNumber: veloNumber(),
          chatModel: availableModels().includes(u?.chat_model) ? u?.chat_model : "claude",
          models: availableModels().map(id => ({ id, ...MODEL_INFO[id] })),
          // 🛟 The backup brain: "" is off (the default), and only brains this server can actually reach are offered.
          backupBrain: BACKUP_OPTIONS.some(o => o.id === u?.backup_brain) ? String(u.backup_brain) : "",
          backups: BACKUP_OPTIONS.filter(o => o.id === "claude" || availableBrains().includes(o.id)).map(o => ({ id: o.id as string, label: o.label as string, about: o.about as string })),
          bio: { text: u?.bio || "", birthday: u?.birthday || "", age: u?.age || null, town: u?.home_town || "", state: u?.home_state || "", photo: u?.bio_thumb || u?.bio_photo || "", photoNote: u?.bio_photo_note || "", photos: await myPhotos(me), more: asObject(u?.bio_more) },
          checkins: u?.checkins || "sometimes",
          paused: !!u?.paused,
          videoModel: VIDEO_MODELS.some(m => m.id === u?.video_model) ? u?.video_model : DEFAULT_VIDEO_MODEL,
          videoModels: VIDEO_MODELS.map(m => ({ id: m.id, label: m.label })),
          // 🖼️ Which Seedream writes the pictures: the built-in ones plus any you added yourself.
          imageModel: String(u?.image_model || "") || DEFAULT_IMAGE_MODEL,
          imageModels: imageModels().map(m => ({ id: m.id, label: m.label, about: m.about || "", price: m.price || "", mine: false })),
          myImageModels: ((Array.isArray(u?.image_models) ? u.image_models : []) as Record<string, unknown>[]).map(m => ({ id: String(m.id || ""), label: String(m.label || m.id || ""), t2i: String(m.t2i || ""), edit: String(m.edit || ""), price: String(m.price || ""), mine: true })),
          replyLength: ["short", "normal", "long"].includes(u?.reply_length) ? u?.reply_length : "normal",
          // Anything unknown (or romantic without the 18+ confirmation) shows as Friend.
          personality: !PERSONALITIES.includes(u?.personality) || (u?.personality === "romantic" && !u?.adult_confirmed_at) ? "friend" : u?.personality,
          adultConfirmed: !!u?.adult_confirmed_at,
        });
      }
      // 🖼️ Add a picture model by hand, so a Seedream Atlas Cloud has just added can be used
      // today without a deploy. Two ids: one for a picture from words, one for a picture built
      // on reference photos. Nothing is checked against Atlas here — the first picture tells you.
      case "imagemodel.add": {
        const label = clean(b.label, 40), t2i = clean(b.t2i, 160), edit = clean(b.edit, 160), price = clean(b.price, 24);
        if (!t2i || !edit) return bad("Both model ids are needed — one for a picture from words, one for a picture from reference photos.");
        if (!/^[a-z0-9._\-]+\/[a-z0-9._\-]+(\/[a-z0-9._\-]+)?$/i.test(t2i) || !/^[a-z0-9._\-]+\/[a-z0-9._\-]+(\/[a-z0-9._\-]+)?$/i.test(edit))
          return bad("That doesn't look like an Atlas Cloud model id — they look like bytedance/seedream-v5.5/text-to-image.");
        const [row] = await db`select image_models from users where id = ${me}`;
        const mine = (Array.isArray(row?.image_models) ? row.image_models : []) as Record<string, unknown>[];
        if (mine.length >= 10) return bad("That's ten of your own already — remove one first.");
        const id = `mine-${t2i.replace(/[^a-z0-9]+/gi, "-").slice(0, 40).toLowerCase()}`;
        if (imageModels().some(m => m.id === id) || mine.some(m => String(m.id) === id)) return bad("That one is already in the list.");
        const next = [...mine, { id, label: label || t2i, t2i, edit, ...(price ? { price } : {}) }];
        await db`update users set image_models = ${JSON.stringify(next)}::jsonb, image_model = ${id}, updated_at = now() where id = ${me}`;
        return NextResponse.json({ ok: true, id });
      }
      // 🗑 Take one of your own back off the list. If it was the one in use, pictures go back to the default.
      case "imagemodel.remove": {
        const id = clean(b.id, 80);
        const [row] = await db`select image_models, image_model from users where id = ${me}`;
        const mine = (Array.isArray(row?.image_models) ? row.image_models : []) as Record<string, unknown>[];
        const next = mine.filter(m => String(m.id) !== id);
        await db`update users set image_models = ${JSON.stringify(next)}::jsonb,
          image_model = ${String(row?.image_model || "") === id ? DEFAULT_IMAGE_MODEL : String(row?.image_model || "")}, updated_at = now() where id = ${me}`;
        return NextResponse.json({ ok: true, removed: mine.length - next.length });
      }
      case "profile.update": {
        if (typeof b.name === "string") await db`update users set name = ${clean(b.name, 80) || null}, updated_at = now() where id = ${me}`;
        if (typeof b.look === "string" && VELO_LOOKS.some(l => l.id === b.look)) await db`update users set look = ${b.look}, updated_at = now() where id = ${me}`;
        // "custom" = the face they uploaded (only if there is one).
        if (b.look === "custom") await db`update users set look = 'custom', updated_at = now() where id = ${me} and exists (select 1 from velo_files where user_id = ${me} and kind = 'face')`;
        if (isValidTimeZone(b.timeZone)) await db`update users set time_zone = ${b.timeZone} where id = ${me}`;
        // Romantic is for adults: picking it needs the 18+ confirmation (sent with it, or given before).
        if (b.adultConfirmed === true) await db`update users set adult_confirmed_at = coalesce(adult_confirmed_at, now()) where id = ${me}`;
        if (PERSONALITIES.includes(b.personality)) {
          const [a] = await db`select adult_confirmed_at from users where id = ${me}`;
          if (b.personality === "romantic" && !a?.adult_confirmed_at) return bad("Romantic mode is for adults — confirm you're 18 or older.");
          await db`update users set personality = ${b.personality}, updated_at = now() where id = ${me}`;
        }
        if (CHAT_MODELS.includes(b.chatModel) && availableModels().includes(b.chatModel as ChatModel)) await db`update users set chat_model = ${b.chatModel}, updated_at = now() where id = ${me}`;
        // 🛟 Backup brain: "" switches it off. Anything we can't reach is refused rather than stored.
        if (typeof b.backupBrain === "string" && (b.backupBrain === "" || (BACKUP_OPTIONS.some(o => o.id === b.backupBrain) && (b.backupBrain === "claude" || availableBrains().includes(b.backupBrain)))))
          await db`update users set backup_brain = ${b.backupBrain}, updated_at = now() where id = ${me}`;
        // 👤 About you (all optional; empty clears it).
        if (b.bio && typeof b.bio === "object") {
          const x = b.bio as Record<string, unknown>;
          const text = scrub(String(x.text ?? "").trim().slice(0, 1000)) || null;
          const bday = typeof x.birthday === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.birthday) && !Number.isNaN(Date.parse(x.birthday)) && x.birthday > "1900-01-01" && Date.parse(x.birthday) < Date.now() ? x.birthday : null;
          const age = bday ? null : Number.isInteger(Number(x.age)) && Number(x.age) >= 13 && Number(x.age) <= 120 ? Number(x.age) : null;
          const st = US_STATES.includes(x.state as (typeof US_STATES)[number]) ? String(x.state) : null;
          const town = scrub(String(x.town ?? "").replace(/\s+/g, " ").trim().slice(0, 80)) || null;
          // 👤 The extra sections: only known ones, trimmed, secrets hidden.
          const raw = x.more && typeof x.more === "object" ? (x.more as Record<string, unknown>) : {};
          const more: Record<string, string> = {};
          for (const sct of BIO_SECTIONS) { const v = scrub(String(raw[sct.key] ?? "").replace(/[ \t]+/g, " ").trim().slice(0, BIO_MAX)); if (v) more[sct.key] = v; }
          // 🏠 This database may not have the town column yet (the profile already reads around it).
          // Without this, one missing column threw away the whole of About you and nothing saved.
          try {
            await db`update users set bio = ${text}, birthday = ${bday}, age = ${age}, home_town = ${town}, home_state = ${st}, bio_more = ${JSON.stringify(more)}::jsonb, updated_at = now() where id = ${me}`;
          } catch (e) {
            if (!missingSchema(e)) throw e;
            await db`update users set bio = ${text}, birthday = ${bday}, age = ${age}, home_state = ${st}, bio_more = ${JSON.stringify(more)}::jsonb, updated_at = now() where id = ${me}`;
          }
        }
        if (["off", "sometimes", "often"].includes(b.checkins)) await db`update users set checkins = ${b.checkins}, updated_at = now() where id = ${me}`;
        // ⏸️ Paused: the world stops where it is until it is turned back on.
        if (typeof b.paused === "boolean") await db`update users set paused = ${b.paused}, updated_at = now() where id = ${me}`;
        if (VIDEO_MODELS.some(m => m.id === b.videoModel)) await db`update users set video_model = ${b.videoModel}, updated_at = now() where id = ${me}`;
        // 🖼️ The picture model: a built-in one, or one they added themselves. Anything else is ignored.
        if (typeof b.imageModel === "string" && b.imageModel) {
          const [row] = await db`select image_models from users where id = ${me}`;
          const mine = (Array.isArray(row?.image_models) ? row.image_models : []) as Partial<ImageModel>[];
          if (imageModels().some(m => m.id === b.imageModel) || mine.some(m => String(m?.id) === b.imageModel))
            await db`update users set image_model = ${b.imageModel}, updated_at = now() where id = ${me}`;
        }
        if (["short", "normal", "long"].includes(b.replyLength)) await db`update users set reply_length = ${b.replyLength}, updated_at = now() where id = ${me}`;
        return NextResponse.json({ ok: true });
      }

      // 👂 "Has she answered yet?" — one row, no joins. The chat asks this every few seconds
      // while it waits, and it used to ask for the whole 60-message history with all its joins
      // just to read the role off the last line.
      case "messages.last": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (b.characterId && !ch) return bad("That character wasn't found.");
        const [row] = await db`select role, created_at::text as at from velo_messages
          where user_id = ${me} and character_id is not distinct from ${ch?.id || null} and not peek
          order by created_at desc, id desc limit 1`;
        return NextResponse.json({ role: row?.role || "", at: row?.at || "" });
      }
      case "messages.list": {
        // Velo's chat (no characterId) or one character's chat.
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (b.characterId && !ch) return bad("That character wasn't found.");
        // 📜 Newest 25 first; `before` pulls the next older page.
        const before = cleanCursor(b.before);
        const pageSize = Math.min(Math.max(Number(b.limit) || 25, 1), 100);
        let rows;
        try {
          rows = await db`select m.id, m.role, m.content, m.peek, m.reaction, m.their_reaction, m.created_at::text as at, f.id as file_id, f.url as file_url, f.thumb_url as file_thumb, f.name as file_name, f.content_type as file_type,
            md.id as media_id, md.kind as media_kind, md.status as media_status, md.reaction as media_reaction, md.description as media_description, md.kept as media_kept, md.subject as media_subject,
            (md.id is not null and exists (select 1 from pica_accounts pa where pa.user_id = m.user_id and (pa.avatar_media_id = md.id or (coalesce(md.subject, '') not in ('', 'me', 'none') and lower(pa.name) = lower(md.subject))))) as media_social, mf.url as media_url, coalesce(mt.url, md.poster_url) as media_thumb
          from velo_messages m left join velo_files f on f.id = m.file_id and f.user_id = m.user_id
          left join velo_media md on md.id = m.media_id and md.user_id = m.user_id
          left join velo_files mf on mf.id = md.file_id
          left join velo_files mt on mt.id = md.thumb_file_id
          where m.user_id = ${me} and m.character_id is not distinct from ${ch?.id || null} and (${before}::timestamptz is null or m.created_at < ${before}::timestamptz) order by m.created_at desc, m.id desc limit ${pageSize}`;
        } catch (e) {
          if (!missingSchema(e)) throw e;
          // Picagram tables and newer media columns are not on this database yet. The old messages are.
          rows = await db`select m.id, m.role, m.content, m.peek, m.reaction, m.their_reaction, m.created_at::text as at, f.id as file_id, f.url as file_url, f.thumb_url as file_thumb, f.name as file_name, f.content_type as file_type,
            md.id as media_id, md.kind as media_kind, md.status as media_status, md.reaction as media_reaction, md.description as media_description, md.kept as media_kept, mf.url as media_url, coalesce(mt.url, md.poster_url) as media_thumb
          from velo_messages m left join velo_files f on f.id = m.file_id and f.user_id = m.user_id
          left join velo_media md on md.id = m.media_id and md.user_id = m.user_id
          left join velo_files mf on mf.id = md.file_id
          left join velo_files mt on mt.id = md.thumb_file_id
          where m.user_id = ${me} and m.character_id is not distinct from ${ch?.id || null} and (${before}::timestamptz is null or m.created_at < ${before}::timestamptz) order by m.created_at desc, m.id desc limit ${pageSize}`;
        }
        // 📅 What you two have on: a quiet line under a few of her messages, a 🚨 in the last hour.
        let tag: { text: string; urgent: boolean } | null = null;
        let carry = new Set<string>();
        if (ch) {
          try {
            const zone = isValidTimeZone(b.timeZone) ? String(b.timeZone) : "America/Chicago";
            const day = localDate(Date.now(), zone);
            const { hour, minute } = zonedParts(Date.now(), zone);
            const now = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
            const [plan] = await db`select title, details, day::text, at_time, kind from chat_plans
              where user_id = ${me} and character_id = ${ch.id} and status = 'planned' and day >= ${day}::date
              order by day, at_time nulls last limit 1`;
            if (plan) {
              const p = { title: String(plan.title || ""), details: String(plan.details || ""), day: String(plan.day), at_time: String(plan.at_time || ""), kind: String(plan.kind || "video") };
              const urgent = isUrgent(p, day, now);
              tag = { text: planLabel(p, day), urgent };
              carry = tagged(rows.map(r => ({ id: String(r.id), role: String(r.role), at: String(r.at) })), urgent ? Date.now() - 3600_000 : null, Date.now());
            }
          } catch (e) { if (!missingSchema(e)) throw e; }
        }
        return NextResponse.json({ more: rows.length >= pageSize, messages: rows.reverse().filter(r => r.role === "user" || r.file_id || r.media_id || cleanTags(String(r.content))).map(r => ({ id: r.id, role: r.role, at: r.at,
          ...(tag && carry.has(String(r.id)) ? { plan: tag } : {}), ...(r.peek ? { peek: true } : {}), content: r.role === "assistant" ? cleanTags(String(r.content)) : r.content, reaction: r.reaction || null, theirReaction: r.their_reaction || null,
          ...(r.file_id ? { file: { id: r.file_id, url: r.file_url, thumb: r.file_thumb || null, name: r.file_name, type: r.file_type } } : {}),
          ...(r.media_id ? { media: { id: r.media_id, kind: r.media_kind, status: r.media_status, url: r.media_status === "done" ? r.media_url : null, thumb: r.media_thumb || null, reaction: r.media_reaction || null, description: r.media_description || null, kept: !!r.media_kept, subject: r.media_subject || null, created_at: r.at, ...(r.media_social ? { social: true } : {}) } } : {}) })) });
      }
      case "messages.add": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (b.characterId && !ch) return bad("That character wasn't found.");
        const list = (Array.isArray(b.messages) ? b.messages : []).slice(0, 4)
          // ⏰ / 👍 markers (her brain down / back): shown to them, never to her (stored like a peek).
          .map((m: { role?: string; content?: unknown; fileId?: unknown; mediaId?: unknown; marker?: unknown }) => m.marker === "wait" || m.marker === "back"
            ? { role: "assistant", content: m.marker === "wait" ? "⏰" : "👍", fileId: "", mediaId: "", marker: true }
            : { role: m.role === "assistant" ? "assistant" : "user", content: scrub(String(m.content || "").slice(0, 8000)), fileId: String(m.fileId || ""), mediaId: String(m.mediaId || ""), marker: false })
          .filter((m: { content: string; fileId: string; mediaId: string }) => m.content || m.fileId || m.mediaId);
        // A millisecond apart so they always sort in the order sent.
        const at = Date.now() - list.length;
        const ids: string[] = [];
        // 🎬 Messages during a scene are part of it.
        const sceneId = ch ? (await activeScene(me, ch.id))?.id || null : null;
        for (const [i, m] of list.entries()) {
          // Only their own file can be attached.
          const f = m.fileId && m.role === "user" ? await ownFile(me, m.fileId) : null;
          // A photo/video sent in this same chat (theirs, and from this Velo/character).
          const md = m.mediaId && m.role === "assistant" ? await getMedia(me, m.mediaId) : null;
          const mediaId = md && md.character_id === (ch?.id || null) ? md.id : null;
          const [row] = await db`insert into velo_messages (user_id, role, content, file_id, media_id, character_id, scene_id, created_at, peek) values (${me}, ${m.role}, ${m.content || (mediaId ? "(sent a photo)" : "📎")}, ${f?.id || null}, ${mediaId}, ${ch?.id || null}, ${sceneId}, ${new Date(at + i).toISOString()}, ${!!m.marker}) returning id`;
          ids.push(String(row.id));
        }
        return NextResponse.json({ ok: true, ids });
      }
      // 😮 React to one of Velo's / a character's messages (null takes it back). They see it from then on.
      case "messages.react": {
        const reaction = REACTIONS.includes(b.reaction) ? String(b.reaction) : null;
        if (!needId()) return bad("Unknown message.");
        const [m] = await db`update velo_messages set reaction = ${reaction} where id = ${id} and user_id = ${me} and role = 'assistant' returning id`;
        return m ? NextResponse.json({ ok: true }) : bad("Unknown message.");
      }
      // 🗣️ Typing "@": everyone they could name — their characters and the women on their Picagram.
      case "people": {
        const q = String(b.q || "").trim().toLowerCase().slice(0, 40);
        const chars = await db`select name from chat_characters where owner_id is null or (owner_id = ${me} and intro_status = 'accepted') order by name`;
        const accts = await db`select name, handle from pica_accounts where user_id = ${me} order by followed desc, name`;
        const all = [
          ...chars.map(c => ({ name: String(c.name), what: "character" as const, handle: "" })),
          ...accts.map(a => ({ name: String(a.name), what: "picagram" as const, handle: String(a.handle) })),
        ];
        const hit = q ? all.filter(p => p.name.toLowerCase().includes(q) || p.handle.toLowerCase().includes(q)) : all;
        return NextResponse.json({ people: hit.slice(0, 8) });
      }
      // ✏️ Reword a message — hers or yours — by double-tapping it. The text is simply replaced;
      // nothing else about the chat changes, and she carries on from what it says now.
      case "messages.edit": {
        if (!needId()) return bad("Unknown message.");
        const text = scrub(String(b.text ?? "").replace(/\r/g, "").trim()).slice(0, 4000);
        if (!text) return bad("A message can't be empty — delete it instead.");
        const [m] = await db`update velo_messages set content = ${text}, edited = true
          where id = ${id} and user_id = ${me} and media_id is null and not peek returning id, role, content`;
        return m ? NextResponse.json({ id: String(m.id), role: m.role, content: String(m.content) }) : bad("That one can't be edited.");
      }
      // 🗑 Delete up to 10 messages; she forgets whatever she learned only from them.
      case "messages.delete": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (b.characterId && !ch) return bad("That character wasn't found.");
        const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
        if (!ids.length || ids.length > 10) return bad("Pick 1 to 10 messages.");
        const [u] = await db`select name from users where id = ${me}`;
        return NextResponse.json(await deleteMessages(me, ch?.id || null, ids, await brainFor(me), String(u?.name || "").split(/\s+/)[0], ch?.name || "Velo"));
      }
      case "messages.clear":
        // Velo's chat only; each character's chat goes when the character is deleted.
        await db`delete from velo_messages where user_id = ${me} and character_id is null`;
        return NextResponse.json({ ok: true });

      // 🎨 Photos/videos: check one (saves it once ready), or sweep all unfinished ones.
      // ❤️ React to a photo/video (null removes it). The chat note changes too, so Velo/the character sees it.
      case "media.react": {
        const reaction = REACTIONS.includes(b.reaction) ? String(b.reaction) : null;
        if (!needId()) return bad("Unknown media.");
        const [m] = await db`update velo_media set reaction = ${reaction} where id = ${id} and user_id = ${me} and status = 'done' returning kind, description, subject`;
        if (!m) return bad("Unknown media.");
        const note = mediaNote(m.kind, "done", m.description, reaction, m.subject);
        await db`update velo_messages set content = ${note} where media_id = ${id} and user_id = ${me}`;
        return NextResponse.json({ ok: true, note });
      }
      case "bio.photoRemove": {
        // One photo (by id), or all of them.
        if (UUID.test(id)) {
          await deleteFile(me, id);
          const [next] = await db`select id from velo_files where user_id = ${me} and kind = 'bio' order by created_at desc limit 1`;
          const [u2] = await db`select bio_photo_notes from users where id = ${me}`;
          const notes = (u2?.bio_photo_notes && typeof u2.bio_photo_notes === "object" ? u2.bio_photo_notes : {}) as Record<string, string>;
          delete notes[id];
          await db`update users set bio_photo_file_id = ${next?.id || null}, bio_photo_note = ${next ? notes[String(next.id)] || null : null}, bio_photo_notes = ${JSON.stringify(notes)}::jsonb, updated_at = now() where id = ${me}`;
          return NextResponse.json({ ok: true });
        }
        for (const f of await db`select id from velo_files where user_id = ${me} and kind = 'bio'`) await deleteFile(me, String(f.id));
        await db`update users set bio_photo_file_id = null, bio_photo_note = null, bio_photo_notes = '{}'::jsonb where id = ${me}`;
        const old = await db`select id from velo_files where user_id = ${me} and kind = 'bio'`;
        for (const o of old) await deleteFile(me, String(o.id));
        return NextResponse.json({ ok: true });
      }
      // 📸 An offered photo/video: yes (make it now) or no thanks.
      case "media.offerinfo": return NextResponse.json(await offerChoice(me, id));
      case "media.accept": {
        const m = needId() ? await acceptMedia(me, id, typeof b.useRefs === "boolean" ? b.useRefs : undefined) : null;
        return m ? NextResponse.json({ media: m }) : bad("That offer isn't open anymore.");
      }
      case "media.decline": {
        const m = needId() ? await declineMedia(me, id) : null;
        return m ? NextResponse.json({ media: m }) : bad("That offer isn't open anymore.");
      }
      // 🎬 Scenes with a character: play one out (start → chat → end), or say one already happened.
      case "scene.active":
      case "scene.start":
      case "scene.past":
      case "scene.end": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        const action = String(b.action);
        const cur = await activeScene(me, ch.id);
        if (action === "scene.active") return NextResponse.json({ scene: cur });
        const day = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
        // What she said when she turned it down goes into the chat as her own message.
        const said = async (content: string) => {
          const [row] = await db`insert into velo_messages (user_id, role, content, character_id) values (${me}, 'assistant', ${content}, ${ch.id}) returning id`;
          return { id: String(row.id), role: "assistant", content };
        };
        const marker = async (content: string, sceneId: string | null) => {
          const [row] = await db`insert into velo_messages (user_id, role, content, character_id, scene_id) values (${me}, 'user', ${content}, ${ch.id}, ${sceneId}) returning id`;
          return { id: String(row.id), role: "user", content };
        };
        if (action === "scene.end") {
          if (!cur) return bad("There's no scene going on.");
          await db`update chat_scenes set status = 'ended', ended_at = now() where id = ${cur.id}`;
          // 🌙 The memory is dated the day it STARTED, not the day they got round to ending it: a
          // video chat begun last night is a memory of last night, however late it was closed.
          const began = Date.parse(String(cur.started_at || "")) || Date.now();
          const onDay = new Date(began).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: isValidTimeZone(b.timeZone) ? String(b.timeZone) : undefined });
          // A lasting memory for her (the play-by-play summary comes from the chat itself).
          await db`insert into velo_memories (user_id, character_id, kind, text) values (${me}, ${ch.id}, 'fact', ${`We did this together (${onDay}): ${cur.title}`.slice(0, 300)})`;
          return NextResponse.json({ ok: true, marker: await marker(`🎥 Video chat ended: ${cur.title}`, null) });
        }
        let extra = "";
        const title = scrub(clean(b.title, 120)), details = scrub(String(b.details ?? "").replace(/\s+/g, " ").trim().slice(0, 1000));
        if (!title) return bad("Say what you're doing together (e.g. dinner on video).");
        if (cur) await db`update chat_scenes set status = 'ended', ended_at = now() where id = ${cur.id}`;
        // 🕒 Its clock: real time ("now"), or its own scheduled time ("set"). A plan's time is kept, so she knows if it got pushed back.
        const [plan] = b.planId ? await db`select at_time from chat_plans where id = ${String(b.planId)} and user_id = ${me}` : [];
        const plannedTime = HHMM.test(String(plan?.at_time || "")) ? String(plan.at_time) : "";
        const setTime = b.clock === "set" && HHMM.test(String(b.time || "")) ? String(b.time) : "";
        const clock = setTime ? "set" : "now";
        const [tzRow] = await db`select time_zone from users where id = ${me}`;
        const nowAt = sceneTime({ clock: "now" }, isValidTimeZone(tzRow?.time_zone) ? tzRow.time_zone : "America/Chicago").hhmm;
        const pushed = clock === "now" && !!plannedTime && Math.abs(Number(nowAt.slice(0, 2)) * 60 + Number(nowAt.slice(3)) - (Number(plannedTime.slice(0, 2)) * 60 + Number(plannedTime.slice(3)))) >= 60;
        // Started from a plan's "today" card: that plan is done.
        if (b.planId) await setPlanStatus(me, String(b.planId), "done");
        if (action === "scene.start") {
          // 🧍🎥 Two times together at once is the most — the rest of them carry on texting.
          const full = await roomForMore(me, ch.name).catch(() => null);
          if (full) return bad(full);
          const gone = await awayFor(me, ch.id);
          if (gone && b.anyway !== true) return bad(awayText(ch.name, gone));
          // 🙋‍♀️ She has her own evening: now and then she'd rather do it another time, and says so.
          if (b.anyway !== true) {
            const [who] = await db`select adult_confirmed_at from users where id = ${me}`;
            const her: Answer = await canShe(me, ch, "scene", b.timeZone, !!who?.adult_confirmed_at, luckOf(b)).catch(() => ({ ok: true }));
            if (!her.ok) return NextResponse.json({ no: her.say, marker: await said(her.say) });
            // 🙈 Sneaking it in from work: she carries that into the video chat.
            if (her.note) extra = her.note;
          }
          // A video chat takes over from just hanging out — but never from someone who LIVES here:
          // she doesn't leave her own home to be on camera, and 👁️ ICU keeps working afterwards.
          if (!(ch.live_in && (await isHome(me, ch)))) await endInPerson(me, ch.id);
          const [s] = await db`insert into chat_scenes (user_id, character_id, kind, title, details, clock, set_time, planned_time, pushed) values (${me}, ${ch.id}, 'live', ${title}, ${[details, extra].filter(Boolean).join(" ")}, ${clock}, ${setTime}, ${plannedTime}, ${pushed}) returning id, kind, title, details, status, started_at::text, clock, set_time, planned_time`;
          return NextResponse.json({ scene: s, marker: await marker(`🎥 Video chat: ${title}${details ? ` — ${details}` : ""}`, String(s.id)) });
        }
        const [s] = await db`insert into chat_scenes (user_id, character_id, kind, title, details, status, ended_at) values (${me}, ${ch.id}, 'past', ${title}, ${details}, 'ended', now()) returning id`;
        await db`insert into velo_memories (user_id, character_id, kind, text) values (${me}, ${ch.id}, 'fact', ${`We did this together (${day}): ${title}${details ? ` — ${details}` : ""}`.slice(0, 300)})`;
        return NextResponse.json({ ok: true, marker: await marker(`🎬 Something we did together: ${title}${details ? ` — ${details}` : ""}`, String(s.id)) });
      }

      // 👋 Introductions from this character whose headshot is ready; meet her, or not now.
      case "intros.ready": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        return NextResponse.json({ intros: await readyIntros(me, ch.id) });
      }
      case "intros.accept":
        try {
          const character = await acceptIntro(me, String(b.id || ""));
          const said = await introWords(me, String(b.id || "")).catch(e => { console.error("intros: words", e instanceof Error ? e.message : e); return null; });
          return NextResponse.json({ character, said });
        }
        catch (e) { if (e instanceof IntroError) return bad(e.message); throw e; }
      case "intros.decline":
        await declineIntro(me, String(b.id || ""));
        return NextResponse.json({ ok: true });

      // 📅 Plans whose day has come, for a character's chat ("set the scene" card); skip one.
      case "plans.due": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        const [u] = await db`select time_zone from users where id = ${me}`;
        const today = /^\d{4}-\d{2}-\d{2}$/.test(String(b.today || "")) ? String(b.today) : localDate(Date.now(), isValidTimeZone(u?.time_zone) ? u.time_zone : "America/Chicago");
        return NextResponse.json({ plans: await duePlans(me, ch.id, today) });
      }
      case "plans.skip": {
        if (!(await setPlanStatus(me, String(b.planId || ""), "skipped"))) return bad("That plan isn't open anymore.");
        return NextResponse.json({ ok: true });
      }
      // 👀 A peek at the scene going on with a character: a picture of the moment, which she never knows about.
      case "scene.peek.draft":
      case "scene.peek": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        const cur = await activeScene(me, ch.id);
        if (!cur) return bad("Peeks work during a scene you're playing out together.");
        if (!mediaReady()) return bad("Photos aren't set up yet.");
        // Each draft is an AI call: a per-person limit so one account can't run up the bill.
        if (!allow(`peek:${me}`, [{ ms: 60_000, max: 10 }, { ms: 86_400_000, max: 300 }])) return NextResponse.json({ error: "That's a lot of peeks — try again in a bit." }, { status: 429 });
        const [u] = await db`select adult_confirmed_at from users where id = ${me}`;
        try {
          if (b.action === "scene.peek.draft") return NextResponse.json({ description: await draftPeek(me, ch, cur, !!u?.adult_confirmed_at, writerBrain(b.writer, ch.brain), b.us === true) });
          const description = String(b.description || "").trim();
          if (description.length < 10) return bad("Describe the moment in a few words first.");
          const p = await peekAt(me, ch, cur, !!u?.adult_confirmed_at, description, b.us === true, /^[0-9a-f-]{36}$/i.test(String(b.placePhotoId || "")) ? String(b.placePhotoId) : "", b.outfit === true, b.outfitAction === true);
          if (p.media.status === "failed") return bad("The picture service wouldn't make that one — try changing the description.");
          return NextResponse.json(p);
        } catch (e) {
          if (e instanceof MediaError && /can't be sent/.test(e.message)) return bad(/family-friendly/.test(e.message) ? "Keep it family-friendly (fully clothed, nothing suggestive) — try changing the description." : "Flirty and suggestive is fine, but no nudity or lingerie. Try changing the description.");
          return bad(e instanceof MediaError ? "Couldn't peek right now — try again in a moment." : "Couldn't peek right now.");
        }
      }
      // 🖼️ A picture from your gallery, shared into a text. What it is travels with it: the
      // description it was saved with becomes the line she reads, the same way a DM does it —
      // otherwise a picture turns up in the chat and she has no idea what she is looking at.
      case "media.share": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (b.characterId && !ch) return bad("That character wasn't found.");
        // This database may not have the newer media columns (subject, kept) yet: read them only if they're there,
        // otherwise sharing a gallery picture fails outright and nothing reaches the chat.
        const mid = String(b.mediaId || "");
        const [m] = await db`select m.id, m.kind, m.status, m.description, to_jsonb(m)->>'subject' as subject, coalesce((to_jsonb(m)->>'kept')::boolean, false) as kept, f.url, t.url as thumb
          from velo_media m join velo_files f on f.id = m.file_id left join velo_files t on t.id = m.thumb_file_id
          where m.id = ${mid} and m.user_id = ${me} and m.status = 'done'`;
        if (!m) return bad("That picture wasn't found.");
        const media = { id: String(m.id), kind: String(m.kind) as "image" | "video", status: "done" as const, url: String(m.url),
          thumb: m.thumb ? String(m.thumb) : null, description: m.description ? String(m.description) : null, subject: m.subject ? String(m.subject) : null, kept: !!m.kept };
        const what = media.kind === "image" ? "photo" : "video";
        const content = `(sent a ${what} from their gallery${media.description ? `: ${media.description}` : ""})`;
        const [row] = await db`insert into velo_messages (user_id, character_id, role, content, media_id)
          values (${me}, ${ch?.id || null}, 'user', ${content.slice(0, 2000)}, ${media.id}) returning id`;
        return NextResponse.json({ id: String(row.id), content, media });
      }
      // 📸 A photo of YOU to send her, in a text — the same two steps a DM has: have the
      // description written from a line of yours, or write the whole thing yourself, then make
      // it. What you end up with goes to the picture service exactly as written.
      case "me.photo.draft":
      case "me.photo.make": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        if (!mediaReady()) return bad("Photos aren't set up yet.");
        if (!allow(`myphoto:${me}`, [{ ms: 60_000, max: 6 }, { ms: 86_400_000, max: 200 }])) return NextResponse.json({ error: "Slow down a little — try again in a bit." }, { status: 429 });
        try {
          if (b.action === "me.photo.draft") {
            const recent = await db`select role, content from velo_messages where user_id = ${me} and character_id = ${ch.id}
              and not peek and media_id is null order by created_at desc limit 12`;
            const lines = recent.reverse().map(r => `${r.role === "assistant" ? ch.name : "Them"}: ${String(r.content || "").replace(/\s+/g, " ").slice(0, 300)}`).join("\n");
            return NextResponse.json({ description: await myPhotoDraft(me, String(b.about || ""), `a text to ${ch.name}. Recent messages:\n${lines}`) });
          }
          const media = await myPhotoMake(me, String(b.description || ""), /^[0-9a-f-]{36}$/i.test(String(b.placePhotoId || "")) ? String(b.placePhotoId) : "");
          if (media.status === "failed") return bad("The picture service wouldn't make that one — try changing the description.");
          return NextResponse.json({ media });
        } catch (e) {
          if (e instanceof MediaError) return bad(e.message);
          return bad(e instanceof Error ? e.message : "Couldn't make that photo.");
        }
      }
      // 📞 Calling her: she doesn't always pick up — she's at work, in class, or can't talk — and
      // then she texts back instead of the phone just ringing out.
      case "call.try": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        const [who] = await db`select adult_confirmed_at from users where id = ${me}`;
        const her: Answer = await canShe(me, ch, "call", b.timeZone, !!who?.adult_confirmed_at, luckOf(b)).catch(() => ({ ok: true }));
        if (her.ok) return NextResponse.json({ ok: true });
        const [row] = await db`insert into velo_messages (user_id, role, content, character_id) values (${me}, 'assistant', ${her.say}, ${ch.id}) returning id`;
        return NextResponse.json({ ok: false, say: her.say, message: { id: String(row.id), role: "assistant", content: her.say } });
      }
      // 🧍 Together in person (not a scene): she talks face to face, and 👁️ ICU works.
      // ↻ Redo a picture from the prompt that made it: her headshot, her gallery, a photo in a chat.
      case "redo.draft": {
        if (!UUID.test(id)) return bad("Unknown picture.");
        const d = await redoDraft(me, id);
        return d ? NextResponse.json(d) : bad("That picture can't be redone.");
      }
      case "redo": {
        if (!UUID.test(id)) return bad("Unknown picture.");
        if (!allow(`redo:${me}`, [{ ms: 60_000, max: 4 }, { ms: 86_400_000, max: 60 }])) return bad("Slow down a little — try again in a bit.");
        return NextResponse.json({ media: await redoMake(me, id, String(b.prompt || "")) });
      }
      // 💭 Written straight into her feelings: anything you type in [brackets] in her chat.
      case "feelings.set": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        const text = scrub(clean(b.text, 499)).replace(/\s+/g, " ").trim();
        if (text.length < 5) return bad("Say a little more about how she feels.");
        const [who] = await db`select adult_confirmed_at from users where id = ${me}`;
        await saveFeelings(me, ch.id, text, true);
        const line = `💭 ${text}`;
        const [row] = await db`insert into velo_messages (user_id, role, content, character_id) values (${me}, 'user', ${line}, ${ch.id}) returning id`;
        // Her feelings only reach her when romance is on for her, and once you've confirmed 18+.
        const idle = !ch.romantic ? `Saved, but ${ch.name} isn't romantic — turn on 💕 Romantic on her card for it to reach her.`
          : !who?.adult_confirmed_at ? "Saved — it reaches her once you've confirmed you're 18+."
          : "";
        return NextResponse.json({ ok: true, feelings: text, note: idle, marker: { id: String(row.id), role: "user", content: line } });
      }
      // 🏠 A live-in character: is she in or out? (Her own toggle, no asking involved — she lives here.)
      case "home.get":
      // 🏠 Is she on shift at your house right now? (Then ICU and peek work without being together.)
      // 👋 Settings → Reach out: everyone quiet for 3 days texts first, one of them with a photo.
      case "reachout.all": {
        const { reachOut } = await import("../../lib/reachOut");
        return NextResponse.json(await reachOut(me, c.email));
      }
      case "workhome.get": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        return NextResponse.json({ on: !!ch && ch.works_at === "home" ? await onTheClockAtMine(me, ch.id).catch(() => false) : false });
      }
      case "home.set": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        if (!ch.live_in) return bad("She doesn't live with you — tick Lives with me on her card first.");
        if (b.action === "home.get") return NextResponse.json({ home: await isHome(me, ch), liveIn: true });
        const home = b.home === true;
        if ((await isHome(me, ch)) === home) return NextResponse.json({ home });
        await setHome(me, ch.id, home);
        const line = home ? `🏠 ${ch.name} is home` : `🏠 ${ch.name} went out`;
        const [row] = await db`insert into velo_messages (user_id, role, content, character_id) values (${me}, 'user', ${line}, ${ch.id}) returning id`;
        return NextResponse.json({ home, marker: { id: String(row.id), role: "user", content: line } });
      }
      // 🏘️ Neighbours. "home" is one switch for the whole street: while it's on, someone who lives
      // a few doors down might knock, or spot your car and ask you over. Leaving it costs nothing.
      case "athome.get": return NextResponse.json({ home: await atHome(me), dropIn: await waitingDropIn(me) });
      case "athome.set": return NextResponse.json({ home: await setAtHome(me, b.home === true) });
      case "dropin.check": return NextResponse.json({ dropIn: await maybeDropIn(me, typeof b.chance === "number" ? Math.max(0, Math.min(1, b.chance)) : undefined) });
      case "dropin.ignore": return NextResponse.json({ ok: await ignoreDropIn(me, String(b.id || "")) });
      case "dropin.answer": {
        const r = await answerDropIn(me, String(b.id || ""), typeof b.meetChance === "number" ? Math.max(0, Math.min(1, b.meetChance)) : undefined);
        if (!r) return bad("Nobody's at the door.");
        // 👥 They met in the doorway: it carries on in their group chat, so the one-on-one just gets the note.
        if (r.groupId) return NextResponse.json({ characterId: r.characterId, groupId: r.groupId, met: r.met });
        const [row] = await db`insert into velo_messages (user_id, role, content, character_id) values (${me}, 'user', ${r.marker}, ${r.characterId}) returning id`;
        return NextResponse.json({ characterId: r.characterId, marker: { id: String(row.id), role: "user", content: r.marker } });
      }
      // 📸 The picture they asked her for: they've seen the prompt (and maybe changed it), so it
      // goes to the picture service exactly as it stands, like a peek.
      // 📷 The photo studio at their house: a shoot in sequence, with the first shot's set, attire and look kept (or not).
      // 📸 The modeling business: put a shot on Pica as a professional post, and pay the models.
      case "studio.biz.state":
      case "studio.biz.post":
      case "studio.biz.pay": {
        let key = "", session: string | null = null;
        let models: { id: string; name: string }[] = [];
        if (b.groupId) {
          const g = await getGroupFor(me, String(b.groupId));
          if (!g) return bad("That group wasn't found.");
          session = await groupStudio(me, g);
          key = g.id;
          models = (await Promise.all(g.member_ids.map(id => getCharacterFor(me, id).catch(() => null)))).filter((c): c is NonNullable<typeof c> => !!c).map(c => ({ id: c.id, name: c.name }));
        } else {
          const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
          if (!ch) return bad("That character wasn't found.");
          const stu = await studioFor(me, ch.id);
          session = stu ? stu.started_at : null;
          key = ch.id;
          models = [{ id: ch.id, name: ch.name }];
        }
        if (!session) return bad("You're not in the photo studio right now.");
        const shots = (await shotsOf(me, key, session)).filter(s => s.mediaId && s.url);
        if (b.action === "studio.biz.state") {
          const wallet = await walletFor(me);
          return NextResponse.json({ studio: await studioName(me), wallet, agreed: await agreedAmount(me, models.map(m => m.id)), models, shots: shots.map(s => ({ n: s.n, mediaId: s.mediaId, url: s.url, description: s.description })) });
        }
        const [u4] = await db`select name from users where id = ${me}`;
        const pick = new Set((Array.isArray(b.modelIds) ? b.modelIds : []).map(String));
        const chosen = models.filter(m => pick.has(m.id));
        const fee = Math.max(0, Math.round(Number(b.fee) || 0));
        try {
          if (b.action === "studio.biz.pay") {
            if (!chosen.length || fee <= 0) return bad("Pick who to pay and an amount.");
            const total = await payModels(me, chosen, fee, String(b.studio || await studioName(me)), String(u4?.name || ""));
            return NextResponse.json({ paid: total, wallet: await walletFor(me) });
          }
          const mediaId = String(b.mediaId || "");
          if (!shots.some(s => s.mediaId === mediaId)) return bad("Pick one of this shoot's shots.");
          const r = await postShoot(me, { mediaId, caption: String(b.caption || ""), studio: String(b.studio || ""), models: chosen, fee, personName: String(u4?.name || "") });
          return NextResponse.json({ ...r, wallet: await walletFor(me) });
        } catch (e) {
          if (e instanceof BizError) return bad(e.message);
          throw e;
        }
      }
      case "studio.state":
      case "studio.draft":
      case "studio.shot": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        const stu = await studioFor(me, ch.id);
        if (b.action === "studio.state") return NextResponse.json({ studio: !!stu, shots: stu ? (await shotsOf(me, ch.id, stu.started_at)).length : 0 });
        if (!stu) return bad(`You're not in the photo studio with ${ch.name}.`);
        if (!mediaReady()) return bad("Photos aren't set up yet.");
        if (!allow(`peek:${me}`, [{ ms: 60_000, max: 10 }, { ms: 86_400_000, max: 300 }])) return NextResponse.json({ error: "That's a lot of shots — try again in a bit." }, { status: 429 });
        const [u3] = await db`select adult_confirmed_at, name from users where id = ${me}`;
        const adult = !!u3?.adult_confirmed_at, keep = keepFrom(b), us = b.us === true;
        try {
          if (b.action === "studio.draft") return NextResponse.json({ description: await studioDraft(me, ch, adult, writerBrain(b.writer, ch.brain), us, String(b.instructions || ""), keep, stu.started_at) });
          const text = scrub(String(b.description || "")).replace(/\s+/g, " ").trim().slice(0, 1500);
          if (text.length < 10) return bad("Describe the shot in a few words first.");
          const mineRefs = us ? await myRefs(me).catch(() => []) : [];
          if (us && !mineRefs.length) return bad("There's no photo of you to work from — add one in Settings → About you.");
          const hers = await referenceUrls(ch);
          // 📍 A shoot location picked for this shot replaces the set's background.
          const placePhotoId = /^[0-9a-f-]{36}$/i.test(String(b.placePhotoId || "")) ? String(b.placePhotoId) : "";
          const studio = await studioRef(me, ch.id, stu.started_at, placePhotoId ? { ...keep, bg: false } : keep).catch(() => null);
          const media = await startMedia(me, { kind: "image", with_me: true, they_asked: true, description: text },
            { characterId: ch.id, who: ch.name, appearance: ch.appearance || "", refs: us ? hers.slice(0, 2) : hers, romantic: adult && !!ch.romantic && allowsSuggestive(ch.traits), mood: mediaMood(ch.traits), offer: false, other: null, raw: true,
              ...(studio ? { studio } : {}), ...(placePhotoId ? { placePhotoId } : {}), ...(us ? { mine: true, people: [{ name: String(u3?.name || "me"), refs: mineRefs.slice(0, 2), appearance: "" }] } : {}) });
          if (media.status === "failed") return bad("The picture service wouldn't make that one — try changing the description.");
          await recordShot(me, ch.id, stu.started_at, media.id, text).catch(() => {});
          const [row] = await db`insert into velo_messages (user_id, role, content, media_id, character_id) values (${me}, 'assistant', ${`(sent a photo — shot ${(await shotsOf(me, ch.id, stu.started_at)).length} of the photoshoot they are directing, taken just now${us ? ", with them in it too" : ""}: "${text.slice(0, 600)}")`}, ${media.id}, ${ch.id}) returning id`;
          // 🚪 Now and then someone turns up while the shoot's on.
          const visit = await studioVisitor(me, [ch.id], stu.started_at, (await shotsOf(me, ch.id, stu.started_at)).map(s => s.description), String(u3?.name || "")).catch(() => null);
          return NextResponse.json({ media, messageId: String(row.id), visit: visit?.text || null });
        } catch (e) {
          if (e instanceof MediaError) return bad(e.message.replace(/ Tell them.*$/, ""));
          throw e;
        }
      }
      case "photo.make": {
        const placePhotoId = /^[0-9a-f-]{36}$/i.test(String(b.placePhotoId || "")) ? String(b.placePhotoId) : "";
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (b.characterId && !ch) return bad("That character wasn't found.");
        const text = scrub(String(b.description || "")).replace(/\s+/g, " ").trim().slice(0, 1500);
        if (text.length < 5) return bad("Say what the picture shows.");
        if (!allow(`photo:${me}`, [{ ms: 60_000, max: 6 }, { ms: 86_400_000, max: 200 }])) return NextResponse.json({ error: "Slow down a little — try again in a bit." }, { status: 429 });
        const [u2] = await db`select adult_confirmed_at, name, bio_photo_note from users where id = ${me}`;
        const adult = !!u2?.adult_confirmed_at;
        let other: { name: string; refs: string[]; appearance: string } | null = null;
        if (b.with_them === true) {
          const mine = await myRefs(me).catch(() => []);
          if (!mine.length) return bad("There's no photo of you to work from — add one in Settings → About you.");
          other = { name: String(u2?.name || "them"), refs: mine, appearance: String(u2?.bio_photo_note || "") };
        } else if (typeof b.of_person === "string" && b.of_person.trim()) {
          const who = await pictureOf(me, ch?.id || null, String(b.of_person));
          if (typeof who === "string") return bad(who);
          other = who;
        }
        // 📷 In the studio, the picture she sends is the next shot of the shoot.
        const stu = ch && b.kind !== "video" ? await studioFor(me, ch.id).catch(() => null) : null;
        const studio = stu && ch && b.studio ? await studioRef(me, ch.id, stu.started_at, keepFrom(b.studio)).catch(() => null) : null;
        const media = await startMedia(me, { kind: b.kind === "video" ? "video" : "image", with_me: b.with_me !== false, they_asked: true, description: text, same_moment: b.same_moment === true },
          { characterId: ch?.id || null, who: ch?.name || "Velo", appearance: ch?.appearance || "", refs: ch ? await referenceUrls(ch) : [], romantic: adult && !!ch?.romantic && allowsSuggestive(ch?.traits), mood: ch ? mediaMood(ch.traits) : "", offer: false, other, raw: true, ...(placePhotoId ? { placePhotoId } : {}), ...(studio ? { studio } : {}) });
        if (stu && ch && media.kind === "image" && media.status !== "failed") await recordShot(me, ch.id, stu.started_at, media.id, text).catch(() => {});
        const sc = ch ? await activeScene(me, ch.id).catch(() => null) : null;
        if (ch && b.outfit === true && media.kind === "image") await saveOutfit(me, ch.id, sc?.id || null, text, b.outfitAction === true).catch(() => {}); // 👗 the prompt becomes what she's wearing
        const [row] = await db`insert into velo_messages (user_id, role, content, media_id, character_id, scene_id) values (${me}, 'assistant', ${mediaNote(media.kind, media.status, media.description, null, media.subject)}, ${media.id}, ${ch?.id || null}, ${sc?.id || null}) returning id`;
        return NextResponse.json({ media, messageId: String(row.id) });
      }
      // 🛑 Whatever is going on this minute, so Today can offer to finish it.
      case "ongoing": {
        const rows = await db`select i.character_id, 'person' as kind, i.place as title, c.name, f.url as face
            from chat_in_person i join chat_characters c on c.id = i.character_id
            left join velo_files f on f.id = c.portrait_file_id
            where i.user_id = ${me} and i.ended_at is null
          union all
          select s.character_id, 'video' as kind, s.title, c.name, f.url as face
            from chat_scenes s join chat_characters c on c.id = s.character_id
            left join velo_files f on f.id = c.portrait_file_id
            where s.user_id = ${me} and s.status = 'active'`;
        return NextResponse.json({ ongoing: rows.map(r => ({ characterId: String(r.character_id), kind: String(r.kind),
          who: String(r.name), title: String(r.title || ""), portrait: r.face ? String(r.face) : null })) });
      }
      case "inperson.get":
      case "inperson.start":
      case "inperson.end": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        if (b.action === "inperson.get") return NextResponse.json({ inPerson: await inPersonFor(me, ch.id) });
        const note = async (content: string) => {
          const [row] = await db`insert into velo_messages (user_id, role, content, character_id) values (${me}, 'user', ${content}, ${ch.id}) returning id`;
          return { id: String(row.id), role: "user", content };
        };
        if (b.action === "inperson.end") {
          if (!(await endInPerson(me, ch.id))) return bad("You two aren't together right now.");
          return NextResponse.json({ ok: true, marker: await note(`🧍 We went our separate ways`) });
        }
        if (await activeScene(me, ch.id)) return bad("End the video chat first.");
        const full = await roomForMore(me, ch.name).catch(() => null);
        if (full) return bad(full);
        const gone = await awayFor(me, ch.id);
        if (gone) return bad(awayText(ch.name, gone));
        // 🙋‍♀️ She has to be free (and up for it): at work or in class she usually can't, though she
        // does sometimes slip out, call off or skip a class for them.
        const hers = async (content: string) => {
          const [row] = await db`insert into velo_messages (user_id, role, content, character_id) values (${me}, 'assistant', ${content}, ${ch.id}) returning id`;
          return { id: String(row.id), role: "assistant", content };
        };
        // 📅 Already agreed: it's a plan she said yes to, or she's already at yours (home, or on shift at your place) — nothing to ask her.
        const agreed = (b.planId ? !!(await db`select 1 from chat_plans where id = ${String(b.planId)} and user_id = ${me} and character_id = ${ch.id} and status = 'planned'`)[0] : false)
          || await isHome(me, ch).catch(() => false) || await onTheClockAtMine(me, ch.id).catch(() => false);
        if (b.anyway !== true && !agreed) {
          const [who] = await db`select adult_confirmed_at from users where id = ${me}`;
          const her: Answer = await canShe(me, ch, "person", b.timeZone, !!who?.adult_confirmed_at, luckOf(b)).catch(() => ({ ok: true }));
          if (!her.ok) return NextResponse.json({ no: her.say, marker: await hers(her.say) });
          if (her.mark) await db`insert into velo_messages (user_id, role, content, character_id) values (${me}, 'user', ${`🧍 (${her.mark})`}, ${ch.id})`;

        }
        const place = scrub(clean(b.place, 120)).replace(/\n/g, " ");
        // 🏠 At yours or at theirs? It decides whether you're home to answer the door.
        const atMine = /\b(my (place|house|home|flat|apartment|room|sofa|couch|kitchen|garden|yard)|mine|here at mine|at mine|my end|round mine|at home|home)\b/i.test(place) || !place;
        const p = await startInPerson(me, ch.id, place, atMine);
        // ✅ Started from a plan: that plan is done, so its card and pop-up don't come back.
        if (b.planId) await setPlanStatus(me, String(b.planId), "done").catch(() => false);
        return NextResponse.json({ inPerson: p, marker: await note(`🧍 Together in person${place ? ` — ${place}` : ""}`) });
      }
      // 👁️ ICU: together in person (no scene) — the same two steps as a peek: a description to check, then exactly that.
      case "icu.draft":
      case "icu": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        if (!(await inPersonFor(me, ch.id)) && !(await onTheClockAtMine(me, ch.id).catch(() => false))) return bad(ch.live_in ? `ICU and *peek* work when ${ch.name}'s home — flip the 🏠 Home toggle.` : "ICU works when you two are together in person — tap 🧍 first.");
        if (!mediaReady()) return bad("Photos aren't set up yet.");
        if (!allow(`peek:${me}`, [{ ms: 60_000, max: 10 }, { ms: 86_400_000, max: 300 }])) return NextResponse.json({ error: "That's a lot of peeks — try again in a bit." }, { status: 429 });
        const [u] = await db`select adult_confirmed_at from users where id = ${me}`;
        try {
          if (b.action === "icu.draft") return NextResponse.json({ description: await draftIcu(me, ch, !!u?.adult_confirmed_at, writerBrain(b.writer, ch.brain), b.us === true) });
          const description = String(b.description || "").trim();
          if (description.length < 10) return bad("Describe what you see in a few words first.");
          const p = await peekAt(me, ch, null, !!u?.adult_confirmed_at, description, b.us === true, /^[0-9a-f-]{36}$/i.test(String(b.placePhotoId || "")) ? String(b.placePhotoId) : "", b.outfit === true, b.outfitAction === true);
          if (p.media.status === "failed") return bad("The picture service wouldn't make that one — try changing the description.");
          return NextResponse.json(p);
        } catch (e) {
          return bad(e instanceof MediaError ? "Couldn't make it right now — try again in a moment." : "Couldn't make it right now.");
        }
      }
      // 🔴 Unread: messages from Velo / each character since they last looked at that chat.
      case "chats.unread": {
        // 📸 A picture that lands after you've read the chat counts too: it's new to you even
        // though the message it came with is older.
        const rows = await db`select m.character_id, count(*)::int as n, max(greatest(m.created_at, coalesce(md.done_at, m.created_at))) as at from velo_messages m
          left join chat_reads r on r.user_id = m.user_id and r.character_id is not distinct from m.character_id
          left join velo_media md on md.id = m.media_id and md.status = 'done'
          where m.user_id = ${me} and m.role = 'assistant'
            and greatest(m.created_at, coalesce(md.done_at, m.created_at)) > coalesce(r.read_at, '-infinity'::timestamptz)
          group by m.character_id`;
        // 👥 And the groups: anything they said in one since you last had it open.
        const gs = await db`select g.group_id, count(*)::int as n, max(g.created_at) as at from chat_group_messages g
          left join chat_group_reads r on r.user_id = g.user_id and r.group_id = g.group_id
          where g.user_id = ${me} and g.speaker_id is not null and not g.peek
            and g.created_at > coalesce(r.read_at, '-infinity'::timestamptz)
          group by g.group_id`.catch(() => [] as Record<string, unknown>[]);
        // 🕒 When the newest unread one landed, so whoever just spoke sits at the top of the list.
        const newest: Record<string, string> = {};
        for (const r of rows) if (r.at) newest[r.character_id ? String(r.character_id) : "velo"] = String(r.at);
        for (const r of gs) if (r.at) newest[String(r.group_id)] = String(r.at);
        return NextResponse.json({
          unread: { ...Object.fromEntries(rows.map(r => [r.character_id ? String(r.character_id) : "velo", Number(r.n)])),
            ...Object.fromEntries(gs.map(r => [String(r.group_id), Number(r.n)])) },
          newest,
        });
      }
      case "chats.read": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (b.characterId && !ch) return bad("That character wasn't found.");
        await db`insert into chat_reads (user_id, character_id, read_at) values (${me}, ${ch?.id || null}, now())
          on conflict (user_id, coalesce(character_id, '00000000-0000-0000-0000-000000000000'::uuid)) do update set read_at = now()`;
        return NextResponse.json({ ok: true });
      }

      // 🤝 How much this character trusts them (null when trust is off for that character).
      case "relationship.get": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        const [who] = await db`select adult_confirmed_at from users where id = ${me}`;
        const romance = !!ch.romantic && !!who?.adult_confirmed_at;
        return NextResponse.json({ trust: await trustFor(me, ch), happy: await happyFor(me, ch), love: await loveFor(me, ch, romance) });
      }
      // 💗 Hearts: $5 each, +1 trust each for 24 hours (every 20 leave 1 point behind).
      case "hearts.state": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        const tr = await trustFor(me, ch);
        return NextResponse.json({ on: tr !== null, trust: tr, happy: await happyFor(me, ch), ...(await heartState(me, ch.id)) });
      }
      case "hearts.send": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (!ch) return bad("That character wasn't found.");
        try { return NextResponse.json(b.kind === "happy" ? await sendHappyHearts(me, ch, Number(b.count)) : await sendHearts(me, ch, Number(b.count))); } catch (e) { return bad(e instanceof Error ? e.message : "Couldn't send those."); }
      }
      case "media.cancel": {
        const m = needId() ? await cancelMedia(me, id) : null;
        return m ? NextResponse.json({ media: m }) : bad("That one can't be stopped.");
      }
      case "media.retry.draft": {
        const p = needId() ? await retryDraft(me, id) : null;
        return p === null ? bad("That one can't be sent again.") : NextResponse.json({ prompt: p });
      }
      case "media.retry": {
        const m = needId() ? await retryMedia(me, id, typeof b.prompt === "string" ? b.prompt : undefined) : null;
        return m ? NextResponse.json({ media: m }) : bad("That one can't be sent again.");
      }
      case "media.check": {
        const m = needId() ? await checkMedia(me, id) : null;
        return m ? NextResponse.json({ media: m }) : bad("Unknown media.");
      }
      // 🖼️ Gallery for one chat (Velo's or a character's): newest first, 30 at a time.
      // 🙋 Every picture of you: made in any chat, or uploaded yourself.
      // 🖼️ Everything you have, and one group's pictures.
      case "gallery.all":
        return NextResponse.json({ items: await listAll(me, typeof b.before === "string" ? b.before : null) });
      case "gallery.group":
        return UUID.test(String(b.groupId || ""))
          ? NextResponse.json({ items: await listGroupGallery(me, String(b.groupId), typeof b.before === "string" ? b.before : null) })
          : bad("Which group?");
      case "gallery.me":
        return NextResponse.json({ items: await listMine(me, typeof b.before === "string" ? b.before : null) });
      case "gallery.list": {
        const ch = b.characterId ? await getCharacterFor(me, String(b.characterId)) : null;
        if (b.characterId && !ch) return bad("That character wasn't found.");
        const before = typeof b.before === "string" && !Number.isNaN(Date.parse(b.before)) ? b.before : null;
        return NextResponse.json({ items: await listGallery(me, ch?.id || null, before) });
      }
      // 🖼️ Every picture they have (from any chat, peeks, Picagram), newest first — to attach one to a message.
      case "gallery.pick": {
        const before = typeof b.before === "string" && !Number.isNaN(Date.parse(b.before)) ? b.before : null;
        // 🧑 Narrow it to one character's pictures ("me" = the ones with no character).
        const who = typeof b.characterId === "string" && /^[0-9a-f-]{36}$/i.test(b.characterId) ? b.characterId : null;
        const noChar = b.characterId === "me";
        const rows = await db`select f.id, m.id as media_id, f.url, f.name, f.content_type, m.created_at::text as at, t.url as thumb, c.name as who, coalesce((to_jsonb(m)->>'pica')::boolean, false) as pica
          from velo_media m join velo_files f on f.id = m.file_id and f.user_id = m.user_id left join velo_files t on t.id = m.thumb_file_id left join chat_characters c on c.id = m.character_id
          where m.user_id = ${me} and m.kind = 'image' and m.status = 'done' and (${before}::timestamptz is null or m.created_at < ${before}::timestamptz)
            and (${who}::uuid is null or m.character_id = ${who}::uuid) and (not ${noChar} or m.character_id is null)
          order by m.created_at desc limit 30`;
        const people = before ? undefined : (await db`select c.id, c.name, count(*)::int as n from velo_media m join chat_characters c on c.id = m.character_id
          where m.user_id = ${me} and m.kind = 'image' and m.status = 'done' group by c.id, c.name order by n desc, c.name limit 60`).map(r => ({ id: String(r.id), name: String(r.name), n: Number(r.n) }));
        return NextResponse.json({ people, items: rows.map(r => ({ id: String(r.id), mediaId: String(r.media_id), url: String(r.url), thumb: r.thumb ? String(r.thumb) : null, name: String(r.name || "photo.jpg"), type: String(r.content_type || "image/jpeg"), at: String(r.at), from: r.pica ? "Picagram" : r.who ? String(r.who) : "Velo" })) });
      }
      case "gallery.keep":
        if (!needId()) return bad("Unknown picture.");
        await db`update velo_media set kept = ${!!b.kept} where id = ${id} and user_id = ${me}`;
        return NextResponse.json({ ok: true });
      case "gallery.delete":
        return needId() && (await deleteMedia(me, id)) ? NextResponse.json({ ok: true }) : bad("Unknown picture.");
      case "media.sweep":
        return NextResponse.json({ media: await sweepMedia(me) });

      case "reminders.list": {
        const rows = await db`select id, text, remind_at, status from velo_reminders where user_id = ${me} and status in ('pending', 'sent') order by remind_at limit 50`;
        return NextResponse.json({ reminders: rows });
      }
      case "reminders.due": {
        // Claims due reminders (marks them sent) so each pops up once.
        const rows = await db`update velo_reminders set status = 'sent', sent_at = now()
          where user_id = ${me} and status = 'pending' and remind_at <= now() returning id, text`;
        return NextResponse.json({ due: rows });
      }
      case "reminders.dismiss":
        if (!needId()) return bad("Unknown reminder.");
        await db`update velo_reminders set status = 'dismissed' where id = ${id} and user_id = ${me}`;
        return NextResponse.json({ ok: true });

      // 📅 The To-do list's events: yours, plus the plans made in chat.
      case "events.list": {
        const today = /^\d{4}-\d{2}-\d{2}$/.test(String(b.today || "")) ? String(b.today) : new Date().toISOString().slice(0, 10);
        return NextResponse.json({ events: await upcoming(me, today) });
      }
      case "events.add": {
        try { await addEvent(me, b); } catch (e) { return bad(e instanceof Error ? e.message : "Couldn't add it."); }
        return NextResponse.json({ ok: true });
      }
      case "events.update": {
        try { if (!(await updateEvent(me, b.source, String(b.id || ""), b))) return bad("That event wasn't found."); } catch (e) { return bad(e instanceof Error ? e.message : "Couldn't save it."); }
        return NextResponse.json({ ok: true });
      }
      // ▶ A casting-call shoot on the Today tab: bring everyone booked together at the studio.
      case "events.start": {
        const [u] = await sql()`select name from users where id = ${me}`;
        try { return NextResponse.json(await startCastingShoot(me, String(b.id || ""), String(u?.name || ""))); }
        catch (e) { if (e instanceof BizError) return bad(e.message); throw e; }
      }
      case "events.delete": {
        if (!(await deleteEvent(me, b.source, String(b.id || "")))) return bad("That event wasn't found.");
        return NextResponse.json({ ok: true });
      }
      case "tasks.list": {
        const rows = await db`select id, text, due_date::text as due_date, done from velo_tasks
          where user_id = ${me} and (done = false or done_at > now() - interval '1 day') order by created_at limit 100`;
        return NextResponse.json({ tasks: rows });
      }
      case "tasks.add": {
        const text = clean(b.text, 300);
        if (!text) return bad("Say what the to-do is.");
        await db`insert into velo_tasks (user_id, text) values (${me}, ${text})`;
        return NextResponse.json({ ok: true });
      }
      case "tasks.toggle":
        if (!needId()) return bad("Unknown to-do.");
        await db`update velo_tasks set done = ${!!b.done}, done_at = ${b.done ? new Date().toISOString() : null} where id = ${id} and user_id = ${me}`;
        return NextResponse.json({ ok: true });
      case "tasks.delete":
        if (!needId()) return bad("Unknown to-do.");
        await db`delete from velo_tasks where id = ${id} and user_id = ${me}`;
        return NextResponse.json({ ok: true });

      case "memories.list": {
        const rows = await db`select id, kind, text, status, created_at from velo_memories where user_id = ${me} and character_id is null order by created_at desc limit 300`;
        return NextResponse.json({ memories: rows });
      }
      case "memories.delete":
        if (!needId()) return bad("Unknown memory.");
        await db`delete from velo_memories where id = ${id} and user_id = ${me}`;
        return NextResponse.json({ ok: true });

      case "contacts.list": {
        const rows = await db`select id, name, phone from velo_contacts where user_id = ${me} order by lower(name) limit 500`;
        return NextResponse.json({ contacts: rows.map(r => ({ id: r.id, name: r.name, phone: showPhone(String(r.phone)) })) });
      }
      case "contacts.add": {
        const name = clean(b.name, 80), phone = toE164(b.phone);
        if (!name) return bad("Add a name.");
        if (!phone) return bad(PHONE_MSG);
        await db`insert into velo_contacts (user_id, name, phone) values (${me}, ${name}, ${phone}) on conflict (user_id, lower(name)) do update set phone = excluded.phone`;
        return NextResponse.json({ ok: true });
      }
      case "contacts.delete":
        if (!needId()) return bad("Unknown contact.");
        await db`delete from velo_contacts where id = ${id} and user_id = ${me}`;
        return NextResponse.json({ ok: true });

      case "drafts.list": {
        // Recent texts and calls Velo drafted or made, for the chat's cards.
        const rows = await db`select id, kind, to_name, to_phone, body, status, result from velo_actions
          where user_id = ${me} and kind in ('text', 'call', 'post') and created_at > now() - interval '2 days' order by created_at limit 30`;
        return NextResponse.json({ drafts: rows });
      }

      case "files.list": {
        const rows = await db`select id, url, thumb_url, name, content_type, size, created_at from velo_files where user_id = ${me} and kind = 'file' order by created_at desc limit 200`;
        return NextResponse.json({ files: rows });
      }
      case "files.delete":
        if (!needId()) return bad("Unknown file.");
        return (await deleteFile(me, id)) ? NextResponse.json({ ok: true }) : bad("That file wasn't found.");
      case "face.remove": {
        const faces = await db`select id from velo_files where user_id = ${me} and kind = 'face'`;
        for (const f of faces) await deleteFile(me, String(f.id));
        await db`update users set look = 'default', updated_at = now() where id = ${me} and look = 'custom'`;
        return NextResponse.json({ ok: true });
      }

      default:
        return bad("Unknown action.");
    }
  } catch (e) {
    console.error("data", e);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

/** 📝 Each standing line as Settings shows it: their wording, and the default to put back. */
const withDefaults = (mine: Record<string, string>) =>
  BITS.map(x => ({ key: x.key, label: x.label, about: x.about, text: mine[x.key], fallback: x.text }));

/** 🛠️ Each section as the Admin tab shows it: their wording, and the default to put back. */
const talkSections = (mine: Record<string, string>) =>
  TALK_SECTIONS.map(sec => ({ key: sec.key, title: sec.title, about: sec.about, fixed: !!sec.fixed,
    slots: sec.slots.map(x => ({ key: x.key, label: x.label, about: x.about, text: sec.fixed ? x.text : mine[x.key], fallback: x.text, romantic: !!x.romantic })) }));
