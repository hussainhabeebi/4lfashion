// Order management: cancellation (whole / by item) with restock, permissions, refunds,
// staff notes, timelines and email/WhatsApp notifications (provider calls are faked).
import {DatabaseSync} from 'node:sqlite';import fs from 'node:fs';import ts from 'typescript';import assert from 'node:assert/strict';
const sql=new DatabaseSync(':memory:');
for(const f of ['drizzle/0000_sad_nitro.sql','drizzle/0001_useful_guardsmen.sql'])for(const s of fs.readFileSync(f,'utf8').split('--> statement-breakpoint'))sql.exec(s);
const db={prepare(q){return {bind(...v){return {async all(){return {results:sql.prepare(q).all(...v)}},async first(){return sql.prepare(q).get(...v)||null},async run(){return sql.prepare(q).run(...v)},q,v}},async all(){return {results:sql.prepare(q).all()}},async first(){return sql.prepare(q).get()||null},async run(){return sql.prepare(q).run()},q,v:[]}},async batch(stmts){sql.exec('BEGIN');try{const r=stmts.map(s=>sql.prepare(s.q).run(...s.v));sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
globalThis.__testEnv={DB:db,RESEND_API_KEY:'re_test',EMAIL_FROM:'4L Fashion <orders@example.test>',WHATSAPP_TOKEN:'wa_test',WHATSAPP_PHONE_NUMBER_ID:'123',WHATSAPP_TEMPLATE:'order_update',APP_URL:'https://shop.example.test'};
globalThis.__testUser=null;
const sent=[];globalThis.fetch=async(url,init)=>{sent.push({url:String(url),body:JSON.parse(init.body)});return new Response('{"id":"x"}',{status:200})};
const toUrl=code=>'data:text/javascript;base64,'+Buffer.from(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64');
const catalog=ts.transpileModule(fs.readFileSync('lib/catalog.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022}}).outputText;
const ordersUrl=toUrl(fs.readFileSync('lib/orders.ts','utf8'));
const notifyUrl=toUrl(fs.readFileSync('lib/notify.ts','utf8').replace("from './orders'","from '"+ordersUrl+"'"));
const fitUrl=toUrl(fs.readFileSync('lib/fit-ai.ts','utf8')),waiUrl=toUrl(fs.readFileSync('lib/workers-ai.ts','utf8')),aifUrl=toUrl(fs.readFileSync('lib/ai-features.ts','utf8').replace("from './workers-ai'","from '"+waiUrl+"'").replace("from './fit-ai'","from '"+fitUrl+"'")),qUrl=toUrl(fs.readFileSync('lib/qatar.ts','utf8')),qaiUrl=toUrl(fs.readFileSync('lib/qatar-ai.ts','utf8').replace("from './workers-ai'","from '"+waiUrl+"'").replace("from './qatar'","from '"+qUrl+"'"));
const source=fs.readFileSync('app/api/store/route.ts','utf8').replace("import { env } from 'cloudflare:workers';","const env=globalThis.__testEnv;").replace("import { waitUntil } from 'cloudflare:workers';","const waitUntil=p=>(globalThis.__waitUntil||(x=>x.catch(()=>{})))(p);").replace("'../../../lib/integrations'","'data:text/javascript;base64,"+Buffer.from(ts.transpileModule(fs.readFileSync('lib/integrations.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64')+"'").replace("import {getCurrentUser} from '../../auth';","const getCurrentUser=async()=>globalThis.__testUser;")
  .replace("import {products,initialSettings,SIZES,RETIRED_SIZES,withCurrentPolicies} from '../../../lib/catalog';",catalog.replaceAll('export ',''))
  .replace("'../../../lib/orders'","'"+ordersUrl+"'").replace("'../../../lib/notify'","'"+notifyUrl+"'").replace("'../../../lib/ai-features'","'"+aifUrl+"'").replace("'../../../lib/fit-ai'","'"+fitUrl+"'").replace("'../../../lib/qatar-ai'","'"+qaiUrl+"'").replace("'../../../lib/qatar'","'"+qUrl+"'").replace("'../../../lib/discovery'","'"+toUrl(fs.readFileSync('lib/discovery.ts','utf8'))+"'");
const mod=await import(toUrl(source));
const post=async(action,data={})=>{const r=await mod.POST(new Request('https://test.local/api/store',{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://test.local'},body:JSON.stringify({action,...data})}));return {status:r.status,data:await r.json()}};
const get=async action=>{const r=await mod.GET(new Request('https://test.local/api/store?action='+action));return {status:r.status,data:await r.json()}};
const stock=id=>sql.prepare('SELECT stock FROM variants WHERE id=?').get(id).stock;
const owner={userId:'owner',email:'owner@example.test',displayName:'Owner'},alice={userId:'alice',email:'alice@example.test',displayName:'Alice'},bob={userId:'bob',email:'bob@example.test',displayName:'Bob'};
const as=u=>{globalThis.__testUser=u};

// Store setup
as(owner);sql.prepare('INSERT INTO records(id,kind,data,owner,created) VALUES(?,?,?,?,?)').run('owner','staff',JSON.stringify({email:owner.email,role:'owner',name:'Owner'}),'owner',new Date().toISOString());
assert.equal((await post('bootstrap')).status,200);
const p1=(await get('catalog')).data.products.find(p=>p.id==='p1'),p2=(await get('catalog')).data.products.find(p=>p.id==='p2');

// Checkout by a signed-in customer: confirmation email + WhatsApp to customer, alert email to store
as(alice);sent.length=0;
const s1=stock('p1-M'),s2=stock('p2-M');
let r=await post('checkout',{requestId:crypto.randomUUID(),name:'Alice Smith',email:alice.email,phone:'55551234',address:'Building 1',items:[{variant:'p1-M',qty:2},{variant:'p2-M',qty:1}],coupon:'WELCOME10'});
assert.equal(r.status,200,JSON.stringify(r.data));const id=r.data.id;
assert.equal(r.data.subtotal,(p1.price*2+p2.price)*100);
assert.equal(sent.filter(x=>x.url.includes('resend')).length,2,'customer + store emails');
const wa=sent.find(x=>x.url.includes('graph.facebook.com'));assert.ok(wa,'WhatsApp sent');assert.equal(wa.body.to,'97455551234','Qatar number gets +974');assert.equal(wa.body.template.name,'order_update');
assert.ok(sent.some(x=>x.url.includes('resend')&&x.body.to[0]===alice.email&&/confirmed/i.test(x.body.subject)));
let order=(await get('account')).data.orders.find(o=>o.id===id);
assert.ok(order.timeline.some(e=>e.type==='created'));assert.ok(!order.timeline.some(e=>e.internal),'customers never see staff-only events');

// Permissions
as(null);assert.equal((await post('orderCancel',{id})).status,401);
as(bob);assert.equal((await post('orderCancel',{id})).status,404,'other customers cannot touch the order');
as(alice);assert.equal((await post('orderNote',{id,note:'x'})).status,403);
assert.equal((await post('orderCancel',{id,items:{'p1-M':0}})).status,400,'must choose something');

// Customer cancels one of two p1 items: stock back, totals recalculated with the same discount rate
r=await post('orderCancel',{id,items:{'p1-M':1},reason:'Ordered twice'});assert.equal(r.status,200,JSON.stringify(r.data));
assert.equal(stock('p1-M'),s1-1);assert.equal(stock('p2-M'),s2-1);
order=r.data.order;const sub=(p1.price+p2.price)*100;
assert.equal(order.items.find(l=>l.variant==='p1-M').cancelledQty,1);assert.equal(order.subtotal,sub);assert.equal(order.discount,Math.round(sub*0.1));
assert.equal(order.total,sub-Math.round(sub*0.1)+order.shipping);assert.equal(order.status,'Confirmed');assert.equal(order.originalTotal>order.total,true);
assert.ok(order.timeline.some(e=>e.type==='cancel'&&/Ordered twice/.test(e.message)));

// Staff: note (hidden from customer), payment, partial cancel of a paid order -> refund due
as(owner);assert.equal((await post('orderNote',{id,note:'Customer prefers evening delivery'})).status,200);
r=await post('orderStatus',{id,status:'Confirmed',paid:true,notify:false});assert.equal(r.status,200);assert.ok(r.data.order.timeline.some(e=>e.type==='payment'));
const before=r.data.order.total;
r=await post('orderCancel',{id,items:{'p2-M':1},notify:false});assert.equal(r.status,200,JSON.stringify(r.data));
assert.equal(stock('p2-M'),s2);assert.equal(r.data.order.refundDue,before-r.data.order.total);
as(alice);order=(await get('account')).data.orders.find(o=>o.id===id);assert.ok(!order.timeline.some(e=>/evening/.test(e.message)),'note is staff-only');
as(owner);r=await post('orderRefund',{id,method:'Cash',notify:false});assert.equal(r.status,200);assert.equal(r.data.order.refundDue,0);assert.equal(r.data.order.refunded,before-r.data.order.total);
assert.equal((await post('orderRefund',{id})).status,400,'nothing left to refund');

// Once packing starts the customer can no longer cancel; staff still can until shipped
r=await post('orderStatus',{id,status:'Packing',notify:false});assert.equal(r.status,200);
as(alice);assert.equal((await post('orderCancel',{id})).status,400);
as(owner);sent.length=0;
r=await post('orderStatus',{id,status:'Shipped',carrier:'Aramex',tracking:'AWB123'});assert.equal(r.status,200);
assert.ok(sent.some(x=>x.url.includes('resend')&&/on its way/.test(x.body.subject)),'shipped email');
assert.ok(r.data.order.timeline.some(e=>e.type==='notify'&&e.internal&&/Email sent/.test(e.message)),'send logged on timeline');
assert.equal((await post('orderCancel',{id})).status,400,'shipped orders need a return instead');

// Manual resend of a message
sent.length=0;r=await post('orderNotify',{id,event:'shipped',channels:['whatsapp']});assert.equal(r.status,200);assert.equal(sent.length,1);assert.ok(sent[0].url.includes('graph.facebook.com'));
assert.equal((await post('orderNotify',{id,event:'nope'})).status,400);

// A second order cancelled whole by the customer: everything restocked, totals zero, cancelled exactly once
as(alice);const s3=stock('p1-L');
r=await post('checkout',{requestId:crypto.randomUUID(),name:'Alice Smith',email:alice.email,phone:'+974 5555 1234',address:'Building 1',items:[{variant:'p1-L',qty:3}]});assert.equal(r.status,200);const id2=r.data.id;
assert.equal(stock('p1-L'),s3-3);
r=await post('orderCancel',{id:id2,reason:'Changed my mind'});assert.equal(r.status,200);
assert.equal(r.data.order.status,'Cancelled');assert.equal(r.data.order.total,0);assert.equal(r.data.order.shipping,0);assert.equal(stock('p1-L'),s3);
assert.equal((await post('orderCancel',{id:id2})).status,400);
as(owner);assert.equal((await post('orderStatus',{id:id2,status:'Cancelled'})).status,200);assert.equal(stock('p1-L'),s3,'no double restock');
assert.equal((await post('orderStatus',{id:id2,status:'Shipped'})).status,400,'cancelled orders stay cancelled');

// Admin payload reports which providers are configured
const admin=(await get('admin')).data;assert.deepEqual(admin.notifyConfig,{email:true,whatsapp:true,whatsappTemplate:true});

// Test orders: only staff can flag; only flagged orders can be deleted; deletion returns stock
as(alice);const st=stock('p2-L');r=await post('checkout',{requestId:crypto.randomUUID(),name:'Alice',email:alice.email,phone:'55551234',address:'B1',items:[{variant:'p2-L',qty:2}]});assert.equal(r.status,200);const tid=r.data.id;assert.equal(stock('p2-L'),st-2);
assert.equal((await post('orderTest',{id:tid,test:true})).status,403,'customers cannot flag test orders');
as(owner);assert.equal((await post('orderDelete',{id:tid})).status,400,'real orders cannot be deleted');
r=await post('orderTest',{id:tid,test:true});assert.equal(r.status,200);assert.equal(r.data.order.test,true);assert.ok(r.data.order.timeline.some(e=>/test order/i.test(e.message)));
r=await post('orderTest',{id:tid,test:false});assert.equal(r.data.order.test,false);await post('orderTest',{id:tid,test:true});
r=await post('orderDelete',{id:tid});assert.equal(r.status,200);assert.equal(r.data.restocked,2);assert.equal(stock('p2-L'),st,'stock returned');
assert.equal(sql.prepare("SELECT COUNT(*) n FROM records WHERE id=?").get(tid).n,0);assert.equal(sql.prepare('SELECT COUNT(*) n FROM order_lines WHERE order_id=?').get(tid).n,0);
assert.equal((await post('orderDelete',{id:tid})).status,404);

// Permanently deleting a customer erases personal data, keeps anonymised orders, and is staff-only
sql.prepare('INSERT INTO auth_users(id,email,name,created) VALUES(?,?,?,?)').run('alice',alice.email,'Alice',Date.now());sql.prepare('INSERT INTO auth_sessions(id,user_id,expires) VALUES(?,?,?)').run('sess-a','alice',Date.now()+1e6);
as(alice);await post('profile',{data:{name:'Alice',address:'Home'}});
const cid='customer-'+alice.email,aliceOrders=sql.prepare("SELECT COUNT(*) n FROM records WHERE kind='order' AND json_extract(data,'$.email')=?").get(alice.email).n;assert.ok(aliceOrders>0);
assert.equal((await post('deleteCustomer',{id:cid})).status,403,'customers cannot delete customers');
as(owner);assert.equal((await post('deleteCustomer',{id:'customer-owner@example.test'})).status,404);
r=await post('deleteCustomer',{id:cid});assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.orders,aliceOrders);
const left=sql.prepare("SELECT data,owner FROM records WHERE kind<>'activity'").all().filter(x=>x.data.includes(alice.email)||x.data.includes('55551234')||x.owner==='alice');assert.deepEqual(left,[],'no personal data left');
assert.equal(sql.prepare("SELECT COUNT(*) n FROM records WHERE kind='order' AND json_extract(data,'$.name')='Deleted customer'").get().n,aliceOrders,'orders kept, anonymised');
assert.equal(sql.prepare('SELECT COUNT(*) n FROM auth_users WHERE id=?').get('alice').n,0);assert.equal(sql.prepare('SELECT COUNT(*) n FROM auth_sessions WHERE user_id=?').get('alice').n,0);
assert.equal((await post('deleteCustomer',{id:cid})).status,404);

// ---- Saved customer details (Remember me) ----
{as(null);assert.equal((await post('profile',{data:{name:'X'}})).status,401,'sign in required');
as(alice);let pr=await post('profile',{data:{name:'Alice Smith',phone:'55551234',addrBuilding:'70',addrStreet:'310',addrZone:'26',area:'Doha',marketing:'on',isAdmin:true,role:'owner',address:'Building 70, Street 310, Zone 26, Doha'}});
assert.equal(pr.status,200);assert.equal(pr.data.profile.isAdmin,undefined,'unknown fields dropped');assert.equal(pr.data.profile.role,undefined);
// Saving again from checkout (no marketing field) keeps the newsletter choice and merges the new phone
pr=await post('profile',{data:{name:'Alice Smith',phone:'+974 5555 9999',addrBuilding:'70',addrStreet:'310',addrZone:'26',area:'Doha',addrLandmark:'x'.repeat(900)}});
assert.equal(pr.data.profile.marketing,'on','merged, not replaced');assert.equal(pr.data.profile.phone,'+974 5555 9999');assert.equal(pr.data.profile.addrLandmark.length,300,'length limited');
// Unticking the newsletter box is saved
pr=await post('profile',{data:{marketing:''}});assert.equal(pr.data.profile.marketing,'');assert.equal(pr.data.profile.name,'Alice Smith');
const acct=(await get('account')).data;assert.equal(acct.profile.phone,'+974 5555 9999','account returns saved details for checkout');
as(bob);assert.equal(((await get('account')).data.profile||{}).phone,undefined,'other customers never see them');}

// ---- Returns after delivery (staff) ----
{const ordersLib=await import(ordersUrl);
const admins=async()=>(await get('admin')).data;
// Net sales exactly as the admin dashboard computes them: not cancelled, not test, total minus returns.
const netSales=d=>d.order.filter(o=>!o.test&&o.status!=='Cancelled').reduce((n,o)=>n+ordersLib.netTotal(o),0);
const mgr={userId:'mgr',email:'mgr@example.test',displayName:'Manager'},adm={userId:'adm',email:'adm@example.test',displayName:'Ada Admin'};
for(const [u,role] of [[mgr,'manager'],[adm,'admin']])sql.prepare('INSERT INTO records(id,kind,data,owner,created) VALUES(?,?,?,?,?)').run('staff-'+u.userId,'staff',JSON.stringify({email:u.email,role,name:u.displayName}),null,new Date().toISOString());
// 1. Create an order: 2 × p1-L and 1 × p2-L with a 10% coupon, cash on delivery
as(alice);const sL1=stock('p1-L'),sL2=stock('p2-L');
let rr=await post('checkout',{requestId:crypto.randomUUID(),name:'Rita Return',email:alice.email,phone:'55551234',address:'Building 9',items:[{variant:'p1-L',qty:2},{variant:'p2-L',qty:1}],coupon:'WELCOME10'});
assert.equal(rr.status,200,JSON.stringify(rr.data));const rid=rr.data.id,o0=rr.data;assert.ok(o0.discount>0,'order has a discount');
assert.equal(stock('p1-L'),sL1-2);assert.equal(stock('p2-L'),sL2-1);
const ret=(u,data)=>{as(u);return post('orderReturn',{id:rid,requestId:crypto.randomUUID(),reason:'Wrong size',...data})};
// Not delivered yet -> refused
assert.equal((await ret(owner,{items:{'p1-L':1}})).status,400,'only delivered/completed orders');
as(owner);assert.equal((await post('orderStatus',{id:rid,status:'Shipped',notify:false})).status,200);assert.equal((await post('orderStatus',{id:rid,status:'Delivered',notify:false})).status,200);
// Permissions: customers, signed-out visitors and managers cannot process returns
assert.equal((await ret(alice,{items:{'p1-L':1}})).status,403,'customer');assert.equal((await ret(null,{items:{'p1-L':1}})).status,403,'signed out');
let m=await ret(mgr,{items:{'p1-L':1}});assert.equal(m.status,403,'manager');assert.match(m.data.error,/owners and administrators/);
// Validation
assert.equal((await ret(adm,{items:{'p1-L':3}})).status,400,'more than purchased');assert.equal((await ret(adm,{items:{'p1-L':1.5}})).status,400);
assert.equal((await ret(adm,{items:{'p9-L':1}})).status,400,'not in the order');assert.equal((await ret(adm,{items:{'p1-L':0}})).status,400,'nothing chosen');
assert.equal((await ret(adm,{items:{'p1-L':1},reason:'Bored'})).status,400,'reason must be one of the list');
as(adm);assert.equal((await post('orderReturn',{id:rid,requestId:'nope',reason:'Damaged',items:{'p1-L':1}})).status,400,'request ID required');
assert.equal(stock('p1-L'),sL1-2,'failed attempts change nothing');
// A concurrent change between reading the order and saving the return: nothing at all is written
const salesBefore=netSales(await admins()),origBatch=db.batch;db.batch=async stmts=>{db.batch=origBatch;sql.prepare("UPDATE records SET data=json_set(data,'$.version',COALESCE(json_extract(data,'$.version'),0)+1) WHERE id=?").run(rid);return origBatch(stmts)};
m=await ret(adm,{items:{'p1-L':1}});assert.equal(m.status,409,JSON.stringify(m.data));
assert.equal(stock('p1-L'),sL1-2,'no restock on conflict');assert.equal(sql.prepare("SELECT COUNT(*) n FROM records WHERE kind='orderReturn'").get().n,0,'no return record on conflict');
// 2. Return 1 item: stock back on the exact variant, refund = price after discount, sale reduced, total kept
const reqId=crypto.randomUUID();as(adm);
let r1=await post('orderReturn',{id:rid,requestId:reqId,reason:'Wrong size',note:'Customer wants L in another colour',items:{'p1-L':1}});
assert.equal(r1.status,200,JSON.stringify(r1.data));
const line=o0.items.find(l=>l.variant==='p1-L'),rate=o0.discount/o0.subtotal,refund1=Math.round(line.price*(1-rate));
assert.equal(stock('p1-L'),sL1-1,'returned unit back in stock');assert.equal(stock('p2-L'),sL2-1,'other variant untouched');
assert.equal(r1.data.return.amount,refund1);assert.equal(r1.data.return.qty,1);assert.equal(r1.data.return.processedBy,adm.email);assert.equal(r1.data.return.processedByName,'Ada Admin');
let ord=r1.data.order;assert.equal(ord.total,o0.total,'original total never overwritten');assert.equal(ord.returnedAmount,refund1);assert.equal(ordersLib.netTotal(ord),o0.total-refund1);
assert.equal(ord.status,'Partially Returned');assert.equal(ord.refundDue||0,0,'unpaid COD order: no refund due');assert.equal(ord.items.find(l=>l.variant==='p1-L').returnedQty,1);
assert.ok(ord.timeline.some(e=>e.type==='return'&&e.by===adm.email&&/Wrong size/.test(e.message)));
const salesAfter=netSales(await admins());assert.equal(salesBefore-salesAfter,refund1,'dashboard/report sales reduced by exactly the refund');
const ad=await admins();assert.equal(ad.orderReturn.length,1);assert.equal(ad.orderReturn[0].orderId,rid);assert.equal(ad.orderReturn[0].reason,'Wrong size');
assert.ok(ad.activity.some(a=>a.actor===adm.email&&a.action.includes('Return ')&&a.action.includes(rid)),'activity log names the admin');
// Duplicate submit (double click / retry) does nothing
let dup=await post('orderReturn',{id:rid,requestId:reqId,reason:'Wrong size',items:{'p1-L':1}});assert.equal(dup.status,200);assert.equal(dup.data.duplicate,true);
assert.equal(stock('p1-L'),sL1-1);assert.equal(sql.prepare("SELECT COUNT(*) n FROM records WHERE kind='orderReturn'").get().n,1);
assert.equal((await post('orderReturn',{id:rid,requestId:reqId,reason:'Wrong size',items:{'p2-L':1}})).data.duplicate,true,'same request ID never creates a second return');
// Only what is left can be returned: 1 × p1-L remains
assert.equal((await post('orderReturn',{id:rid,requestId:crypto.randomUUID(),reason:'Damaged',items:{'p1-L':2}})).status,400);
// Status is owned by returns; paying is still possible
as(owner);assert.equal((await post('orderStatus',{id:rid,status:'Completed',notify:false})).status,400);
let pd=await post('orderStatus',{id:rid,status:'Partially Returned',paid:true,notify:false});assert.equal(pd.status,200,JSON.stringify(pd.data));assert.equal(pd.data.order.paid,true);
// 3. Return everything else on the now-paid order: status Returned, refund due added, per-line refunds add up exactly
let r2=await post('orderReturn',{id:rid,requestId:crypto.randomUUID(),reason:'Damaged',items:{'p1-L':1,'p2-L':1}});assert.equal(r2.status,200,JSON.stringify(r2.data));
ord=r2.data.order;const p2line=o0.items.find(l=>l.variant==='p2-L');
assert.equal(ord.status,'Returned');assert.equal(stock('p1-L'),sL1);assert.equal(stock('p2-L'),sL2);
assert.equal(ord.returnedAmount,Math.round(line.price*2*(1-rate))+Math.round(p2line.price*(1-rate)),'no rounding drift across partial returns');
assert.equal(ord.refundDue,r2.data.return.amount,'paid order: refund added to refund due');assert.equal(r2.data.return.refundDueAdded,true);
assert.equal(ordersLib.netTotal(ord),o0.total-ord.returnedAmount);assert.ok(ordersLib.netTotal(ord)>=o0.shipping,'delivery is not refunded');
assert.equal((await post('orderReturn',{id:rid,requestId:crypto.randomUUID(),reason:'Other',items:{'p1-L':1}})).status,400,'nothing left to return');
r=await post('orderRefund',{id:rid,method:'Cash',notify:false});assert.equal(r.status,200);assert.equal(r.data.order.refundDue,0);assert.equal(r.data.order.refunded,r2.data.return.amount);
// Customer sees the returned quantities on their own order, but not the staff note
as(alice);const mine=(await get('account')).data.orders.find(o=>o.id===rid);assert.equal(mine.items.find(l=>l.variant==='p1-L').returnedQty,2);
assert.ok(!JSON.stringify(mine).includes('another colour'),'staff note is not shown to the customer');
}

// Without provider keys nothing is sent and checkout still works
for(const k of Object.keys(globalThis.__testEnv))if(k!=='DB')delete globalThis.__testEnv[k];sent.length=0;as(alice);
r=await post('checkout',{requestId:crypto.randomUUID(),name:'Alice',email:alice.email,phone:'55551234',address:'B1',items:[{variant:'p2-L',qty:1}]});assert.equal(r.status,200);assert.equal(sent.length,0);

console.log('PASS: order cancellation (whole and by item) with restock and totals, customer/staff permissions, refunds, staff notes, timelines, email and WhatsApp notifications, saved customer details, and staff returns (permissions, validation, atomic restock, refund after discount, net sales, duplicates, statuses).');
