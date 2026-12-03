// Discovery and social proof: typo-tolerant search, photo reviews with fit feedback,
// "Shop the look" bundle pricing and shoppable videos. Pure functions only, so the
// storefront, the API and the tests all share exactly the same rules.
/* eslint-disable @typescript-eslint/no-explicit-any -- products and records are untyped JSON */

// ---------- 1. Typo-tolerant search ----------

/** Words shoppers type, mapped to the word the catalogue uses. */
const SYNONYMS: Record<string, string> = {
  shalwar: 'salwar', salvar: 'salwar', shalvar: 'salwar', kameez: 'salwar', kamiz: 'salwar', suit: 'salwar', suits: 'salwar',
  kurti: 'kurta', kurtis: 'kurta', kurtas: 'kurta', kurthi: 'kurta', tunic: 'kurta',
  coord: 'co-ord', coords: 'co-ord', cord: 'co-ord', twinset: 'co-ord',
  maroon: 'wine', burgundy: 'wine', red: 'wine', cream: 'ivory', offwhite: 'ivory', white: 'ivory',
  pink: 'rose', blush: 'rose', green: 'sage', olive: 'sage', navy: 'blue', golden: 'gold', yellow: 'gold',
  bridal: 'wedding', shaadi: 'wedding', mehndi: 'wedding', nikah: 'wedding', party: 'occasion', festive: 'occasion', evening: 'occasion',
  casual: 'everyday', daily: 'everyday', office: 'everyday', work: 'everyday', ramadan: 'eid', ramzan: 'eid',
  cotton: 'cotton', linen: 'linen', silk: 'silk',
};
const STOPWORDS = new Set(['a', 'an', 'the', 'and', 'or', 'for', 'in', 'with', 'of', 'to', 'my', 'me', 'i', 'show', 'some', 'want', 'looking', 'need']);

export const normalise = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' ').replace(/[^a-z0-9-]+/g, ' ').replace(/(^|\s)-+|-+(\s|$)/g, ' ').trim();
const words = (s: unknown) => normalise(s).split(/\s+/).filter(Boolean);
/** Query words with stopwords removed and synonyms resolved (each keeps its typed form too). */
export const queryTerms = (q: unknown) => words(q).filter(w => !STOPWORDS.has(w)).map(w => ({typed: w, canon: SYNONYMS[w] || w}));

/** Optimal-string-alignment distance (Levenshtein plus adjacent swaps), stopping early past `max`. */
export function editDistance(a: string, b: string, max = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [], prev = Array.from({length: b.length + 1}, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev;prev = cur;
  }
  return prev[b.length];
}
/** Typos allowed for a word of this length: none for short words, one up to 5 letters, then two. */
const allowance = (n: number) => n <= 3 ? 0 : n <= 5 ? 1 : 2;

/** How well one typed term matches one catalogue word: 1 exact, 0.9 prefix, lower for typos, 0 none. */
export function termScore(term: string, word: string): number {
  if (!term || !word) return 0;
  if (term === word) return 1;
  if (term.length >= 2 && word.startsWith(term)) return 0.9;
  const max = allowance(term.length);
  if (!max) return 0;
  const d = Math.min(editDistance(term, word, max), term.length >= 4 && word.length > term.length ? editDistance(term, word.slice(0, term.length), max) : max + 1);
  return d <= max ? 0.8 - 0.15 * d : 0;
}

const FIELDS: [string, number][] = [['name', 3], ['code', 3], ['category', 2], ['colours', 2], ['fabric', 1.5], ['occasion', 1.5], ['tag', 1], ['fit', 1], ['description', 0.4]];
type Indexed = {product: any; fields: [string[], number][]};
function indexProduct(p: any, colours: string[]): Indexed {
  const src: Record<string, unknown> = {...p, colours: colours.join(' '), occasion: String(p.occasion || '')};
  return {product: p, fields: FIELDS.map(([k, w]) => [words(src[k]), w])};
}
function bestMatch(ix: Indexed, term: {typed: string; canon: string}) {
  let best = 0;
  for (const [ws, weight] of ix.fields) for (const w of ws) {
    // A synonym match counts a little less than what the shopper actually typed.
    const s = Math.max(termScore(term.typed, w), term.canon !== term.typed ? 0.85 * termScore(term.canon, w) : 0);
    if (s * weight > best) best = s * weight;
  }
  return best;
}

