"use client";
// Discovery and social proof on the storefront: star ratings and photo reviews with fit
// feedback, the review form in "My orders", "Shop the look" bundles, the shoppable video
// reel, instant search suggestions and search by photo. Rules live in lib/discovery.ts.
/* eslint-disable @typescript-eslint/no-explicit-any -- products and records are untyped JSON */
import {useEffect, useRef, useState} from 'react';
import {Star, Camera, X, Volume2, VolumeX, ChevronLeft, ChevronRight, ArrowUpRight, ShoppingBag, ImagePlus, BadgeCheck, Play, Sparkles} from 'lucide-react';
import {thumb} from '../lib/media';
import {toWebp} from '../lib/webp';
import {searchProducts, didYouMean, lookPrice, FIT_LABEL, sortReviews, MAX_REVIEW_PHOTOS, REVIEW_FITS, type Look, type ShopVideo, type ReviewSummary, type ReviewFit} from '../lib/discovery';

type Api = (action: string, data?: Record<string, unknown>) => Promise<any>;
type Money = (n: number) => string;
export type Rating = {count: number; average: number; fitWord?: string};

const toDataUrl = (f: Blob) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = reject; r.readAsDataURL(f); });
const day = (iso?: string) => iso ? new Date(iso).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'}) : '';
const calm = () => typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || (navigator as any).connection?.saveData);

// ---------- Stars and rating badge ----------

export function Stars({value, size = 13}: {value: number; size?: number}) {
  return <span className="stars" aria-hidden="true">{[1, 2, 3, 4, 5].map(i => <Star key={i} size={size} fill={i <= Math.round(value) ? 'currentColor' : 'none'}/>)}</span>;
}
export function RatingBadge({rating}: {rating?: Rating}) {
  if (!rating?.count) return null;
  return <span className="rating-badge" aria-label={rating.average.toFixed(1) + ' out of 5 stars from ' + rating.count + ' reviews'}><Star size={11} fill="currentColor"/>{rating.average.toFixed(1)}<small>({rating.count})</small></span>;
}
/** Under the product title: stars, count and a jump to the reviews. */
export function RatingLine({rating}: {rating?: Rating}) {
  if (!rating?.count) return null;
  return <button className="rating-line" onClick={() => document.getElementById('reviews')?.scrollIntoView({behavior: 'smooth'})}>
    <Stars value={rating.average}/><b>{rating.average.toFixed(1)}</b><span>{rating.count} review{rating.count === 1 ? '' : 's'}</span>{rating.fitWord && <em>· {rating.fitWord}</em>}
  </button>;
}

// ---------- Reviews on the product page ----------

