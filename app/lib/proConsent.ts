// 🙋 Before a picture of someone goes up on Pica as professional work, she's asked first — told what the
// picture is (the description it was made from), who's posting it and what it pays — and she answers in her
// own voice from her own personality. If anyone says no, it doesn't go up.
import { sql } from "./db";
import { scrub } from "./secrets";
import { writeText } from "./llm";
import { brainForCharacter } from "./whichBrain";
import { getCharacterFor, trustFor, saveTrust, happyFor, saveHappy } from "./characters";
import { cleanTraits } from "./traits";
import { BizError, MAX_FEE } from "./shootBiz";

export type Verdict = { id: string; name: string; ok: boolean; line: string };
const money = (n: number) => `$${n.toLocaleString("en-US")}`;

/** Who this picture was made of, as far as we know — so nobody in it is skipped. */
export async function pictureOf(userId: string, mediaId: string): Promise<{ description: string; characterId: string | null; shoot: boolean; peek: boolean }> {
  const [m] = await sql()`select description, prompt, character_id, peek from velo_media where id = ${mediaId} and user_id = ${userId} and status = 'done' and kind = 'image'`.catch(() => []);
  if (!m) throw new BizError("That picture isn't available.");
  // 📸 A shot from one of your own photo shoots: everyone in it was there and already agreed, so nobody is asked again.
  const [sh] = await sql()`select 1 as x from chat_studio_shots where user_id = ${userId} and media_id = ${mediaId} limit 1`.catch(() => []);
  return { description: scrub(String(m.description || m.prompt || "")).replace(/\s+/g, " ").trim().slice(0, 400), characterId: m.character_id ? String(m.character_id) : null, shoot: !!sh, peek: !!m.peek };
}

const say = (userId: string, characterId: string, role: "user" | "assistant", content: string) =>
  sql()`insert into velo_messages (user_id, role, content, character_id) values (${userId}, ${role}, ${content.slice(0, 1500)}, ${characterId})`;

