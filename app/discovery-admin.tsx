"use client";
// Admin for discovery and social proof: review moderation (approve, reject, reply) and
// the "Shop the look" bundles and shoppable videos shown on the storefront.
/* eslint-disable @typescript-eslint/no-explicit-any -- admin data mirrors the untyped records API */
import {useState} from 'react';
import {Star, Check, X, Trash2, Plus, Pencil} from 'lucide-react';
import {thumb} from '../lib/media';
import {FIT_LABEL, MAX_LOOK_PERCENT, lookPrice, type ReviewFit} from '../lib/discovery';

type Run = (action: string, payload?: Record<string, unknown>) => Promise<unknown>;
const qar = (n: number) => 'QAR ' + Number(n).toLocaleString('en-QA', {maximumFractionDigits: 2});
const day = (iso?: string) => iso ? new Date(iso).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'}) : '';
const stars = (n: number) => <span className="stars" aria-label={n + ' stars'}>{[1, 2, 3, 4, 5].map(i => <Star key={i} size={12} fill={i <= n ? 'currentColor' : 'none'}/>)}</span>;

// ---------- Reviews ----------

export function ReviewsAdmin({data, run, busy}: {data: any; run: Run; busy: boolean}) {
  const all = [...(data.review || [])].sort((a: any, b: any) => String(b.created).localeCompare(String(a.created)));
  const [filter, setFilter] = useState('Pending'), [replies, setReplies] = useState<Record<string, string>>({});
  const count = (s: string) => all.filter((r: any) => (r.status || 'Pending') === s).length;
  const list = filter === 'All' ? all : all.filter((r: any) => (r.status || 'Pending') === filter);
  return <section className="panel admin-reviews">
    <div className="between"><h3>Customer reviews</h3><div className="segmented">{['Pending', 'Approved', 'Rejected', 'All'].map(s => <button key={s} className={filter === s ? 'selected' : ''} onClick={() => setFilter(s)}>{s}{s !== 'All' && ' (' + count(s) + ')'}</button>)}</div></div>
    <p className="muted">Only verified buyers of delivered orders can review. Reviews (and their photos) appear on the product page after you approve them; shoppers see the first name and last initial only. Editing a review sends it back to Pending.</p>
    {!list.length ? <p className="muted">No {filter === 'All' ? '' : filter.toLowerCase() + ' '}reviews.</p> : <div className="review-admin-list">{list.map((r: any) => {
      const reply = replies[r.id] ?? r.reply ?? '';
      return <article key={r.id} className={'review-admin ' + String(r.status || 'Pending').toLowerCase()}>
        <div className="between"><div><b>{r.productName || r.product}</b><small className="block muted">{[r.colour, r.size && 'Size ' + r.size].filter(Boolean).join(' · ')} · Order {r.orderId}</small></div><span className={'pill ' + String(r.status || 'Pending').toLowerCase()}>{r.status || 'Pending'}</span></div>
        <div className="review-admin-body">{stars(r.rating)} <span className="fit-chip">{FIT_LABEL[r.fit as ReviewFit] || r.fit}</span>{r.title && <h4>{r.title}</h4>}<p>{r.text}</p>
          {(r.photos || []).length > 0 && <div className="review-photos small">{r.photos.map((u: string) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={thumb(u)} alt="Customer photo"/></a>)}</div>}
          <small className="muted">{r.name} · {r.email} · {day(r.created)}</small></div>
        <label>Public reply (optional)<textarea value={reply} maxLength={500} onChange={e => setReplies({...replies, [r.id]: e.target.value})} placeholder="Thank you for shopping with 4L Fashion…"/></label>
        <div className="row-actions">
          {r.status !== 'Approved' && <button className="primary" disabled={busy} onClick={() => run('reviewStatus', {id: r.id, status: 'Approved', reply})}><Check size={15}/> Approve</button>}
          {r.status === 'Approved' && reply !== (r.reply || '') && <button className="primary" disabled={busy} onClick={() => run('reviewStatus', {id: r.id, status: 'Approved', reply})}>Save reply</button>}
          {r.status !== 'Rejected' && <button className="outline" disabled={busy} onClick={() => run('reviewStatus', {id: r.id, status: 'Rejected', reply})}><X size={15}/> Reject</button>}
          <button className="text-link danger" disabled={busy} onClick={() => { if (window.confirm('Delete this review and its photos from the website? This cannot be undone.')) run('deleteReview', {id: r.id}); }}><Trash2 size={14}/> Delete</button>
        </div>
      </article>;
    })}</div>}
  </section>;
}

