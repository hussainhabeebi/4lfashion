"use client";
// "Try it on" for the product page: the customer picks a photo of themselves and the free
// IDM-VTON Hugging Face Space dresses it in the product's main image. The browser calls the
// Space directly (no Worker involved) because a run can take one to two minutes.
// Note: IDM-VTON is CC BY-NC-SA (non-commercial). Swap to a commercial try-on API before
// relying on it for real customers.
import {useEffect, useRef, useState} from 'react';
import {Camera, Download, RefreshCw, Sparkles, X} from 'lucide-react';

const SPACE = 'yisol/IDM-VTON';

// Downscale the customer's photo to 768x1024 max (the model's working size) as JPEG,
// so uploads are quick on mobile data.
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 768 / img.width, 1024 / img.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return new Promise((ok, fail) => canvas.toBlob(b => b ? ok(b) : fail(new Error('Could not read photo')), 'image/jpeg', 0.9));
}

type TryOnProduct = {id: string; name: string; image?: string; colour?: string; category?: string};

// Text the model uses to understand the garment, e.g. "Maroon printed kurta, kurtas & sets".
const describe = (p: TryOnProduct) => [p.colour, p.name, p.category].filter(Boolean).join(', ');

export function TryOn({product}: {product: TryOnProduct}) {
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const runId = useRef(0);
  const seed = useRef(42);
  const [saving, setSaving] = useState(false);

  // The product page mounts this with key={product.id}, so state resets per product.
  useEffect(() => () => { runId.current++; if (preview) URL.revokeObjectURL(preview); }, [preview]);

  if (!product.image) return null;

  async function run() {
    if (!photo || !product.image) return;
    const id = ++runId.current;
    setBusy(true); setError(''); setResult('');
    try {
      const [{Client}, person, garment] = await Promise.all([
        import('@gradio/client'),
        shrink(photo),
        fetch(product.image).then(r => { if (!r.ok) throw new Error('Could not load the garment image'); return r.blob(); }),
      ]);
      const app = await Client.connect(SPACE);
      const out = await app.predict('/tryon', {
        dict: {background: person, layers: [], composite: null},
        garm_img: garment,
        garment_des: describe(product),
        is_checked: true,       // auto-mask the body
        is_checked_crop: true,  // keep the photo's own proportions (stops the squashed look)
        denoise_steps: 40,      // a little slower, more detail
        seed: seed.current,
      });
      const first = (out.data as Array<{url?: string} | string>)[0];
      const url = typeof first === 'string' ? first : first?.url;
      if (!url) throw new Error('No image came back');
      if (id === runId.current) setResult(url);
    } catch (e) {
      console.warn('try-on failed', e);
      if (id === runId.current) setError('The try-on service is busy right now. Please try again in a minute.');
    } finally {
      if (id === runId.current) setBusy(false);
    }
  }

  // Save the result: the share sheet on phones ("Save Image" puts it in Photos),
  // a normal file download elsewhere.
  async function save() {
    if (!result) return;
    setSaving(true);
    try {
      const blob = await (await fetch(result)).blob();
      const name = `4l-try-on-${product.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.${blob.type.includes('png') ? 'png' : 'jpg'}`;
      const file = new File([blob], name, {type: blob.type || 'image/png'});
      if (navigator.canShare?.({files: [file]})) {
        await navigator.share({files: [file], title: product.name}).catch(() => {});
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file); a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      }
    } catch {
      window.open(result, '_blank', 'noopener');
    } finally { setSaving(false); }
  }

  if (!open) return <button className="outline try-on-open" onClick={() => setOpen(true)}><Camera size={16}/> Try it on</button>;

  return <section className="try-on" aria-label="Virtual try-on">
    <div className="between">
      <b><Sparkles size={15}/> Try it on</b>
      <button className="text-link" aria-label="Close try-on" onClick={() => { runId.current++; setOpen(false); setBusy(false); }}><X size={16}/></button>
    </div>
    <p className="muted">Upload a clear, front-facing photo of yourself (waist up or full length, good light). Plain background and arms by your side work best.</p>
    <label className="try-on-pick">
      <input type="file" accept="image/*" disabled={busy} onChange={e => { const f = e.target.files?.[0] || null; setPhoto(f); setPreview(f ? URL.createObjectURL(f) : ''); setResult(''); setError(''); }}/>
      {photo ? 'Change photo' : 'Choose photo'}
    </label>
    {/* eslint-disable-next-line @next/next/no-img-element -- local blob / remote result URLs */}
    {preview && !result && <img className="try-on-photo" src={preview} alt="Your photo"/>}
    {result && <div className="try-on-result">
      {/* eslint-disable-next-line @next/next/no-img-element -- local blob / remote result URLs */}
      <img src={result} alt={`Preview of you wearing ${product.name}`}/>
      {/* eslint-disable-next-line @next/next/no-img-element -- local blob / remote result URLs */}
      {preview && <img className="try-on-thumb" src={preview} alt="Your original photo"/>}
    </div>}
    {result && !busy ? <div className="try-on-actions">
      <button className="primary" disabled={saving} onClick={save}><Download size={16}/> {saving ? 'Preparing…' : 'Save photo'}</button>
      <button className="outline" onClick={() => { seed.current = Math.floor(Math.random() * 100000); run(); }}><RefreshCw size={16}/> Try again</button>
    </div> : <button className="primary" disabled={!photo || busy} onClick={run}>{busy ? 'Creating your look… (up to 2 min)' : 'Try it on'}</button>}
    {error && <p className="try-on-error" role="alert">{error}</p>}
    <small className="muted">Preview made by a free AI service; your photo is sent to it but not saved by us. Colours and fit are approximate.</small>
  </section>;
}
