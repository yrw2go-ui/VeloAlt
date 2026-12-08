import { NextRequest, NextResponse } from "next/server";
import { resolveCaller } from "../../lib/caller";
import { allow } from "../../lib/rateLimit";
import { askVelo, CharacterGone, BrainDown, aiReady, aiError, type Mode, type Turn } from "../../lib/brain";
import { getCharacterFor, activeScene } from "../../lib/characters";
import { scrub } from "../../lib/secrets";
import { sql } from "../../lib/db";
import { brainFor } from "../../lib/whichBrain";
import { mediaNote } from "../../lib/media";
import { isHome, setHome, homeFromReply } from "../../lib/inPerson";
import { maybeSignUpFromChat } from "../../lib/casting";

// 💬 Velo in the app: chat, in-app calls, recaps and memory (see lib/brain.ts).
// POST { mode, messages: [{role, content}], timeZone, name } → { reply, changed?, drafts? }
const MODES: Mode[] = ["chat", "talk", "recap", "remember", "memo"];

export async function POST(req: NextRequest) {
  try {
    if (!aiReady()) return NextResponse.json({ error: "Velo isn't set up yet (missing AI settings)." }, { status: 503 });
    const caller = await resolveCaller(req);
    if (!caller) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    if (!allow(caller.userId)) return NextResponse.json({ error: "That's a lot of messages — give it a minute and try again." }, { status: 429 });

    const body = await req.json().catch(() => ({}));
    const mode: Mode = MODES.includes(body.mode) ? body.mode : "chat";
    const messages: Turn[] = Array.isArray(body.messages) ? body.messages : [];
    // ▶️ "Continue": she goes on without a new message from them. The nudge is only sent to her, never saved or shown.
    if (body.continue === true && mode === "chat" && messages.length) messages.push({ role: "user", content: "[Carry on from where you left off: say one more short message, continuing what you were just saying or doing. I'm not replying this time, so don't wait for me or ask me to answer, and don't mention this note.]" });
    if (!messages.length) return NextResponse.json({ error: "No messages provided" }, { status: 400 });

    // 🎭 A character's chat or call, with that character's own memory of them.
    const character = body.characterId ? await getCharacterFor(caller.userId, String(body.characterId)) : null;
    if (body.characterId && !character) throw new CharacterGone();
    // ⏰ A chat on a brain that isn't Claude and with no backup switched on: if it's down there
    // is no stand-in — the app says she'll be right back and tries again (see BrainDown below).
    const noFallback = mode === "chat" && !(await brainFor(caller.userId)).includes("claude");
    let r;
    try { r = await askVelo(caller, { mode, messages, timeZone: body.timeZone, name: body.name, character, origin: req.nextUrl.origin, noFallback, sendPhoto: body.sendPhoto === true && mode === "chat", asks: body.asks === true }); }
    catch (e) {
      if (!(e instanceof BrainDown)) throw e;
      // First time: she says she'll be right back. On retries: nothing to show yet.
      return NextResponse.json({ brainDown: true, reply: body.retry ? "" : "hold on, I'll be right back" });
    }
    if (mode === "remember" || mode === "memo") return NextResponse.json({ ok: !!r.saved, reply: "" });
    // 😮 Their reaction to the person's latest message, saved as a badge on it.
    if (r.react && typeof body.replyTo === "string" && /^[0-9a-f-]{36}$/i.test(body.replyTo)) {
      await sql()`update velo_messages set their_reaction = ${r.react} where id = ${body.replyTo} and user_id = ${caller.userId} and role = 'user' and character_id is not distinct from ${character?.id || null}`;
    }
    // 💬 Her reply is saved right here (not by the phone), so it's never lost if they switch chats or leave mid-"typing…".
    let replyId: string | null = null;
    if (body.saveReply === true && mode === "chat" && r.reply) {
      const sc = character ? await activeScene(caller.userId, character.id).catch(() => null) : null;
      const [row] = await sql()`insert into velo_messages (user_id, role, content, character_id, scene_id) values (${caller.userId}, 'assistant', ${scrub(r.reply.slice(0, 8000))}, ${character?.id || null}, ${sc?.id || null}) returning id`;
      replyId = String(row.id);
    }
    // 📣 Talked into a casting call in chat → auto sign-up on the open call
    if (mode === "chat" && character && r.reply) {
      const lastUser = [...messages].reverse().find(m => m.role === "user");
      const ut = typeof lastUser?.content === "string" ? lastUser.content : "";
      if (ut && !ut.startsWith("[")) {
        maybeSignUpFromChat(caller.userId, character.id, ut, r.reply).catch(() => {});
      }
    }
    // 🏠 She lives with them and says she's home (or heading out): the Home / Out switch follows what she said.
    // (They can still flip it by hand any time.)
    let homeChange: { home: boolean; marker: { id: string; role: "user"; content: string } } | null = null;
    if (mode === "chat" && character?.live_in && r.reply) {
      const say = homeFromReply(r.reply);
      if (say !== null && (await isHome(caller.userId, character).catch(() => say)) !== say) {
        await setHome(caller.userId, character.id, say);
        const line = say ? `🏠 ${character.name} is home` : `🏠 ${character.name} went out`;
        const [row] = await sql()`insert into velo_messages (user_id, role, content, character_id) values (${caller.userId}, 'user', ${line}, ${character.id}) returning id`;
        homeChange = { home: say, marker: { id: String(row.id), role: "user", content: line } };
      }
    }
    // 🎨 Photos/videos on their way are saved into this chat here (so they're never lost), just after the reply.
    for (const [i, m] of r.media.filter(x => x.status !== "failed").entries()) {
      await sql()`insert into velo_messages (user_id, role, content, media_id, character_id, created_at)
        values (${caller.userId}, 'assistant', ${mediaNote(m.kind, m.status, m.description, null, m.subject)}, ${m.id}, ${character?.id || null}, now() + ${`${2000 + i} milliseconds`}::interval)`;
    }
    return NextResponse.json({ ...(homeChange ? { home: homeChange.home, homeMarker: homeChange.marker } : {}), reply: r.reply, ...(replyId ? { replyId } : {}), ...(r.changed ? { changed: true } : {}), ...(r.drafts.length ? { drafts: r.drafts } : {}), ...(r.media.length ? { media: r.media } : {}), ...(r.ask ? { ask: r.ask } : {}), ...(r.react ? { react: r.react } : {}), ...(r.by ? { by: r.by } : {}), ...(r.note ? { note: r.note } : {}) });
  } catch (e) {
    if (e instanceof CharacterGone) return NextResponse.json({ error: "That character was deleted." }, { status: 404 });
    const { error, status } = aiError(e);
    return NextResponse.json({ error }, { status });
  }
}