/**
 * Ranks products for a search. `all` (the search box) needs every term to match somewhere;
 * `any` (photo search) ranks by how many terms match. Ties keep catalogue order.
 */
export function searchProducts<T>(products: T[], query: unknown, coloursOf: (p: T) => string[] = (p: any) => [p.colour], mode: 'all' | 'any' = 'all'): {product: T; score: number}[] {
  const terms = queryTerms(query);
  if (!terms.length) return products.map(product => ({product, score: 0}));
  const out: {product: T; score: number; i: number}[] = [];
  products.forEach((p, i) => {
    const ix = indexProduct(p, coloursOf(p));
    const scores = terms.map(t => bestMatch(ix, t));
    if (mode === 'all' ? scores.some(s => s === 0) : scores.every(s => s === 0)) return;
    // Whole-phrase bonus so "silk set" prefers a name containing that phrase.
    const phrase = normalise(query).length > 3 && normalise((p as any).name).includes(normalise(query)) ? 2 : 0;
    out.push({product: p, score: scores.reduce((a, b) => a + b, 0) + phrase, i});
  });
  return out.sort((a, b) => b.score - a.score || a.i - b.i).map(({product, score}) => ({product, score}));
}

/** "Did you mean …": swaps misspelt words for the closest catalogue word. Empty when nothing changes. */
export function didYouMean(products: any[], query: unknown, colours: string[] = []): string {
  const vocab = new Set<string>();
  for (const p of products) for (const k of ['name', 'category', 'fabric', 'occasion', 'colour', 'tag']) words(p[k]).forEach(w => w.length > 2 && vocab.add(w));
  colours.forEach(c => words(c).forEach(w => vocab.add(w)));
  let changed = false;
  const fixed = words(query).map(w => {
    if (vocab.has(w) || SYNONYMS[w] || STOPWORDS.has(w) || w.length < 4) return w;
    let best = '', bestD = allowance(w.length) + 1;
    for (const v of vocab) { const d = editDistance(w, v, bestD - 1); if (d < bestD) { best = v; bestD = d; } }
    if (best) { changed = true; return best; }
    return w;
  });
  return changed ? fixed.join(' ') : '';
}

// ---------- 2. Photo reviews with fit feedback ----------

export const REVIEW_FITS = ['small', 'true', 'large'] as const;
export type ReviewFit = typeof REVIEW_FITS[number];
export const FIT_LABEL: Record<ReviewFit, string> = {small: 'Runs small', true: 'True to size', large: 'Runs large'};
export const REVIEW_STATUSES = ['Pending', 'Approved', 'Rejected'] as const;
export const REVIEW_PHOTO = /^\/api\/media\/[a-f0-9-]{36}$/;
export const MAX_REVIEW_PHOTOS = 3;
/** Order states in which the customer has the piece in hand and may review it. */
export const REVIEWABLE_ORDER = ['Delivered', 'Completed', 'Partially Returned'];

export type ReviewInput = {rating: number; fit: ReviewFit; title: string; text: string; photos: string[]};
/** Validates what a customer typed. Returns the clean review or an error message for them. */
export function cleanReview(input: any): ReviewInput | string {
  const rating = Number(input?.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return 'Choose a star rating from 1 to 5';
  const fit = String(input?.fit || '') as ReviewFit;
  if (!REVIEW_FITS.includes(fit)) return 'Tell us how it fitted';
  const text = String(input?.text || '').trim().replace(/\s+\n/g, '\n');
  if (text.length < 10) return 'Write a few words about the piece (at least 10 characters)';
  const photos = (Array.isArray(input?.photos) ? input.photos : []).map(String);
  if (photos.length > MAX_REVIEW_PHOTOS) return 'Add up to ' + MAX_REVIEW_PHOTOS + ' photos';
  if (photos.some((u: string) => !REVIEW_PHOTO.test(u))) return 'Photos must be uploaded through the review form';
  return {rating, fit, title: String(input?.title || '').trim().slice(0, 80), text: text.slice(0, 1000), photos: [...new Set(photos)] as string[]};
}

/** First name and last initial, e.g. "Aisha K.", so reviews never show a full name or email. */
export function reviewerName(name: unknown): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '4L customer';
  const first = parts[0].slice(0, 20), last = parts.length > 1 ? ' ' + parts[parts.length - 1][0].toUpperCase() + '.' : '';
  return first[0].toUpperCase() + first.slice(1) + last;
}

