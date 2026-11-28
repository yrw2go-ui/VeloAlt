import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { sql } from "../../lib/db";
import { resolveCaller } from "../../lib/caller";
import { allow } from "../../lib/rateLimit";
import sharp from "sharp";
import { IMAGE_TYPES, DOC_TYPES, MAX_BYTES, MAX_FILES, blobReady, deleteFile, storagePut } from "../../lib/files";
import { thumbOf, saveImageItem } from "../../lib/media";
import { isAdmin, getCharacter } from "../../lib/characters";
import { describePhoto } from "../../lib/bio";
import { scrub } from "../../lib/secrets";
import { placeById } from "../../lib/places";
import { placePhotoMap, addPlacePhoto, PLACE_PHOTO_MAX } from "../../lib/placePhotos";

/** 🔒 Re-saves a photo without its hidden data (GPS location, camera, date…), upright, same format. */
async function cleanImage(buf: Buffer, type: string): Promise<Buffer> {
  const img = sharp(buf, { animated: type === "image/gif" }).rotate().keepIccProfile();
  return type === "image/png" ? img.png().toBuffer() : type === "image/webp" ? img.webp({ quality: 90 }).toBuffer() : type === "image/gif" ? img.gif().toBuffer() : img.jpeg({ quality: 90, mozjpeg: true }).toBuffer();
}