export function ProductReviews({productId}: {productId: string}) {
  const [data, setData] = useState<{summary: ReviewSummary; reviews: any[]} | null>(null);
  const [sort, setSort] = useState<'newest' | 'photos' | 'high' | 'low'>('newest'), [all, setAll] = useState(false), [photo, setPhoto] = useState('');
  useEffect(() => {
    // The product page remounts this per product (key), so no reset is needed here.
    let live = true;
    fetch('/api/store?action=reviews&product=' + encodeURIComponent(productId)).then(r => r.ok ? r.json() : null).then((d: any) => { if (live && d?.summary) setData(d); }).catch(() => {});
    return () => { live = false; };
  }, [productId]);
  if (!data) return null;
  const {summary: s} = data, list = sortReviews(data.reviews, sort), shown = all ? list : list.slice(0, 4);
  const photos = data.reviews.flatMap((r: any) => r.photos.map((u: string) => ({u, r})));
  const votes = s.fit.small + s.fit.true + s.fit.large;
  return <section id="reviews" className="reviews">
    <div className="section-heading"><div><span className="eyebrow">FROM OUR CUSTOMERS</span><h2>Reviews</h2></div></div>
    {!s.count ? <p className="muted">No reviews yet. Bought this piece? Review it from <b>My orders</b> once it arrives.</p> : <>
      <div className="reviews-top">
        <div className="reviews-score"><b>{s.average.toFixed(1)}</b><Stars value={s.average} size={16}/><small>Based on {s.count} verified review{s.count === 1 ? '' : 's'}</small></div>
        <div className="reviews-bars">{s.stars.map((n, i) => <div key={i}><span>{5 - i}★</span><i><u style={{width: (s.count ? n / s.count * 100 : 0) + '%'}}/></i><small>{n}</small></div>)}</div>
        {votes > 0 && <div className="fit-meter"><p>How it fits{s.fitWord && <b> · {s.fitWord}</b>}</p>
          <div className="fit-scale">{REVIEW_FITS.map(f => <div key={f} className={s.fitWord === FIT_LABEL[f] ? 'top' : ''}><i><u style={{height: (s.fit[f] / votes * 100) + '%'}}/></i><small>{FIT_LABEL[f]}</small><span>{Math.round(s.fit[f] / votes * 100)}%</span></div>)}</div></div>}
      </div>
      {photos.length > 0 && <div className="review-photos" aria-label="Customer photos">{photos.slice(0, 12).map(({u}: any) => <button key={u} onClick={() => setPhoto(u)}><img src={thumb(u)} alt="Customer photo" loading="lazy" decoding="async"/></button>)}</div>}
      <div className="between reviews-sort"><span>{s.count} review{s.count === 1 ? '' : 's'}</span>
        <select aria-label="Sort reviews" value={sort} onChange={e => setSort(e.target.value as typeof sort)}><option value="newest">Newest</option><option value="photos">With photos</option><option value="high">Highest rated</option><option value="low">Lowest rated</option></select></div>
      <ul className="review-list">{shown.map((r: any) => <li key={r.id}>
        <div className="between"><Stars value={r.rating}/><small className="muted">{day(r.created)}</small></div>
        {r.title && <h4>{r.title}</h4>}<p>{r.text}</p>
        {r.photos.length > 0 && <div className="review-photos small">{r.photos.map((u: string) => <button key={u} onClick={() => setPhoto(u)}><img src={thumb(u)} alt="Customer photo" loading="lazy" decoding="async"/></button>)}</div>}
        <small className="review-meta"><b>{r.name}</b> <span className="verified"><BadgeCheck size={13}/> Verified buyer</span>{r.size && ' · Size ' + r.size}{r.colour && ' · ' + r.colour}{FIT_LABEL[r.fit as ReviewFit] && <span className="fit-chip">{FIT_LABEL[r.fit as ReviewFit]}</span>}</small>
        {r.reply && <div className="review-reply"><b>4L Fashion</b><p>{r.reply}</p></div>}
      </li>)}</ul>
      {list.length > shown.length && <button className="outline" onClick={() => setAll(true)}>Show all {list.length} reviews</button>}
    </>}
    {photo && <div className="overlay" onClick={() => setPhoto('')}><div className="photo-lightbox" onClick={e => e.stopPropagation()}><button aria-label="Close photo" onClick={() => setPhoto('')}><X/></button><img src={photo} alt="Customer photo"/></div></div>}
  </section>;
}

// ---------- Writing a review (My orders) ----------

