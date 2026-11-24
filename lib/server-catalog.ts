import {env} from 'cloudflare:workers';
import {initialSettings, products as samples, withCurrentPolicies} from './catalog';
import {thumb} from './media';

// The public catalog, read on the server so the first HTML already contains the
// products: phones can start downloading photos before any JavaScript has run.
// Mirrors the public part of GET /api/store?action=catalog (signed-in details stay client-side).
export type PublicCatalog = {products: Record<string, unknown>[]; variants: Record<string, unknown>[]; settings: Record<string, unknown>; seeded: boolean};
type Row = {id: string; data: string; owner: string | null; created: string};

export async function publicCatalog(): Promise<PublicCatalog | null> {
  const db = (env as unknown as {DB?: D1Database}).DB;
  if (!db) return null;
  try {
    const rows = (r: D1Result<Row>) => r.results.map(x => ({...JSON.parse(x.data), id: x.id, owner: x.owner, created: x.created}));
    const [ps, vs, st, init] = await Promise.all([
      db.prepare("SELECT * FROM records WHERE kind='product' ORDER BY created DESC").all<Row>(),
      db.prepare('SELECT * FROM variants').all<Record<string, unknown>>(),
      db.prepare("SELECT * FROM records WHERE kind='settings' ORDER BY created DESC").all<Row>(),
      db.prepare("SELECT id FROM records WHERE id='store-initialized'").first(),
    ]);
    const products = rows(ps);
    return {products, variants: vs.results, settings: withCurrentPolicies(rows(st)[0] || initialSettings), seeded: products.length > 0 || !!init};
  } catch { return null; }
}

// Phones (not tablets) get the lightweight mobile layout.
export const isPhone = (ua: string) => /Mobi|Android|iPhone|iPod/i.test(ua) && !/iPad|Tablet/i.test(ua);

// The two photos the homepage grid shows first (same order the storefront uses:
// published pieces, newest first, samples until the store has products).
export function leadImages(c: PublicCatalog | null) {
  if (!c) return [];
  const list = (c.products.length || c.seeded ? c.products : samples as unknown as Record<string, unknown>[])
    .filter(p => p.category !== 'Sarees' && p.published !== false);
  return list.slice(0, 2).map(p => String(p.image || '')).filter(Boolean).map(thumb);
}

// Search-engine details for one product page: hand-written or AI-written SEO fields first,
// then the product's own name and description. Also a schema.org Product for rich results.
export function productSeo(c: PublicCatalog | null, id: string) {
  const p = c?.products.find(x => x.id === id && x.published !== false && x.category !== 'Sarees');
  if (!p) return null;
  const text = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const name = text(p.name, 120), title = text(p.seoTitle, 70) || `${name} | 4L Fashion Doha`;
  const description = text(p.seoDescription, 160) || text(p.description, 160) || `${name} from 4L Fashion, Old Airport Street, Doha.`;
  const base = String((env as unknown as {APP_URL?: string}).APP_URL || '').replace(/\/+$/, '');
  const image = String(p.image || ''), path = base + '/products/' + encodeURIComponent(id);
  const stock = (c!.variants as {product?: unknown; stock?: unknown}[]).some(v => v.product === id && Number(v.stock) > 0);
  const keywords = String(p.keywords || '').split(',').map(k => k.trim()).filter(Boolean);
  const jsonLd = {'@context': 'https://schema.org', '@type': 'Product', name, description: text(p.description, 1000) || description, image: image ? [image] : undefined,
    sku: text(p.code, 40) || undefined, brand: {'@type': 'Brand', name: text(p.brand, 60) || '4L Fashion'}, color: text(p.colour, 40) || undefined, material: text(p.fabric, 40) || undefined,
    keywords: keywords.join(', ') || undefined,
    offers: {'@type': 'Offer', priceCurrency: String(c!.settings.currency || 'QAR'), price: Number(p.price) || 0, url: path, availability: stock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock'}};
  return {title, description, keywords, image, path, jsonLd};
}
