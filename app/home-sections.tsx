"use client";
// Extra homepage sections: AI stylist search, AI tools, this month in Doha, personal picks,
// product rails, shop by price / colour, offers, services and the Doha store visit.
import {useEffect, useRef, useState, type ReactNode, type CSSProperties, type PointerEvent as ReactPointerEvent} from 'react';
import {thumb} from '../lib/media';
import {Sparkles, ArrowUpRight, Search, Loader2, Thermometer, CalendarHeart, Camera, MapPin, Ruler, Heart, Clock, Tag, Copy, Truck, Phone, MessageCircle, Gift, PackageSearch, HelpCircle, BookOpen, Wand2, ArrowRight, Plus, ChevronLeft, ChevronRight, Play, Pause} from 'lucide-react';
import {colourPhotos} from '../lib/catalog';
import {forYou, readViewed, priceBands, colourSwatches, swatchColour, discount, type HomeProduct} from '../lib/home';

type Api = (action: string, data?: Record<string, unknown>) => Promise<any>;
type Pick = {productId: string; name: string; price: number; image?: string; colour: string; fabric: string; why: string};
const err = (e: unknown, fallback: string) => e instanceof Error && e.message ? e.message : fallback;

export function SectionHead({eyebrow, title, action, onAction}: {eyebrow: string; title: string; action?: string; onAction?: () => void}) {
  return <div className="section-heading"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div>
    {action && onAction && <button className="text-link" onClick={onAction}>{action} <ArrowUpRight size={17}/></button>}</div>;
}

function PickCard({p, money, onOpen}: {p: Pick; money: (n: number) => string; onOpen: (id: string) => void}) {
  return <button className="h-pick" onClick={() => onOpen(p.productId)}>
    <span className="h-pick-img">{p.image && <img src={thumb(p.image)} alt={p.name} loading="lazy" decoding="async"/>}</span>
    <span className="h-pick-body"><b>{p.name}</b><em>{money(p.price)}</em><small><Sparkles size={11}/> {p.why}</small></span>
  </button>;
}

// ---------- 1. Ask the 4L stylist (Workers AI) ----------
const SUGGESTIONS = ['Breezy kurta for the office in the heat', 'Eid outfit in gold under QAR 400', 'Something for a Kerala wedding, no black', 'Easy everyday co-ord for the mall'];
export function AskStylist({api, money, onOpen, notify}: {api: Api; money: (n: number) => string; onOpen: (id: string) => void; notify: (m: string) => void}) {
  const [q, setQ] = useState(''), [busy, setBusy] = useState(false), [res, setRes] = useState<any>(null), [asked, setAsked] = useState('');
  async function ask(text: string) {
    const question = text.trim();
    if (question.length < 3) return notify('Tell us a little more about what you are looking for.');
    setBusy(true); setQ(question);
    try { setRes(await api('styleSearch', {question})); setAsked(question); } catch (e) { notify(err(e, 'The stylist is busy. Please try again.')); } finally { setBusy(false); }
  }
  return <section className="h-ask" id="ask-stylist">
    <div className="h-ask-head">
      <span className="h-ai-badge"><Sparkles size={13}/> AI STYLIST</span>
      <h2>Tell us what you need. We’ll find it.</h2>
      <p>Describe the moment, the weather, your colours or your budget, in your own words.</p>
    </div>
    <form className="h-ask-form" onSubmit={e => { e.preventDefault(); ask(q); }}>
      <Search size={18}/>
      <input aria-label="Ask the 4L stylist" maxLength={300} placeholder="e.g. a light ivory kurta for work under QAR 200" value={q} onChange={e => setQ(e.target.value)}/>
      <button className="primary" disabled={busy}>{busy ? <Loader2 className="spin" size={16}/> : <Wand2 size={16}/>}<span>{busy ? 'Styling…' : 'Find my look'}</span></button>
    </form>
    <div className="h-chips">{SUGGESTIONS.map(s => <button key={s} type="button" disabled={busy} onClick={() => ask(s)}>{s}</button>)}</div>
    {busy && !res && <div className="h-pick-grid">{[0, 1, 2, 3].map(i => <div key={i} className="h-pick h-skeleton"/>)}</div>}
    {res && <div className={'h-ask-result' + (busy ? ' busy' : '')}>
      <p className="h-answer"><Sparkles size={15}/> <span><b>“{asked}”</b> {res.answer}</span></p>
      {res.tips?.length > 0 && <ul className="h-tips">{res.tips.map((t: string) => <li key={t}>{t}</li>)}</ul>}
      <div className="h-pick-grid">{(res.picks || []).map((p: Pick) => <PickCard key={p.productId} p={p} money={money} onOpen={onOpen}/>)}</div>
      <small className="muted">{res.source === 'ai' ? 'Styled by AI from pieces in stock now.' : 'Matched from pieces in stock now.'} Prices in QAR.</small>
    </div>}
  </section>;
}

