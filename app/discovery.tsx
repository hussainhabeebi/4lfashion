"use client";
// Storefront side of the Workers AI discovery features (see lib/discovery-ai.ts):
// natural-language search results and the personalised feed. Both fail quietly: if the
// API is unavailable, the storefront keeps its keyword search and catalogue order.
import {useEffect, useRef, useState} from 'react';
import {Sparkles} from 'lucide-react';
import {readViewed} from '../lib/home';

type Filters = {categories?: string[]; colours?: string[]; occasions?: string[]; fabrics?: string[]; fits?: string[]; avoidColours?: string[]; maxPrice?: number; minPrice?: number};
export type SmartResult = {q: string; rank: Map<string, number>; chips: string[]; source: string};
export type Feed = {order: string[]; picks: {id: string; why: string}[]; source: string};

const post = async (action: string, data: Record<string, unknown>): Promise<unknown> => {
  const r = await fetch('/api/store', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({action, ...data})});
  if (!r.ok) throw Error('request failed');
  return r.json();
};

/** What the search understood, as short chips ("red", "Occasion wear", "under QAR 300"). */
export function chipsOf(f: Filters = {}) {
  return [...(f.colours || []), ...(f.categories || []), ...(f.occasions || []), ...(f.fabrics || []), ...(f.fits || []).map(x => x + ' fit'),
    ...(f.avoidColours || []).map(c => 'no ' + c), f.minPrice ? `over QAR ${f.minPrice}` : '', f.maxPrice ? `under QAR ${f.maxPrice}` : ''].filter(Boolean).slice(0, 6);
}

/**
 * Understands free-text searches. Single short words stay on the instant keyword search;
 * anything longer ("red flowy dress with sleeves") asks the server after a short pause.
 */
export function useSmartSearch(query: string) {
  const [res, setRes] = useState<SmartResult | null>(null), [done, setDone] = useState('');
  const q = query.replace(/\s+/g, ' ').trim(), wanted = q.length >= 4 && (q.includes(' ') || q.length >= 8);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    const t = setTimeout(() => {
      post('smartSearch', {q}).then(raw => {
        const d = raw as {results?: {id: string}[]; filters?: Filters; source?: string};
        if (live) setRes({q, rank: new Map((d.results || []).map((x, i) => [x.id, i])), chips: chipsOf(d.filters), source: d.source || 'rules'});
      }).catch(() => {}).finally(() => { if (live) setDone(q); });
    }, 450);
    return () => { live = false; clearTimeout(t); };
  }, [q, wanted]);
  return {smart: wanted && res?.q === q ? res : null, busy: wanted && done !== q && res?.q !== q};
}

const OFF_KEY = '4l-personal-off';
export const personalisationOn = () => { try { return localStorage.getItem(OFF_KEY) !== '1'; } catch { return true; } };
export function setPersonalisation(on: boolean) { try { if (on) localStorage.removeItem(OFF_KEY); else localStorage.setItem(OFF_KEY, '1'); } catch { /* storage unavailable */ } }

/**
 * The shopper's feed: product order and "picked for you" reasons, refreshed when they save,
 * add to the bag, view pieces or sign in. Nothing is sent when personalisation is turned off.
 */
export function useFeed({ready, saved, cart, userId, tick}: {ready: boolean; saved: string[]; cart: string[]; userId?: string; tick: unknown}) {
  const [feed, setFeed] = useState<Feed | null>(null), [on, setOn] = useState(() => typeof window === 'undefined' || personalisationOn());
  const key = JSON.stringify([saved.slice(0, 30), cart.slice(0, 20), userId || '']);
  const last = useRef('');
  useEffect(() => {
    if (!ready || !on) return;
    const [s, c, u] = JSON.parse(key) as [string[], string[], string], viewed = readViewed(), sig = JSON.stringify([key, viewed.slice(0, 20)]);
    if (sig === last.current || (!viewed.length && !s.length && !c.length && !u)) return;
    let live = true;
    const t = setTimeout(() => {
      last.current = sig;
      post('feed', {signals: {viewed, saved: s, cart: c}}).then(raw => { const d = raw as Feed; if (live) setFeed(d.order?.length ? d : null); }).catch(() => { last.current = ''; });
    }, 600);
    return () => { live = false; clearTimeout(t); };
  }, [ready, key, tick, on]);
  const toggle = (next: boolean) => { setPersonalisation(next); setOn(next); last.current = ''; if (!next) { setFeed(null); if (userId) post('tasteReset', {}).catch(() => {}); } };
  return {feed: on ? feed : null, personal: on, setPersonal: toggle};
}

export function SmartSearchNote({chips, busy, source}: {chips: string[]; busy: boolean; source?: string}) {
  if (busy && !chips.length) return <p className="smart-note" aria-live="polite"><Sparkles size={13}/> Understanding your search…</p>;
  if (!chips.length) return source ? <p className="smart-note"><Sparkles size={13}/> Smart search: closest matches first</p> : null;
  return <p className="smart-note" aria-live="polite"><Sparkles size={13}/> Smart search: {chips.map(c => <span key={c}>{c}</span>)}</p>;
}