type Line = {variant: string; name: string; size?: string; colour?: string; image?: string};
export function ReviewForm({orderId, line, api, toast, onDone}: {orderId: string; line: Line; api: Api; toast: (m: string) => void; onDone: (r: {rating: number}) => void}) {
  const [rating, setRating] = useState(0), [fit, setFit] = useState<ReviewFit | ''>(''), [title, setTitle] = useState(''), [text, setText] = useState('');
  const [photos, setPhotos] = useState<string[]>([]), [uploading, setUploading] = useState(false), [busy, setBusy] = useState(false);
  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    try {
      for (const f of [...files].slice(0, MAX_REVIEW_PHOTOS - photos.length)) {
        const small = await toWebp(f, 'review', 1280, 0.8);
        const r = await api('reviewPhoto', {image: await toDataUrl(small)});
        setPhotos(p => [...p, r.url]);
      }
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not add the photo'); } finally { setUploading(false); }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!rating) return toast('Tap the stars to rate this piece');
    if (!fit) return toast('Tell us how it fitted');
    setBusy(true);
    try {
      const r = await api('review', {orderId, variant: line.variant, rating, fit, title, text, photos});
      toast(r.learned ? 'Thank you! Your review will appear once approved, and we’ve noted the fit in your fit memory.' : 'Thank you! Your review will appear once our team has checked it.');
      onDone({rating});
    } catch (err) { toast(err instanceof Error ? err.message : 'Could not send your review'); } finally { setBusy(false); }
  }
  return <form className="review-form" onSubmit={submit}>
    <fieldset className="star-pick"><legend>Your rating</legend>{[1, 2, 3, 4, 5].map(i => <button type="button" key={i} aria-label={i + ' star' + (i > 1 ? 's' : '')} aria-pressed={rating === i} onClick={() => setRating(i)}><Star size={26} fill={i <= rating ? 'currentColor' : 'none'}/></button>)}</fieldset>
    <fieldset className="fit-pick"><legend>How did size {line.size || 'it'} fit?</legend>{REVIEW_FITS.map(f => <label key={f} className={fit === f ? 'selected' : ''}><input type="radio" name="fit" value={f} checked={fit === f} onChange={() => setFit(f)}/>{FIT_LABEL[f]}</label>)}</fieldset>
    <label>Headline (optional)<input value={title} maxLength={80} onChange={e => setTitle(e.target.value)} placeholder="e.g. Perfect for Eid"/></label>
    <label>Your review<textarea required minLength={10} maxLength={1000} value={text} onChange={e => setText(e.target.value)} placeholder="Fabric, colour, how it looked on the day…"/></label>
    <div className="review-upload">{photos.map(u => <span key={u}><img src={u} alt="Your photo"/><button type="button" aria-label="Remove photo" onClick={() => setPhotos(p => p.filter(x => x !== u))}><X size={13}/></button></span>)}
      {photos.length < MAX_REVIEW_PHOTOS && <label className="add-photo"><ImagePlus size={18}/>{uploading ? 'Adding…' : 'Add photos'}<input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={uploading} onChange={e => { addPhotos(e.target.files); e.target.value = ''; }}/></label>}</div>
    <small className="muted">Photos of you wearing it help other shoppers most. Reviews show your first name and last initial.</small>
    <button className="primary" disabled={busy || uploading}>{busy ? 'Sending…' : 'Submit review'}</button>
  </form>;
}
/** "Review your pieces" block shown on a delivered order. */
export function ReviewYourPieces({orderId, lines, reviews, api, toast}: {orderId: string; lines: Line[]; reviews: any[]; api: Api; toast: (m: string) => void}) {
  const [open, setOpen] = useState(''), [done, setDone] = useState<Record<string, number>>({});
  if (!lines.length) return null;
  return <section className="review-pieces"><h3>Review your pieces</h3><p className="muted small">Tell other shoppers how it fitted. Add a photo if you can.</p>
    {lines.map(l => {
      const mine = reviews.find(r => r.variant === l.variant), rated = done[l.variant] || mine?.rating;
      return <div key={l.variant} className="review-piece">
        <div className="between"><div className="review-piece-line">{l.image ? <img src={thumb(l.image)} alt=""/> : <span className="thumb"/>}<div><b>{l.name}</b><small className="block muted">{[l.colour, l.size].filter(Boolean).join(' / ')}</small></div></div>
          {open === l.variant ? <button className="text-link" onClick={() => setOpen('')}>Close</button>
            : rated ? <span className="reviewed"><Stars value={rated} size={12}/> {done[l.variant] || mine?.status === 'Pending' ? 'Awaiting approval' : mine?.status === 'Approved' ? 'Published' : 'Not published'} <button className="text-link" onClick={() => setOpen(l.variant)}>Edit</button></span>
              : <button className="outline" onClick={() => setOpen(l.variant)}><Star size={14}/> Write a review</button>}</div>
        {open === l.variant && <ReviewForm orderId={orderId} line={l} api={api} toast={toast} onDone={r => { setDone(d => ({...d, [l.variant]: r.rating})); setOpen(''); }}/>}
      </div>;
    })}
  </section>;
}

// ---------- Shop the look ----------

