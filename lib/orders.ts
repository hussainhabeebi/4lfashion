// Shared order rules for the server, the admin and the customer account page.
// Money is stored in dirhams x100 (fils), like the rest of the store.

export const FULFILMENT_FLOW = ['Confirmed', 'Packing', 'Shipped', 'Delivered', 'Completed'] as const;
export const ORDER_STATUSES = [...FULFILMENT_FLOW, 'Cancelled'] as const;
/** Set only by processing a return, never chosen by hand. */
export const RETURN_STATUSES = ['Partially Returned', 'Returned'] as const;
export const isReturnStatus = (status: string) => (RETURN_STATUSES as readonly string[]).includes(status);
export type OrderStatus = typeof ORDER_STATUSES[number];

export type OrderLine = {variant: string; qty: number; price: number; name: string; size?: string; colour?: string; image?: string; code?: string; cancelledQty?: number; returnedQty?: number};
export type OrderEvent = {at: string; type: string; message: string; by?: string; internal?: boolean};
export type Order = {
  id: string; created?: string; owner?: string | null; name: string; email: string; phone?: string; address?: string;
  addressDetails?: Record<string, string>; slot?: string; items: OrderLine[];
  subtotal: number; discount: number; shipping: number; giftWrap?: boolean; giftMessage?: string; measurements?: string;
  total: number; currency?: string; source?: string; status: string; payment?: string; paid?: boolean;
  tracking?: string; carrier?: string; version?: number; timeline?: OrderEvent[];
  originalSubtotal?: number; originalDiscount?: number; originalTotal?: number;
  refundDue?: number; refunded?: number; cancelReason?: string; syncStatus?: string;
  /** Sum of item refunds from returns (fils). `total` is never changed by a return: net = total - returnedAmount. */
  returnedAmount?: number; returnIds?: string[];
  /** Staff-flagged test order: hidden from sales figures and deletable. */
  test?: boolean;
};

export const WRAP_FEE = 1000;
export const activeQty = (l: OrderLine) => Math.max(0, l.qty - (l.cancelledQty || 0));
export const itemCount = (o: Order) => o.items.reduce((n, l) => n + activeQty(l), 0);
/** Units the customer kept: bought - cancelled - returned. Also the most that can still be returned. */
export const keptQty = (l: OrderLine) => Math.max(0, activeQty(l) - (l.returnedQty || 0));
/** Sale amount after returns. Use this for every sales/revenue figure. */
export const netTotal = (o: Order) => (o.total || 0) - (o.returnedAmount || 0);
export const isCancelled = (o: Order) => o.status === 'Cancelled';
export const isFulfilled = (o: Order) => ['Shipped', 'Delivered', 'Completed'].includes(o.status);

/** Customers may cancel (whole or items) only before the order is being packed. */
export const customerCanCancel = (o: Order) => o.status === 'Confirmed' && o.source !== 'POS';
/** Staff may cancel until it has left the store. */
export const staffCanCancel = (o: Order) => ['Confirmed', 'Packing'].includes(o.status) || (o.source === 'POS' && o.status === 'Completed');

/**
 * Apply cancellations: `cancel` maps variant -> extra quantity to cancel (omit to cancel
 * everything left). Returns the updated order and what to put back into stock.
 * The discount keeps the original rate; delivery and gift wrap are dropped only when
 * nothing is left. If the order was already paid, the difference becomes a refund due.
 */
export function applyCancellation(o: Order, cancel?: Record<string, number>) {
  const restock: {variant: string; qty: number}[] = [];
  const items = o.items.map(l => {
    const left = activeQty(l);
    const want = cancel ? Math.min(left, Math.max(0, Math.floor(Number(cancel[l.variant]) || 0))) : left;
    if (want > 0) restock.push({variant: l.variant, qty: want});
    return want > 0 ? {...l, cancelledQty: (l.cancelledQty || 0) + want} : l;
  });
  const originalSubtotal = o.originalSubtotal ?? o.subtotal, originalDiscount = o.originalDiscount ?? o.discount;
  const subtotal = items.reduce((n, l) => n + l.price * activeQty(l), 0);
  const allGone = items.every(l => activeQty(l) === 0);
  const discount = originalSubtotal ? Math.round(subtotal * originalDiscount / originalSubtotal) : 0;
  const shipping = allGone ? 0 : o.shipping, wrap = !allGone && o.giftWrap ? WRAP_FEE : 0;
  const total = subtotal - discount + shipping + wrap;
  const refundDue = (o.refundDue || 0) + (o.paid ? Math.max(0, o.total - total) : 0);
  const next: Order = {...o, items, subtotal, discount, shipping, total, refundDue,
    originalSubtotal, originalDiscount, originalTotal: o.originalTotal ?? o.total,
    status: allGone ? 'Cancelled' : o.status};
  return {order: next, restock, allGone, cancelledUnits: restock.reduce((n, r) => n + r.qty, 0)};
}

