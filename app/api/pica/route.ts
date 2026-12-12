import { NextRequest, NextResponse, after } from "next/server";
import { cleanCursor } from "../../lib/cursor";
import { resolveCaller } from "../../lib/caller";
import { allow } from "../../lib/rateLimit";
import { missingSchema, sql } from "../../lib/db";
import { availableBrains } from "../../lib/models";
import { BRAIN_OPTIONS } from "../../lib/brainOptions";
import { retryChoices, befriendChoices } from "../../lib/pickBrain";
import { MediaError, mediaReady } from "../../lib/media";
import { createCasting, castingFor, bookApplicant, payApplicant, updateCastingFee, castingList, signUpPerson, signUpCharacter, closeCasting, cancelCasting } from "../../lib/casting";
import { BizError, postShoot, studioName } from "../../lib/shootBiz";
import { getCharacterFor, listCharacters } from "../../lib/characters";
import { askToPost, pictureOf, postedAnyway } from "../../lib/proConsent";
import { walletFor } from "../../lib/giftsDb";
import { dmPlans, addDmPlan, setDmPlan, PlanError } from "../../lib/picaPlans";
import { shootState, startShoot, payShoot, endShoot } from "../../lib/picaShoot";
import { dmThreads, dmUnread, dmOpen, dmOlder, dmSend, dmSendPhoto, dmPhotoMake, dmBrain, dmMyPhotoDraft, dmMyPhoto, dmSendMine, DmError, dmDelete, dmEdit } from "../../lib/picaDm";
import { ensurePicaDays, picaFeed, picaComments, picaLike, picaSeen, picaComment, picaPost, picaLooked, picaFollow, picaProfile, picaSave, picaSetAvatar, picaMakeAvatar, picaRefs, picaSavedList, picaFollowing, picaBefriend, picaCounts, picaDeletePost, picaCreateAccount, picaPictureAbout, picaRedoDraft, picaRedo, picaWithMe, picaMe, picaMeBio, picaBio, picaPersona, picaLives, picaName, picaHandle, picaCaption, picaCharacters, picaHide, accountFor, picaNew, picaNewPost, picaFromPhoto, myPhotoDraft, newFaces, picaDeleteAccount, PicaLimit, picaCommentEdit } from "../../lib/picagram";

// 📸 Picagram. POST { action, ... }:
//   feed { before? } → { posts }   (a few at a time; today's and missed days' posts are made as needed)
//   comments { id } → { comments }   like { id, on }   seen { ids }   comment { id, text } → { added }
//   follow { id, on }   profile { id } → { account, photos }   save { id: mediaId, on }   saved { before? } → { items }   (🔖 their Picagram gallery)
//   following → { accounts } (up to 70)   befriend.who → { choices }   befriend { id, brain? } → { characterId }   (🤝 she becomes a character)
//   post { caption, photo?, useMyPhotos?, withId? } → { id }   (photo: a description; Atlas makes it; withId: a character in it with you)
//   mine → { characters } (who you could put in a photo with you)
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

// Three new faces each take a model call and a photo start. The default limit kills that mid-way and the button looks like it did nothing.
export const maxDuration = 60;
const UUID = /^[0-9a-f-]{36}$/i;