export type ReviewSummary = {count: number; average: number; stars: number[]; fit: Record<ReviewFit, number>; fitWord: string; photos: number};
export function reviewSummary(reviews: any[]): ReviewSummary {
  const ok = reviews.filter(r => r.status === 'Approved');
  const stars = [0, 0, 0, 0, 0], fit: Record<ReviewFit, number> = {small: 0, true: 0, large: 0};
  let sum = 0, photos = 0;
  for (const r of ok) { stars[5 - r.rating]++; sum += r.rating; if (REVIEW_FITS.includes(r.fit)) fit[r.fit as ReviewFit]++; photos += (r.photos || []).length; }
  const votes = fit.small + fit.true + fit.large;
  // A fit verdict needs at least two votes and a clear majority; otherwise say nothing.
  const top = (Object.entries(fit) as [ReviewFit, number][]).sort((a, b) => b[1] - a[1])[0];
  const fitWord = votes >= 2 && top[1] / votes > 0.5 ? FIT_LABEL[top[0]] : '';
  return {count: ok.length, average: ok.length ? Math.round(sum / ok.length * 10) / 10 : 0, stars, fit, fitWord, photos};
}
/** Star average and count per product for cards and the product page header. */
export function summariesByProduct(reviews: any[]): Record<string, {count: number; average: number; fitWord: string}> {
  const by: Record<string, any[]> = {};
  for (const r of reviews) if (r.status === 'Approved' && r.product) (by[r.product] ||= []).push(r);
  return Object.fromEntries(Object.entries(by).map(([id, rs]) => { const s = reviewSummary(rs); return [id, {count: s.count, average: s.average, fitWord: s.fitWord}]; }));
}
/** What shoppers may see of a review. */
export function publicReview(r: any) {
  return {id: r.id, product: r.product, rating: r.rating, fit: r.fit, title: r.title || '', text: r.text, photos: r.photos || [], name: r.name || '4L customer',
    size: r.size || '', colour: r.colour || '', created: r.created, verified: true, reply: r.reply || ''};
}
/** Newest first, with photo reviews lifted to the top when asked. */
export function sortReviews<T extends {created?: string; photos?: string[]; rating?: number}>(list: T[], by: 'newest' | 'photos' | 'high' | 'low' = 'newest'): T[] {
  const time = (r: T) => String(r.created || '');
  return [...list].sort((a, b) => by === 'photos' ? ((b.photos?.length ? 1 : 0) - (a.photos?.length ? 1 : 0)) || time(b).localeCompare(time(a))
    : by === 'high' ? (Number(b.rating) - Number(a.rating)) || time(b).localeCompare(time(a))
      : by === 'low' ? (Number(a.rating) - Number(b.rating)) || time(b).localeCompare(time(a))
        : time(b).localeCompare(time(a)));
}
/** A "runs small/large" review becomes a fit-memory note for that size (true to size teaches nothing). */
export const reviewFitIssue = (fit: string) => fit === 'small' ? {area: 'overall' as const, direction: 'tight' as const} : fit === 'large' ? {area: 'overall' as const, direction: 'loose' as const} : null;

// ---------- 3. Shop the look ----------

export const MAX_LOOK_PERCENT = 50;
export type Look = {id: string; name: string; products: string[]; percent: number; note?: string; image?: string; active?: boolean};
/** Validates an admin-built look. */
export function cleanLook(input: any, productIds: string[]): Omit<Look, 'id'> | string {
  const name = String(input?.name || '').trim().slice(0, 80);
  if (!name) return 'Give the look a name';
  const products = [...new Set((Array.isArray(input?.products) ? input.products : []).map(String).filter(Boolean))] as string[];
  if (products.length < 2 || products.length > 4) return 'A look needs 2 to 4 different pieces';
  const missing = products.find(id => !productIds.includes(id));
  if (missing) return 'Product ' + missing + ' no longer exists';
  const percent = Number(input?.percent ?? 0);
  if (!Number.isFinite(percent) || percent < 0 || percent > MAX_LOOK_PERCENT) return 'The look discount must be between 0 and ' + MAX_LOOK_PERCENT + '%';
  const image = String(input?.image || '').trim();
  return {name, products, percent: Math.round(percent * 10) / 10, note: String(input?.note || '').trim().slice(0, 200), image: /^(https:\/\/|\/api\/media\/)/.test(image) ? image.slice(0, 400) : '', active: input?.active !== false};
}

