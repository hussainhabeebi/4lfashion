// Saved customer details ("Remember me" at checkout).
// Signed-in customers: stored on their account (records kind 'profile', via the 'profile' API action),
// so they are filled in on any device. Guests: stored only in this browser's local storage.

export const DETAIL_FIELDS = {
  name: 120, email: 160, phone: 40,
  addrFlat: 20, addrBuilding: 20, addrStreet: 20, addrZone: 20, area: 60, addrLandmark: 300,
} as const;
export type CustomerDetails = Partial<Record<keyof typeof DETAIL_FIELDS, string>>;

/** Keep only the known detail fields, as trimmed strings within their length limits. */
export function cleanDetails(src: unknown): CustomerDetails {
  const o = (src && typeof src === 'object' ? src : {}) as Record<string, unknown>, out: CustomerDetails = {};
  for (const [k, max] of Object.entries(DETAIL_FIELDS)) {
    const v = o[k];
    if (typeof v === 'string' || typeof v === 'number') out[k as keyof CustomerDetails] = String(v).trim().slice(0, max);
  }
  return out;
}
export const hasDetails = (d?: CustomerDetails | null) => !!d && !!(d.name || d.phone || d.addrBuilding);

const KEY = '4l-details';
export function readLocalDetails(): CustomerDetails | null {
  try { const raw = localStorage.getItem(KEY); return raw ? cleanDetails(JSON.parse(raw)) : null; } catch { return null; }
}
export function saveLocalDetails(d: CustomerDetails) {
  try { localStorage.setItem(KEY, JSON.stringify(cleanDetails(d))); } catch { /* private mode: nothing saved */ }
}
export function clearLocalDetails() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
