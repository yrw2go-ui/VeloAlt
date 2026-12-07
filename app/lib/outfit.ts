// 👗 What a character is wearing right now, taken from the picture prompt the person chose to make
// "their outfit" (peek, ICU or a picture she sends). She can see her own clothes, so she talks like it.
// It belongs to the scene it was made in; outside a scene it holds for the rest of the day.
import { sql } from "./db";
import { scrub } from "./secrets";

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= sql()`create table if not exists chat_outfits (
    user_id uuid not null, character_id uuid not null, scene_id uuid, text text not null, created_at timestamptz not null default now(),
    primary key (user_id, character_id))`.then(() => undefined).catch(() => { ready = null; }));

/** Remembers this prompt as what she's wearing (replaces the last one). */
export async function saveOutfit(userId: string, characterId: string, sceneId: string | null, prompt: string): Promise<void> {
  const text = scrub(String(prompt || "")).replace(/\s+/g, " ").trim().slice(0, 600);
  if (!text) return;
  await ensure();
  await sql()`insert into chat_outfits (user_id, character_id, scene_id, text, created_at) values (${userId}, ${characterId}, ${sceneId}, ${text}, now())
    on conflict (user_id, character_id) do update set scene_id = excluded.scene_id, text = excluded.text, created_at = now()`;
}

/** What she knows she's wearing, for her prompt — or "" if nothing was chosen or it no longer applies. */
export async function outfitNote(userId: string, characterId: string, sceneId: string | null): Promise<string> {
  await ensure();
  const [o] = await sql()`select scene_id, text, created_at from chat_outfits where user_id = ${userId} and character_id = ${characterId}`.catch(() => []);
  if (!o) return "";
  const same = (o.scene_id ? String(o.scene_id) : null) === sceneId;
  if (!same || (!sceneId && Date.now() - new Date(o.created_at as string).getTime() > 18 * 3600_000)) return "";
  return `👗 WHAT YOU'RE WEARING RIGHT NOW: you can see your own clothes. This is how you look at this moment, from the picture just made of you: "${String(o.text)}". Talk and act like you're dressed that way — if someone asks what you've got on, answer from it; don't contradict it or change clothes unless the story does.`;
}
