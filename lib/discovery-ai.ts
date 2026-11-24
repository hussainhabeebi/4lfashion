// Discovery features on Cloudflare Workers AI:
//  1. Natural-language search  ("red flowy dress with sleeves for summer")
//  2. Personalised feed         (ranked from what the shopper viewed, saved, added and bought)
//  3. Product copy and SEO tags (written from the product photo for the admin)
// Meaning comes from text embeddings (@cf/baai/bge-base-en-v1.5) and the chat/vision models in
// ./workers-ai. Rules make the final call: only real catalogue products are returned, hard limits
// (budget, avoided colours) are enforced in code, and everything still works without the AI binding.
import {aiJson, VISION_MODEL, type AiBinding} from './workers-ai';
import {parseShopQuery} from './qatar';
import {occasionList, allOccasions} from './catalog';

export const EMBED_MODEL = '@cf/baai/bge-base-en-v1.5';

export type DProduct = {id: string; name: string; category?: unknown; colour?: unknown; fabric?: unknown; fit?: unknown; occasion?: unknown; price: number; oldPrice?: unknown;
  tag?: unknown; description?: unknown; keywords?: unknown; care?: unknown; published?: boolean; image?: string; inStock?: boolean};

const low = (v: unknown) => String(v ?? '').toLowerCase().trim();
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const uniq = <T,>(a: T[]) => [...new Set(a)];
export const keywordList = (v: unknown) => uniq(String(v ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));

// ---------- Embeddings ----------

/** The text a product is embedded from. Changing any of these fields re-embeds the product. */
export function productText(p: DProduct) {
  return [p.name, p.category, p.colour && `${p.colour} colour`, p.fabric, p.fit && `${p.fit} fit`, occasionList(p.occasion).join(', '),
    keywordList(p.keywords).join(', '), clip(p.description, 600)].filter(Boolean).join('. ');
}
/** Short stable hash (FNV-1a) used to tell when a stored vector is out of date. */
export function textHash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16);
}
export function cosine(a: number[], b: number[]) {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? d / Math.sqrt(na * nb) : 0;
}
const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('embedding timed out')), ms))]);