type Variant = {id: string; product: string; size: string; colour: string; stock: number};
export type LookPick = {product: any; colour: string; size: string};
function LookCard({look, products, variants, money, onAdd, onOpen}: {look: Look; products: any[]; variants: Variant[]; money: Money; onAdd: (picks: LookPick[]) => void; onOpen: (p: any) => void}) {
  const {pieces, full, price} = lookPrice(look, products);
  const [sizes, setSizes] = useState<Record<string, string>>({});
  const ready = pieces.every((p: any) => sizes[p.id]);
  return <article className="look-card">
    <div className={'look-collage n' + pieces.length}>{look.image ? <img src={thumb(look.image)} alt={look.name} loading="lazy" decoding="async"/>
      : pieces.map((p: any) => <img key={p.id} src={thumb(p.image)} alt={p.name} loading="lazy" decoding="async" onClick={() => onOpen(p)}/>)}
      {look.percent > 0 && <span className="look-save">Save {look.percent}%</span>}</div>
    <div className="look-body">
      <h3>{look.name}</h3>{look.note && <p className="muted">{look.note}</p>}
      <ul>{pieces.map((p: any) => {
        const opts = variants.filter(v => v.product === p.id && v.colour === p.colour);
        return <li key={p.id}><img src={thumb(p.image)} alt="" loading="lazy" decoding="async"/><div><button className="look-name" onClick={() => onOpen(p)}>{p.name}</button><small>{p.colour} · {money(p.price)}</small></div>
          <select aria-label={'Size for ' + p.name} value={sizes[p.id] || ''} onChange={e => setSizes({...sizes, [p.id]: e.target.value})}><option value="">Size</option>{opts.map(v => <option key={v.id} value={v.size} disabled={v.stock <= 0}>{v.size}{v.stock <= 0 ? ' · sold out' : ''}</option>)}</select></li>;
      })}</ul>
      <div className="between look-total"><span>The look</span><span>{look.percent > 0 && <del>{money(full)}</del>} <b>{money(price)}</b></span></div>
      <button className="primary" disabled={!ready} onClick={() => onAdd(pieces.map((p: any) => ({product: p, colour: p.colour, size: sizes[p.id]})))}>{ready ? 'Add the look' : 'Choose your sizes'} <ShoppingBag size={16}/></button>
    </div>
  </article>;
}
export function ShopTheLook({looks, products, variants, money, onAdd, onOpen, eyebrow = 'STYLED BY 4L', title = 'Shop the look.'}: {looks: Look[]; products: any[]; variants: Variant[]; money: Money; onAdd: (picks: LookPick[]) => void; onOpen: (p: any) => void; eyebrow?: string; title?: string}) {
  const live = looks.filter(l => lookPrice(l, products.filter(p => p.published !== false)).complete);
  if (!live.length) return null;
  return <section className="shop-look"><div className="section-heading"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div></div>
    <div className="look-rail">{live.map(l => <LookCard key={l.id} look={l} products={products} variants={variants} money={money} onAdd={onAdd} onOpen={onOpen}/>)}</div></section>;
}

// ---------- Shoppable videos ----------

