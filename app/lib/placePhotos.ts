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

export type PlaceWithPhotos = { id: string; name: string; emoji: string; photos: { id: string; url: string; thumb_url: string | null }[] };

/** Every spot with its photos, for Settings → Admin. */
export async function placesWithPhotos(userId: string): Promise<PlaceWithPhotos[]> {
  const map = await placePhotoMap(userId);
  const ids = Object.values(map).flat();
  const rows = ids.length ? await sql()`select id, url, thumb_url from velo_files where user_id = ${userId} and kind = 'place' and id = any(${ids}::uuid[])` : [];
  const by = new Map(rows.map(r => [String(r.id), { id: String(r.id), url: String(r.url), thumb_url: r.thumb_url ? String(r.thumb_url) : null }]));
  return PLACES.map(p => ({ id: p.id, name: p.name, emoji: p.emoji, photos: (map[p.id] || []).map(i => by.get(i)).filter((x): x is NonNullable<typeof x> => !!x) }));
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