export type PricedLine = {product: string; price: number; qty: number};
export type LookSaving = {id: string; name: string; sets: number; amount: number};
/**
 * The bundle saving for a basket. Each complete look in the bag (one of every piece) earns
 * the look's percentage off those pieces. Biggest percentage first; a piece is never counted
 * in two looks, and the cheapest units are used so the saving is never overstated.
 * Prices and the result are in the same integer unit (fils on the server).
 */
export function lookDiscount(looks: Look[], lines: PricedLine[]): {discount: number; looks: LookSaving[]} {
  const units: Record<string, number[]> = {};
  for (const l of lines) for (let i = 0; i < Math.max(0, Math.floor(l.qty)); i++) (units[l.product] ||= []).push(l.price);
  Object.values(units).forEach(u => u.sort((a, b) => a - b));
  const applied: LookSaving[] = [];
  const order = looks.filter(l => l.active !== false && l.percent > 0 && l.products.length >= 2).sort((a, b) => b.percent - a.percent || a.id.localeCompare(b.id));
  for (const look of order) {
    const sets = Math.min(...look.products.map(p => units[p]?.length || 0));
    if (!sets) continue;
    let base = 0;
    for (const p of look.products) base += units[p].splice(0, sets).reduce((a, b) => a + b, 0);
    const amount = Math.round(base * look.percent / 100);
    if (amount > 0) applied.push({id: look.id, name: look.name, sets, amount});
  }
  return {discount: applied.reduce((n, x) => n + x.amount, 0), looks: applied};
}
/** Full and bundle price of one of each piece (in the products' own unit). */
export function lookPrice(look: Look, products: any[]) {
  const pieces = look.products.map(id => products.find(p => p.id === id)).filter(Boolean);
  const full = pieces.reduce((n, p) => n + Number(p.price || 0), 0);
  return {pieces, full, price: Math.round(full * (100 - look.percent)) / 100, complete: pieces.length === look.products.length};
}

// ---------- 4. Shoppable videos ----------

export type ShopVideo = {id: string; title: string; url: string; poster?: string; products: string[]; active?: boolean; position?: number};
const VIDEO_URL = /^(https:\/\/|\/api\/media\/)/;
export function cleanVideo(input: any, productIds: string[]): Omit<ShopVideo, 'id'> | string {
  const url = String(input?.url || '').trim(), poster = String(input?.poster || '').trim();
  if (!VIDEO_URL.test(url)) return 'Paste a video link starting with https://';
  const products = [...new Set((Array.isArray(input?.products) ? input.products : []).map(String).filter(Boolean))] as string[];
  if (!products.length || products.length > 6) return 'Tag 1 to 6 pieces shown in the video';
  const missing = products.find(id => !productIds.includes(id));
  if (missing) return 'Product ' + missing + ' no longer exists';
  return {title: String(input?.title || '').trim().slice(0, 80), url: url.slice(0, 500), poster: VIDEO_URL.test(poster) ? poster.slice(0, 500) : '', products,
    active: input?.active !== false, position: Number.isFinite(Number(input?.position)) ? Number(input.position) : 0};
}
/** The reel: admin videos in their set order, then any product that has its own video. */
export function videoFeed(videos: ShopVideo[], products: any[]): ShopVideo[] {
  const live = new Set(products.filter(p => p.published !== false).map(p => p.id));
  const own = videos.filter(v => v.active !== false).map(v => ({...v, products: v.products.filter(id => live.has(id))})).filter(v => v.products.length)
    .sort((a, b) => (a.position || 0) - (b.position || 0));
  const shown = new Set(own.map(v => v.url));
  const fromProducts = products.filter(p => p.published !== false && VIDEO_URL.test(String(p.video || '')) && !shown.has(p.video))
    .map(p => ({id: 'pv-' + p.id, title: p.name, url: String(p.video), poster: String(p.image || ''), products: [p.id]}));
  return [...own, ...fromProducts];
}
