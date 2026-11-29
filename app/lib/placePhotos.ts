// 📍 Reference photos for the local spots: up to 4 per place (front of the building, the inside…).
// Stored as files (kind "place"); users.place_photos maps a place id to its file ids.
import { sql } from "./db";
import { PLACES, type Place } from "./places";

export const PLACE_PHOTO_MAX = 4;

// 🏠 Your own place has two sets: how it looks from outside, and how it looks inside — each with
// its own 4 photos and its own description.
export const HOME_SIDES = [
  { id: "home-out", name: "My house — outside", emoji: "🏡", short: "Outside (exterior)" },
  { id: "home-in", name: "My house — inside", emoji: "🛋️", short: "Inside (interior)" },
] as const;

/** A spot (or one side of your place) by id, or null. */
export const spotById = (id: unknown): { id: string; name: string } | null => {
  const s = String(id || "");
  const side = HOME_SIDES.find(h => h.id === s);
  if (side) return { id: side.id, name: side.name };
  const p = PLACES.find(x => x.id === s && x.id !== "home");
  return p ? { id: p.id, name: p.name } : null;
};

const OUTSIDE = /\b(porch|driveway|front yard|backyard|back yard|front door|outside (the|my|our) (house|place|home)|exterior|curb|from the street|garden|patio|deck)\b/i;
const INSIDE = /\b(at home|my (house|place|home)|our (house|place|home)|living room|kitchen|bedroom|bathroom|couch|sofa|hallway|inside (the|my|our) (house|place|home)|interior)\b/i;
/** Which side of your place a photo description is set at, if it is at your place at all. */
export const homeSideIn = (text: string): "home-out" | "home-in" | null => OUTSIDE.test(text) ? "home-out" : INSIDE.test(text) ? "home-in" : null;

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

export type PlaceWithPhotos = { id: string; name: string; emoji: string; note: string; custom?: boolean; photos: { id: string; url: string; thumb_url: string | null }[] };