export function addEvent(o: Order, e: Omit<OrderEvent, 'at'>): Order {
  return {...o, timeline: [...(o.timeline || []), {at: new Date().toISOString(), ...e}].slice(-200)};
}

/** Order timeline including the creation event for orders saved before timelines existed. */
export function timelineOf(o: Order, includeInternal = true): OrderEvent[] {
  const list = o.timeline?.length ? o.timeline : [{at: o.created || new Date().toISOString(), type: 'created', message: 'Order placed'}];
  return list.filter(e => includeInternal || !e.internal);
}

export type PaymentState = {label: string; tone: 'green' | 'amber' | 'red' | ''};
export function paymentState(o: Order): PaymentState {
  if (o.refundDue) return {label: 'Refund due', tone: 'red'};
  if (o.paid) return {label: o.refunded ? 'Partially refunded' : 'Paid', tone: 'green'};
  if (isCancelled(o)) return {label: 'Voided', tone: ''};
  return {label: 'Payment pending', tone: 'amber'};
}
export function fulfilmentState(o: Order): PaymentState {
  if (isCancelled(o)) return {label: 'Cancelled', tone: 'red'};
  if (o.status === 'Returned') return {label: 'Returned', tone: 'red'};
  if (o.status === 'Partially Returned') return {label: 'Partially returned', tone: 'amber'};
  if (o.status === 'Confirmed') return {label: 'Unfulfilled', tone: 'amber'};
  if (o.status === 'Packing') return {label: 'Packing', tone: 'amber'};
  return {label: o.status, tone: 'green'};
}

// ---- Customer messages (email subject/body text and WhatsApp text) ----
export type NotifyEvent = 'confirmed' | 'packing' | 'shipped' | 'delivered' | 'cancelled' | 'items_cancelled' | 'refund';
export const NOTIFY_EVENTS: {key: NotifyEvent; label: string}[] = [
  {key: 'confirmed', label: 'Order confirmation'}, {key: 'packing', label: 'Being packed'},
  {key: 'shipped', label: 'Shipped / out for delivery'}, {key: 'delivered', label: 'Delivered'},
  {key: 'cancelled', label: 'Order cancelled'}, {key: 'items_cancelled', label: 'Items cancelled'},
  {key: 'refund', label: 'Refund issued'},
];
export const statusEvent = (status: string): NotifyEvent | null =>
  ({Confirmed: 'confirmed', Packing: 'packing', Shipped: 'shipped', Delivered: 'delivered', Cancelled: 'cancelled'} as Record<string, NotifyEvent>)[status] || null;

const qar = (fils: number) => 'QAR ' + (fils / 100).toLocaleString('en-QA', {maximumFractionDigits: 2});

export function customerMessage(o: Order, event: NotifyEvent, storeName = '4L Fashion') {
  const first = String(o.name || '').split(' ')[0] || 'there';
  const lines: Record<NotifyEvent, [string, string]> = {
    confirmed: ['Your order ' + o.id + ' is confirmed', `Thank you for your order. We have received it and will let you know when it is on its way. Total: ${qar(o.total)} (${o.payment || 'Cash on delivery'}).`],
    packing: ['Your order ' + o.id + ' is being packed', 'Good news: your order is being carefully packed.'],
    shipped: ['Your order ' + o.id + ' is on its way', 'Your order has left our store and is on its way to you.' + (o.carrier || o.tracking ? ` ${o.carrier || 'Courier'}${o.tracking ? ' · tracking ' + o.tracking : ''}.` : '')],
    delivered: ['Your order ' + o.id + ' has been delivered', 'Your order has been delivered. We hope you love it. Reply to us if anything is not quite right.'],
    cancelled: ['Your order ' + o.id + ' has been cancelled', 'Your order has been cancelled.' + (o.cancelReason ? ' Reason: ' + o.cancelReason + '.' : '') + (o.refundDue ? ` A refund of ${qar(o.refundDue)} is due and our team will arrange it.` : '')],
    items_cancelled: ['Items cancelled from order ' + o.id, `Some items in your order were cancelled. Your new order total is ${qar(o.total)}.` + (o.refundDue ? ` A refund of ${qar(o.refundDue)} is due.` : '')],
    refund: ['Refund for order ' + o.id, 'Your refund has been issued. It may take a few days to appear.'],
  };
  const [subject, body] = lines[event];
  return {subject: subject + ' · ' + storeName, greeting: `Hi ${first},`, body, whatsapp: `Hi ${first}, ${body} Order ${o.id} · ${storeName}`};
}

