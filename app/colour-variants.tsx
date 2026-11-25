"use client";
import {useState} from 'react';
import {ImagePlus, Plus, Star, Trash2} from 'lucide-react';
import {SIZES, swatchColour, parseColourImages, retiredColours} from '../lib/catalog';
import {photoList, upload} from './product-photos';

// Product editor section: the same dress in several colours under one listing.
// Each colour has its own photo and its own stock for every size.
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
    // The main colour is shown first on the shop page and in search filters.
    const photo = images[c];
    const keep = {...images}; if (!keep[main] && data.image) keep[main] = String(data.image);
    onChange({data: {colour: c, colourImages: setImages(keep), ...(photo ? {image: photo, gallery: photos.filter(p => p !== photo).join(',')} : {})}});
  }

  async function uploadPhoto(c: string, file?: File) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) return notify('Use a JPEG, PNG or WebP photo under 8 MB');
    setBusy(c);
    try { const url = await upload(file); onChange({data: {colourImages: setImages({...images, [c]: url})}}); notify(c + ' photo uploaded'); }
    catch (e) { notify(e instanceof Error ? e.message : 'Upload failed'); }
    finally { setBusy(''); }
  }

  const setStock = (c: string, size: string, stock: number) =>
    onChange({variants: variants.map(v => colourOf(v) === c && v.size === size ? {...v, stock} : v)});

  return <div className="colour-variants">
    <div className="between"><h3>Colour variations</h3><small className="muted">{colours.length} {colours.length === 1 ? 'colour' : 'colours'} · one listing</small></div>
    <p className="muted">Sell the same dress in different colours under this one product. Each colour gets its own photo and stock for every size. Customers pick the colour on the product page.</p>
    {colours.map((c, i) => {
      const rows = variants.filter(v => colourOf(v) === c), total = rows.reduce((n, v) => n + (Number(v.stock) || 0), 0);
      const photo = images[c] || (c === main ? String(data.image || '') : '');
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
          <label className="outline colour-upload"><ImagePlus size={14}/>{busy === c ? 'Uploading…' : photo ? 'Change photo' : 'Upload photo'}
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={!!busy} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; uploadPhoto(c, f); }}/></label>
          {photos.length > 0 && <select aria-label={'Photo for ' + c} value={images[c] || ''} onChange={e => onChange({data: {colourImages: setImages({...images, [c]: e.target.value})}})}>
            <option value="">{c === main ? 'Use main product photo' : 'Choose from product photos…'}</option>
            {photos.map((p, i) => <option key={p} value={p}>Product photo {i + 1}</option>)}
            {images[c] && !photos.includes(images[c]) && <option value={images[c]}>Uploaded {c} photo</option>}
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
