"use client";
import {useState} from 'react';
import {ArrowLeft, ArrowRight, ImagePlus, Plus, Star, Trash2, X} from 'lucide-react';
import {SIZES, swatchColour, parseColourImages, retiredColours, splitPhotos} from '../lib/catalog';
import {photoList, upload} from './product-photos';

// Product editor section: the same dress in several colours under one listing.
// Each colour has its own photos (several: front, back, close-up…) and its own stock for every size.
const MAX_COLOUR_PHOTOS = 6, TYPES = ['image/jpeg', 'image/png', 'image/webp'];
type Variant = {id?: string; colour?: string; size: string; stock: number; barcode?: string};
type Patch = {variants?: Variant[]; data?: Record<string, unknown>; removeVariants?: string[]};

export default function ColourVariants({data, variants, removed, onChange, notify}: {
  data: Record<string, unknown>; variants: Variant[]; removed: string[];
  onChange: (patch: Patch) => void; notify: (m: string) => void;
}) {
  const main = String(data.colour || '').trim();
  const images = parseColourImages(data.colourImages);
  const photos = photoList(String(data.image || ''), String(data.gallery || ''));
  const colourOf = (v: Variant) => String(v.colour || main).trim();
  const colours = [...new Set([main, ...variants.map(colourOf)])].filter(c => c && variants.some(v => colourOf(v) === c));
  const [name, setName] = useState(''), [busy, setBusy] = useState('');
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const setImages = (next: Record<string, string>) => JSON.stringify(Object.fromEntries(Object.entries(next).filter(([, u]) => u)));
  const own = (c: string) => splitPhotos(images[c]);
  // Saves one colour's photo list (first photo is the one shown on swatches and cards).
  const setPhotos = (c: string, list: string[]) => onChange({data: {colourImages: setImages({...images, [c]: splitPhotos(list.join(',')).join(',')})}});

  function addColour() {
    const c = name.trim().replace(/\s+/g, ' ');
    if (!c) return notify('Enter a colour name, e.g. Navy');
    if (colours.some(x => same(x, c))) return notify(c + ' is already listed');
    const rows = SIZES.map(size => ({size, colour: c, stock: 0}));
    onChange({variants: [...variants, ...rows], data: {retiredColours: retiredColours(data).filter(x => !same(x, c))}});
    setName('');
  }

  function rename(from: string, to: string) {
    const c = to.trim().replace(/\s+/g, ' ');
    if (!c || c === from) return false;
    if (colours.some(x => x !== from && same(x, c))) { notify(c + ' is already listed'); return false; }
    const nextImages = {...images}; if (nextImages[from] !== undefined) { nextImages[c] = nextImages[from]; delete nextImages[from]; }
    onChange({
      variants: variants.map(v => colourOf(v) === from ? {...v, colour: c} : v),
      data: {colourImages: setImages(nextImages), ...(from === main ? {colour: c} : {})},
    });
    return true;
  }

  function remove(c: string) {
    if (c === main) return;
    const gone = variants.filter(v => colourOf(v) === c);
    if (gone.some(v => v.stock > 0) && !confirm('Remove ' + c + '? Its remaining stock will be cleared.')) return;
    const nextImages = {...images}; delete nextImages[c];
    onChange({
      variants: variants.filter(v => colourOf(v) !== c),
      removeVariants: [...removed, ...gone.map(v => v.id).filter((x): x is string => !!x)],
      data: {colourImages: setImages(nextImages), retiredColours: [...new Set([...retiredColours(data), c])]},
    });
  }

  function makeMain(c: string) {
    // The main colour is shown first on the shop page and in search filters, and its
    // photos are the product photos. The old main colour keeps its photos as its own set.
    const next = own(c), keep = {...images};
    if (!keep[main] && photos.length) keep[main] = photos.join(',');
    if (next.length) delete keep[c];
    onChange({data: {colour: c, colourImages: setImages(keep), ...(next.length ? {image: next[0], gallery: next.slice(1).join(',')} : {})}});
  }

  async function uploadPhotos(c: string, files: File[]) {
    if (!files.length) return;
    const valid = files.filter(f => TYPES.includes(f.type) && f.size <= 8 * 1024 * 1024);
    if (valid.length < files.length) notify('Some files were skipped: use JPEG, PNG or WebP under 8 MB.');
    const current = own(c), chosen = valid.slice(0, Math.max(0, MAX_COLOUR_PHOTOS - current.length));
    if (valid.length > chosen.length) notify('Each colour can have up to ' + MAX_COLOUR_PHOTOS + ' photos.');
    if (!chosen.length) return;
    const urls: string[] = []; let failed = 0;
    for (let i = 0; i < chosen.length; i++) {
      setBusy(c + ':' + (i + 1) + '/' + chosen.length);
      try { urls.push(await upload(chosen[i])); } catch { failed++; }
    }
    setBusy('');
    if (urls.length) setPhotos(c, [...current, ...urls]);
    notify(failed ? urls.length + ' uploaded, ' + failed + ' failed. Try the failed photos again.' : c + ': ' + urls.length + (urls.length === 1 ? ' photo' : ' photos') + ' uploaded');
  }

  function movePhoto(c: string, i: number, to: number) {
    const l = own(c); const [x] = l.splice(i, 1); l.splice(to, 0, x); setPhotos(c, l);
  }

  const setStock = (c: string, size: string, stock: number) =>
    onChange({variants: variants.map(v => colourOf(v) === c && v.size === size ? {...v, stock} : v)});

  return <div className="colour-variants">
    <div className="between"><h3>Colour variations</h3><small className="muted">{colours.length} {colours.length === 1 ? 'colour' : 'colours'} · one listing</small></div>
    <p className="muted">Sell the same dress in different colours under this one product. Each colour gets its own set of photos (add 2–3: front, back, close-up) and stock for every size. Customers pick the colour on the product page.</p>
    {colours.map((c, i) => {
      const rows = variants.filter(v => colourOf(v) === c), total = rows.reduce((n, v) => n + (Number(v.stock) || 0), 0);
      const list = own(c), usesProduct = !list.length && c === main;
      const shown = usesProduct ? photos : list, photo = shown[0] || '';
      const uploading = busy.startsWith(c + ':') ? 'Uploading ' + busy.slice(c.length + 1) + '…' : '';
      const fromProduct = photos.filter(p => !list.includes(p));
      return <div className="colour-card" key={i}>
        <div className="colour-card-head">
          <div className="colour-photo">{photo ? <img src={photo} alt={c + ' photo'}/> : <span style={{background: swatchColour(c)}}/>}</div>
          <div className="colour-name">
            <NameInput key={c} value={c} onCommit={to => rename(c, to)}/>
            <small className="muted">{c === main ? 'Main colour · ' : ''}{total} in stock · {usesProduct ? 'uses product photos' : list.length + (list.length === 1 ? ' photo' : ' photos')}</small>
          </div>
          <div className="colour-actions">
            {c !== main && <button type="button" className="text-link" onClick={() => makeMain(c)}><Star size={12}/> Make main</button>}
            {c !== main && <button type="button" className="text-link danger" onClick={() => remove(c)}><Trash2 size={12}/> Remove</button>}
          </div>
        </div>
        {list.length > 0 && <div className="colour-gallery">{list.map((src, j) =>
          <figure key={src} className={j === 0 ? 'main' : ''}>
            <img src={src} alt={c + ' photo ' + (j + 1)}/>
            {j === 0 && <span className="photo-badge">First</span>}
            <button type="button" className="photo-remove" title="Remove photo" aria-label={'Remove ' + c + ' photo ' + (j + 1)} onClick={() => setPhotos(c, list.filter((_, k) => k !== j))}><X size={12}/></button>
            <div className="photo-order">
              <button type="button" aria-label="Move left" disabled={j === 0} onClick={() => movePhoto(c, j, j - 1)}><ArrowLeft size={12}/></button>
              <button type="button" aria-label="Move right" disabled={j === list.length - 1} onClick={() => movePhoto(c, j, j + 1)}><ArrowRight size={12}/></button>
            </div>
          </figure>)}</div>}
        {usesProduct && <p className="muted colour-photo-note">The main colour shows the product photos above. Add photos here only if you want a separate set for {c}.</p>}
        {!usesProduct && list.length < 2 && <p className="colour-photo-note hint">Add 2–3 photos of {c} (front, back, close-up) so customers can see it properly.</p>}
        <div className="colour-photo-pick">
          <label className={'outline colour-upload' + (list.length >= MAX_COLOUR_PHOTOS ? ' disabled' : '')}><ImagePlus size={14}/>{uploading || (list.length ? 'Add more photos' : 'Upload photos')}
            <input type="file" multiple accept={TYPES.join(',')} disabled={!!busy || list.length >= MAX_COLOUR_PHOTOS} aria-label={'Upload ' + c + ' photos'}
              onChange={e => { const f = Array.from(e.target.files || []); e.target.value = ''; uploadPhotos(c, f); }}/></label>
          {fromProduct.length > 0 && list.length < MAX_COLOUR_PHOTOS && <select aria-label={'Add product photo to ' + c} value="" onChange={e => { if (e.target.value) setPhotos(c, [...list, e.target.value]); }}>
            <option value="">Add from product photos…</option>
            {fromProduct.map(p => <option key={p} value={p}>Product photo {photos.indexOf(p) + 1}</option>)}
          </select>}
          <small className="muted">{list.length}/{MAX_COLOUR_PHOTOS} · select several at once</small>
        </div>
        <div className="colour-sizes">{rows.map(v => <label key={v.size}>{v.size}
          <input type="number" min="0" required aria-label={c + ' ' + v.size + ' stock'} value={v.stock} onChange={e => setStock(c, v.size, Math.max(0, Math.floor(Number(e.target.value) || 0)))}/></label>)}</div>
      </div>;
    })}
    <div className="colour-add">
      <input aria-label="New colour name" placeholder="Add another colour, e.g. Navy" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addColour(); } }}/>
      <button type="button" className="outline" onClick={addColour}><Plus size={15}/>Add colour</button>
    </div>
  </div>;
}

// Colour names are edited locally and applied when the field loses focus or on Enter,
// so typing does not reshuffle the colour list.
function NameInput({value, onCommit}: {value: string; onCommit: (v: string) => boolean}) {
  const [draft, setDraft] = useState(value);
  return <label>Colour name<input aria-label="Colour name" value={draft} onChange={e => setDraft(e.target.value)}
    onBlur={() => { if (!onCommit(draft)) setDraft(value); }}
    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}/></label>;
}
