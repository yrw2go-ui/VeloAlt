// 📍 Reference photos for the local spots: up to 4 per place (front of the building, the inside…).
// Stored as files (kind "place"); users.place_photos maps a place id to its file ids.
import { sql } from "./db";
import { PLACES, type Place } from "./places";

export const PLACE_PHOTO_MAX = 4;

export async function placePhotoMap(userId: string): Promise<Record<string, string[]>> {
  const [u] = await sql()`select (to_jsonb(users)->>'place_photos') as p from users where id = ${userId}`;
  let raw: unknown = u?.p;
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { raw = {}; } }
  const out: Record<string, string[]> = {};
  if (raw && typeof raw === "object") for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (Array.isArray(v)) out[k] = v.map(String).slice(0, PLACE_PHOTO_MAX);
  return out;
}

const save = (userId: string, map: Record<string, string[]>) =>
  sql()`update users set place_photos = ${JSON.stringify(map)}::jsonb, updated_at = now() where id = ${userId}`;

export async function addPlacePhoto(userId: string, placeId: string, fileId: string): Promise<void> {
  const map = await placePhotoMap(userId);
  map[placeId] = [...(map[placeId] || []), fileId].slice(0, PLACE_PHOTO_MAX);
  await save(userId, map);
}

export async function dropPlacePhoto(userId: string, placeId: string, fileId: string): Promise<boolean> {
  const map = await placePhotoMap(userId);
  if (!(map[placeId] || []).includes(fileId)) return false;
  map[placeId] = map[placeId].filter(x => x !== fileId);
  await save(userId, map);
  return true;
}

export type PlaceWithPhotos = { id: string; name: string; emoji: string; note: string; photos: { id: string; url: string; thumb_url: string | null }[] };

/** Every spot with its photos, for Settings → Admin. */
export async function placesWithPhotos(userId: string): Promise<PlaceWithPhotos[]> {
  const map = await placePhotoMap(userId);
  const ids = Object.values(map).flat();
  const rows = ids.length ? await sql()`select id, url, thumb_url from velo_files where user_id = ${userId} and kind = 'place' and id = any(${ids}::uuid[])` : [];
  const by = new Map(rows.map(r => [String(r.id), { id: String(r.id), url: String(r.url), thumb_url: r.thumb_url ? String(r.thumb_url) : null }]));
  const notes = await placeNotes(userId);
  return PLACES.map(p => ({ id: p.id, name: p.name, emoji: p.emoji, note: notes[p.id] || "", photos: (map[p.id] || []).map(i => by.get(i)).filter((x): x is NonNullable<typeof x> => !!x) }));
}

// What each spot is called in a photo description (the name itself always counts).
const ALSO: Record<string, string[]> = {
  mall: ["the mall"], ymca: ["ymca", "the gym"], park: ["state park", "the park"], petstore: ["pet store", "noah's ark"],
  freshlooks: ["fresh looks", "barber"], hotel: ["sybaris", "hotel"], hotshots: ["hotshots", "brewery"], orchard: ["orchard"],
  longhorn: ["longhorn"], pool: ["public pool", "the pool"], library: ["library"], picagift: ["picagift"],
};

/** The spot a photo description is set at, if it names one (home and far-away spots aren't matched). */
export function placeIn(text: string): Place | null {
  const t = text.toLowerCase();
  return PLACES.find(p => p.id !== "home" && !p.away && [p.name.toLowerCase(), p.id, ...(ALSO[p.id] || [])].some(k => new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(t))) || null;
}

/** The reference photos for the spot a description names: { place, urls } or null. */
export async function placeRefsFor(userId: string, desc: string): Promise<{ place: Place; urls: string[] } | null> {
  const place = placeIn(desc);
  if (!place) return null;
  const ids = (await placePhotoMap(userId))[place.id] || [];
  if (!ids.length) return null;
  const rows = await sql()`select id, url from velo_files where user_id = ${userId} and kind = 'place' and id = any(${ids}::uuid[])`;
  const by = new Map(rows.map(r => [String(r.id), String(r.url)]));
  const urls = ids.map(i => by.get(i)).filter((x): x is string => !!x);
  return urls.length ? { place, urls } : null;
}

export const PLACE_NOTE_MAX = 400;

/** What you've written about each spot (place id → a few words). */
export async function placeNotes(userId: string): Promise<Record<string, string>> {
  const [u] = await sql()`select (to_jsonb(users)->>'place_notes') as p from users where id = ${userId}`;
  let raw: unknown = u?.p;
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { raw = {}; } }
  const out: Record<string, string> = {};
  if (raw && typeof raw === "object") for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === "string" && v.trim()) out[k] = v;
  return out;
}

export async function setPlaceNote(userId: string, placeId: string, note: string): Promise<void> {
  const map = await placeNotes(userId);
  if (note) map[placeId] = note; else delete map[placeId];
  await sql()`update users set place_notes = ${JSON.stringify(map)}::jsonb, updated_at = now() where id = ${userId}`;
}

/** 🗺️ For the chat: what you wrote about the spots that are in play — where she works, and any the
 *  last few messages name — so talk about where people are has some real detail. */
export async function placesNote(userId: string, worksAt: unknown, recent: string[]): Promise<string> {
  const notes = await placeNotes(userId);
  if (!Object.keys(notes).length) return "";
  const text = recent.join(" ");
  const ids = new Set<string>();
  if (worksAt && notes[String(worksAt)]) ids.add(String(worksAt));
  for (const p of PLACES) if (notes[p.id] && placeIn(text)?.id === p.id) ids.add(p.id);
  for (const p of PLACES) if (notes[p.id] && !ids.has(p.id) && p.id !== "home" && new RegExp(`\\b${p.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(text.toLowerCase())) ids.add(p.id);
  const lines = [...ids].slice(0, 3).map(id => { const p = PLACES.find(x => x.id === id)!; return `- ${p.name}: ${notes[id].slice(0, PLACE_NOTE_MAX)}`; });
  return lines.length ? `📍 LOCAL SPOTS — how the owner describes them. Use these details when talking about where someone is or where you could go, and never contradict them:\n${lines.join("\n")}` : "";
}