// ---------- 2. AI studio: every AI tool in one place ----------
export function AiStudio({go, onFavourite}: {go: (p: string) => void; onFavourite: () => void}) {
  const tools: {icon: ReactNode; title: string; text: string; cta: string; run: () => void}[] = [
    {icon: <Wand2/>, title: 'Ask the stylist', text: 'Search in your own words: the occasion, the heat, your budget.', cta: 'Ask now', run: () => document.getElementById('ask-stylist')?.scrollIntoView({behavior: 'smooth', block: 'start'})},
    {icon: <CalendarHeart/>, title: 'Occasion planner', text: 'One wedding, three functions? Get a look planned for each event.', cta: 'Plan my looks', run: () => go('occasion-planner')},
    {icon: <Camera/>, title: 'Fits like my favourite', text: 'Photograph a piece that fits you well. We match your size.', cta: 'Match my size', run: onFavourite},
    {icon: <MapPin/>, title: 'Dress for Doha', text: 'Mall, office, majlis or National Day: what to wear, where.', cta: 'Ask the guide', run: () => go('qatar')},
  ];
  return <section className="h-studio">
    <SectionHead eyebrow="NEW · 4L AI STUDIO" title="Your personal stylist, always on."/>
    <div className="h-studio-grid">{tools.map(t => <button key={t.title} className="h-tool" onClick={t.run}>
      <span className="h-tool-icon">{t.icon}</span><b>{t.title}</b><p>{t.text}</p><em>{t.cta} <ArrowUpRight size={14}/></em></button>)}</div>
  </section>;
}

// ---------- 3. This month in Doha (cached Workers AI guide) ----------
export function DohaThisMonth({money, onOpen, go}: {money: (n: number) => string; onOpen: (id: string) => void; go: (p: string) => void}) {
  const [m, setM] = useState<any>(null);
  useEffect(() => { fetch('/api/store?action=qatarMonth').then(r => r.ok ? r.json() : null).then((d: any) => { if (d?.picks?.length) setM(d); }).catch(() => {}); }, []);
  if (!m) return null;
  const c = m.climate || {};
  return <section className="h-month">
    <div className="h-month-copy">
      <span className="h-ai-badge"><Sparkles size={13}/> AI EDIT · {String(c.month || '').toUpperCase()} IN DOHA</span>
      <h2>{m.headline || 'Dressed for this month.'}</h2>
      <div className="h-weather"><Thermometer size={16}/> {c.high}°C day · {c.low}°C night · {c.humidity} humidity</div>
      {m.intro && <p>{m.intro}</p>}
      {m.tips?.length > 0 && <ul className="h-tips">{m.tips.slice(0, 3).map((t: string) => <li key={t}>{t}</li>)}</ul>}
      <button className="text-link" onClick={() => go('qatar')}>More for life in Qatar <ArrowUpRight size={17}/></button>
    </div>
    <div className="h-pick-grid two">{m.picks.slice(0, 4).map((p: Pick) => <PickCard key={p.productId} p={p} money={money} onOpen={onOpen}/>)}</div>
  </section>;
}

