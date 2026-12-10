// 👀 "Go look at my post": when they point her at a Picagram post — theirs, or one by someone she knows — she
// gets a look-at-it tool for that one turn. Using it is her choice: nothing here ever sends her to look on her own,
// and it only works on posts by them or by women she knows (never a stranger's).
import type Anthropic from "@anthropic-ai/sdk";
import { sql } from "./db";
import { friendsOf } from "./friends";
import type { Character } from "./characters";
import { proTags } from "./shootBiz";
import { scrub } from "./secrets";

export { pointsAtPost } from "./picaLookWords";

export type LookPost = { id: string; who: string; mine: boolean; caption: string; photo: string; at: string; kind: string; pro?: string };

/** Their own recent posts and recent posts by the women she knows (two weeks back). */
export async function lookCandidates(userId: string, ch: Pick<Character, "id" | "name" | "backstory">): Promise<LookPost[]> {
  const mine = await sql()`select p.id, p.caption, p.photo, p.kind, p.created_at::text as at from pica_posts p
    where p.user_id = ${userId} and p.author_id is null and p.account_id is null and p.created_at <= now() and p.created_at > now() - interval '14 days'
    order by p.created_at desc limit 5`.catch(() => []);
  const friendIds = (await friendsOf(ch, userId).catch(() => [])).map(f => f.id);
  const theirs = friendIds.length ? await sql()`select p.id, p.caption, p.photo, p.kind, p.created_at::text as at, c.name as who from pica_posts p join chat_characters c on c.id = p.author_id
    where p.user_id = ${userId} and p.author_id = any(${friendIds}::uuid[]) and not coalesce(c.pica_hidden, false) and p.created_at <= now() and p.created_at > now() - interval '14 days'
    order by p.created_at desc limit 6`.catch(() => []) : [];
  const shape = (r: Record<string, unknown>, mineIt: boolean): LookPost => ({ id: String(r.id), who: mineIt ? "them" : String(r.who), mine: mineIt, caption: String(r.caption || ""), photo: String(r.photo || ""), at: String(r.at), kind: String(r.kind || "") });
  // 💼 Their pro modeling posts are theirs too: personal posts and shoot posts are both "mine".
  const pro = await proTags(mine.map(r => String(r.id))).catch(() => new Map());
  return [...mine.map(r => ({ ...shape(r, true), ...(pro.get(String(r.id)) ? { pro: pro.get(String(r.id))!.studio } : {}) })), ...theirs.map(r => shape(r, false))];
}

const ago = (at: string) => { const h = Math.round((Date.now() - Date.parse(at)) / 3600_000); return h < 1 ? "just now" : h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`; };

/** What goes in her prompt: that they pointed at a post, and that going to look is up to her. */
export function lookNote(posts: LookPost[], personName: string): string {
  const who = personName || "they";
  const list = posts.map((p, i) => `${i + 1}. [${p.id}] ${p.mine ? `${who}'s own ${p.pro ? `pro modeling post (shoot for ${p.pro})` : "personal post"}` : `${p.who}'s post`}, ${ago(p.at)} (${p.kind === "image" || p.photo ? "a photo" : "a text post"})`).join("\n");
  return `${who.toUpperCase()} JUST POINTED YOU AT A PICAGRAM POST. You haven't looked at it yet. Whether you go and look is entirely YOUR choice: only if you actually feel like it right now, given your mood, what you're doing and how you feel about ${who}${posts.some(p => !p.mine) ? " (or about the woman who posted it)" : ""}. If you do, call look_at_pica_post with the post_id of the one they mean, then react to what you see in your own voice. If you like what you see you may also like it or comment on it (react_to_pica_post), but only if you want to. If you don't want to (busy, not in the mood, not your thing), say so naturally; they can ask again later. Never go look when they haven't asked, and never say you looked without calling the tool. Posts you could look at (only these):\n${list}`;
}

export const LOOK_TOOL = (name: string): Anthropic.Tool => ({
  name: "look_at_pica_post",
  description: `Open Picagram and look at one post ${name} pointed you at (theirs, or one by someone you know). Only use this if you genuinely want to go look right now; it's your choice and nothing forces it.`,
  input_schema: { type: "object", properties: { post_id: { type: "string", description: "The id in [brackets] of the post they mean" } }, required: ["post_id"] },
});

/** She goes and looks: what is on the post. Only posts from the list for this turn can be opened. */
export function runLook(posts: LookPost[], input: unknown, looked: Set<string>): { saw: string } | { error: string } {
  const id = String((input as { post_id?: unknown })?.post_id || "");
  const p = posts.find(x => x.id === id);
  if (!p) return { error: "That isn't one of the posts they pointed you at. Ask them which one they mean." };
  looked.add(p.id);
  return { saw: `You open Picagram and look at ${p.mine ? "their" : `${p.who}'s`} post from ${ago(p.at)}. ${p.photo ? `The photo: ${p.photo.slice(0, 400)}. ` : ""}${p.caption ? `The caption: "${p.caption.slice(0, 400)}".` : "No caption."} Now react to it the way you honestly would, in your own voice. If you want to, you can also like it and/or leave a comment on it with react_to_pica_post (both are optional, only if you actually feel like it), and tell them what you think.` };
}

export const REACT_TOOL = (): Anthropic.Tool => ({
  name: "react_to_pica_post",
  description: "After you have looked at a post (look_at_pica_post), like it and/or leave a comment on it, but only if you actually want to. Both are optional; do nothing here if you don't feel like it.",
  input_schema: { type: "object", properties: { post_id: { type: "string" }, like: { type: "boolean", description: "Like the post" }, comment: { type: "string", description: "A short comment in your own voice (under 200 characters), if you want to leave one" } }, required: ["post_id"] },
});

/** She likes it and/or comments on it, as herself. Only a post she has just looked at this turn. */
export async function runReact(userId: string, ch: Pick<Character, "id" | "name">, looked: Set<string>, input: unknown): Promise<{ done: string } | { error: string }> {
  const i = (input || {}) as { post_id?: unknown; like?: unknown; comment?: unknown };
  const id = String(i.post_id || "");
  if (!looked.has(id)) return { error: "Look at that post first (look_at_pica_post)." };
  const did: string[] = [];
  if (i.like === true) {
    await sql()`update pica_posts set liked_by = coalesce(liked_by, '{}') || ${[ch.name]}::text[], liker_secs = coalesce(liker_secs, '{}') || ${[0]}::int[]
      where id = ${id} and user_id = ${userId} and not (${ch.name} = any(coalesce(liked_by, '{}')))`;
    did.push("liked it");
  }
  const text = scrub(String(i.comment || "")).replace(/\s+/g, " ").trim().slice(0, 300);
  if (text) {
    const [dupe] = await sql()`select 1 from pica_comments where post_id = ${id} and author_id = ${ch.id} and created_at > now() - interval '10 minutes'`;
    if (!dupe) { await sql()`insert into pica_comments (post_id, user_id, author_id, text) values (${id}, ${userId}, ${ch.id}, ${text})`; did.push("commented"); }
  }
  return { done: did.length ? `You ${did.join(" and ")}. Now say what you think, in your message.` : "You didn't like or comment; that's fine." };
}
