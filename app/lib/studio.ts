// 📷 The photo studio at the person's house. When they're in the studio with someone in person, pictures
// are a photo shoot: shots run in sequence, and after the first one the set can be kept — same
// background, same attire and jewelry, same makeup and hair — by using that first shot as a reference.
// She knows everything that happens in every shot, the way someone on a real shoot does.
import { sql } from "./db";
import { scrub } from "./secrets";
import { writeText } from "./llm";
import { brainFor } from "./whichBrain";
import { type Character } from "./characters";
import { inPersonFor, type InPerson } from "./inPerson";
import { isValidTimeZone, formatClock } from "./localTime";

export type Keep = { bg: boolean; attire: boolean; look: boolean };
export const KEEP_ALL: Keep = { bg: true, attire: true, look: true };
export const keepFrom = (b: unknown): Keep => {
  const o = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
  return { bg: o.bg !== false, attire: o.attire !== false, look: o.look !== false };
};

/** A place that's the studio: any place with "studio" in its name. */
export const isStudioPlace = (place: unknown) => /\bstudio\b/i.test(String(place || ""));

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= sql()`create table if not exists chat_studio_shots (
    id uuid primary key default gen_random_uuid(), user_id uuid not null, character_id uuid not null, session_start timestamptz not null,
    n int not null, media_id uuid, description text not null default '', created_at timestamptz not null default now())`
  .then(() => undefined).catch(() => { ready = null; }));

/** Are they in the studio with her, in person? The session they're in, or null. */
export async function studioFor(userId: string, characterId: string): Promise<InPerson | null> {
  const p = await inPersonFor(userId, characterId).catch(() => null);
  return p && isStudioPlace(p.place) ? p : null;
}

export type Shot = { n: number; description: string; url: string | null };
export async function shotsOf(userId: string, characterId: string, session: string): Promise<Shot[]> {
  await ensure();
  const rows = await sql()`select s.n, s.description, f.url from chat_studio_shots s left join velo_media m on m.id = s.media_id left join velo_files f on f.id = m.file_id
    where s.user_id = ${userId} and s.character_id = ${characterId} and s.session_start = ${session}::timestamptz order by s.n`.catch(() => []);
  return rows.map(r => ({ n: Number(r.n), description: String(r.description || ""), url: r.url ? String(r.url) : null }));
}

export async function recordShot(userId: string, characterId: string, session: string, mediaId: string, description: string): Promise<void> {
  await ensure();
  await sql()`insert into chat_studio_shots (user_id, character_id, session_start, n, media_id, description)
    values (${userId}, ${characterId}, ${session}::timestamptz, (select coalesce(max(n), 0) + 1 from chat_studio_shots where user_id = ${userId} and character_id = ${characterId} and session_start = ${session}::timestamptz),
      ${mediaId}, ${scrub(description).replace(/\s+/g, " ").trim().slice(0, 600)})`;
}

/** The first shot as a reference, with the line saying what to keep from it — or null (no first shot yet, or nothing ticked). */
export async function studioRef(userId: string, characterId: string, session: string, keep: Keep): Promise<{ url: string; note: string } | null> {
  if (!keep.bg && !keep.attire && !keep.look) return null;
  const first = (await shotsOf(userId, characterId, session)).find(s => s.url);
  if (!first?.url) return null;
  const parts = [keep.bg && "exactly the same background and set", keep.attire && "exactly the same outfit and jewelry", keep.look && "exactly the same makeup and hairstyle"].filter(Boolean);
  return { url: first.url, note: `Reference image {N} is the first shot of this photo shoot: keep ${parts.join(", ")} as in it.` };
}

/** What she knows about the shoot, for her prompt: she's on set, and every shot is real to her. */
export async function studioNote(userId: string, ch: Character, session: string): Promise<string> {
  const shots = await shotsOf(userId, ch.id, session);
  const list = shots.slice(-10).map(s => `  Shot ${s.n}: ${s.description || "(no description)"}`).join("\n");
  return `📷 YOU'RE ON A PHOTO SHOOT: you and them are in their photo studio, taking pictures — a real photoshoot. You know exactly what's going on: the set, the lights, the poses, what you're wearing, and every shot taken so far. When a picture is taken it is a shot from THIS shoot; talk about it like someone who was there (adjusting a pose, checking how it looks, changing things between shots if they ask). They may tell you ahead of time what they want for the next shot — go along with it.${list ? `\nSHOTS SO FAR:\n${list}` : "\nNo shots taken yet."}`;
}

/** Step 1 for a manual shot: a description to check and edit, built from what they told her ahead of time. */
export async function studioDraft(userId: string, ch: Character, adult: boolean, writer: string | undefined, us: boolean, instructions: string, keep: Keep, session: string): Promise<string> {
  const shots = await shotsOf(userId, ch.id, session);
  const rows = (await sql()`select role, content from velo_messages where user_id = ${userId} and character_id = ${ch.id} and not peek and media_id is null order by created_at desc limit 30`).reverse();
  const [u] = await sql()`select time_zone from users where id = ${userId}`;
  const tz = isValidTimeZone(u?.time_zone) ? u.time_zone : "America/Chicago";
  const romantic = adult && !!ch.romantic;
  const kept = [keep.bg && "the background", keep.attire && "her outfit and jewelry", keep.look && "her makeup and hair"].filter(Boolean).join(", ");
  const raw = await writeText(writer ?? await brainFor(userId), `You write the description for ONE photo for an image generator: a shot at a photo shoot in a photo studio. ${us
    ? `${ch.name} and the person are photographed TOGETHER, both in the frame, posed for the shoot.`
    : `It is a photo of ${ch.name} only; the person is behind the camera and not in the picture.`} ${shots.length && kept ? `This is shot ${shots.length + 1}; ${kept} stay exactly as in the first shot, so don't describe those again — describe the pose, expression, framing and anything else that changes.` : "This is the first shot: describe the studio set and backdrop, her outfit and jewelry, her makeup and hair, and the pose."} Follow the person's instructions below. ${ch.explicit_ok && romantic ? "Nudity is fine when it fits." : romantic ? "Flattering and flirty is fine; no nudity or lingerie." : "Family-friendly, fully clothed."} One or two sentences, under 300 characters, no names of real people, output only the description.`,
    `HER LOOK: ${ch.appearance || "(see reference pictures)"}\nTIME: ${formatClock(Date.now(), tz)}\nTHEIR INSTRUCTIONS FOR THIS SHOT: ${scrub(instructions).slice(0, 600) || "(none — pick a good next shot)"}\nSHOTS SO FAR:\n${shots.slice(-6).map(s => `${s.n}. ${s.description}`).join("\n") || "(none)"}\n\nRECENT CHAT:\n${rows.map(r => `${r.role === "assistant" ? ch.name : "Them"}: ${String(r.content).slice(0, 300)}`).join("\n").slice(-4000) || "(nothing yet)"}`, 300, { ms: 25_000 });
  const text = raw.replace(/\s+/g, " ").trim();
  return (text || `${ch.name} posing in the photo studio${us ? " with me" : ""}, soft studio lighting, looking at the camera`).slice(0, 380);
}

/** 👥 The group's studio session: it starts when they all came together in person, and the shots are kept under the group. */
export async function groupStudio(userId: string, g: { id: string; in_person_place?: string | null }): Promise<string | null> {
  if (!isStudioPlace(g.in_person_place)) return null;
  const [m] = await sql()`select created_at::text as at from chat_group_messages where group_id = ${g.id} and user_id = ${userId} and content like '🧍 Together in person%' order by created_at desc limit 1`.catch(() => []);
  return m?.at ? String(m.at) : null;
}