/** International number for WhatsApp: digits only; Qatar 8-digit numbers get +974. */
export function whatsappNumber(phone?: string) {
  const d = String(phone || '').replace(/\D/g, '').replace(/^00/, '');
  return d.length === 8 ? '974' + d : d;
}

// ---- Returns (staff-processed, after delivery) ----
export const RETURN_REASONS = ['Wrong size', 'Damaged', 'Not as expected', 'Other'] as const;
export type ReturnLine = {variant: string; name: string; size?: string; colour?: string; code?: string; image?: string; qty: number; unitPrice: number; amount: number};

/** Delivered/completed orders (and ones already partly returned) that still have kept items. */
export const canReturn = (o: Order) => !o.test && ['Delivered', 'Completed', 'Partially Returned'].includes(o.status) && o.items.some(l => keptQty(l) > 0);

/**
 * Refund for the first `n` returned units of a line: the price paid after the order's discount
 * (same rate cancellations use). Computed cumulatively so repeated partial returns never add up
 * to more than was paid for the line. Delivery and gift wrap are not refunded.
 */
export function lineRefund(o: Order, l: OrderLine, n: number) {
  const sub = o.originalSubtotal ?? o.subtotal, disc = o.originalDiscount ?? o.discount;
  const rate = sub > 0 ? Math.min(1, Math.max(0, disc / sub)) : 0;
  return Math.round(l.price * n * (1 - rate));
}

/**
 * Apply a return: `want` maps variant -> quantity to return now. Validates quantities against
 * what the customer kept and returns the updated order, the return lines and what to restock.
 * A paid order also gets the refund added to `refundDue`, so staff can mark it as issued.
 */
export function applyReturn(o: Order, want: Record<string, unknown>): {error: string} | {order: Order; lines: ReturnLine[]; qty: number; amount: number} {
  if (!canReturn(o)) return {error: 'Only delivered or completed orders can be returned'};
  if (!want || typeof want !== 'object') return {error: 'Choose the items to return'};
  const lines: ReturnLine[] = [];
  for (const [variant, raw] of Object.entries(want)) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0) return {error: 'Invalid quantity'};
    if (!n) continue;
    const l = o.items.find(x => x.variant === variant);
    if (!l) return {error: 'That item is not part of this order'};
    const max = keptQty(l);
    if (n > max) return {error: `You can return at most ${max} × ${l.name}${l.size ? ' (' + l.size + ')' : ''}`};
    const done = l.returnedQty || 0, amount = lineRefund(o, l, done + n) - lineRefund(o, l, done);
    lines.push({variant, name: l.name, size: l.size, colour: l.colour, code: l.code, image: l.image, qty: n, unitPrice: l.price, amount});
  }
  if (!lines.length) return {error: 'Choose at least one item to return'};
  const items = o.items.map(l => { const r = lines.find(x => x.variant === l.variant); return r ? {...l, returnedQty: (l.returnedQty || 0) + r.qty} : l; });
  const qty = lines.reduce((n, x) => n + x.qty, 0), amount = lines.reduce((n, x) => n + x.amount, 0);
  const allBack = items.every(l => keptQty(l) === 0);
  const order: Order = {...o, items, returnedAmount: (o.returnedAmount || 0) + amount,
    refundDue: (o.refundDue || 0) + (o.paid ? amount : 0), status: allBack ? 'Returned' : 'Partially Returned'};
  return {order, lines, qty, amount};
}
