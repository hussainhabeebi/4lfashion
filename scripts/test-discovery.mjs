import {DatabaseSync} from 'node:sqlite';import fs from 'node:fs';import ts from 'typescript';import assert from 'node:assert/strict';
const sql=new DatabaseSync(':memory:');for(const s of fs.readFileSync('drizzle/0000_sad_nitro.sql','utf8').split('--> statement-breakpoint'))sql.exec(s);
for(const s of fs.readFileSync('drizzle/0001_useful_guardsmen.sql','utf8').split('--> statement-breakpoint'))sql.exec(s);
const db={prepare(q){return {bind(...v){return {async all(){return {results:sql.prepare(q).all(...v)}},async first(){return sql.prepare(q).get(...v)||null},async run(){return sql.prepare(q).run(...v)},q,v}},async all(){return {results:sql.prepare(q).all()}},async first(){return sql.prepare(q).get()||null},async run(){return sql.prepare(q).run()},q,v:[]}},async batch(stmts){sql.exec('BEGIN');try{const r=stmts.map(s=>sql.prepare(s.q).run(...s.v));sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
globalThis.__testDB=db;globalThis.__testEnv={DB:db};const SIZES_T=['M','L','XL','XXL','3XL','4XL','5XL','6XL'];globalThis.__testUser=null;
const catalog=ts.transpileModule(fs.readFileSync('lib/catalog.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022}}).outputText;
let source=fs.readFileSync('app/api/store/route.ts','utf8').replace("import { env } from 'cloudflare:workers';","const env=globalThis.__testEnv;").replace("import { waitUntil } from 'cloudflare:workers';","const waitUntil=p=>(globalThis.__waitUntil||(x=>x.catch(()=>{})))(p);").replace("'../../../lib/integrations'","'data:text/javascript;base64,"+Buffer.from(ts.transpileModule(fs.readFileSync('lib/integrations.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64')+"'").replace("import {getCurrentUser} from '../../auth';","const getCurrentUser=async()=>globalThis.__testUser;").replace("import {products,initialSettings,SIZES,RETIRED_SIZES,withCurrentPolicies} from '../../../lib/catalog';",catalog.replaceAll('export ',''));
const toUrl=code=>'data:text/javascript;base64,'+Buffer.from(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64');const ordersUrl=toUrl(fs.readFileSync('lib/orders.ts','utf8'));const notifyUrl=toUrl(fs.readFileSync('lib/notify.ts','utf8').replace("from './orders'","from '"+ordersUrl+"'"));const fitUrl=toUrl(fs.readFileSync('lib/fit-ai.ts','utf8')),waiUrl=toUrl(fs.readFileSync('lib/workers-ai.ts','utf8')),aifUrl=toUrl(fs.readFileSync('lib/ai-features.ts','utf8').replace("from './workers-ai'","from '"+waiUrl+"'").replace("from './fit-ai'","from '"+fitUrl+"'")),qUrl=toUrl(fs.readFileSync('lib/qatar.ts','utf8')),qaiUrl=toUrl(fs.readFileSync('lib/qatar-ai.ts','utf8').replace("from './workers-ai'","from '"+waiUrl+"'").replace("from './qatar'","from '"+qUrl+"'"));source=source.replace("'../../../lib/orders'","'"+ordersUrl+"'").replace("'../../../lib/notify'","'"+notifyUrl+"'").replace("'../../../lib/ai-features'","'"+aifUrl+"'").replace("'../../../lib/fit-ai'","'"+fitUrl+"'").replace("'../../../lib/qatar-ai'","'"+qaiUrl+"'").replace("'../../../lib/qatar'","'"+qUrl+"'").replace("'../../../lib/discovery'","'"+toUrl(fs.readFileSync('lib/discovery.ts','utf8'))+"'");
const mod=await import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64'));
const post=async(action,data={})=>{const r=await mod.POST(new Request('https://test.local/api/store',{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://test.local'},body:JSON.stringify({action,...data})}));return {status:r.status,data:await r.json()}};
const get=async q=>{const r=await mod.GET(new Request('https://test.local/api/store?'+q));return {status:r.status,data:await r.json()}};
const d=await import(toUrl(fs.readFileSync('lib/discovery.ts','utf8')));
const {products:samples}=await import(toUrl(fs.readFileSync('lib/catalog.ts','utf8')));

// ---------- Typo-tolerant search ----------
assert.equal(d.editDistance('kurta','kurta'),0);assert.equal(d.editDistance('kutra','kurta'),1,'adjacent swap counts once');assert.equal(d.editDistance('salwar','sweater',2),3,'stops early past the limit');
const ids=(q,mode)=>d.searchProducts(samples,q,p=>[p.colour],mode).map(x=>x.product.id);
assert.deepEqual(ids('salwr'),['p7','p1'],'one typo still finds salwar suits');
assert.deepEqual(ids('shalwar kameez').sort(),['p1','p7'],'regional spellings resolve to salwar');
assert.ok(ids('kurti').includes('p2')&&ids('kurti').includes('p6'),'kurti finds kurtas');
assert.deepEqual(ids('anarkalli'),['p3'],'double letter typo');
assert.deepEqual(ids('maroon silk'),['p1'],'colour synonym + fabric, every word must match');
assert.equal(ids('kurt')[0],'p2','prefix while typing');
assert.deepEqual(ids('zzzz'),[],'nonsense finds nothing');
assert.equal(ids('').length,samples.length,'empty query keeps everything');
assert.equal(ids('gulmohar')[0],'p1');assert.equal(ids('the evening')[0],'p8','stopwords ignored');
assert.ok(ids('green linen cotton blue',' any'.trim()).length>=2,'photo search ranks on any matching word');
assert.equal(ids('kasavu onam ivory','any')[0],'p7','best match first in any-mode');
assert.equal(d.didYouMean(samples,'chandari anarkly'),'chanderi anarkali');assert.equal(d.didYouMean(samples,'silk kurta'),'','nothing to correct');

// ---------- Reviews ----------
assert.match(d.cleanReview({rating:6,fit:'true',text:'Lovely fabric and fit'}),/star rating/);
assert.match(d.cleanReview({rating:5,fit:'perfect',text:'Lovely fabric and fit'}),/how it fitted/);
assert.match(d.cleanReview({rating:5,fit:'true',text:'ok'}),/at least 10/);
assert.match(d.cleanReview({rating:5,fit:'true',text:'Lovely fabric and fit',photos:['https://evil.test/x.jpg']}),/review form/);
assert.match(d.cleanReview({rating:5,fit:'true',text:'Lovely fabric and fit',photos:Array(4).fill('/api/media/'+crypto.randomUUID())}),/up to 3/);
assert.deepEqual(d.cleanReview({rating:4,fit:'small',title:'  Nice ',text:'  Lovely fabric and fit  '}),{rating:4,fit:'small',title:'Nice',text:'Lovely fabric and fit',photos:[]});
assert.equal(d.reviewerName('aisha  binti khan'),'Aisha K.');assert.equal(d.reviewerName(''),'4L customer');assert.equal(d.reviewerName('Noor'),'Noor');
const rv=[{rating:5,fit:'small',status:'Approved',product:'p1',photos:['a']},{rating:4,fit:'small',status:'Approved',product:'p1'},{rating:3,fit:'true',status:'Approved',product:'p1'},{rating:1,fit:'large',status:'Pending',product:'p1'},{rating:2,fit:'true',status:'Approved',product:'p2'}];
const s=d.reviewSummary(rv.filter(r=>r.product==='p1'));assert.equal(s.count,3,'pending reviews do not count');assert.equal(s.average,4);assert.deepEqual(s.stars,[1,1,1,0,0]);assert.equal(s.fitWord,'Runs small');assert.equal(s.photos,1);
assert.equal(d.reviewSummary([{rating:5,fit:'small',status:'Approved'}]).fitWord,'','one vote is not a verdict');
assert.equal(d.reviewSummary([{rating:5,fit:'small',status:'Approved'},{rating:5,fit:'large',status:'Approved'}]).fitWord,'','no majority, no verdict');
assert.deepEqual(d.summariesByProduct(rv),{p1:{count:3,average:4,fitWord:'Runs small'},p2:{count:1,average:2,fitWord:''}});
assert.deepEqual(d.sortReviews([{id:1,created:'2026-01-02'},{id:2,created:'2026-01-03'},{id:3,created:'2026-01-01',photos:['x']}],'photos').map(x=>x.id),[3,2,1]);
assert.deepEqual(d.reviewFitIssue('small'),{area:'overall',direction:'tight'});assert.equal(d.reviewFitIssue('true'),null);

// ---------- Shop the look pricing ----------
const looks=[{id:'a',name:'Wedding guest',products:['p1','p3'],percent:10},{id:'b',name:'Everyday',products:['p2','p4'],percent:15},{id:'c',name:'Off',products:['p5','p8'],percent:20,active:false}];
assert.deepEqual(d.lookDiscount(looks,[{product:'p1',price:28500,qty:1}]),{discount:0,looks:[]},'half a look earns nothing');
assert.deepEqual(d.lookDiscount(looks,[{product:'p1',price:28500,qty:1},{product:'p3',price:32000,qty:1}]),{discount:6050,looks:[{id:'a',name:'Wedding guest',sets:1,amount:6050}]});
assert.equal(d.lookDiscount(looks,[{product:'p1',price:28500,qty:2},{product:'p3',price:32000,qty:1}]).discount,6050,'only complete sets count');
assert.equal(d.lookDiscount(looks,[{product:'p1',price:28500,qty:2},{product:'p3',price:32000,qty:2},{product:'p2',price:19500,qty:1},{product:'p4',price:16500,qty:1}]).discount,12100+5400,'two looks at once');
assert.equal(d.lookDiscount(looks,[{product:'p5',price:39500,qty:1},{product:'p8',price:42500,qty:1}]).discount,0,'inactive looks never apply');
const overlap=[{id:'x',name:'X',products:['p1','p2'],percent:20},{id:'y',name:'Y',products:['p1','p3'],percent:10}];
assert.deepEqual(d.lookDiscount(overlap,[{product:'p1',price:100,qty:1},{product:'p2',price:100,qty:1},{product:'p3',price:100,qty:1}]).looks.map(x=>x.id),['x'],'a piece is never discounted twice');
assert.match(d.cleanLook({name:'One',products:['p1']},['p1','p2']),/2 to 4/);assert.match(d.cleanLook({name:'X',products:['p1','p9']},['p1','p2']),/no longer exists/);assert.match(d.cleanLook({name:'X',products:['p1','p2'],percent:60},['p1','p2']),/between 0 and 50/);
assert.deepEqual(d.cleanLook({name:' Eid ',products:['p1','p2','p1'],percent:'12.5',image:'javascript:x'},['p1','p2']),{name:'Eid',products:['p1','p2'],percent:12.5,note:'',image:'',active:true});
const lp=d.lookPrice({id:'a',products:['p1','p3'],percent:10},samples);assert.equal(lp.full,605);assert.equal(lp.price,544.5);assert.ok(lp.complete);

// ---------- Shoppable videos ----------
assert.match(d.cleanVideo({url:'http://x.test/v.mp4',products:['p1']},['p1']),/https/);assert.match(d.cleanVideo({url:'https://x.test/v.mp4',products:[]},['p1']),/Tag 1 to 6/);
const feed=d.videoFeed([{id:'v2',title:'B',url:'https://x.test/b.mp4',products:['p2'],position:2},{id:'v1',title:'A',url:'https://x.test/a.mp4',products:['p1','gone'],position:1},{id:'v3',url:'https://x.test/c.mp4',products:['gone']},{id:'v4',url:'https://x.test/d.mp4',products:['p1'],active:false}],
  [...samples,{id:'pv',name:'Video piece',video:'https://x.test/own.mp4',image:'i'},{id:'dup',name:'Dup',video:'https://x.test/a.mp4'},{id:'hid',name:'Hidden',video:'https://x.test/h.mp4',published:false},{id:'gone',published:false}]);
assert.deepEqual(feed.map(v=>v.id),['v1','v2','pv-pv'],'ordered, inactive/empty dropped, product videos appended without duplicates');assert.deepEqual(feed[0].products,['p1'],'unpublished tags removed');

// ---------- API: set up a store with an owner and a customer ----------
const owner={userId:'test-owner',email:'owner@example.test',displayName:'Test Owner'},buyer={userId:'buyer-1',email:'aisha@example.test',displayName:'Aisha',fullName:'Aisha Khan'};
globalThis.__testUser=owner;sql.prepare('INSERT INTO records(id,kind,data,owner,created) VALUES(?,?,?,?,?)').run('owner','staff',JSON.stringify({email:owner.email,role:'owner',name:'Owner'}),owner.userId,new Date().toISOString());
assert.equal((await post('bootstrap')).status,200);

// Looks and videos are saved by staff only, validated, and published in the catalogue.
globalThis.__testUser=buyer;assert.equal((await post('save',{kind:'look',data:{name:'X',products:['p1','p3'],percent:10}})).status,403);
globalThis.__testUser=owner;
assert.equal((await post('save',{kind:'look',data:{name:'X',products:['p1']}})).status,400);
const look=await post('save',{kind:'look',data:{name:'Wedding guest',products:['p1','p3'],percent:10}});assert.equal(look.status,200);
assert.equal((await post('save',{kind:'look',data:{name:'Hidden',products:['p2','p4'],percent:30,active:false}})).status,200);
assert.equal((await post('save',{kind:'shopVideo',data:{title:'Eid edit',url:'https://cdn.example.test/eid.mp4',products:['p5','p8']}})).status,200);
assert.equal((await post('save',{kind:'shopVideo',data:{url:'ftp://x',products:['p5']}})).status,400);
let cat=(await get('action=catalog')).data;assert.deepEqual(cat.looks.map(l=>l.name),['Wedding guest'],'inactive looks stay private');assert.equal(cat.videos.length,1);assert.deepEqual(cat.ratings,{});
const adm=(await get('action=admin')).data;assert.equal(adm.look.length,2);assert.equal(adm.shopVideo.length,1);

// Checkout: a complete look is discounted on the server; the coupon applies to what remains.
globalThis.__testUser=buyer;
const order=async(items,extra={})=>post('checkout',{requestId:crypto.randomUUID(),name:'Aisha Khan',email:buyer.email,phone:'+97400000000',address:'Doha',items,...extra});
let o=await order([{variant:'p1-M',qty:1},{variant:'p3-M',qty:1}]);assert.equal(o.status,200,JSON.stringify(o.data));
assert.equal(o.data.subtotal,60500);assert.equal(o.data.bundleDiscount,6050);assert.equal(o.data.discount,6050);assert.equal(o.data.total,60500-6050+o.data.shipping);assert.deepEqual(o.data.looks.map(x=>x.name),['Wedding guest']);
const withCoupon=await order([{variant:'p1-L',qty:1},{variant:'p3-L',qty:1}],{coupon:'WELCOME10'});assert.equal(withCoupon.data.discount,6050+Math.round((60500-6050)*0.1));
const half=await order([{variant:'p1-XL',qty:1}]);assert.equal(half.data.discount,0);assert.equal(half.data.bundleDiscount,undefined);
globalThis.__testUser=owner;const pos=await post('pos',{requestId:crypto.randomUUID(),name:'Walk-in',email:'walkin@example.test',items:[{variant:'p1-XL',qty:1},{variant:'p3-XL',qty:1}]});assert.equal(pos.data.discount,0,'POS prices are not changed by looks');

// Reviews: only for delivered pieces in the customer's own order.
globalThis.__testUser=null;assert.equal((await post('review',{orderId:o.data.id,variant:'p1-M',rating:5,fit:'true',text:'Beautiful silk'})).status,401);
globalThis.__testUser=buyer;const rev={orderId:o.data.id,variant:'p1-M',rating:5,fit:'small',title:'Stunning',text:'Beautiful silk, size up though.'};
assert.equal((await post('review',rev)).status,400,'not delivered yet');
globalThis.__testUser=owner;assert.equal((await post('orderStatus',{id:o.data.id,status:'Delivered'})).status,200);
globalThis.__testUser={userId:'someone-else',email:'x@example.test',displayName:'X'};assert.equal((await post('review',rev)).status,404,'not your order');
globalThis.__testUser=buyer;assert.equal((await post('review',{...rev,variant:'p2-M'})).status,400,'not in this order');
assert.equal((await post('review',{...rev,rating:0})).status,400);
let w=await post('review',rev);assert.equal(w.status,200,JSON.stringify(w.data));assert.equal(w.data.status,'Pending');assert.equal(w.data.learned,true,'runs small feeds fit memory');
const fit=JSON.parse(sql.prepare("SELECT data FROM records WHERE id='fit-buyer-1'").get().data);assert.ok(fit.signals.some(x=>x.productId==='p1'&&x.size==='M'&&x.direction==='tight'));
assert.equal((await post('review',rev)).data.learned,false,'editing does not repeat the fit note');
assert.equal(sql.prepare("SELECT count(*) AS n FROM records WHERE kind='review'").get().n,1,'one review per customer per product');
let pub=(await get('action=reviews&product=p1')).data;assert.equal(pub.reviews.length,0,'hidden until approved');
const acct=(await get('action=account')).data;assert.equal(acct.reviews[0].product,'p1');

// Staff moderation; shoppers see first name + initial only, never the email.
globalThis.__testUser=buyer;assert.equal((await post('reviewStatus',{id:w.data.id,status:'Approved'})).status,403);
globalThis.__testUser=owner;assert.equal((await post('reviewStatus',{id:w.data.id,status:'Shown'})).status,400);
assert.equal((await post('reviewStatus',{id:w.data.id,status:'Approved',reply:'Thank you, Aisha!'})).status,200);
pub=(await get('action=reviews&product=p1')).data;assert.equal(pub.summary.count,1);assert.equal(pub.summary.average,5);
assert.deepEqual({name:pub.reviews[0].name,size:pub.reviews[0].size,reply:pub.reviews[0].reply,verified:pub.reviews[0].verified},{name:'Aisha K.',size:'M',reply:'Thank you, Aisha!',verified:true});
assert.ok(!JSON.stringify(pub).includes('aisha@example.test'),'no email in public reviews');
cat=(await get('action=catalog')).data;assert.deepEqual(cat.ratings.p1,{count:1,average:5,fitWord:''});
assert.equal((await post('deleteReview',{id:w.data.id})).status,200);assert.equal((await get('action=reviews&product=p1')).data.reviews.length,0);

// Review photos: signed-in only, image data only, stored in R2.
const stored={};globalThis.__testEnv.BUCKET={async put(k,v,o){stored[k]={size:v.length,type:o.httpMetadata.contentType}}};
globalThis.__testUser=null;assert.equal((await post('reviewPhoto',{image:'data:image/png;base64,iVBORw0KGgo='})).status,401);
globalThis.__testUser=buyer;assert.equal((await post('reviewPhoto',{image:'data:text/html;base64,PGgxPg=='})).status,400);
const up=await post('reviewPhoto',{image:'data:image/png;base64,iVBORw0KGgo='});assert.equal(up.status,200);assert.match(up.data.url,/^\/api\/media\/[a-f0-9-]{36}$/);assert.equal(Object.values(stored)[0].type,'image/png');
assert.equal((await post('review',{...rev,photos:[up.data.url]})).status,200);

// Photo search: without Workers AI it says so; with it, the model's words rank the catalogue.
assert.equal((await post('photoSearch',{image:'data:image/jpeg;base64,AAAA'})).status,503);
globalThis.__testEnv.AI={async run(){return {response:{garment:'salwar suit',colour:'Wine',fabric:'silk',occasion:'wedding',keywords:['embroidery'],description:'A wine silk salwar suit.'}}}};
const ps=await post('photoSearch',{image:'data:image/jpeg;base64,AAAA'});assert.equal(ps.status,200,JSON.stringify(ps.data));assert.equal(ps.data.ids[0],'p1');assert.match(ps.data.description,/wine silk/);
globalThis.__testEnv.AI={async run(){return {response:'not json'}}};assert.equal((await post('photoSearch',{image:'data:image/jpeg;base64,AAAA'})).status,422);

// Customer deletion also erases their reviews.
globalThis.__testUser=owner;const cust=(await get('action=admin')).data.customer.find(c=>c.email===buyer.email);assert.ok(cust);
sql.prepare('INSERT INTO auth_users(id,email,name,created) VALUES(?,?,?,?)').run(buyer.userId,buyer.email,'Aisha Khan',Date.now());
assert.equal((await post('deleteCustomer',{id:cust.id})).status,200);assert.equal(sql.prepare("SELECT count(*) AS n FROM records WHERE kind='review'").get().n,0);
console.log('PASS: typo-tolerant and photo search, photo reviews with fit feedback (verified buyers, moderation, privacy, fit memory), shop-the-look bundle pricing at checkout and shoppable video feeds.');
