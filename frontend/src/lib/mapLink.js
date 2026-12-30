// Helpers for a branch's map point ({ lat, lng }).
const valid = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
const round = (n) => Math.round(n * 1e6) / 1e6; // about 10 cm, the precision saved
export const toPoint = (lat, lng) => (lat == null || lng == null || lat === '' || lng === '' || !valid(Number(lat), Number(lng)) ? null : { lat: round(Number(lat)), lng: round(Number(lng)) });

// Reads the point from a full Google Maps link, or from "11.0045, 76.9501". null = no point in the text.
export function parsePoint(text) {
  let s = String(text || '').trim();
  try { s = decodeURIComponent(s); } catch { /* keep as typed */ }
  const n = '(-?\\d{1,3}(?:\\.\\d+)?)';
  const found = new RegExp(`^${n}\\s*,\\s*${n}$`).exec(s)
    || (/^https?:\/\//i.test(s) && (
      [...s.matchAll(new RegExp(`!3d${n}!4d${n}`, 'g'))].pop() // the place's own pin
      || new RegExp(`[?&](?:q|query|ll|destination|center)=(?:loc:)?${n}\\s*,[\\s+]*${n}`).exec(s)
      || new RegExp(`@${n},${n}`).exec(s))); // the middle of the map
  return found ? toPoint(found[1], found[2]) : null;
}
export const isLink = (text) => /^https?:\/\//i.test(String(text || '').trim());

export const googleMapsUrl = (p) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