function ReelTile({v, products, onPlay}: {v: ShopVideo; products: any[]; onPlay: () => void}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;if (!el || calm() || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) el.play().catch(() => {}); else el.pause(); }, {threshold: 0.6});
    io.observe(el);return () => io.disconnect();
  }, []);
  const first = products.find(p => p.id === v.products[0]);
  return <button className="reel-tile" onClick={onPlay} aria-label={'Watch ' + (v.title || first?.name || 'video')}>
    <video ref={ref} src={v.url} poster={v.poster || first?.image} muted loop playsInline preload="metadata"/>
    <span className="reel-play"><Play size={16} fill="currentColor"/></span>
    <span className="reel-caption"><b>{v.title || first?.name}</b><small>Shop {v.products.length} piece{v.products.length === 1 ? '' : 's'}</small></span>
  </button>;
}
function ReelViewer({videos, start, products, money, onOpen, onClose}: {videos: ShopVideo[]; start: number; products: any[]; money: Money; onOpen: (p: any) => void; onClose: () => void}) {
  const [i, setI] = useState(start), [muted, setMuted] = useState(true), ref = useRef<HTMLVideoElement>(null);
  const v = videos[i], tagged = v.products.map(id => products.find(p => p.id === id)).filter(Boolean);
  const step = (d: number) => setI(x => (x + d + videos.length) % videos.length);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight' || e.key === 'ArrowDown') step(1); if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') step(-1); };
    window.addEventListener('keydown', key);document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', key);document.body.style.overflow = ''; };
  });
  return <div className="overlay reel-overlay" onClick={onClose}><div className="reel-viewer" role="dialog" aria-label={v.title || 'Shoppable video'} onClick={e => e.stopPropagation()}>
    <video key={v.url} ref={ref} src={v.url} poster={v.poster} autoPlay muted={muted} loop playsInline onClick={() => { const el = ref.current;if (el) { if (el.paused) el.play();else el.pause(); } }}/>
    <div className="reel-top"><span>{i + 1} / {videos.length}</span><button aria-label={muted ? 'Sound on' : 'Sound off'} onClick={() => setMuted(!muted)}>{muted ? <VolumeX size={18}/> : <Volume2 size={18}/>}</button><button aria-label="Close video" onClick={onClose}><X size={20}/></button></div>
    {videos.length > 1 && <><button className="reel-nav prev" aria-label="Previous video" onClick={() => step(-1)}><ChevronLeft/></button><button className="reel-nav next" aria-label="Next video" onClick={() => step(1)}><ChevronRight/></button></>}
    <div className="reel-shop">{v.title && <b>{v.title}</b>}{tagged.map((p: any) => <button key={p.id} onClick={() => { onClose();onOpen(p); }}><img src={thumb(p.image)} alt=""/><span><small>{p.name}</small><b>{money(p.price)}</b></span><ArrowUpRight size={16}/></button>)}</div>
  </div></div>;
}
export function VideoReel({videos, products, money, onOpen}: {videos: ShopVideo[]; products: any[]; money: Money; onOpen: (p: any) => void}) {
  const [open, setOpen] = useState<number | null>(null);
  if (!videos.length) return null;
  return <section className="video-reel"><div className="section-heading"><div><span className="eyebrow">WATCH &amp; SHOP</span><h2>See it move.</h2></div></div>
    <div className="reel-rail">{videos.map((v, i) => <ReelTile key={v.id} v={v} products={products} onPlay={() => setOpen(i)}/>)}</div>
    {open !== null && <ReelViewer videos={videos} start={open} products={products} money={money} onOpen={onOpen} onClose={() => setOpen(null)}/>}
  </section>;
}

// ---------- Search: instant suggestions and search by photo ----------

export function SearchSuggest({query, products, colours, money, onOpen, onQuery}: {query: string; products: any[]; colours: (p: any) => string[]; money: Money; onOpen: (p: any) => void; onQuery: (q: string) => void}) {
  if (query.trim().length < 2) return null;
  const hits = searchProducts(products, query, colours).slice(0, 5), fix = hits.length ? '' : didYouMean(products, query, products.flatMap(colours));
  return <div className="search-suggest" role="listbox" aria-label="Suggestions">
    {fix && <button className="did-you-mean" onClick={() => onQuery(fix)}>Did you mean <b>{fix}</b>?</button>}
    {hits.map(({product: p}) => <button role="option" aria-selected="false" key={p.id} onClick={() => onOpen(p)}><img src={thumb(p.image)} alt="" loading="lazy" decoding="async"/><span><b>{p.name}</b><small>{p.category} · {p.colour}</small></span><em>{money(p.price)}</em></button>)}
    {!hits.length && !fix && <p className="muted">No pieces match “{query}”. Try a colour, fabric or occasion.</p>}
  </div>;
}
export type PhotoMatch = {label: string; ids: string[]};
export function PhotoSearch({api, toast, onResult, label = 'Search by photo'}: {api: Api; toast: (m: string) => void; onResult: (m: PhotoMatch) => void; label?: string}) {
  const [busy, setBusy] = useState(false);
  async function pick(f?: File) {
    if (!f) return;
    setBusy(true);
    try {
      const small = await toWebp(f, 'search', 1024, 0.8), r = await api('photoSearch', {image: await toDataUrl(small)});
      if (!r.ids?.length) toast('We couldn’t find a close match. Try another photo or ask a stylist.');
      else onResult({label: r.description || 'Pieces like your photo', ids: r.ids});
    } catch (e) { toast(e instanceof Error ? e.message : 'Search by photo failed'); } finally { setBusy(false); }
  }
  return <label className={'photo-search' + (busy ? ' busy' : '')} title={label} aria-label={label}>
    {busy ? <Sparkles size={18}/> : <Camera size={18}/>}<span>{busy ? 'Reading photo…' : label}</span>
    <input type="file" accept="image/*" hidden disabled={busy} onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }}/>
  </label>;
}
