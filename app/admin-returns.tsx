"use client";
import {useMemo, useState} from 'react';
import {ArrowLeft, ArrowUpRight, RotateCcw} from 'lucide-react';
import type {Order, ReturnLine} from '../lib/orders';

// Admin > Returns: every return processed after delivery (stock back, sale reduced).
// Customer-submitted requests live separately under "Return requests".
export type OrderReturn = {id: string; created: string; orderId: string; customer?: string; email?: string; items: ReturnLine[];
  qty: number; amount: number; reason: string; note?: string; processedBy?: string; processedByName?: string; refundDueAdded?: boolean};

const qar = (fils: number) => 'QAR ' + (fils / 100).toLocaleString('en-QA', {maximumFractionDigits: 2});
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Qatar'});
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Qatar'});
/** Qatar calendar date (YYYY-MM-DD) of a timestamp, to compare with the date filters. */
const qatarDate = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3600e3).toISOString().slice(0, 10);
export const shortReturnId = (id: string) => 'R-' + id.replace(/^ret-/, '').replace(/-/g, '').slice(0, 8).toUpperCase();
const itemsText = (r: OrderReturn) => r.items.map(l => l.qty + ' × ' + l.name + (l.size ? ' (' + l.size + ')' : '')).join(', ');

export default function ReturnsPage({returns, orders, openOrder}: {returns: OrderReturn[]; orders: Order[]; openOrder: (o: Order) => void}) {
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [orderNo, setOrderNo] = useState(''), [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => {
    const q = orderNo.trim().toLowerCase();
    return [...returns].sort((a, b) => String(b.created).localeCompare(String(a.created)))
      .filter(r => (!from || qatarDate(r.created) >= from) && (!to || qatarDate(r.created) <= to) && (!q || r.orderId.toLowerCase().includes(q)));
  }, [returns, from, to, orderNo]);
  const units = list.reduce((n, r) => n + r.qty, 0), refunds = list.reduce((n, r) => n + r.amount, 0);
  const current = open ? returns.find(r => r.id === open) : null;

  if (current) {
    const order = orders.find(o => o.id === current.orderId);
    return <section className="panel return-detail">
      <button className="text-link" onClick={() => setOpen(null)}><ArrowLeft size={15}/> Returns</button>
      <div className="between"><h2>{shortReturnId(current.id)}</h2>
        {order && <button className="outline" onClick={() => openOrder(order)}>Open order {order.id} <ArrowUpRight size={14}/></button>}</div>
      <p className="muted">{day(current.created)} {time(current.created)} · processed by {current.processedByName || current.processedBy || 'Staff'}{current.processedBy && current.processedByName !== current.processedBy ? ' (' + current.processedBy + ')' : ''}</p>
      <div className="stat-grid">
        <div className="stat"><small>Order</small><b>{current.orderId}</b></div>
        <div className="stat"><small>Customer</small><b>{current.customer || '—'}</b><span>{current.email}</span></div>
        <div className="stat"><small>Reason</small><b>{current.reason}</b></div>
        <div className="stat"><small>Refund</small><b>{qar(current.amount)}</b><span>{current.refundDueAdded ? 'Added to the order’s refund due' : 'Order was unpaid (COD): sale reduced'}</span></div>
      </div>
      <table><thead><tr><th>Item</th><th>Size / colour</th><th>SKU</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Refund</th></tr></thead>
        <tbody>{current.items.map(l => <tr key={l.variant}><td>{l.name}</td><td>{[l.size, l.colour].filter(Boolean).join(' / ')}</td><td>{l.code || '—'}</td>
          <td className="num">{l.qty}</td><td className="num">{qar(l.unitPrice)}</td><td className="num">{qar(l.amount)}</td></tr>)}</tbody></table>
      {current.note && <p><b>Note:</b> {current.note}</p>}
      <p className="muted small">Refund = price paid after the order&apos;s discount × quantity. Delivery and gift wrap are not refunded. The items went back into stock when the return was saved.</p>
    </section>;
  }

  return <section className="panel returns-page">
    <div className="returns-filters">
      <label>From<input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)}/></label>
      <label>To<input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)}/></label>
      <label>Order number<input value={orderNo} onChange={e => setOrderNo(e.target.value)} placeholder="4L-…"/></label>
      {(from || to || orderNo) && <button className="text-link" onClick={() => { setFrom(''); setTo(''); setOrderNo(''); }}>Clear filters</button>}
      <span className="muted returns-total">{list.length} return(s) · {units} item(s) · {qar(refunds)}</span>
    </div>
    {returns.length ? <div className="table-scroll"><table className="orders-table">
      <thead><tr><th>Return ID</th><th>Order</th><th>Customer</th><th>Items</th><th className="num">Qty</th><th className="num">Refund</th><th>Reason</th><th>Date</th><th>Processed by</th></tr></thead>
      <tbody>{list.map(r => <tr key={r.id} className="clickable" onClick={() => setOpen(r.id)}>
        <td><b>{shortReturnId(r.id)}</b></td><td>{r.orderId}</td><td>{r.customer}</td><td>{itemsText(r)}</td>
        <td className="num">{r.qty}</td><td className="num">{qar(r.amount)}</td><td>{r.reason}</td><td>{day(r.created)}</td><td>{r.processedByName || r.processedBy}</td></tr>)}</tbody>
    </table>{!list.length && <p className="empty">No returns match these filters.</p>}</div>
      : <div className="empty"><RotateCcw/><h3>No returns yet.</h3><p>Open a delivered or completed order and choose <b>Return Items</b>. Stock goes back automatically and the refund is taken off your sales.</p></div>}
  </section>;
}