// ---------- 4. Picked for you + recently viewed ----------
export function ForYou({catalog, saved, cart, card}: {catalog: HomeProduct[]; saved: string[]; cart: {product: string}[]; card: (p: any, i: number) => ReactNode}) {
  const [viewed, setViewed] = useState<string[]>([]);
  useEffect(() => setViewed(readViewed()), []);
  const picks = forYou(catalog, {saved, viewed, cart: cart.map(x => x.product)}, 4);
  const recent = viewed.map(id => catalog.find(p => p.id === id)).filter(Boolean).slice(0, 8) as HomeProduct[];
  if (!picks.length && !recent.length) return null;
  return <>
    {picks.length > 0 && <section className="h-foryou">
      <div className="section-heading"><div><span className="h-ai-badge"><Sparkles size={13}/> PICKED FOR YOU</span><h2>Chosen from what you love.</h2></div></div>
      <div className="h-rail">{picks.map((x, i) => <div className="h-rail-item" key={x.product.id}>{card(x.product, i + 4)}<small className="h-why"><Sparkles size={11}/> {x.why}</small></div>)}</div>
    </section>}
    {recent.length > 0 && <section className="h-recent">
      <SectionHead eyebrow="PICK UP WHERE YOU LEFT OFF" title="Recently viewed."/>
      <div className="h-rail">{recent.map((p, i) => <div className="h-rail-item" key={p.id}>{card(p, i + 4)}</div>)}</div>
    </section>}
  </>;
}

// ---------- 5. Product rail ----------
export function ProductRail({eyebrow, title, products, card, action, onAction, className = ''}: {eyebrow: string; title: string; products: HomeProduct[]; card: (p: any, i: number) => ReactNode; action?: string; onAction?: () => void; className?: string}) {
  const ref = useRef<HTMLDivElement>(null);
  if (!products.length) return null;
  return <section className={'h-rail-section ' + className}>
    <SectionHead eyebrow={eyebrow} title={title} action={action} onAction={onAction}/>
    <div className="h-rail" ref={ref}>{products.map((p, i) => <div className="h-rail-item" key={p.id}>{discount(p) > 0 && <span className="h-off">−{discount(p)}%</span>}{card(p, i + 4)}</div>)}</div>
  </section>;
}

// ---------- 6. Offer banner ----------
export function OfferBanner({cfg, notify, onShop}: {cfg: Record<string, any>; notify: (m: string) => void; onShop: () => void}) {
  const code = String(cfg.coupon || ''), pct = Number(cfg.couponPercent) || 0;
  if (!code || !pct) return null;
  const copy = () => { navigator.clipboard?.writeText(code).then(() => notify('Code ' + code + ' copied. Apply it at checkout.')).catch(() => notify('Use code ' + code + ' at checkout.')); };
  return <section className="h-offer">
    <div><span className="eyebrow">A LITTLE WELCOME GIFT</span><h2>{pct}% off your order.</h2><p>Use the code at checkout{Number(cfg.freeShipping) > 0 ? ` · Free delivery over QAR ${cfg.freeShipping}` : ''}. Cash on delivery across Qatar.</p></div>
    <div className="h-offer-actions"><button className="h-code" onClick={copy} aria-label={'Copy code ' + code}><Tag size={16}/> {code} <Copy size={14}/></button><button className="cream-button" onClick={onShop}>Shop now <ArrowUpRight size={17}/></button></div>
  </section>;
}

// ---------- 7. Shop by price / colour ----------
export function ShopByPrice({catalog, onShop}: {catalog: HomeProduct[]; onShop: (f: Record<string, unknown>) => void}) {
  const bands = priceBands(catalog);
  if (bands.length < 2) return null;
  return <section className="h-price">
    <SectionHead eyebrow="BEAUTIFUL AT EVERY BUDGET" title="Shop by price."/>
    <div className="h-price-grid">{bands.map(b => <button key={b.label} onClick={() => onShop(b.max ? {price: String(b.max - 1)} : {})}>
      {b.image && <img src={thumb(b.image)} alt="" loading="lazy" decoding="async"/>}<span><small>{b.sub}</small><b>{b.label}</b><em>{b.count} {b.count === 1 ? 'piece' : 'pieces'} <ArrowUpRight size={14}/></em></span></button>)}</div>
  </section>;
}
export function ShopByColour({catalog, onShop}: {catalog: HomeProduct[]; onShop: (f: Record<string, unknown>) => void}) {
  const sw = colourSwatches(catalog);
  if (sw.length < 3) return null;
  return <section className="h-colours">
    <SectionHead eyebrow="FIND YOUR SHADE" title="Shop by colour."/>
    <div className="h-colour-row">{sw.map(c => <button key={c.name} onClick={() => onShop({colour: c.name})}>
      <span style={{background: swatchColour(c.name)}}/><b>{c.name}</b><small>{c.count}</small></button>)}</div>
  </section>;
}

