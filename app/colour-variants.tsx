"use client";
import {useState} from 'react';
import {Plus, Star, Trash2} from 'lucide-react';
import {SIZES, swatchColour, colourPhotoSets, retiredColours} from '../lib/catalog';
import ProductPhotos, {photoList} from './product-photos';

// Product editor section: the same dress in several colours under one listing.
// Each colour has its own photo set (2–3 photos recommended) and its own stock for every size.
type Variant = {id?: string; colour?: string; size: string; stock: number; barcode?: string};
type Patch = {variants?: Variant[]; data?: Record<string, unknown>; removeVariants?: string[]};

export default function ColourVariants({data, variants, removed, onChange, notify}: {
  data: Record<string, unknown>; variants: Variant[]; removed: string[];
  onChange: (patch: Patch) => void; notify: (m: string) => void;
}) {
  const main = String(data.colour || '').trim();
  const sets = colourPhotoSets(data.colourImages);
  const photos = photoList(String(data.image || ''), String(data.gallery || ''));
  const colourOf = (v: Variant) => String(v.colour || main).trim();
  const colours = [...new Set([main, ...variants.map(colourOf)])].filter(c => c && variants.some(v => colourOf(v) === c));
  const [name, setName] = useState('');
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const setImages = (next: Record<string, string[]>) => JSON.stringify(Object.fromEntries(Object.entries(next).filter(([, l]) => l && l.length)));
  const setPhotos = (c: string, list: string[]) => onChange({data: {colourImages: setImages({...sets, [c]: list})}});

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
    const nextImages = {...sets}; if (nextImages[from] !== undefined) { nextImages[c] = nextImages[from]; delete nextImages[from]; }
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
    const nextImages = {...sets}; delete nextImages[c];
    onChange({
      variants: variants.filter(v => colourOf(v) !== c),
      removeVariants: [...removed, ...gone.map(v => v.id).filter((x): x is string => !!x)],
      data: {colourImages: setImages(nextImages), retiredColours: [...new Set([...retiredColours(data), c])]},
    });
  }

  function makeMain(c: string) {
    // The main colour is shown first on the shop page and in search filters.
    // Its photo set becomes the main product photos; the old main colour keeps the old ones.
    const list = sets[c] || [];
    const keep = {...sets}; if (!keep[main]?.length && photos.length) keep[main] = photos;
    onChange({data: {colour: c, colourImages: setImages(keep), ...(list.length ? {image: list[0], gallery: [...list.slice(1), ...photos.filter(p => !list.includes(p))].join(',')} : {})}});
  }

  const setStock = (c: string, size: string, stock: number) =>
    onChange({variants: variants.map(v => colourOf(v) === c && v.size === size ? {...v, stock} : v)});

  return <div className="colour-variants">
    <div className="between"><h3>Colour variations</h3><small className="muted">{colours.length} {colours.length === 1 ? 'colour' : 'colours'} · one listing</small></div>
    <p className="muted">Sell the same dress in different colours under this one product. Each colour gets its own photos (2–3 recommended) and stock for every size. Customers pick the colour on the product page and see that colour&apos;s photos.</p>
    {colours.map((c, i) => {
      const rows = variants.filter(v => colourOf(v) === c), total = rows.reduce((n, v) => n + (Number(v.stock) || 0), 0);
      const own = sets[c] || [], photo = own[0] || (c === main ? String(data.image || '') : '');
      return <div className="colour-card" key={i}>
        <div className="colour-card-head">
          <div className="colour-photo">{photo ? <img src={photo} alt={c + ' photo'}/> : <span style={{background: swatchColour(c)}}/>}</div>
          <div className="colour-name">
            <NameInput key={c} value={c} onCommit={to => rename(c, to)}/>
            <small className="muted">{c === main ? 'Main colour' : ''}{c === main ? ' · ' : ''}{total} in stock</small>
          </div>
          <div className="colour-actions">
            {c !== main && <button type="button" className="text-link" onClick={() => makeMain(c)}><Star size={12}/> Make main</button>}
            {c !== main && <button type="button" className="text-link danger" onClick={() => remove(c)}><Trash2 size={12}/> Remove</button>}
          </div>
        </div>
        <div className="colour-photo-pick">
          <ProductPhotos compact title={c + ' photos'} hint={own.length ? 'first photo shows first' : c === main ? 'none yet · main product photos are shown' : 'add 2–3 photos'}
            image={own[0] || ''} gallery={own.slice(1).join(',')} notify={notify}
            onChange={(image, gallery) => setPhotos(c, [image, ...String(gallery || '').split(',')].map(x => x.trim()).filter(Boolean))}/>
          {photos.some(p => !own.includes(p)) && <select aria-label={'Add a product photo to ' + c} value="" onChange={e => { if (e.target.value) setPhotos(c, [...own, e.target.value]); }}>
            <option value="">Add one of the product photos…</option>
            {photos.map((p, i) => own.includes(p) ? null : <option key={p} value={p}>Product photo {i + 1}</option>)}
          </select>}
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
