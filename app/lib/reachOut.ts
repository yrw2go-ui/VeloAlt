// 👋 "Reach out": one tap and everyone they haven't talked with for 3 days texts first, each in their own voice
// (their personality, their history together). At least one of them always sends a photo along with it.
import { sql } from "./db";
import { askVelo } from "./brain";
import { listCharacters } from "./characters";
import { isValidTimeZone } from "./localTime";
import { sendPush } from "./push";
import { momentPhoto } from "./checkins";

const QUIET_DAYS = 3;

export async function reachOut(userId: string, email: string): Promise<{ reached: string[]; pic: string | null }> {
  const [u] = await sql()`select name, time_zone from users where id = ${userId}`;
  const tz = isValidTimeZone(u?.time_zone) ? String(u.time_zone) : "America/Chicago";
  // Anyone whose last message (either way) is older than 3 days — or who has none at all.
  const last = new Map((await sql()`select character_id, max(created_at) as at from velo_messages where user_id = ${userId} and character_id is not null and not peek group by character_id`)
    .map(r => [String(r.character_id), new Date(r.at as string).getTime()]));
  const quiet = (await listCharacters(userId)).filter(c => Date.now() - (last.get(c.id) || 0) > QUIET_DAYS * 86_400_000);
  const texts: { ch: (typeof quiet)[number]; text: string }[] = [];
  await Promise.all(quiet.map(async ch => {
    try {
      const history = (await sql()`select role, content from velo_messages where user_id = ${userId} and character_id = ${ch.id} and not peek
        order by created_at desc limit 20`).reverse().map(r => ({ role: r.role === "assistant" ? "assistant" as const : "user" as const, content: String(r.content) }));
      const days = last.get(ch.id) ? Math.max(QUIET_DAYS, Math.round((Date.now() - last.get(ch.id)!) / 86_400_000)) : 0;
      history.push({ role: "user", content: `(${days ? `You two haven't talked in about ${days} days.` : "You two haven't really talked yet."} Reach out to them in your own voice, the way YOU would given who you are and what you two are to each other and everything you remember about them. Make it feel real and specific to the two of you — not a generic "hey, just checking in".)` });
      const r = await askVelo({ userId, email }, { mode: "checkin", messages: history, timeZone: tz, name: u?.name || "", character: ch });
      const text = r.reply.replace(/\s+/g, " ").trim().slice(0, 500);
      if (!text || /lost my train of thought/i.test(text)) return;
      texts.push({ ch, text });
    } catch (e) { console.error("reachOut:", ch.name, e instanceof Error ? e.message : e); }
  }));
  // One of them sends a photo for sure: a random one first, and if hers can't be made, the next.
  const order = [...texts].sort(() => Math.random() - 0.5);
  let pic: string | null = null;
  for (const t of order) {
    await sql()`insert into velo_messages (user_id, role, content, character_id) values (${userId}, 'assistant', ${t.text}, ${t.ch.id})`;
    const m = !pic ? await momentPhoto(userId, t.ch, t.text, tz, true).catch(e => { console.error("reachOut: photo", e instanceof Error ? e.message : e); return null; }) : null;
    if (m) pic = t.ch.name;
    await sendPush(userId, { title: t.ch.name, body: `${t.text.slice(0, 170)}${m ? " 📸" : ""}`, url: `/?chat=${t.ch.id}`, icon: t.ch.portrait_url || "/icon-192.png", tag: `chat-${t.ch.id}` }).catch(() => 0);
  }
  return { reached: order.map(t => t.ch.name), pic };
}