// ---------- 8. The 4L promise ----------
export function Promise4L({sizes}: {sizes: string[]}) {
  const items = [
    {icon: <Ruler/>, title: `Sizes ${sizes[0]}–${sizes[sizes.length - 1]}`, text: 'Every piece in an inclusive size range, with a size chart and AI fit notes.'},
    {icon: <Truck/>, title: 'Delivery across Qatar', text: 'Cash on delivery, with order tracking from the moment you checkout.'},
    {icon: <Heart/>, title: 'Size exchange support', text: 'Not quite right? Our team helps you find the fit that is.'},
    {icon: <MessageCircle/>, title: 'Real stylists on WhatsApp', text: 'Ask a person anytime about fabrics, fit or what to wear.'},
  ];
  return <section className="h-promise">{items.map(i => <div key={i.title}><span>{i.icon}</span><b>{i.title}</b><p>{i.text}</p></div>)}</section>;
}

// ---------- 9. Help & services ----------
export function HelpLinks({go}: {go: (p: string) => void}) {
  const links: {icon: ReactNode; label: string; page: string}[] = [
    {icon: <Ruler/>, label: 'Size guide', page: 'size'}, {icon: <PackageSearch/>, label: 'Track order', page: 'track'}, {icon: <Gift/>, label: 'Gifting', page: 'gift'},
    {icon: <BookOpen/>, label: 'Lookbook', page: 'lookbook'}, {icon: <HelpCircle/>, label: 'FAQs', page: 'faq'}, {icon: <Heart/>, label: 'Wishlist', page: 'wishlist'},
  ];
  return <section className="h-help">
    <SectionHead eyebrow="HERE TO HELP" title="Everything in one tap."/>
    <div className="h-help-grid">{links.map(l => <button key={l.page} onClick={() => go(l.page)}>{l.icon}<b>{l.label}</b></button>)}</div>
  </section>;
}

