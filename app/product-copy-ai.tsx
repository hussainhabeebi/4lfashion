"use client";
// Admin product editor: "Write with AI" drafts the description, SEO title, SEO description and
// search keywords from the product photo (Cloudflare Workers AI vision model). Staff review the
// draft and apply it; nothing is saved until the product itself is saved.
import {useState} from 'react';
import {Sparkles} from 'lucide-react';

type Copy = {description: string; seoTitle: string; seoDescription: string; keywords: string; colour?: string; fabric?: string; fit?: string; occasion?: string; care?: string};

/** The photo shrunk to 768 px JPEG in the browser; '' if it cannot be read (the server then fetches it). */
async function photoForAi(src: string): Promise<string> {
  if (!src) return '';
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = src;
    await img.decode();
    const k = Math.min(1, 768 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', 0.85);
    return url.length < 1_900_000 ? url : '';
  } catch { return ''; }
}

const LABELS: [keyof Copy, string][] = [['description', 'Description'], ['seoTitle', 'SEO title'], ['seoDescription', 'SEO description'], ['keywords', 'Search keywords'],
  ['colour', 'Colour'], ['fabric', 'Fabric'], ['fit', 'Fit'], ['occasion', 'Occasions'], ['care', 'Care']];

export default function ProductCopyAI({data, notify, onApply}: {data: Record<string, unknown>; notify: (m: string) => void; onApply: (patch: Record<string, string>) => void}) {
  const [busy, setBusy] = useState(false), [draft, setDraft] = useState<{copy: Copy; source: string; usedPhoto: boolean} | null>(null);
  async function write() {
    if (!String(data.name || '').trim()) return notify('Add the product name first.');
    setBusy(true);
    try {
      const image = await photoForAi(String(data.image || ''));
      const r = await fetch('/api/store', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({action: 'productCopy', data, image})});
      const d = await r.json() as {error?: string; copy: Copy; source: string; usedPhoto: boolean};
      if (!r.ok) throw Error(d.error || 'Could not write the copy');
      setDraft(d);
      if (d.source !== 'ai') notify('Workers AI is unavailable, so a basic draft was written from the product fields.');
    } catch (e) { notify(e instanceof Error ? e.message : 'Could not write the copy'); } finally { setBusy(false); }
  }
  // Writing fields (description, SEO, keywords) are replaced; product facts only fill empty fields.
  function apply() {
    if (!draft) return;
    const c = draft.copy, patch: Record<string, string> = {description: c.description, seoTitle: c.seoTitle, seoDescription: c.seoDescription, keywords: c.keywords};
    for (const k of ['colour', 'fabric', 'fit', 'occasion', 'care'] as const) if (c[k] && !String(data[k] || '').trim()) patch[k] = c[k]!;
    onApply(patch); setDraft(null); notify('AI copy applied. Review it, then save the product.');
  }
  return <div className="ai-copy">
    <h4><Sparkles size={15}/> Description & SEO with AI</h4>
    {!draft && <><small>Writes the description, Google title and snippet, and search keywords from the main photo and the fields above.</small>
      <div className="actions"><button type="button" className="primary" disabled={busy} onClick={write}>{busy ? 'Writing…' : 'Write with AI'}</button></div></>}
    {draft && <>
      <small>{draft.source === 'ai' ? (draft.usedPhoto ? 'Written from the photo. Check the details before saving.' : 'Written without the photo (it could not be read).') : 'Basic draft from the product fields.'}</small>
      <dl>{LABELS.filter(([k]) => draft.copy[k]).map(([k, label]) => <div key={k}><dt>{label}{k === 'seoTitle' || k === 'seoDescription' ? ` · ${draft.copy[k]!.length} chars` : ''}</dt><dd>{draft.copy[k]}</dd></div>)}</dl>
      <div className="actions"><button type="button" className="primary" onClick={apply}>Apply to product</button><button type="button" disabled={busy} onClick={write}>{busy ? 'Writing…' : 'Try again'}</button><button type="button" onClick={() => setDraft(null)}>Discard</button></div>
    </>}
  </div>;
}