/** She hears about it and answers. Both sides land in her chat. */
export async function askToPost(userId: string, modelIds: string[], a: { mediaId: string; description: string; studio: string; fee: number; personName: string; group?: string; dm?: string; peek?: boolean; pica?: boolean }): Promise<Verdict[]> {
  const fee = Math.max(0, Math.min(MAX_FEE, Math.round(Number(a.fee) || 0)));
  const out: Verdict[] = [];
  for (const id of modelIds) {
    const c = await getCharacterFor(userId, id).catch(() => null);
    if (!c) continue;
    const t = cleanTraits(c.traits);
    const how = a.peek ? " It was taken as a peek — a picture of you made without you knowing." : "";
    const ask = a.pica ? `📸 ${a.personName || "They"} wants to post a photo of you on their own Picagram, for everyone there to see.${a.description ? ` The photo: ${a.description}` : ""}${how} It's your call — your answer decides whether they post it.` : a.dm ? `📸 ${a.personName || "They"} wants to send a photo of you to ${a.dm} in a private message on Pica.${a.description ? ` The photo: ${a.description}` : ""}${how} It's your call — your answer decides whether they send it.` : a.group ? `📸 ${a.personName || "They"} wants to share a photo of you in a group chat with ${a.group}.${a.description ? ` The photo: ${a.description}` : ""} ${how} It's your call — your answer decides whether they share it.` : `📸 ${a.personName || "They"} asked if ${a.studio} can post a photo of you on Pica as professional modeling work${fee ? `, paying you ${money(fee)}` : ""}.${a.description ? ` The photo: ${a.description}` : ""} It's your call — your answer decides whether it goes up.`;
    const raw = await writeText(await brainForCharacter(c.id), `You are ${c.name}. ${c.personality || ""}
${a.pica ? `${a.personName || "Someone you know"} wants to post a photo of you on their own profile on a public photo app (not as professional work), where everyone can see it. Depending on who you are, how you feel about them and what the photo is, you might be upset, or you might be flattered and happy about it.` : a.dm ? `${a.personName || "Someone you know"} wants to send a photo of you to ${a.dm}, a person on a photo app, in a private message.` : a.group ? `${a.personName || "Someone you know"} wants to share a photo of you in a group chat with ${a.group}, so they'd all see it.` : `${a.personName || "Someone you know"} runs a modeling studio, ${a.studio}. ${a.personName || "They"} wants to post a photo of you on a public photo app as professional work${fee ? `, and would pay you ${money(fee)}` : ", unpaid"}.`}${a.description ? ` What the photo is: "${a.description}".` : " You haven't been told what's in the photo."}${a.peek ? " It was taken as a peek: a picture of you made without you knowing." : ""}
Decide for yourself, like you really would: you can say yes, or say no if you'd be uncomfortable, if you don't know what's in it, or if you'd want to see it first. The money matters the way it would to you: for some people a good fee tips a maybe into a yes, a small one barely counts, and some feel it's insulting to be paid to be shown off if they'd said no anyway. Your sliders (0-10): love ${t.love}, trust ${t.trust}, flirty ${t.flirty}, suggestive ${t.suggestive}, coldness ${t.coldness}.
Answer with exactly one line starting with YES: or NO:, then what you'd text back, in your own voice (under 160 characters).`,
      "Your answer.", 90, { ms: 15_000 }).catch(() => "");
    const m = raw.replace(/\s+/g, " ").trim().match(/^\W*(YES|NO)\W*[:\-–]?\s*(.*)$/i);
    // No answer from her brain is not a yes: she hasn't agreed, so it doesn't go up.
    const ok = !!m && m[1].toUpperCase() === "YES";
    const line = scrub((m ? m[2] : "").replace(/^["']|["']$/g, "").trim()).slice(0, 200) || (m ? (ok ? "Sure, that's fine 🙂" : "I'd rather not, sorry.") : "I couldn't answer just now — ask me again?");
    await say(userId, c.id, "user", ask);
    await say(userId, c.id, "assistant", line);
    out.push({ id: c.id, name: c.name, ok, line });
  }
  return out;
}

/** 💔 You posted it after she said no. She reacts in her own voice, and how much it hurts depends on who she is and what the picture is:
 *  trust and happiness drop (a step at a time, never to nothing), and she remembers it in her chat. */
export async function postedAnyway(userId: string, id: string, a: { description: string; studio: string; personName: string; theirLine: string; fee?: number; group?: string; dm?: string; peek?: boolean; pica?: boolean }): Promise<{ id: string; name: string; line: string; hurt: number }> {
  const c = await getCharacterFor(userId, id).catch(() => null);
  if (!c) return { id, name: "", line: "", hurt: 0 };
  const t = cleanTraits(c.traits);
  const raw = await writeText(await brainForCharacter(c.id), `You are ${c.name}. ${c.personality || ""}
${a.pica ? `${a.personName || "They"} asked to post a photo of you on their own Picagram, for everyone to see. You said no${a.theirLine ? `: "${a.theirLine}"` : ""}. They posted it anyway, and you were not paid` : a.dm ? `${a.personName || "They"} asked to send a photo of you to ${a.dm} in a private message. You said no${a.theirLine ? `: "${a.theirLine}"` : ""}. They sent it anyway, and you were not paid` : a.group ? `${a.personName || "They"} asked to share a photo of you in a group chat with ${a.group}. You said no${a.theirLine ? `: "${a.theirLine}"` : ""}. They shared it anyway, and you were not paid` : `${a.personName || "They"} asked to post a photo of you on a public photo app as professional work for ${a.studio}. You said no${a.theirLine ? `: "${a.theirLine}"` : ""}. They posted it anyway${a.fee ? ` and paid you ${money(Math.round(a.fee))} for it` : ", and you were not paid"}`}.${a.description ? ` What the photo is: "${a.description}".` : ""}${a.peek ? " It was a peek: a picture of you made without you knowing." : ""}
Decide how much this really hurts you, from 0 (you honestly don't mind) to 10 (it's a real betrayal), from who you are and what that photo is — some people shrug, some are crushed. The money counts the way it would to you: for some a real payment takes the edge off, for others being paid after saying no makes it feel worse, like being bought. Your sliders (0-10): love ${t.love}, trust ${t.trust}, coldness ${t.coldness}, moody ${t.moody}, sarcasm ${t.sarcasm}.
Answer with one line: a number 0-10, a colon, then what you'd text them, in your own voice (under 180 characters).`,
    "Your reaction.", 100, { ms: 15_000 }).catch(() => "");
  const m = raw.replace(/\s+/g, " ").trim().match(/^\W*(\d{1,2})\W*[:\-–]?\s*(.*)$/);
  const hurt = m ? Math.max(0, Math.min(10, Number(m[1]))) : 6;
  const line = scrub((m ? m[2] : "").replace(/^["']|["']$/g, "").trim()).slice(0, 220) || "You posted it after I said no. That really bothers me.";
  const tr = await trustFor(userId, c);
  if (tr != null) await saveTrust(userId, c.id, tr - hurt * 1.5, tr);
  const hp = await happyFor(userId, c);
  await saveHappy(userId, c.id, hp - hurt * 1.5, hp);
  await say(userId, c.id, "user", a.pica ? `📸 I posted the photo on my Picagram anyway, even though you said no.` : a.dm ? `📸 I sent the photo to ${a.dm} anyway, even though you said no.` : a.group ? `📸 I shared the photo in the group anyway, even though you said no.` : `📸 I posted the photo on Pica anyway, even though you said no.`);
  await say(userId, c.id, "assistant", line);
  return { id: c.id, name: c.name, line, hurt };
}