/** Embeds texts in batches. Returns null if the model is missing or fails. */
export async function embed(ai: AiBinding | undefined | null, texts: string[]): Promise<number[][] | null> {
  if (!ai || !texts.length) return ai ? [] : null;
  const out: number[][] = [];
  try {
    for (let i = 0; i < texts.length; i += 50) {
      const r = await withTimeout(ai.run(EMBED_MODEL, {text: texts.slice(i, i + 50)}), 15000) as {data?: number[][]};
      if (!Array.isArray(r?.data) || r.data.length !== Math.min(50, texts.length - i)) return null;
      out.push(...r.data);
    }
    return out;
  } catch (e) {
    console.warn('Workers AI embedding failed', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Where product vectors are kept between requests (D1 records in production). */
export type VectorStore = {load(): Promise<Map<string, {h: string; v: number[]}>>; save(entries: {id: string; h: string; v: number[]}[]): Promise<void>};

/**
 * Vectors for every product, embedding only new or changed ones (at most `maxNew` per call,
 * so a big catalogue fills in over a few requests). Returns null when nothing can be embedded.
 */
export async function productVectors(ai: AiBinding | undefined, products: DProduct[], store: VectorStore, maxNew = 100) {
  if (!ai) return null;
  const saved = await store.load(), out = new Map<string, number[]>(), stale: {p: DProduct; h: string; t: string}[] = [];
  for (const p of products) {
    const t = productText(p), h = textHash(t), s = saved.get(p.id);
    if (s && s.h === h) out.set(p.id, s.v); else stale.push({p, h, t});
  }
  if (stale.length) {
    const batch = stale.slice(0, maxNew), vs = await embed(ai, batch.map(x => x.t));
    if (vs) {
      const entries = batch.map((x, i) => ({id: x.p.id, h: x.h, v: vs[i].map(n => Math.round(n * 1e4) / 1e4)}));
      await store.save(entries);
      for (const e of entries) out.set(e.id, e.v);
    }
  }
  return out.size ? out : null;
}

// ---------- 1. Natural-language search ----------

export type SearchFilters = {categories: string[]; colours: string[]; avoidColours: string[]; occasions: string[]; fabrics: string[]; fits: string[]; maxPrice: number; minPrice: number; terms: string[]};
export type SearchHit = {id: string; score: number; match: string[]};

const STOP = new Set('a an and the for with in on of to me my i im i\'m want need looking something some show find under below over above less than more qar qr riyal riyals budget please any that this is are be it its or no not without avoid dont don\'t'.split(' '));
const COLOUR_FAMILY: Record<string, string[]> = {
  red: ['red', 'wine', 'maroon', 'rose', 'crimson', 'burgundy'], pink: ['pink', 'rose', 'blush', 'peach'], white: ['white', 'ivory', 'cream', 'off-white'],
  ivory: ['ivory', 'cream', 'white', 'off-white'], blue: ['blue', 'navy', 'teal', 'sky'], green: ['green', 'sage', 'mint', 'olive', 'teal'],
  yellow: ['yellow', 'gold', 'mustard'], gold: ['gold', 'mustard', 'yellow'], purple: ['purple', 'lilac', 'lavender', 'plum'], black: ['black', 'charcoal'],
  brown: ['brown', 'beige', 'tan', 'camel'], orange: ['orange', 'peach', 'rust'], grey: ['grey', 'gray', 'silver'],
};
/** A colour the shopper asked for matches the product colour or its family ("red" finds Wine and Maroon). */
export function colourMatches(want: string, colour: unknown) {
  const c = low(colour), w = low(want);
  if (!c || !w) return false;
  if (c.includes(w) || w.includes(c)) return true;
  return (COLOUR_FAMILY[w] || []).some(x => c.includes(x));
}
// Words that describe a garment but are not product fields; matched against name, description and keywords.
const DRESS_WORDS: [RegExp, string][] = [[/\bdress(es)?\b|\bgown/, 'Occasion wear'], [/\banarkali/, 'Occasion wear'], [/\bkurt(a|i|is|as)\b|\btunic/, 'Kurtas & sets'],
  [/\bsalwar|\bchuridar|\bpalazzo|\bsharara/, 'Salwar suits'], [/\bco-?ords?\b|\blounge/, 'Everyday essentials']];

/** Reads a search without the model: catalogue vocabulary plus the homepage stylist's parser. */
export function parseSearchFallback(q: string, products: DProduct[]): SearchFilters {
  const t = ` ${low(q)} `, s = parseShopQuery(q);
  const vocab = (f: keyof DProduct) => uniq(products.map(p => String(p[f] ?? '').trim()).filter(Boolean));
  const categories = uniq([...s.categories, ...DRESS_WORDS.filter(([r]) => r.test(t)).map(([, c]) => c)]).filter(c => vocab('category').includes(c));
  const fabrics = vocab('fabric').filter(f => t.includes(' ' + low(f).split(' ')[0]));
  const fits = vocab('fit').filter(f => new RegExp(`\\b${low(f)}\\b`).test(t) || (low(f) === 'flared' && /\bflow(y|ing)?\b|\bflare/.test(t)) || (low(f) === 'relaxed' && /\bloose\b|\bcomfy\b|\beasy\b/.test(t)));
  const occasions = uniq([...s.occasions, ...products.flatMap(p => occasionList(p.occasion)).filter(o => t.includes(' ' + low(o)))]);
  const min = t.match(/(?:over|above|more than|from|at least)\s*(?:qar|qr)?\s*(\d{2,5})/);
  const terms = uniq(low(q).replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)));
  return {categories, colours: s.colours, avoidColours: s.avoid, occasions, fabrics, fits, maxPrice: s.budget || 0, minPrice: min ? Number(min[1]) : 0, terms};
}

const SEARCH_SCHEMA = {type: 'object', properties: {
  categories: {type: 'array', items: {type: 'string'}}, colours: {type: 'array', items: {type: 'string'}}, avoidColours: {type: 'array', items: {type: 'string'}},
  occasions: {type: 'array', items: {type: 'string'}}, fabrics: {type: 'array', items: {type: 'string'}}, fits: {type: 'array', items: {type: 'string'}},
  maxPrice: {type: 'number'}, minPrice: {type: 'number'}, terms: {type: 'array', items: {type: 'string'}}, rewrite: {type: 'string'}}, required: ['categories', 'colours', 'terms']};

/** Keeps only filters that exist in the catalogue (the model cannot invent categories or fabrics). */
export function sanitizeFilters(raw: unknown, products: DProduct[], fallback: SearchFilters): SearchFilters {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const list = (v: unknown, n = 6) => (Array.isArray(v) ? v : []).map(x => clip(x, 40)).filter(Boolean).slice(0, n);
  const pick = (v: unknown, field: keyof DProduct, multi = false) => {
    const known = uniq(products.flatMap(p => multi ? occasionList(p[field]) : [String(p[field] ?? '').trim()]).filter(Boolean));
    return uniq(list(v).map(x => known.find(k => low(k) === low(x))).filter(Boolean) as string[]);
  };
  const price = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < 100000 ? Math.round(n) : 0; };
  const colours = uniq(list(r.colours).map(low)), avoid = uniq(list(r.avoidColours).map(low)).filter(c => !colours.includes(c));
  return {
    categories: uniq([...pick(r.categories, 'category'), ...fallback.categories]),
    colours: colours.length ? colours : fallback.colours, avoidColours: uniq([...avoid, ...fallback.avoidColours]),
    occasions: uniq([...pick(r.occasions, 'occasion', true), ...fallback.occasions]), fabrics: uniq([...pick(r.fabrics, 'fabric'), ...fallback.fabrics]),
    fits: uniq([...pick(r.fits, 'fit'), ...fallback.fits]),
    maxPrice: price(r.maxPrice) || fallback.maxPrice, minPrice: price(r.minPrice) || fallback.minPrice,
    terms: uniq([...list(r.terms, 10).map(low), ...fallback.terms]).slice(0, 12),
  };
}

