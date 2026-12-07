// 👗 What a character is wearing right now, taken from the picture prompt the person chose to make
// "their outfit" (peek, ICU or a picture she sends). She can see her own clothes, so she talks like it.
// It belongs to the scene it was made in; outside a scene it holds for the rest of the day.
import { sql } from "./db";
import { scrub } from "./secrets";

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= sql()`create table if not exists chat_outfits (
    user_id uuid not null, character_id uuid not null, scene_id uuid, text text not null, created_at timestamptz not null default now(),
    primary key (user_id, character_id))`
  .then(() => sql()`alter table chat_outfits add column if not exists "full" boolean not null default false`)
  .then(() => undefined).catch(() => { ready = null; }));

/** Remembers this prompt as what she's wearing (replaces the last one). */
export async function saveOutfit(userId: string, characterId: string, sceneId: string | null, prompt: string, full = false): Promise<void> {
  const text = scrub(String(prompt || "")).replace(/\s+/g, " ").trim().slice(0, 600);
  if (!text) return;
  await ensure();
  await sql()`insert into chat_outfits (user_id, character_id, scene_id, text, "full", created_at) values (${userId}, ${characterId}, ${sceneId}, ${text}, ${full}, now())
    on conflict (user_id, character_id) do update set scene_id = excluded.scene_id, text = excluded.text, "full" = excluded."full", created_at = now()`;
}

/** What she knows she's wearing, for her prompt — or "" if nothing was chosen or it no longer applies. */
export async function outfitNote(userId: string, characterId: string, sceneId: string | null): Promise<string> {
  await ensure();
  const [o] = await sql()`select scene_id, text, "full", created_at from chat_outfits where user_id = ${userId} and character_id = ${characterId}`.catch(() => []);
  if (!o) return "";
  const same = (o.scene_id ? String(o.scene_id) : null) === sceneId;
  if (!same || (!sceneId && Date.now() - new Date(o.created_at as string).getTime() > 18 * 3600_000)) return "";
  // 👗 By default only the clothes count. With the action box ticked it's a whole moment she lived.
  return o.full
    ? `👗 A PICTURE OF YOU WAS JUST MADE, AND IT'S REAL FOR YOU: "${String(o.text)}". What you're wearing in it is what you have on right now. The place, the pose or the action in it really happened to you — you were there and you did it, and you remember it. If it doesn't match where you are or what you're doing now, it's from another day, or just a random pic of you from your camera roll — explain it that way, in your own words. Sometimes bring it up yourself right away, sometimes only if they ask; it varies. Never contradict it.`
    : `👗 WHAT YOU'RE WEARING RIGHT NOW, from a picture just made of you: "${String(o.text)}". Take ONLY the clothes (and accessories) from it — you can see your own attire, so if someone asks what you've got on, answer from it, and don't change clothes unless the story does. Ignore any place, pose or action in that picture: it isn't what you're doing or where you are.`;
}