export async function POST(req: NextRequest) {
  try {
    const c = await resolveCaller(req);
    if (!c) return bad("Please sign in again.", 401);
    const me = c.userId;
    const b = await req.json().catch(() => ({}));
    const id = String(b.id || "");
    switch (String(b.action || "")) {
      case "feed": {
        const before = typeof b.before === "string" && !Number.isNaN(Date.parse(b.before)) ? b.before : null;
        // First visit ever: make today's posts now; otherwise catch up in the background.
        if (!before) {
          // ⏸️ After 4 days without a look it was paused: it picks up again from today (no make-up days).
          const active = await picaLooked(me);
          const [any] = await sql()`select 1 from pica_posts where user_id = ${me} limit 1`;
          if (!any) await ensurePicaDays(me, 0).catch(e => console.error("pica: first", e instanceof Error ? e.message : e));
          else after(() => ensurePicaDays(me, active ? 2 : 0).then(() => {}, e => console.error("pica: catch up", e instanceof Error ? e.message : e)));
        }
        return NextResponse.json({ posts: await picaFeed(me, before, 12) });
      }
      case "counts": return NextResponse.json({ counts: await picaCounts(me, Array.isArray(b.ids) ? b.ids.map(String) : []) });
      // 🗑 The post, and the picture with it only if they said so.
      case "delete": return UUID.test(id) && (await picaDeletePost(me, id, b.picture !== false)) ? NextResponse.json({ ok: true }) : bad("That post wasn't found.");
      case "fromPhoto": {
        if (!UUID.test(id)) return bad("Unknown photo.");
        if (!allow(`pica-f:${me}`, [{ ms: 60_000, max: 3 }, { ms: 86_400_000, max: 20 }])) return bad("Slow down a little — try again in a bit.", 429);
        return NextResponse.json({ accountId: await picaFromPhoto(me, id) });
      }
      // ✉️ DMs with accounts (characters chat in the normal chat).
      // 📅 Plans with someone in DMs: list them, add one (she answers in her own voice), finish or cancel one.
      case "dm.plans": return UUID.test(id) ? NextResponse.json({ plans: await dmPlans(me, id) }) : bad("Unknown account.");
      case "dm.plan.add": {
        if (!UUID.test(id)) return bad("Unknown account.");
        if (!allow(`pica-dm:${me}`, [{ ms: 60_000, max: 15 }, { ms: 86_400_000, max: 600 }])) return bad("Slow down a little — try again in a bit.", 429);
        try {
          const plan = await addDmPlan(me, id, { title: String(b.title || ""), details: String(b.details || ""), day: String(b.day || ""), time: String(b.time || ""), kind: String(b.kind || "") }, String(b.today || ""));
          const when = `${plan.day}${plan.time ? ` at ${plan.time}` : ""}`;
          const say = `📅 Let's plan ${plan.kind === "video" ? "a video chat" : "to meet up"}: ${plan.title} — ${when}.${plan.details ? ` ${plan.details}` : ""} Does that work for you?`;
          return NextResponse.json({ plan, ...(await dmSend(me, id, say)) });
        } catch (e) { if (e instanceof PlanError || e instanceof DmError) return bad(e.message); throw e; }
      }
      // ▶ The day has come: tell her it's time (she answers in her own voice) and the plan is done.
      case "dm.plan.start": {
        if (!UUID.test(id)) return bad("Unknown account.");
        if (!allow(`pica-dm:${me}`, [{ ms: 60_000, max: 15 }, { ms: 86_400_000, max: 600 }])) return bad("Slow down a little — try again in a bit.", 429);
        const [p] = await sql()`select id, title, details, kind from pica_dm_plans where id = ${String(b.planId || "")} and user_id = ${me} and account_id = ${id} and status = 'planned' and day <= ${String(b.today || "")}::date`.catch(() => []);
        if (!p) return bad("That plan can't be started yet.");
        try {
          const out = await dmSend(me, id, `📅 It's the day — ${p.title}.${p.details ? ` ${p.details}` : ""} ${p.kind === "video" ? "Calling you now." : "I'm here!"}`);
          await setDmPlan(me, String(p.id), "done");
          return NextResponse.json(out);
        } catch (e) { if (e instanceof DmError) return bad(e.message); throw e; }
      }
      case "dm.plan.set": return (await setDmPlan(me, String(b.planId || ""), b.status === "done" ? "done" : "skipped")) ? NextResponse.json({ ok: true }) : bad("That plan wasn't found.");
      // 📷 A photoshoot with a Pica person: start, take shots (dm.photo.make), pay, end.
      case "dm.shoot.state":
      case "dm.shoot.start":
      case "dm.shoot.pay":
      case "dm.shoot.end": {
        if (!UUID.test(id)) return bad("Unknown account.");
        try {
          if (b.action === "dm.shoot.state") return NextResponse.json(await shootState(me, id));
          if (b.action === "dm.shoot.start") return NextResponse.json(await startShoot(me, id));
          if (b.action === "dm.shoot.end") { await endShoot(me, id); return NextResponse.json({ ok: true }); }
          const [u] = await sql()`select name from users where id = ${me}`;
          return NextResponse.json(await payShoot(me, id, Number(b.fee), String(u?.name || "")));
        } catch (e) { if (e instanceof BizError) return bad(e.message); throw e; }
      }
      case "dm.threads": return NextResponse.json({ threads: await dmThreads(me) });
      case "dm.older": return UUID.test(id) ? NextResponse.json(await dmOlder(me, id, cleanCursor(b.before))) : bad("Unknown account.");
      case "dm.open": return UUID.test(id) ? NextResponse.json(await dmOpen(me, id)) : bad("Unknown account.");
      // 📸 A photo of you: the description to check (step 1), then exactly that (step 2).
      case "me.draft": {
        if (!allow(`pica-draft:${me}`, [{ ms: 60_000, max: 15 }, { ms: 86_400_000, max: 300 }])) return bad("Slow down a little — try again in a bit.", 429);
        return NextResponse.json({ description: await myPhotoDraft(me, String(b.about || ""), String(b.context || "")) });
      }
      case "dm.me.draft": {
        if (!UUID.test(id)) return bad("Unknown account.");
        if (!allow(`pica-draft:${me}`, [{ ms: 60_000, max: 15 }, { ms: 86_400_000, max: 300 }])) return bad("Slow down a little — try again in a bit.", 429);
        return NextResponse.json({ description: await dmMyPhotoDraft(me, id, String(b.about || "")) });
      }
      // 🖼️ One you already have: from your gallery, or just uploaded from the phone.
      case "dm.me.send": {
        if (!UUID.test(id) || !UUID.test(String(b.mediaId || ""))) return bad("Unknown account.");
        if (!allow(`pica-dm:${me}`, [{ ms: 60_000, max: 15 }, { ms: 86_400_000, max: 600 }])) return bad("Slow down a little — try again in a bit.", 429);
        // 🙋 A picture of one of your characters: she's asked before it goes to someone else (shots from your own shoots skip this).
        const mediaId = String(b.mediaId);
        const pic = await pictureOf(me, mediaId).catch(() => null);
        const ids = (v: unknown) => (Array.isArray(v) ? v.map(String) : [] as string[]);
        const overrode = ids(b.overrideIds);
        const [acc] = await sql()`select name from pica_accounts where id = ${id} and user_id = ${me}`.catch(() => []);
        const [u] = await sql()`select name from users where id = ${me}`;
        if (pic && !pic.shoot && pic.characterId && !overrode.includes(pic.characterId) && !ids(b.agreedIds).includes(pic.characterId)) {
          const answers = await askToPost(me, [pic.characterId], { mediaId, description: pic.description, studio: "", fee: 0, personName: String(u?.name || ""), dm: String(acc?.name || "them"), peek: pic.peek });
          if (answers.some(v => !v.ok)) return NextResponse.json({ added: [], shared: false, answers });
        }
        const sent = await dmSendMine(me, id, mediaId);
        // 💔 She said no and you sent it anyway.
        if (pic?.characterId && overrode.includes(pic.characterId)) await postedAnyway(me, pic.characterId, { description: pic.description, studio: "", personName: String(u?.name || ""), peek: pic.peek, dm: String(acc?.name || "them"), theirLine: String((b.theirLines as Record<string, unknown> | undefined)?.[pic.characterId] || "").slice(0, 200) });
        return NextResponse.json({ ...sent, shared: true });
      }
      case "dm.me.photo": {
        if (!UUID.test(id)) return bad("Unknown account.");
        if (!mediaReady()) return bad("Photos aren't set up yet.");
        if (!allow(`pica-dm:${me}`, [{ ms: 60_000, max: 15 }, { ms: 86_400_000, max: 600 }])) return bad("Slow down a little — try again in a bit.", 429);
        return NextResponse.json(await dmMyPhoto(me, id, String(b.description || ""), /^[0-9a-f-]{36}$/i.test(String(b.placePhotoId || "")) ? String(b.placePhotoId) : ""));
      }
      // ✏️ Reword one of the written messages in a thread (double-tap it). Pictures stay as they are.
      case "dm.edit": {
        if (!UUID.test(id)) return bad("Unknown thread.");
        const out = await dmEdit(me, id, String(b.messageId || ""), String(b.text ?? ""));
        return out ? NextResponse.json(out) : bad("That one can't be edited.");
      }
      // 🗑 Written messages in a thread, gone. Pictures aren't deletable here.
      case "dm.delete": {
        if (!UUID.test(id)) return bad("Unknown thread.");
        const n = await dmDelete(me, id, Array.isArray(b.ids) ? b.ids.map(String) : []);
        return n ? NextResponse.json({ deleted: n }) : bad("Nothing to delete — pictures stay.");
      }
      case "dm.brain": return UUID.test(id) && (await dmBrain(me, id, String(b.brain ?? ""))) ? NextResponse.json({ ok: true }) : bad("Unknown account.");
      case "dm.send":
      case "dm.photo": {
        if (!UUID.test(id)) return bad("Unknown account.");
        if (!allow(`pica-dm:${me}`, [{ ms: 60_000, max: 15 }, { ms: 86_400_000, max: 600 }])) return bad("Slow down a little — try again in a bit.", 429);
        return NextResponse.json(b.action === "dm.photo" ? await dmSendPhoto(me, id) : await dmSend(me, id, String(b.text || "")));
      }
      // 📸 Her photo in the DMs, sent the way a peek is: exactly what you've got in front of you.
      case "dm.photo.make": {
        if (!UUID.test(id)) return bad("Unknown account.");
        if (!allow(`pica-dm:${me}`, [{ ms: 60_000, max: 15 }, { ms: 86_400_000, max: 600 }])) return bad("Slow down a little — try again in a bit.", 429);
        return NextResponse.json(await dmPhotoMake(me, id, String(b.description || ""), { placePhotoId: UUID.test(String(b.placePhotoId || "")) ? String(b.placePhotoId) : "", sameBg: b.sameBg === true, shoot: b.shoot === true, withMe: b.withMe === true }));
      }
      case "new": return NextResponse.json({ n: await picaNew(me), dms: await dmUnread(me) });
      // ✨ New women, posting right now (on top of the ones who show up on their own each day).
      // ✨ One new face at a time, written by the brain picked in Settings and nothing else.
      // If that brain can't manage it, the answer carries the other AIs you could retry with
      // and roughly what each would cost — your call, never a second spend behind your back.
      case "newfaces": {
        if (!allow(`pica-new:${me}`, [{ ms: 60_000, max: 3 }, { ms: 86_400_000, max: 20 }])) return bad("That's a lot of new faces — try again in a bit.", 429);
        const want = Math.max(1, Math.min(5, Number(b.count) || 1));
        // A retry names the AI to use; anything we can't reach is refused rather than guessed at.
        const pickBrain = typeof b.brain === "string" && (b.brain === "claude" || availableBrains().includes(b.brain)) ? b.brain : "";
        const r = await newFaces(me, want, pickBrain || undefined);
        if (r.made) return NextResponse.json(r);
        // 🧠 Claude unless you chose otherwise, so that is who the popup says couldn't manage it,
        // and the others are what it offers you to try instead.
        const tried = pickBrain || "claude";
        return NextResponse.json({ made: 0, names: [], tried, retry: retryChoices(tried, availableBrains()) });
      }
      // 👩 Make one yourself: your specs, your bio, your pictures.
      case "account.create": {
        if (!allow(`pica-mk:${me}`, [{ ms: 60_000, max: 3 }, { ms: 86_400_000, max: 20 }])) return bad("Slow down a little — try again in a bit.", 429);
        const r = await picaCreateAccount(me, {
          name: String(b.name || ""), handle: String(b.handle || ""), bio: String(b.bio || ""), look: String(b.look || ""),
          lives: String(b.lives || ""), followers: Number(b.followers) || 0, follow: b.follow === true,
          headshotMediaId: String(b.headshotMediaId || ""), shotMediaId: String(b.shotMediaId || ""),
        });
        return NextResponse.json(r);
      }
      // 👤 Your own Picagram page: your bio, your picture, your posts.
      case "me": return NextResponse.json(await picaMe(me));
      case "me.bio": return NextResponse.json({ bio: await picaMeBio(me, String(b.bio || "")) });
      // 🙈 Characters whose posts you'd rather not see (she can't tell).
      case "characters": return NextResponse.json({ characters: await picaCharacters(me) });
      case "hide": return UUID.test(id) && (await picaHide(me, id, b.on === true)) ? NextResponse.json({ ok: true }) : bad("Unknown character.");
      // ↻ Redo one of her pictures: the prompt that made it, then exactly what you send.
      case "redo.draft": {
        if (!UUID.test(id)) return bad("Unknown picture.");
        const d = await picaRedoDraft(me, id);
        return d ? NextResponse.json(d) : bad("That picture isn't one of hers.");
      }
      case "redo": {
        if (!UUID.test(id)) return bad("Unknown picture.");
        if (!mediaReady()) return bad("Photos aren't set up yet.");
        if (!allow(`pica-redo:${me}`, [{ ms: 60_000, max: 4 }, { ms: 86_400_000, max: 60 }])) return bad("Slow down a little — try again in a bit.", 429);
        return NextResponse.json({ media: await picaRedo(me, id, String(b.prompt || "")) });
      }
      // 💬 What's in a picture you uploaded, in your words — her followers comment on this.
      case "picture.about": {
        if (!UUID.test(id)) return bad("Unknown picture.");
        return NextResponse.json({ ok: await picaPictureAbout(me, id, String(b.about || "")) });
      }
      // 👥 Who you could be in a picture with (your characters, the ones with a face on file first).
      case "withme": return NextResponse.json({ characters: await picaWithMe(me) });
      // 🧠 Who writes the posts here. Empty means the brain picked in Settings, which is how it
      // was before this existed — the point of it is that a chat brain which stops answering
      // shouldn't take the whole feed down with it.
      case "post.brain": {
        let brain = "";
        try { const [u] = await sql()`select post_brain from users where id = ${me}`; brain = String(u?.post_brain || ""); }
        catch (e) { if (!missingSchema(e)) throw e; }
        return NextResponse.json({ brain, options: [{ id: "", label: "Same as Settings" }, { id: "claude", label: "Claude" },
          ...BRAIN_OPTIONS.filter(o => o.atlas && availableBrains().includes(o.id)).map(o => ({ id: o.id as string, label: o.label }))] });
      }
      case "post.brain.set": {
        const want = String(b.brain || "");
        if (want && want !== "claude" && !availableBrains().includes(want)) return bad("That one isn't set up on this server.");
        try { await sql()`update users set post_brain = ${want} where id = ${me}`; }
        catch (e) { if (!missingSchema(e)) throw e; return bad("This database doesn't have that setting yet — run the migration first."); }
        return NextResponse.json({ brain: want });
      }
      case "following": return NextResponse.json({ accounts: await picaFollowing(me) });
      // 🧠 Who you could have write her character card, before anything is spent. The brain
      // picked in Settings is marked as yours; the rest are there if you'd rather one of them.
      case "befriend.who": {
        const [u] = await sql()`select chat_model from users where id = ${me}`;
        return NextResponse.json({ choices: befriendChoices(u?.chat_model, availableBrains()) });
      }
      case "befriend": {
        if (!UUID.test(id)) return bad("Unknown account.");
        if (!allow(`pica-f:${me}`, [{ ms: 60_000, max: 3 }, { ms: 86_400_000, max: 20 }])) return bad("Slow down a little — try again in a bit.", 429);
        // The one you chose in the popup, and only if we can actually reach it.
        const who = typeof b.brain === "string" && (b.brain === "claude" || availableBrains().includes(b.brain)) ? b.brain : "";
        return NextResponse.json({ characterId: await picaBefriend(me, id, who || undefined) });
      }
      // 🗑 Delete someone you don't like: her, her posts, her DMs and her pictures.
      case "account.delete": {
        if (!UUID.test(id)) return bad("Unknown account.");
        const r = await picaDeleteAccount(me, id);
        if (r === "unknown") return bad("Unknown account.");
        // She's one of your characters: her account stays — hide her posts instead.
        if (r === "friend") return bad("She's one of your characters — hide her posts instead (👥 Following), or delete her from her character card.");
        return NextResponse.json({ ok: true });
      }
      // 🆕 A post you asked for, from one of the people already on Picagram.
      case "post.new": {
        const r = await picaNewPost(me, { accountId: b.accountId ? String(b.accountId) : "", setting: String(b.setting || "random"),
          caption: String(b.caption || ""), photo: String(b.photo || "") });
        return NextResponse.json(r);
      }
      case "follow": return UUID.test(id) && (await picaFollow(me, id, b.on === true)) ? NextResponse.json({ ok: true }) : bad("Unknown account.");
      // 🖼️ Her profile picture, on its own — one of her photos, or one you uploaded for it.
      // 🎭 Her description and sliders. Someone you've befriended is a character — edit her there.
      case "persona.set": {
        if (!UUID.test(id)) return bad("Unknown account.");
        const r = await picaPersona(me, id, String(b.personality || ""), b.traits);
        if (r === "friend") return bad("She's one of your characters now — change her in her character card.");
        return r ? NextResponse.json(r) : bad("Unknown account.");
      }
      case "caption.set": {
        if (!UUID.test(id)) return bad("Unknown post.");
        const c = await picaCaption(me, id, String(b.caption || ""));
        return c === null ? bad("Unknown post.") : NextResponse.json({ caption: c });
      }
      case "handle.set": {
        if (!UUID.test(id)) return bad("Unknown account.");
        const r = await picaHandle(me, id, String(b.handle || ""));
        if (r === "friend") return bad("She's one of your characters now — change her in her character card.");
        if (r === "taken") return bad("That username is already someone else's.");
        return r === null ? bad("A username needs a couple of letters or numbers.") : NextResponse.json({ handle: r });
      }
      case "name.set": {
        if (!UUID.test(id)) return bad("Unknown account.");
        const r = await picaName(me, id, String(b.name || ""));
        if (r === "friend") return bad("She's one of your characters now — rename her in her character card.");
        return r === null ? bad("Give her a name.") : NextResponse.json({ name: r });
      }
      case "lives.set": {
        if (!UUID.test(id)) return bad("Unknown account.");
        const r = await picaLives(me, id, String(b.lives || ""));
        if (r === "friend") return bad("She's one of your characters now — change where she lives in her character card.");
        return r === null ? bad("Unknown account.") : NextResponse.json({ lives: r });
      }
      case "bio.set": {
        if (!UUID.test(id)) return bad("Unknown account.");
        const bio = await picaBio(me, id, String(b.bio || ""));
        return bio === null ? bad("Unknown account.") : NextResponse.json({ bio });
      }
      // 🖼️ The pictures every new photo of her is built from.
      case "refs.set": {
        if (!UUID.test(id)) return bad("Unknown account.");
        const r = await picaRefs(me, id, (Array.isArray(b.mediaIds) ? b.mediaIds : []).map(String));
        if (r === "friend") return bad("She's one of your characters now — her pictures are on her character card.");
        return r ? NextResponse.json(r) : bad("Unknown account.");
      }
      case "avatar.make": {
        if (!UUID.test(id)) return bad("Unknown account.");
        if (!allow(`pica-avmake:${me}`, [{ ms: 60_000, max: 2 }, { ms: 86_400_000, max: 10 }])) return bad("Slow down a little — try again in a bit.", 429);
        try { return (await picaMakeAvatar(me, id)) ? NextResponse.json({ ok: true }) : bad("Unknown account."); }
        catch (e) { return bad(e instanceof Error ? e.message : "Couldn't make the picture."); }
      }
      case "avatar.set": {
        if (!UUID.test(id) || !UUID.test(String(b.mediaId || ""))) return bad("Unknown account.");
        const url = await picaSetAvatar(me, id, String(b.mediaId));
        return url ? NextResponse.json({ avatar: url }) : bad("That picture can't be her profile picture.");
      }
      case "profile": {
        if (!UUID.test(id)) return bad("Unknown account.");
        // Her character id works too: her page is made the first time you open it.
        const p = (await picaProfile(me, id)) || (await (async () => { const a = await accountFor(me, id); return a ? picaProfile(me, a) : null; })());
        return p ? NextResponse.json(p) : bad("Unknown account.");
      }
      case "save": return UUID.test(id) && (await picaSave(me, id, b.on === true)) ? NextResponse.json({ ok: true }) : bad("Unknown picture.");
      case "saved": return NextResponse.json({ items: await picaSavedList(me, typeof b.before === "string" && !Number.isNaN(Date.parse(b.before)) ? b.before : null) });
      // 🆕 Posts that went up since the newest one on screen (they slide in at the top).
      case "newer": {
        const after = typeof b.after === "string" && !Number.isNaN(Date.parse(b.after)) ? b.after : null;
        return NextResponse.json({ posts: after ? await picaFeed(me, null, 20, after) : [] });
      }
      case "comments": return UUID.test(id) ? NextResponse.json({ comments: await picaComments(me, id) }) : bad("Unknown post.");
      case "like": return UUID.test(id) && (await picaLike(me, id, b.on === true)) ? NextResponse.json({ ok: true }) : bad("Unknown post.");
      case "seen": await picaSeen(me, Array.isArray(b.ids) ? b.ids.map(String) : []); return NextResponse.json({ ok: true });
      // ✏️ Reword any comment on your feed — yours or theirs.
      case "comment.edit": {
        if (!UUID.test(id)) return bad("Unknown comment.");
        const c = await picaCommentEdit(me, id, String(b.text || ""));
        return c ? NextResponse.json({ comment: c }) : bad("That comment couldn't be changed.");
      }
      case "comment": {
        if (!UUID.test(id)) return bad("Unknown post.");
        if (!allow(`pica-c:${me}`, [{ ms: 60_000, max: 12 }, { ms: 86_400_000, max: 400 }])) return bad("Slow down a little — try again in a bit.", 429);
        return NextResponse.json({ added: await picaComment(me, id, String(b.text || "")) });
      }
      case "post": {
        if (!allow(`pica-p:${me}`, [{ ms: 60_000, max: 3 }, { ms: 86_400_000, max: 30 }])) return bad("That's a lot of posts — try again in a bit.", 429);
        if (String(b.photo || "").trim() && !mediaReady()) return bad("Photos aren't set up yet.");
        // 🙋 A gallery picture of one of your characters (peeks and ICU shots too): she's asked before it goes up on your Picagram.
        const mid = UUID.test(String(b.mediaId || "")) ? String(b.mediaId) : "";
        const pic = mid ? await pictureOf(me, mid).catch(() => null) : null;
        const idsOf = (v: unknown) => (Array.isArray(v) ? v.map(String) : [] as string[]);
        const over = idsOf(b.overrideIds);
        const [uu] = await sql()`select name from users where id = ${me}`;
        if (pic && !pic.shoot && pic.characterId && !over.includes(pic.characterId) && !idsOf(b.agreedIds).includes(pic.characterId)) {
          const answers = await askToPost(me, [pic.characterId], { mediaId: mid, description: pic.description, studio: "", fee: 0, personName: String(uu?.name || ""), peek: pic.peek, pica: true });
          if (answers.some(v => !v.ok)) return NextResponse.json({ posted: false, answers });
        }
        if (pic?.characterId && over.includes(pic.characterId)) await postedAnyway(me, pic.characterId, { description: pic.description, studio: "", personName: String(uu?.name || ""), peek: pic.peek, pica: true, theirLine: String((b.theirLines as Record<string, unknown> | undefined)?.[pic.characterId] || "").slice(0, 200) });
        return NextResponse.json({ posted: true, id: await picaPost(me, String(b.caption || ""), String(b.photo || ""), b.useMyPhotos === true, String(b.withId || ""), UUID.test(String(b.mediaId || "")) ? String(b.mediaId) : "", /^[0-9a-f-]{36}$/i.test(String(b.placePhotoId || "")) ? String(b.placePhotoId) : "") });
      }
      // 🏢 Post any picture from your gallery as professional work from your agency (days after the shoot is fine).
      case "pro.state": return NextResponse.json({ studio: await studioName(me), wallet: await walletFor(me) });
      case "pro.post": {
        if (!allow(`pica-pro:${me}`, [{ ms: 60_000, max: 6 }, { ms: 86_400_000, max: 100 }])) return bad("Slow down a little — try again in a bit.", 429);
        const ids = (Array.isArray(b.modelIds) ? b.modelIds.map(String) : [] as string[]).filter((x: string) => UUID.test(x)).slice(0, 8);
        const models = (await Promise.all(ids.map((x: string) => getCharacterFor(me, x).catch(() => null)))).filter((c): c is NonNullable<typeof c> => !!c).map(c => ({ id: c.id, name: c.name }));
        const [u] = await sql()`select name from users where id = ${me}`;
        try {
          // 🙋 Everyone in the picture has to be picked (or you say nobody else is in it) — and they're asked first.
          const pic = await pictureOf(me, String(b.mediaId || ""));
          if (!pic.shoot && !models.length && !b.nobody) return bad("Pick everyone who's in the picture — or tick that nobody else is in it.");
          if (!pic.shoot && pic.characterId && !models.some(m => m.id === pic.characterId)) {
            const [who] = await sql()`select name from chat_characters where id = ${pic.characterId}`;
            return bad(`This picture is of ${who?.name || "someone"} — pick ${who ? "her" : "them"} in the list so ${who ? "she's" : "they're"} asked first.`);
          }
          const studio = String(b.studio || "").trim() || await studioName(me);
          const fee0 = Math.max(0, Math.round(Number(b.fee) || 0));
          // 💔 Posting anyway: whoever already answered isn't asked again; the ones who said no get hurt by it.
          const idList = (v: unknown) => (Array.isArray(v) ? v.map(String) : [] as string[]).filter((x: string) => UUID.test(x));
          const agreed = new Set(idList(b.agreedIds)), overrode = idList(b.overrideIds).filter((x: string) => models.some(m => m.id === x));
          const verdicts = pic.shoot ? models.map(m => ({ id: m.id, name: m.name, ok: true, line: "" })) : [
            ...models.filter(m => agreed.has(m.id)).map(m => ({ id: m.id, name: m.name, ok: true, line: "" })),
            ...models.filter(m => overrode.includes(m.id)).map(m => ({ id: m.id, name: m.name, ok: true, line: String(b.theirLines?.[m.id] || "").slice(0, 200) })),
            ...await askToPost(me, models.filter(m => !agreed.has(m.id) && !overrode.includes(m.id)).map(m => m.id), { mediaId: String(b.mediaId), description: pic.description, studio, fee: fee0, personName: String(u?.name || ""), peek: pic.peek })];
          if (verdicts.some(v => !v.ok)) return NextResponse.json({ posted: false, answers: verdicts });
          const r = await postShoot(me, { mediaId: String(b.mediaId || ""), caption: String(b.caption || ""), studio: String(b.studio || ""), models, fee: Math.max(0, Math.round(Number(b.fee) || 0)), personName: String(u?.name || "") });
          // 💔 They said no and you posted anyway: it costs you with each of them.
          const hurt = await Promise.all(overrode.map((x: string) => postedAnyway(me, x, { description: pic.description, studio, personName: String(u?.name || ""), fee: fee0, peek: pic.peek, theirLine: String(b.theirLines?.[x] || "").slice(0, 200) })));
          return NextResponse.json({ posted: true, ...r, answers: verdicts, hurt, wallet: await walletFor(me) });
        } catch (e) { if (e instanceof BizError) return bad(e.message); throw e; }
      }
      // 📣 Casting calls from your agency: post one, see who signed up, book and pay.
      case "casting.create": {
        if (!allow(`casting:${me}`, [{ ms: 3_600_000, max: 6 }, { ms: 86_400_000, max: 20 }])) return bad("That's a lot of casting calls — try again later.", 429);
        const [u5] = await sql()`select name from users where id = ${me}`;
        try {
          // 🖼️ A picture from the gallery as the example look: the one in it is asked first, like any post (shoot shots skip it).
          const mid = UUID.test(String(b.mediaId || "")) ? String(b.mediaId) : "";
          const pic = mid ? await pictureOf(me, mid) : null;
          const idsOf = (v: unknown) => (Array.isArray(v) ? v.map(String) : [] as string[]);
          const over = idsOf(b.overrideIds);
          if (pic && !pic.shoot && pic.characterId && !over.includes(pic.characterId)) {
            const answers = await askToPost(me, [pic.characterId], { mediaId: mid, description: pic.description, studio: "", fee: 0, personName: String(u5?.name || ""), peek: pic.peek, pica: true });
            if (answers.some(v => !v.ok)) return NextResponse.json({ posted: false, answers });
          }
          if (pic?.characterId && over.includes(pic.characterId)) await postedAnyway(me, pic.characterId, { description: pic.description, studio: "", personName: String(u5?.name || ""), peek: pic.peek, pica: true, theirLine: String((b.theirLines as Record<string, unknown> | undefined)?.[pic.characterId] || "").slice(0, 200) });
          return NextResponse.json(await createCasting(me, { title: String(b.title || ""), attire: String(b.attire || ""), details: String(b.details || ""), fee: Number(b.fee), boldness: Number(b.boldness), slots: Number(b.slots) || 0, day: String(b.day || ""), time: String(b.time || "") }, String(u5?.name || ""), pic ? mid : ""));
        } catch (e) { if (e instanceof BizError) return bad(e.message); throw e; }
      }
      case "casting.get": {
        const r = UUID.test(id) ? await castingFor(me, id) : null;
        return r ? NextResponse.json({ ...r, wallet: await walletFor(me) }) : bad("That casting call wasn't found.");
      }
      case "casting.updateFee": {
        if (!allow(`casting:${me}`, [{ ms: 3_600_000, max: 12 }, { ms: 86_400_000, max: 40 }])) return bad("That's a lot of casting updates — try again later.", 429);
        const [uFee] = await sql()`select name from users where id = ${me}`;
        try {
          return NextResponse.json(await updateCastingFee(me, String(b.castingId || ""), Number(b.fee), String(uFee?.name || "")));
        } catch (e) { if (e instanceof BizError) return bad(e.message); throw e; }
      }
      case "casting.list": return NextResponse.json({ castings: await castingList(me), wallet: await walletFor(me) });
      case "casting.cancel": {
        const [u8] = await sql()`select name from users where id = ${me}`;
        if (!UUID.test(String(b.id || ""))) return bad("That casting call wasn't found.");
        try { return NextResponse.json({ ...(await cancelCasting(me, String(b.id), String(u8?.name || ""))), wallet: await walletFor(me) }); }
        catch (e) { if (e instanceof BizError) return bad(e.message); throw e; }
      }
      case "casting.close": {
        const [u7] = await sql()`select name from users where id = ${me}`;
        if (!UUID.test(String(b.id || ""))) return bad("That casting call wasn't found.");
        try { return NextResponse.json({ ...(await closeCasting(me, String(b.id), String(u7?.name || ""))), wallet: await walletFor(me) }); }
        catch (e) { if (e instanceof BizError) return bad(e.message); throw e; }
      }
      case "casting.candidates": {
        const chars = (await listCharacters(me)).map(c => ({ kind: "character" as const, id: c.id, name: c.name }));
        const people = (await sql()`select id, name from pica_accounts where user_id = ${me} and character_id is null order by name`).map(r => ({ kind: "person" as const, id: String(r.id), name: String(r.name) }));
        return NextResponse.json({ people: [...chars, ...people] });
      }
      case "casting.signupChars": {
        const [u9] = await sql()`select name from users where id = ${me}`;
        const ids = (Array.isArray(b.characterIds) ? b.characterIds : []).map(String).filter((x: string) => UUID.test(x)).slice(0, 12);
        if (!ids.length || !UUID.test(String(b.castingId || ""))) return bad("Pick a casting call and who to sign up.");
        const done: string[] = [], failed: string[] = [];
        for (const cid of ids) {
          try { await signUpCharacter(me, cid, String(b.castingId), String(u9?.name || "")); done.push(cid); }
          catch (e) { if (e instanceof BizError) failed.push(e.message); else throw e; }
        }
        if (!done.length && failed.length) return bad(failed[0]);
        return NextResponse.json({ signed: done.length, failed });
      }
      case "casting.signup": {
        const [u8] = await sql()`select name from users where id = ${me}`;
        if (!UUID.test(String(b.id || "")) || !UUID.test(String(b.castingId || ""))) return bad("Pick a casting call.");
        try { return NextResponse.json({ ok: await signUpPerson(me, String(b.id), String(b.castingId), String(u8?.name || "")) }); }
        catch (e) { if (e instanceof BizError) return bad(e.message); throw e; }
      }
      case "casting.book":
      case "casting.pay": {
        const [u6] = await sql()`select name from users where id = ${me}`;
        try {
          if (b.action === "casting.book") return NextResponse.json({ ok: UUID.test(String(b.appId || "")) && (await bookApplicant(me, String(b.appId), String(u6?.name || ""))) });
          return NextResponse.json({ paid: await payApplicant(me, String(b.appId || ""), String(u6?.name || "")), wallet: await walletFor(me) });
        } catch (e) { if (e instanceof BizError) return bad(e.message); throw e; }
      }
      default: return bad("Unknown action.");
    }
  } catch (e) {
    if (e instanceof PicaLimit || e instanceof DmError) return bad(e.message);
    if (e instanceof MediaError) return bad(e.message.replace(/ Tell them.*$/, ""));
    console.error("pica", e instanceof Error ? e.message : e);
    return bad("Something went wrong.", 500);
  }
}