/**
 * Hybrid ranking: meaning (cosine to the query vector) plus attribute and keyword matches.
 * Budget and avoided colours are hard limits; everything else only changes the order.
 */
export function rankSearch(products: DProduct[], f: SearchFilters, qVec: number[] | null, vectors: Map<string, number[]> | null, limit = 48): SearchHit[] {
  const hits: SearchHit[] = [];
  for (const p of products) {
    if (p.published === false) continue;
    if (f.maxPrice && p.price > f.maxPrice) continue;
    if (f.minPrice && p.price < f.minPrice) continue;
    if (f.avoidColours.some(c => colourMatches(c, p.colour))) continue;
    const match: string[] = [];
    let score = 0;
    if (f.categories.includes(String(p.category))) { score += 2.5; match.push(String(p.category)); }
    const col = f.colours.find(c => colourMatches(c, p.colour));
    if (col) { score += 2.5; match.push(String(p.colour)); } else if (f.colours.length) score -= 1;
    const occ = occasionList(p.occasion).filter(o => f.occasions.includes(o));
    if (occ.length) { score += 2; match.push(...occ); }
    if (f.fabrics.includes(String(p.fabric))) { score += 1.5; match.push(String(p.fabric)); }
    if (f.fits.includes(String(p.fit))) { score += 1; match.push(String(p.fit) + ' fit'); }
    const text = low([p.name, p.category, p.colour, p.fabric, p.fit, p.occasion, p.tag, keywordList(p.keywords).join(' '), p.description].join(' '));
    const termHits = f.terms.filter(w => text.includes(w.replace(/(es|s)$/, '')));
    score += Math.min(3, termHits.length * 0.75);
    const v = vectors?.get(p.id), sim = qVec && v ? cosine(qVec, v) : 0;
    // bge similarities for related text sit around 0.55–0.85; stretch that range into points.
    if (sim) score += Math.max(0, sim - 0.45) * 12;
    if (p.inStock === false) score -= 2;
    if (score > (qVec ? 1.2 : 0.4)) hits.push({id: p.id, score: Math.round(score * 100) / 100, match: uniq(match).slice(0, 3)});
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

export async function smartSearch(ai: AiBinding | undefined, q: string, products: DProduct[], store: VectorStore) {
  const query = clip(q, 200), base = parseSearchFallback(query, products);
  const vocab = (f: keyof DProduct, multi = false) => uniq(products.flatMap(p => multi ? occasionList(p[f]) : [String(p[f] ?? '')]).filter(Boolean)).join(', ');
  const [reply, vectors] = await Promise.all([
    aiJson(ai, {schema: SEARCH_SCHEMA, maxTokens: 300, timeoutMs: 8000,
      system: 'You turn a shopper\'s search on a modest-fashion store in Doha (kurtas, salwar suits, anarkalis, occasion wear) into filters. '
        + `Use ONLY these values. categories: ${vocab('category')}. occasions: ${vocab('occasion', true)}. fabrics: ${vocab('fabric')}. fits: ${vocab('fit')}. `
        + 'colours = plain colour words they want (e.g. red, ivory); avoidColours = colours they rule out. "Flowy" means a Flared or Relaxed fit; a "dress" is usually Occasion wear or an anarkali here. '
        + 'Summer or hot weather suggests breathable fabrics (cotton, linen, chanderi). maxPrice/minPrice in QAR, 0 if not given. '
        + 'terms = 2-6 single descriptive words that should appear in a matching product (sleeves, embroidered, printed). rewrite = the search as a short product description. Leave lists empty when unsure.',
      user: `Search: """${query}"""`}),
    productVectors(ai, products, store),
  ]);
  const filters = reply ? sanitizeFilters(reply, products, base) : base;
  let qVec: number[] | null = null;
  if (vectors) qVec = (await embed(ai, [clip(reply?.rewrite, 200) ? `${query}. ${clip(reply?.rewrite, 200)}` : query]))?.[0] || null;
  let results = rankSearch(products, filters, qVec, vectors);
  // Too strict? Relax the soft attributes but keep budget and avoided colours.
  if (results.length < 3) results = rankSearch(products, {...filters, categories: [], fabrics: [], fits: [], colours: filters.colours}, qVec, vectors);
  return {query, filters, results, source: reply || qVec ? 'ai' as const : 'rules' as const};
}

// ---------- 2. Personalised feed ----------

export type FeedSignals = {viewed?: string[]; saved?: string[]; cart?: string[]; purchased?: string[]; searches?: string[]};
export type FeedPick = {id: string; why: string; score: number};

function overlap(a: DProduct, b: DProduct) {
  let n = 0;
  if (low(a.category) && low(a.category) === low(b.category)) n += 3;
  if (low(a.colour) && low(a.colour) === low(b.colour)) n += 2;
  if (low(a.fabric) && low(a.fabric) === low(b.fabric)) n += 2;
  n += 2 * occasionList(a.occasion).filter(o => occasionList(b.occasion).includes(o)).length;
  if (low(a.fit) && low(a.fit) === low(b.fit)) n += 1;
  const pa = a.price || 0, pb = b.price || 0;
  if (pa && pb && Math.abs(pa - pb) / Math.max(pa, pb) < 0.25) n += 1;
  return n / 12;
}
function because(seed: DProduct, p: DProduct, verb: string) {
  const same: string[] = [];
  if (low(seed.fabric) && low(seed.fabric) === low(p.fabric)) same.push(low(p.fabric));
  if (low(seed.colour) && low(seed.colour) === low(p.colour)) same.push(low(p.colour) + ' tones');
  const occ = occasionList(seed.occasion).find(o => occasionList(p.occasion).includes(o));
  if (occ) same.push(occ + '-ready');
  if (!same.length && low(seed.category) === low(p.category)) same.push('the same ' + low(p.category).replace(/s$/, '').replace(' & set', ''));
  if (!same.length) same.push('a similar feel');
  return `Because you ${verb} ${seed.name} · ${same.slice(0, 2).join(', ')}`;
}

/**
 * Orders the whole catalogue for one shopper. Purchases weigh most, then the bag, the wishlist and
 * recent views (newer views count more). With vectors, likeness is the cosine to each seed blended
 * with attribute overlap; without them, overlap alone. A light diversity pass keeps one category
 * from filling the top of the feed. Returns an empty order when there are no signals.
 */
export function rankFeed(products: DProduct[], sig: FeedSignals, vectors: Map<string, number[]> | null, n = 8): {order: string[]; picks: FeedPick[]} {
  const live = products.filter(p => p.published !== false), byId = new Map(live.map(p => [p.id, p]));
  const seeds: {p: DProduct; w: number; verb: string}[] = [], seen = new Set<string>();
  const add = (ids: string[] | undefined, w: (i: number) => number, verb: string, max = 12) =>
    (ids || []).slice(0, max).forEach((id, i) => { const p = byId.get(id); if (p && !seen.has(id)) { seen.add(id); seeds.push({p, w: w(i), verb}); } });
  add(sig.purchased, () => 4, 'bought'); add(sig.cart, () => 3, 'added'); add(sig.saved, () => 2.5, 'saved');
  add(sig.viewed, i => Math.max(0.4, 1.6 - i * 0.12), 'viewed');
  if (!seeds.length) return {order: [], picks: []};
  const owned = new Set([...(sig.purchased || []), ...(sig.cart || []), ...(sig.saved || [])]);
  const viewed = new Set(sig.viewed || []);
  const totalW = seeds.reduce((s, x) => s + x.w, 0);
  const scored = live.map(p => {
    let score = 0, best = seeds[0], bestScore = -1;
    for (const seed of seeds) {
      if (seed.p.id === p.id) continue;
      const a = vectors?.get(seed.p.id), b = vectors?.get(p.id);
      const like = a && b ? 0.65 * Math.max(0, (cosine(a, b) - 0.5) * 2) + 0.35 * overlap(seed.p, p) : overlap(seed.p, p);
      score += like * seed.w;
      if (like * seed.w > bestScore) { bestScore = like * seed.w; best = seed; }
    }
    score /= totalW;
    if (owned.has(p.id)) score *= 0.15; else if (viewed.has(p.id)) score *= 0.7;
    if (p.inStock === false) score *= 0.3;
    return {p, score, why: because(best.p, p, best.verb)};
  }).sort((a, b) => b.score - a.score || a.p.price - b.p.price);
  // Diversity: within the leading block, a category already shown twice waits its turn.
  const head: typeof scored = [], rest = [...scored], perCat = new Map<string, number>();
  while (rest.length && head.length < Math.min(16, scored.length)) {
    const i = rest.findIndex(x => (perCat.get(low(x.p.category)) || 0) < 2), take = rest.splice(i < 0 ? 0 : i, 1)[0];
    perCat.set(low(take.p.category), (perCat.get(low(take.p.category)) || 0) + 1);
    head.push(take);
  }
  const order = [...head, ...rest].map(x => x.p.id);
  const picks = [...head, ...rest].filter(x => !owned.has(x.p.id) && x.p.inStock !== false && x.score > 0.05).slice(0, n).map(x => ({id: x.p.id, why: x.why, score: Math.round(x.score * 1000) / 1000}));
  return {order, picks};
}

export async function personalFeed(ai: AiBinding | undefined, products: DProduct[], sig: FeedSignals, store: VectorStore) {
  const vectors = await productVectors(ai, products, store);
  return {...rankFeed(products, sig, vectors), source: vectors ? 'ai' as const : 'rules' as const};
}

/** Cleans signals sent by the browser: known ids only, de-duplicated, capped. */
export function cleanSignals(raw: unknown, known: Set<string>): FeedSignals {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ids = (v: unknown, n = 20) => uniq((Array.isArray(v) ? v : []).map(String).filter(id => known.has(id))).slice(0, n);
  return {viewed: ids(r.viewed, 20), saved: ids(r.saved, 30), cart: ids(r.cart, 20)};
}

// ---------- 3. Product descriptions and SEO tags ----------

export const knownOccasions = (products: DProduct[]) => allOccasions(products);

const COPY_SCHEMA = {type: 'object', properties: {
  description: {type: 'string'}, seoTitle: {type: 'string'}, seoDescription: {type: 'string'}, keywords: {type: 'array', items: {type: 'string'}},
  colour: {type: 'string'}, fabric: {type: 'string'}, fit: {type: 'string'}, occasions: {type: 'array', items: {type: 'string'}}, care: {type: 'string'}},
  required: ['description', 'seoTitle', 'seoDescription', 'keywords']};

export type ProductCopy = {description: string; seoTitle: string; seoDescription: string; keywords: string; colour?: string; fabric?: string; fit?: string; occasion?: string; care?: string};
const FITS = ['Fitted', 'Regular', 'Relaxed', 'Flared', 'Oversized'];
const shorten = (s: string, n: number) => s.length <= n ? s : s.slice(0, n - 1).replace(/[\s,;:–-]+\S*$/, '') + '…';

/** Validates the model's copy: lengths that suit search results, no invented prices, tidy keywords. */
export function sanitizeCopy(raw: unknown, p: DProduct, knownOccasions: string[]): ProductCopy | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const noPrice = (s: string) => s.replace(/\b(?:QAR|QR|riyals?)\s*\d[\d,.]*|\d[\d,.]*\s*(?:QAR|QR|riyals?)\b/gi, '').replace(/\s{2,}/g, ' ').trim();
  const description = noPrice(String(r.description ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()).slice(0, 1200);
  if (description.length < 40) return null;
  const brand = ' | 4L Fashion Doha';
  let seoTitle = clip(noPrice(String(r.seoTitle ?? '')), 120).replace(/\s*\|\s*4L.*$/i, '');
  if (!seoTitle) seoTitle = p.name;
  seoTitle = shorten(seoTitle, 60 - brand.length) + brand;
  const seoDescription = shorten(clip(noPrice(String(r.seoDescription ?? '')), 300) || shorten(description.replace(/\n+/g, ' '), 155), 155);
  const keywords = uniq((Array.isArray(r.keywords) ? r.keywords : String(r.keywords ?? '').split(','))
    .map(k => clip(k, 40).toLowerCase().replace(/[^a-z0-9\s&'-]/g, '').trim()).filter(k => k.length > 1)).slice(0, 12).join(', ');
  const fit = FITS.find(f => low(f) === low(r.fit));
  const occasion = uniq((Array.isArray(r.occasions) ? r.occasions : []).map(o => knownOccasions.find(k => low(k) === low(o))).filter(Boolean) as string[]).join(', ');
  const word = (v: unknown) => { const s = clip(v, 30); return /^[A-Za-z][A-Za-z\s-]*$/.test(s) ? s.replace(/\b\w/g, c => c.toUpperCase()) : undefined; };
  return {description, seoTitle, seoDescription, keywords, colour: word(r.colour), fabric: word(r.fabric), fit, occasion: occasion || undefined, care: clip(r.care, 200) || undefined};
}

/** Copy written without the model, from the product fields alone (used when AI is unavailable). */
export function copyFallback(p: DProduct): ProductCopy {
  const colour = low(p.colour), fabric = low(p.fabric), occ = occasionList(p.occasion), cat = String(p.category || 'piece').replace(/s$/, '').replace(' & set', '').toLowerCase();
  const description = `${p.name} is a ${p.fit ? low(p.fit) + ', ' : ''}${[colour, fabric].filter(Boolean).join(' ')} ${cat} from 4L Fashion, Doha. `
    + `${occ.length ? `Made for ${occ.join(' and ').toLowerCase()} dressing, it` : 'It'} pairs comfort with a considered, modest silhouette.`;
  return {description, seoTitle: shorten(`${p.name}${colour ? ' in ' + p.colour : ''}`, 41) + ' | 4L Fashion Doha', seoDescription: shorten(description, 155),
    keywords: uniq([colour && `${colour} ${cat}`, fabric && `${fabric} ${cat}`, ...occ.map(o => `${o.toLowerCase()} outfit`), `${cat} doha`, 'modest fashion qatar'].filter(Boolean) as string[]).join(', ')};
}

export async function writeProductCopy(ai: AiBinding | undefined, image: string | null, p: DProduct, knownOccasions: string[]) {
  const facts = [`Name: ${p.name}`, p.category && `Category: ${p.category}`, p.colour && `Colour: ${p.colour}`, p.fabric && `Fabric: ${p.fabric}`, p.fit && `Fit: ${p.fit}`,
    occasionList(p.occasion).length && `Occasions: ${occasionList(p.occasion).join(', ')}`, clip(p.description, 400) && `Staff notes: ${clip(p.description, 400)}`].filter(Boolean).join('\n');
  const system = 'You write product copy for 4L Fashion, a modest-fashion boutique on Old Airport Street, Doha, Qatar (kurtas, salwar suits, anarkalis, Kerala and South Asian occasion wear). '
    + 'Describe ONLY what you can see in the photo and the facts given: silhouette, neckline, sleeves, length, embroidery or print, colour, how it moves. Never invent fabric content, measurements, prices or offers. '
    + 'description = 2 short paragraphs (70-120 words in total), warm and specific, with one line on how to style or where to wear it in Doha. '
    + 'seoTitle = up to 45 characters naming the colour and garment type (no brand). seoDescription = one sentence, 120-155 characters, for Google results. '
    + `keywords = 6-10 lowercase search phrases shoppers would type (e.g. "ivory chikankari kurta", "eid outfit doha"). occasions = any of: ${knownOccasions.join(', ')}. `
    + `fit = one of ${FITS.join(', ')}. colour and fabric = one or two words, only if clear. care = one short care line, only if the fabric is known.`;
  const user = image ? [{type: 'text' as const, text: `Write the copy for this product.\n${facts}`}, {type: 'image_url' as const, image_url: {url: image}}] : `Write the copy for this product (no photo available).\n${facts}`;
  const reply = await aiJson(ai, {model: image ? VISION_MODEL : undefined, system, user, schema: COPY_SCHEMA, maxTokens: 700, timeoutMs: 30000});
  const copy = reply ? sanitizeCopy(reply, p, knownOccasions) : null;
  return copy ? {copy, source: 'ai' as const, usedPhoto: !!image} : {copy: copyFallback(p), source: 'rules' as const, usedPhoto: false};
}