// ---------- 10. Visit the store ----------
export function StoreVisit({cfg}: {cfg: Record<string, any>}) {
  const address = String(cfg.address || ''), phones = String(cfg.footerPhones || '').split('\n').map(s => s.trim()).filter(Boolean);
  if (!address) return null;
  return <section className="h-visit">
    <div className="h-visit-map" aria-hidden="true"><MapPin size={42}/><span>DOHA · QATAR</span></div>
    <div className="h-visit-copy">
      <span className="eyebrow">COME SAY HELLO</span><h2>Try it on in our Doha store.</h2>
      <p><MapPin size={16}/> {address}</p>
      {phones.length > 0 && <p><Phone size={16}/> {phones.map((p, i) => <a key={p} href={'tel:' + p.replace(/\s/g, '')}>{p}{i < phones.length - 1 ? ' · ' : ''}</a>)}</p>}
      <p><Clock size={16}/> Message us on WhatsApp to check today’s opening hours.</p>
      <div className="h-visit-actions">
        <a className="primary" href={'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(address)} target="_blank" rel="noreferrer">Get directions <ArrowUpRight size={16}/></a>
        {cfg.whatsapp && <a className="outline" href={'https://wa.me/' + cfg.whatsapp} target="_blank" rel="noreferrer"><MessageCircle size={16}/> WhatsApp us</a>}
      </div>
    </div>
  </section>;
}

// ---------- Slim text-only hero slider (phones) ----------
// No photos, so it paints instantly. Swipe or wait; it advances every 5 seconds
// (not for people who ask their device for reduced motion).
type Slide = {eyebrow: string; title: string; action: string; onClick: () => void; tone: string};
export function HeroSlider({slides}: {slides: Slide[]}) {
  const track = useRef<HTMLDivElement>(null), [index, setIndex] = useState(0), touched = useRef(0);
  const goTo = (i: number) => { const t = track.current; if (t) t.scrollTo({left: i * t.clientWidth, behavior: 'smooth'}); };
  useEffect(() => {
    if (slides.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => {
      const t = track.current;
      if (!t || Date.now() - touched.current < 6000 || document.hidden) return;
      const i = Math.round(t.scrollLeft / t.clientWidth);
      goTo((i + 1) % slides.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [slides.length]);
  return <section className="m-slider" aria-roledescription="carousel" aria-label="Highlights">
    <div className="m-track" ref={track} onPointerDown={() => { touched.current = Date.now(); }} onTouchStart={() => { touched.current = Date.now(); }}
      onScroll={e => { const t = e.currentTarget; setIndex(Math.round(t.scrollLeft / Math.max(1, t.clientWidth))); }}>
      {slides.map((s, i) => <div className="m-slide" key={i} role="group" aria-roledescription="slide" aria-label={(i + 1) + ' of ' + slides.length}>
        <div className={'m-card ' + s.tone}><div><small>{s.eyebrow}</small><h2>{s.title}</h2></div>
        <button onClick={s.onClick}>{s.action} <ArrowUpRight size={15}/></button></div>
      </div>)}
    </div>
    {slides.length > 1 && <div className="m-dots">{slides.map((_, i) => <button key={i} aria-label={'Show slide ' + (i + 1)} className={i === index ? 'on' : ''} onClick={() => { touched.current = Date.now(); goTo(i); }}/>)}</div>}
  </section>;
}

// ---------- Boutique hero: a lit shop wall, a moving rail of pieces, a basket and a till ----------
// Hover a piece (or tap it on a phone) and it turns on its hanger to show its back photo.
// Drag a piece into the basket to add it to the bag (on a phone: press and hold, then drag).
// Every piece also has an Add button, so the same works from the keyboard.
type BoutiqueProduct = {id: string; name: string; price: number; image?: string; gallery?: string; colourImages?: unknown; colour?: string; category?: string};
type BagLine = {variant: string; name: string; image?: string; qty: number; price: number};
const backPhoto = (p: BoutiqueProduct) => colourPhotos(p, String(p.colour || ''))[1] || '';
export function BoutiqueHero({products, bag, money, onOpen, onAdd, onCheckout, onShop, eyebrow, tagline, title, subtitle, action}: {
  products: BoutiqueProduct[]; bag: BagLine[]; money: (n: number) => string; onOpen: (p: BoutiqueProduct) => void; onAdd: (p: BoutiqueProduct) => void;
  onCheckout: () => void; onShop: () => void; eyebrow: string; tagline: string; title: string; subtitle?: string; action: string;
}) {
  const pieces = products.filter(p => p.image).slice(0, 8);
  const [turned, setTurned] = useState(-1);
  const [paused, setPaused] = useState(false), [hovering, setHovering] = useState(false);
  const [ghost, setGhost] = useState<{src: string; x: number; y: number} | null>(null);
  const [over, setOver] = useState(false), [landed, setLanded] = useState('');
  const rail = useRef<HTMLDivElement>(null), basket = useRef<HTMLDivElement>(null);
  const drag = useRef<{p: BoutiqueProduct; src: string; x: number; y: number; on: boolean; touch: boolean; timer: number; moved: boolean} | null>(null);
  const justDragged = useRef(false), edge = useRef({v: 0, raf: 0});
  const total = bag.reduce((n, x) => n + x.price * x.qty, 0), count = bag.reduce((n, x) => n + x.qty, 0);

  // The rail drifts along on its own, one piece at a time; it waits while a visitor is
  // hovering, dragging or has paused it, and stays still for people who prefer less motion.
  useEffect(() => {
    if (paused || hovering || ghost || pieces.length < 2) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => step(1, true), 3800);
    return () => window.clearInterval(id);
  }, [paused, hovering, ghost, pieces.length]);
  function step(dir: number, wrap = false) {
    const el = rail.current; if (!el) return;
    const card = el.querySelector<HTMLElement>('.bh-piece'); const w = card ? card.offsetWidth + parseFloat(getComputedStyle(el).columnGap || '0') : el.clientWidth / 3;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
    if (wrap && dir > 0 && end) el.scrollTo({left: 0, behavior: 'smooth'});
    else el.scrollBy({left: dir * w, behavior: 'smooth'});
  }

  // ---- dragging (mouse, pen and touch all use pointer events) ----
  const overBasket = (x: number, y: number) => { const r = basket.current?.getBoundingClientRect(); return !!r && x >= r.left - 12 && x <= r.right + 12 && y >= r.top - 12 && y <= r.bottom + 12; };
  useEffect(() => {
    // While a touch drag is on, stop the page from scrolling under the finger.
    const block = (e: TouchEvent) => { if (drag.current?.on) e.preventDefault(); };
    window.addEventListener('touchmove', block, {passive: false});
    return () => window.removeEventListener('touchmove', block);
  }, []);
  function start(e: ReactPointerEvent<HTMLElement>, p: BoutiqueProduct) {
    if (e.button !== 0) return;
    const touch = e.pointerType !== 'mouse', x = e.clientX, y = e.clientY;
    const d = {p, src: thumb(p.image), x, y, on: false, touch, timer: 0, moved: false};
    drag.current = d;
    // On a phone a swipe still scrolls the rail; a press-and-hold picks the piece up.
    if (touch) d.timer = window.setTimeout(() => { if (drag.current === d && !d.moved) { d.on = true; setGhost({src: d.src, x: d.x, y: d.y}); navigator.vibrate?.(12); } }, 320);
    const move = (ev: PointerEvent) => {
      const c = drag.current; if (!c) return;
      const far = Math.hypot(ev.clientX - x, ev.clientY - y) > 8;
      if (!c.on && far) { if (c.touch) { c.moved = true; return; } c.on = true; }
      c.x = ev.clientX; c.y = ev.clientY;
      if (c.on) { setGhost({src: c.src, x: ev.clientX, y: ev.clientY}); setOver(overBasket(ev.clientX, ev.clientY)); autoScroll(ev.clientY); }
    };
    const end = (ev: PointerEvent) => {
      const c = drag.current; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
      cancelAnimationFrame(edge.current.raf); edge.current = {v: 0, raf: 0};
      if (!c) return; window.clearTimeout(c.timer); drag.current = null;
      if (c.on) {
        justDragged.current = true; setTimeout(() => { justDragged.current = false; }, 50);
        if (ev.type === 'pointerup' && overBasket(ev.clientX, ev.clientY)) { onAdd(c.p); setLanded(c.p.id); setTimeout(() => setLanded(''), 700); }
      }
      setGhost(null); setOver(false);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  }
  // Near the top or bottom of the screen the page scrolls along with the dragged piece,
  // so the basket can be reached on a small screen.
  function autoScroll(y: number) {
    const zone = 80, h = window.innerHeight;
    edge.current.v = y > h - zone ? Math.ceil((y - (h - zone)) / 6) : y < zone ? -Math.ceil((zone - y) / 6) : 0;
    if (!edge.current.v || edge.current.raf) return;
    const tick = () => {
      const c = drag.current, v = edge.current.v;
      // Stop going down once the whole basket is on screen (clear of the phone tab bar).
      const r = basket.current?.getBoundingClientRect(), shown = !!r && r.bottom <= window.innerHeight - 72;
      if (!c?.on || !v || (v > 0 && shown)) { edge.current.raf = 0; return; }
      window.scrollBy({top: v, behavior: 'instant'}); setOver(overBasket(c.x, c.y));
      edge.current.raf = requestAnimationFrame(tick);
    };
    edge.current.raf = requestAnimationFrame(tick);
  }
  function tap(i: number, p: BoutiqueProduct) {
    if (justDragged.current) return;
    // A mouse already turned the piece on hover, so a click opens it; a finger turns first.
    if (window.matchMedia('(hover: hover)').matches || turned === i) onOpen(p); else setTurned(i);
  }

  return <section className="boutique-hero" aria-label={eyebrow}>
    <div className="bh-wall" aria-hidden="true"><span/><span/><span/></div>
    <div className="bh-head">
      <small className="bh-eyebrow">{eyebrow} <em><i/> {tagline}</em></small>
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </div>
    <div className="bh-stage" onPointerEnter={e => { if (e.pointerType === 'mouse') setHovering(true); }} onPointerLeave={() => setHovering(false)}>
      <div className="bh-rail-bar" aria-hidden="true"/>
      <div className="bh-row" ref={rail}>
        {pieces.map((p, i) => {
          const back = backPhoto(p), on = turned === i;
          return <div key={p.id} className={'bh-piece' + (on ? ' on' : '') + (ghost && drag.current?.p.id === p.id ? ' lifted' : '')} style={{'--i': i} as CSSProperties}>
            <button className="bh-hang" aria-label={'Open ' + p.name + ', ' + money(p.price)}
              onPointerDown={e => start(e, p)} onClick={() => tap(i, p)} onContextMenu={e => e.preventDefault()} onDragStart={e => e.preventDefault()}>
              <span className="bh-swing">
                <svg className="bh-hanger" viewBox="0 0 60 34" aria-hidden="true"><path d="M30 13 V8 a4.5 4.5 0 1 1 4.5 -4.5" fill="none" stroke="#8d8781" strokeWidth="1.6" strokeLinecap="round"/><path d="M30 13 L4 31 Q2 33 5 33 H55 Q58 33 56 31 Z" fill="none" stroke="#a49d97" strokeWidth="1.6" strokeLinejoin="round"/></svg>
                <span className="bh-flip">
                  <span className="bh-face bh-front"><img src={thumb(p.image)} alt="" loading={i < 3 ? 'eager' : 'lazy'} fetchPriority={i < 2 ? 'high' : 'low'} decoding="async" draggable={false}/></span>
                  <span className={'bh-face bh-back' + (back ? ' photo' : '')}>
                    <img src={thumb(back || p.image)} alt="" loading="lazy" decoding="async" draggable={false}/>
                    <span><small>{back ? 'The back' : p.category || p.colour}</small><b>{p.name}</b><i>Look closer <ArrowUpRight size={12}/></i></span>
                  </span>
                </span>
              </span>
            </button>
            <div className="bh-card"><b>{p.name}</b><span>{money(p.price)}</span>
              <button aria-label={'Add ' + p.name + ' to basket'} onClick={() => onAdd(p)}><Plus size={13}/></button></div>
          </div>;
        })}
      </div>
      {pieces.length > 2 && <div className="bh-controls">
        <button aria-label="Previous pieces" onClick={() => step(-1)}><ChevronLeft size={15}/></button>
        <button aria-label={paused ? 'Play the rail' : 'Pause the rail'} onClick={() => setPaused(!paused)}>{paused ? <Play size={13}/> : <Pause size={13}/>}</button>
        <button aria-label="Next pieces" onClick={() => step(1, true)}><ChevronRight size={15}/></button>
      </div>}
      <div className="bh-counter" aria-hidden="true"/>
    </div>
    <div className="bh-strip">
      <div className="bh-intro"><small>01 / The rail</small><h2>Make it your look.</h2>
        <p><span className="bh-mouse">Hover to see the back. Click for details, or drag a piece to your basket.</span><span className="bh-touch">Tap a piece to see the back. Press and hold, then drag it into your basket.</span></p>
        <button className="bh-shop" onClick={onShop}>{action} <ArrowRight size={15}/></button></div>
      <div className={'bh-basket' + (ghost ? ' ready' : '') + (over ? ' over' : '') + (landed ? ' landed' : '')} ref={basket}>
        <small>02 / Your picks</small>
        <div className="bh-basket-body">
          <svg viewBox="0 0 220 120" aria-hidden="true" className="bh-basket-art">
            <path d="M58 36 Q60 6 110 6 Q160 6 162 36" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/>
            <path d="M14 38 H206 L190 112 H30 Z" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round"/>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => <line key={'v' + k} x1={34 + k * 19} y1="40" x2={40 + k * 17.5} y2="110" stroke="currentColor" strokeWidth="2"/>)}
            {[0, 1, 2].map(k => <line key={'h' + k} x1={18 + k * 4} y1={58 + k * 18} x2={202 - k * 4} y2={58 + k * 18} stroke="currentColor" strokeWidth="2"/>)}
          </svg>
          <div className="bh-basket-items">{bag.slice(-4).map(x => <img key={x.variant} src={thumb(x.image)} alt="" decoding="async"/>)}</div>
        </div>
        <p role="status">{over ? 'Let go to add' : ghost ? 'Drop it in here' : count ? count + (count === 1 ? ' piece' : ' pieces') + ' in your basket' : 'Drag a piece in here'}</p>
      </div>
      <div className="bh-till"><small>03 / The till</small>
        <div className="bh-screen"><span>Order total</span><b>{money(total)}</b></div>
        <button className="bh-checkout" disabled={!count} onClick={onCheckout}>Checkout <ArrowUpRight size={15}/></button>
      </div>
    </div>
    {ghost && <img className="bh-ghost" src={ghost.src} alt="" style={{left: ghost.x, top: ghost.y}}/>}
  </section>;
}