// 📎 Upload one file to Vercel Blob for the signed-in person.
// POST multipart { file, purpose: "chat" | "face" } → { file: { id, url, thumb_url, name, content_type, size } }
// Photos are cleaned first (location and camera data removed) and get a small thumbnail.
// "face" also makes it Velo's face (replacing the last custom one).
export async function POST(req: NextRequest) {
  try {
    const c = await resolveCaller(req);
    if (!c) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    if (!blobReady()) return NextResponse.json({ error: "File storage isn't set up yet." }, { status: 503 });
    if (!allow(`files:${c.userId}`, [{ ms: 60_000, max: 10 }, { ms: 86_400_000, max: 200 }])) return NextResponse.json({ error: "That's a lot of uploads — try again in a bit." }, { status: 429 });

    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    const p0 = String(form?.get("purpose") || "");
    const purpose = p0 === "face" ? "face" : p0 === "bio" ? "bio" : p0 === "character" ? "character" : p0 === "pica" ? "pica" : p0 === "picame" ? "picame" : p0 === "place" ? "place" : "chat";
    if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file." }, { status: 400 });
    const type = (file.type || "").toLowerCase();
    const allowed = purpose === "chat" ? [...IMAGE_TYPES, ...DOC_TYPES] : IMAGE_TYPES;
    if (!allowed.includes(type)) return NextResponse.json({ error: purpose !== "chat" ? "Use a JPG, PNG, WebP or GIF picture." : "Velo can take photos (JPG, PNG, WebP, GIF), PDFs and text files." }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "That file is over 4 MB." }, { status: 400 });
    if (file.size === 0) return NextResponse.json({ error: "That file is empty." }, { status: 400 });
    const [{ n }] = await sql()`select count(*)::int as n from velo_files where user_id = ${c.userId}`;
    // 🗂️ Everything saved counts: uploads, the photos your characters sent and their thumbnails.
    if (n >= MAX_FILES) return NextResponse.json({ error: `That's ${MAX_FILES} things saved — uploads, photos and their thumbnails all count. Delete some in 🖼️ Gallery or on the Memory tab first.` }, { status: 400 });

    // 👩 A picture for a Picagram account they're making: hers to post from.
    if (purpose === "pica") {
      if (form?.get("fictional") !== "yes") return NextResponse.json({ error: "Confirm it's an AI-made or fictional picture — not a photo of a real person." }, { status: 400 });
      let img: Buffer;
      try { img = await cleanImage(Buffer.from(await file.arrayBuffer()), type); }
      catch { return NextResponse.json({ error: "That picture couldn't be read. Try another one." }, { status: 400 }); }
      // 💬 What the picture shows, in words: it's what her followers comment on when it goes up,
      // and what her caption is written from. Your own words if you gave any; otherwise read off
      // the picture itself. Both if you wrote something short — the detail is what makes a comment
      // land on the right thing.
      const said = scrub(String(form?.get("about") || "").replace(/\s+/g, " ").trim()).slice(0, 400);
      const seen = said.length > 120 ? null : await describePhoto(img, type).catch(e => { console.error("files: describe pica photo", e instanceof Error ? e.message : e); return null; });
      const look = seen && seen !== "NONE" ? seen : "";
      const note = [said, said && look ? `(also in the picture: ${look})` : look].filter(Boolean).join(" ") || "A photo of her";
      // 📸 Hers, not yours: marked as a Picagram picture so it sits with her rather than in your
      // own gallery, and it's hers to post or keep as a reference from her page.
      const item = await saveImageItem(c.userId, null, img, type, note, "upload", { pica: true });
      return NextResponse.json({ mediaId: item.mediaId, url: item.url, note });
    }

    // 🎭 An admin adding a picture of a character (e.g. made in Atlas Cloud): into her gallery, optionally her headshot.
    if (purpose === "character") {
      if (!(await isAdmin(c.userId))) return NextResponse.json({ error: "Only an admin can add character pictures." }, { status: 403 });
      const ch = await getCharacter(String(form?.get("characterId") || ""));
      if (!ch) return NextResponse.json({ error: "That character wasn't found." }, { status: 400 });
      if (form?.get("fictional") !== "yes") return NextResponse.json({ error: "Confirm it's an AI-made or fictional picture — not a photo of a real person." }, { status: 400 });
      let img: Buffer;
      try { img = await cleanImage(Buffer.from(await file.arrayBuffer()), type); }
      catch { return NextResponse.json({ error: "That picture couldn't be read. Try another one." }, { status: 400 }); }
      const item = await saveImageItem(c.userId, ch.id, img, type, "Picture uploaded by admin", "upload");
      if (form?.get("portrait") === "yes") await sql()`update chat_characters set portrait_file_id = ${item.fileId}, updated_at = now() where id = ${ch.id}`;
      return NextResponse.json({ mediaId: item.mediaId, url: item.url });
    }

    // 📍 A reference photo for one of the local spots: up to 4 each.
    let placeId = "";
    if (purpose === "place") {
      placeId = placeById(form?.get("placeId"))?.id || "";
      if (!placeId) return NextResponse.json({ error: "Pick a place first." }, { status: 400 });
      if (((await placePhotoMap(c.userId))[placeId] || []).length >= PLACE_PHOTO_MAX) return NextResponse.json({ error: `That place already has ${PLACE_PHOTO_MAX} photos — remove one first.` }, { status: 400 });
    }
    const name = (file.name || "file").replace(/[^\w.\- ]+/g, "_").slice(-120) || "file";
    // Folder names are random, never the person's id or email; Blob adds a random suffix too.
    let body: Buffer = Buffer.from(await file.arrayBuffer());
    let thumbUrl: string | null = null;
    const folder = `velo/${purpose}/${randomUUID()}`;
    if (IMAGE_TYPES.includes(type)) {
      // Never stored with its hidden data: if it can't be cleaned, it isn't saved.
      try { body = await cleanImage(body, type); }
      catch (e) { console.error("files: clean image", e instanceof Error ? e.message : e); return NextResponse.json({ error: "That picture couldn't be read. Try another one." }, { status: 400 }); }
      const t = await thumbOf(body);
      if (t) thumbUrl = (await storagePut(`${folder}/thumb.webp`, t, "image/webp")).url;
    }
    const blob = await storagePut(`${folder}/${name}`, body, type);
    const [row] = await sql()`insert into velo_files (user_id, kind, url, pathname, name, content_type, size, thumb_url)
      values (${c.userId}, ${purpose === "chat" ? "file" : purpose}, ${blob.url}, ${blob.pathname}, ${name}, ${type}, ${body.length}, ${thumbUrl})
      returning id, url, thumb_url, name, content_type, size, kind`;

    if (purpose === "place") {
      await addPlacePhoto(c.userId, placeId, String(row.id));
      return NextResponse.json({ file: row });
    }
    if (purpose === "picame") {
      // 👤 Your Picagram picture: one at a time, and it replaces the last one.
      const old = await sql()`select id from velo_files where user_id = ${c.userId} and kind = 'picame' and id <> ${row.id}`;
      await sql()`update users set pica_avatar_file_id = ${row.id}, updated_at = now() where id = ${c.userId}`;
      for (const o of old) await deleteFile(c.userId, String(o.id));
      return NextResponse.json({ file: row });
    }
    if (purpose === "face") {
      // One custom face at a time: the old one is removed.
      const old = await sql()`select id from velo_files where user_id = ${c.userId} and kind = 'face' and id <> ${row.id}`;
      for (const o of old) await deleteFile(c.userId, String(o.id));
      await sql()`update users set look = 'custom', updated_at = now() where id = ${c.userId}`;
    }
    if (purpose === "bio") {
      // 👤 Their photos for "About you": each described once in words (visible features only). Up to 6 — the newest is the main one.
      const note = await describePhoto(body, type).catch(e => { console.error("files: describe photo", e instanceof Error ? e.message : e); return null; });
      await sql()`update users set bio_photo_file_id = ${row.id}, bio_photo_note = ${note}, bio_photo_notes = bio_photo_notes || ${JSON.stringify({ [String(row.id)]: note || "" })}::jsonb, updated_at = now() where id = ${c.userId}`;
      // 🙋 And it goes in your own gallery, beside the pictures made of you in chats.
      await saveImageItem(c.userId, null, body, type, note || "A photo of you", "upload", { subject: "me", fileId: String(row.id) })
        .catch(e => console.error("files: bio gallery", e instanceof Error ? e.message : e));
      const extra = await sql()`select id from velo_files where user_id = ${c.userId} and kind = 'bio' order by created_at desc offset 6`;
      for (const o of extra) await deleteFile(c.userId, String(o.id));
      return NextResponse.json({ file: row, note });
    }
    return NextResponse.json({ file: row });
  } catch (e) {
    console.error("files: upload", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Upload didn't go through. Please try again." }, { status: 500 });
  }
}