/** Every spot with its photos, for Settings → Admin. */
export async function placesWithPhotos(userId: string): Promise<PlaceWithPhotos[]> {
  const map = await placePhotoMap(userId);
  const ids = Object.values(map).flat();
  const rows = ids.length ? await sql()`select id, url, thumb_url from velo_files where user_id = ${userId} and kind = 'place' and id = any(${ids}::uuid[])` : [];
  const by = new Map(rows.map(r => [String(r.id), { id: String(r.id), url: String(r.url), thumb_url: r.thumb_url ? String(r.thumb_url) : null }]));
  const notes = await placeNotes(userId);
  const entry = (id: string, name: string, emoji: string) => ({ id, name, emoji, note: notes[id] || "", photos: (map[id] || []).map(i => by.get(i)).filter((x): x is NonNullable<typeof x> => !!x) });
  const mine = (await customPlaces(userId)).map(c => ({ ...entry(c.id, c.name, c.emoji), custom: true }));
  return [...PLACES.flatMap(p => p.id === "home" ? HOME_SIDES.map(h => entry(h.id, h.name, h.emoji)) : [entry(p.id, p.name, p.emoji)]), ...mine];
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
export async function placeRefsFor(userId: string, desc: string): Promise<{ place: { name: string }; urls: string[] } | null> {
  const place = placeIn(desc);
  const spot = place ? { id: place.id, name: place.name } : (() => { const side = homeSideIn(desc); return side ? spotById(side) : null; })() || (await customPlaces(userId)).find(c => nameIn(c.name, desc)) || null;
  if (!spot) return null;
  const ids = (await placePhotoMap(userId))[spot.id] || [];
  if (!ids.length) return null;
  const rows = await sql()`select id, url from velo_files where user_id = ${userId} and kind = 'place' and id = any(${ids}::uuid[])`;
  const by = new Map(rows.map(r => [String(r.id), String(r.url)]));
  const urls = ids.map(i => by.get(i)).filter((x): x is string => !!x);
  return urls.length ? { place: { name: spot.name }, urls } : null;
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
export async function placesNote(userId: string, worksAt: unknown, recent: string[], liveIn = false): Promise<string> {
  const notes = await placeNotes(userId);
  if (!Object.keys(notes).length) return "";
  const text = recent.join(" ");
  const ids = new Set<string>();
  if (worksAt && notes[String(worksAt)]) ids.add(String(worksAt));
  for (const p of PLACES) if (notes[p.id] && placeIn(text)?.id === p.id) ids.add(p.id);
  for (const p of PLACES) if (notes[p.id] && !ids.has(p.id) && p.id !== "home" && new RegExp(`\\b${p.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(text.toLowerCase())) ids.add(p.id);
  // 🏠 Your own place: both descriptions when she lives there or the talk is about the house.
  if (liveIn || /\b(house|home|place|apartment|yard|porch|kitchen|living room|bedroom)\b/i.test(text)) for (const h of HOME_SIDES) if (notes[h.id]) ids.add(h.id);
  const mine = await customPlaces(userId);
  for (const c of mine) if (notes[c.id] && nameIn(c.name, text)) ids.add(c.id);
  const nameOf = (id: string) => spotById(id)?.name || mine.find(c => c.id === id)?.name || id;
  const lines = [...ids].slice(0, 5).map(id => `- ${nameOf(id)}: ${notes[id].slice(0, PLACE_NOTE_MAX)}`);
  return lines.length ? `📍 LOCAL SPOTS — how the owner describes them. Use these details when talking about where someone is or where you could go, and never contradict them:\n${lines.join("\n")}` : "";
}

// ➕ Spots you add yourself: a name and an emoji. They get photos, a description and chat details like the built-in ones.
export type Custom = { id: string; name: string; emoji: string };
export const MAX_CUSTOM = 20;

export async function customPlaces(userId: string): Promise<Custom[]> {
  const [u] = await sql()`select (to_jsonb(users)->>'custom_places') as p from users where id = ${userId}`;
  let raw: unknown = u?.p;
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { raw = []; } }
  return Array.isArray(raw) ? raw.filter((x): x is Custom => !!x && typeof (x as Custom).id === "string" && typeof (x as Custom).name === "string").map(x => ({ id: x.id, name: x.name, emoji: x.emoji || "📍" })) : [];
}

const saveCustom = (userId: string, list: Custom[]) =>
  sql()`update users set custom_places = ${JSON.stringify(list)}::jsonb, updated_at = now() where id = ${userId}`;

export async function addCustomPlace(userId: string, name: string, emoji: string): Promise<void> {
  const list = await customPlaces(userId);
  if (list.length >= MAX_CUSTOM) throw new Error(`That's ${MAX_CUSTOM} places of your own — remove one first.`);
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!clean) throw new Error("Give the place a name.");
  if ([...PLACES.map(p => p.name), ...list.map(c => c.name)].some(n => n.toLowerCase() === clean.toLowerCase())) throw new Error("There's already a place with that name.");
  list.push({ id: `c-${Math.random().toString(36).slice(2, 10)}`, name: clean, emoji: (emoji || "").trim().slice(0, 8) || "📍" });
  await saveCustom(userId, list);
}

/** Takes the place out of your list and clears its photo list and description; the caller deletes the photo files first. */
export async function removeCustomPlace(userId: string, id: string): Promise<boolean> {
  const list = await customPlaces(userId);
  if (!list.some(c => c.id === id)) return false;
  await saveCustom(userId, list.filter(c => c.id !== id));
  const map = await placePhotoMap(userId); delete map[id];
  await sql()`update users set place_photos = ${JSON.stringify(map)}::jsonb where id = ${userId}`;
  await setPlaceNote(userId, id, "");
  return true;
}

/** A built-in spot or one of yours, by id. */
export async function spotFor(userId: string, id: unknown): Promise<{ id: string; name: string } | null> {
  const s = String(id || "");
  return spotById(s) || (await customPlaces(userId)).find(c => c.id === s) || null;
}

const nameIn = (name: string, text: string) => new RegExp(`\\b${name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(text.toLowerCase());
