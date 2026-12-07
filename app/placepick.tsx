"use client";
// 📍 Pick one exact photo of a place to use as a reference in a picture you're making by hand.
import { useEffect, useState } from "react";
import { data } from "./lib/api";

type Place = { id: string; name: string; emoji: string; photos: { id: string; label: string }[] };

export function PlacePhotoPick({ value, onChange }: { value: string; onChange: (photoId: string) => void }) {
  const [places, setPlaces] = useState<Place[]>([]);
  useEffect(() => { data<{ places: Place[] }>("places.get").then(r => setPlaces(r.places.filter(p => p.photos.length))).catch(() => {}); }, []);
  if (!places.length) return null;
  return (
    <label style={{ fontSize: 13, fontWeight: 700 }}>📍 Location photo <span className="muted" style={{ fontWeight: 500 }}>· optional</span>
      <select value={value} onChange={e => onChange(e.target.value)} data-testid="place-photo-pick" aria-label="Location photo to use as a reference" style={{ marginTop: 4, display: "block", width: "100%" }}>
        <option value="">— none —</option>
        {places.map(p => (
          <optgroup key={p.id} label={`${p.emoji} ${p.name}`}>
            {p.photos.map((ph, i) => <option key={ph.id} value={ph.id}>{ph.label || `Photo ${i + 1}`}</option>)}
          </optgroup>
        ))}
      </select>
      {value && <span className="muted" style={{ fontWeight: 500, fontSize: 11, display: "block", marginTop: 4 }}>That exact photo is used as the setting; the other reference slots stay for the people in it.</span>}
    </label>
  );
}