// ---------- Looks and videos ----------

function PiecePicker({products, value, max, onChange}: {products: any[]; value: string[]; max: number; onChange: (ids: string[]) => void}) {
  const name = (id: string) => products.find(p => p.id === id)?.name || id;
  return <div className="piece-picker">
    {value.map(id => <span key={id} className="chip">{name(id)}<button type="button" aria-label={'Remove ' + name(id)} onClick={() => onChange(value.filter(x => x !== id))}><X size={12}/></button></span>)}
    {value.length < max && <select aria-label="Add a piece" value="" onChange={e => e.target.value && onChange([...value, e.target.value])}><option value="">+ Add a piece</option>
      {products.filter(p => !value.includes(p.id)).map(p => <option key={p.id} value={p.id}>{p.name}{p.code ? ' · ' + p.code : ''}{p.published === false ? ' (hidden)' : ''}</option>)}</select>}
  </div>;
}

const NEW_LOOK = {name: '', note: '', percent: 10, products: [] as string[], image: '', active: true};
const NEW_VIDEO = {title: '', url: '', poster: '', products: [] as string[], position: 0, active: true};

export function LooksAdmin({data, run, busy}: {data: any; run: Run; busy: boolean}) {
  const products = data.product || [];
  const [look, setLook] = useState<any>(null), [video, setVideo] = useState<any>(null);
  const looks = data.look || [], videos = [...(data.shopVideo || [])].sort((a: any, b: any) => (a.position || 0) - (b.position || 0));
  const productVideos = products.filter((p: any) => p.video && p.published !== false);
  const save = async (kind: string, rec: any, done: () => void) => { const {id, owner: _o, created: _c, ...d} = rec; await run('save', {kind, id, data: {...d, percent: d.percent === undefined ? undefined : Number(d.percent), position: Number(d.position || 0)}}); done(); };
  return <>
    <section className="panel">
      <div className="between"><h3>Shop the look</h3>{!look && <button className="outline" onClick={() => setLook({...NEW_LOOK})}><Plus size={15}/> New look</button>}</div>
      <p className="muted">Group 2 to 4 pieces into a styled look. Shoppers pick their sizes and add the whole look in one tap. When every piece of a look is in the bag, the look discount is taken off those pieces at checkout (online orders only; any coupon applies to the remaining amount).</p>
      {look && <form className="admin-form look-form" onSubmit={e => { e.preventDefault(); save('look', look, () => setLook(null)).catch(() => {}); }}>
        <label>Look name<input required maxLength={80} value={look.name} onChange={e => setLook({...look, name: e.target.value})} placeholder="e.g. The Eid evening look"/></label>
        <label>Bundle discount %<input type="number" min={0} max={MAX_LOOK_PERCENT} step={0.5} value={look.percent} onChange={e => setLook({...look, percent: e.target.value})}/></label>
        <label className="wide">Pieces (2–4)<PiecePicker products={products} value={look.products} max={4} onChange={ids => setLook({...look, products: ids})}/></label>
        <label className="wide">Styling note (optional)<input maxLength={200} value={look.note} onChange={e => setLook({...look, note: e.target.value})} placeholder="e.g. Pair the gold set with the wine dupatta for Eid evenings"/></label>
        <label className="wide">Look photo URL (optional)<input value={look.image} onChange={e => setLook({...look, image: e.target.value})} placeholder="https://… or /api/media/… (otherwise the piece photos are shown)"/></label>
        <label className="check"><input type="checkbox" checked={look.active !== false} onChange={e => setLook({...look, active: e.target.checked})}/> Show on the website</label>
        {look.products.length >= 2 && (() => { const p = lookPrice({...look, percent: Number(look.percent) || 0}, products); return <p className="muted wide">One of each: {qar(p.full)} → <b>{qar(p.price)}</b></p>; })()}
        <div className="row-actions wide"><button className="primary" disabled={busy}>Save look</button><button type="button" className="text-link" onClick={() => setLook(null)}>Cancel</button></div>
      </form>}
      {looks.length ? <div className="table-scroll"><table><thead><tr><th>Look</th><th>Pieces</th><th>Discount</th><th>Status</th><th/></tr></thead><tbody>{looks.map((l: any) => <tr key={l.id}>
        <td><b>{l.name}</b>{l.note && <small className="block muted">{l.note}</small>}</td>
        <td>{l.products.map((id: string) => products.find((p: any) => p.id === id)?.name || id + ' (deleted)').join(', ')}</td>
        <td>{l.percent}%</td><td>{l.active === false ? 'Hidden' : 'Live'}</td>
        <td className="row-actions"><button className="text-link" onClick={() => setLook({...NEW_LOOK, ...l})}><Pencil size={14}/> Edit</button><button className="text-link danger" disabled={busy} onClick={() => { if (window.confirm('Delete the look “' + l.name + '”?')) run('deleteLook', {id: l.id}); }}><Trash2 size={14}/></button></td>
      </tr>)}</tbody></table></div> : !look && <p className="muted">No looks yet.</p>}
    </section>

    <section className="panel">
      <div className="between"><h3>Shoppable videos</h3>{!video && <button className="outline" onClick={() => setVideo({...NEW_VIDEO, position: videos.length + 1})}><Plus size={15}/> New video</button>}</div>
      <p className="muted">Short vertical clips (9:16, under 30 seconds, MP4) play silently in the “Watch &amp; shop” reel on the homepage; tapping one opens it full screen with the tagged pieces. Host the file on a video CDN or any https link. Products that have their own video link are added to the reel automatically.</p>
      {video && <form className="admin-form look-form" onSubmit={e => { e.preventDefault(); save('shopVideo', video, () => setVideo(null)).catch(() => {}); }}>
        <label>Caption<input maxLength={80} value={video.title} onChange={e => setVideo({...video, title: e.target.value})} placeholder="e.g. Eid edit in motion"/></label>
        <label>Order in the reel<input type="number" value={video.position} onChange={e => setVideo({...video, position: e.target.value})}/></label>
        <label className="wide">Video link (MP4)<input required value={video.url} onChange={e => setVideo({...video, url: e.target.value})} placeholder="https://…/clip.mp4"/></label>
        <label className="wide">Cover image link (optional)<input value={video.poster} onChange={e => setVideo({...video, poster: e.target.value})} placeholder="https://… (otherwise the first piece’s photo)"/></label>
        <label className="wide">Pieces shown (1–6)<PiecePicker products={products} value={video.products} max={6} onChange={ids => setVideo({...video, products: ids})}/></label>
        <label className="check"><input type="checkbox" checked={video.active !== false} onChange={e => setVideo({...video, active: e.target.checked})}/> Show on the website</label>
        {/^https:\/\//.test(video.url) && <video className="wide admin-video-preview" src={video.url} poster={video.poster || undefined} muted controls playsInline preload="metadata"/>}
        <div className="row-actions wide"><button className="primary" disabled={busy}>Save video</button><button type="button" className="text-link" onClick={() => setVideo(null)}>Cancel</button></div>
      </form>}
      {videos.length ? <div className="table-scroll"><table><thead><tr><th>#</th><th>Video</th><th>Pieces</th><th>Status</th><th/></tr></thead><tbody>{videos.map((v: any) => <tr key={v.id}>
        <td>{v.position || 0}</td><td><b>{v.title || 'Untitled'}</b><small className="block muted">{v.url}</small></td>
        <td>{v.products.map((id: string) => products.find((p: any) => p.id === id)?.name || id + ' (deleted)').join(', ')}</td><td>{v.active === false ? 'Hidden' : 'Live'}</td>
        <td className="row-actions"><button className="text-link" onClick={() => setVideo({...NEW_VIDEO, ...v})}><Pencil size={14}/> Edit</button><button className="text-link danger" disabled={busy} onClick={() => { if (window.confirm('Delete this video from the reel?')) run('deleteVideo', {id: v.id}); }}><Trash2 size={14}/></button></td>
      </tr>)}</tbody></table></div> : !video && <p className="muted">No videos yet.</p>}
      {productVideos.length > 0 && <p className="muted small">Also in the reel from product pages: {productVideos.map((p: any) => p.name).join(', ')}.</p>}
    </section>
  </>;
}
