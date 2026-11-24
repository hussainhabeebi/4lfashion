// Workers AI discovery: natural-language search, personalised feed and AI product copy.
// Pure ranking rules are tested directly; the API is tested with real route code, with and
// without a fake Workers AI binding (no network calls are made).
import {DatabaseSync} from 'node:sqlite';import fs from 'node:fs';import ts from 'typescript';import assert from 'node:assert/strict';
const toUrl=code=>'data:text/javascript;base64,'+Buffer.from(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64');
const read=f=>fs.readFileSync(f,'utf8');
const waiUrl=toUrl(read('lib/workers-ai.ts')),qUrl=toUrl(read('lib/qatar.ts')),catUrl=toUrl(read('lib/catalog.ts')),fitUrl=toUrl(read('lib/fit-ai.ts'));
const discUrl=toUrl(read('lib/discovery-ai.ts').replace("from './workers-ai'","from '"+waiUrl+"'").replace("from './qatar'","from '"+qUrl+"'").replace("from './catalog'","from '"+catUrl+"'"));
const aifUrl=toUrl(read('lib/ai-features.ts').replace("from './workers-ai'","from '"+waiUrl+"'").replace("from './fit-ai'","from '"+fitUrl+"'")),qaiUrl=toUrl(read('lib/qatar-ai.ts').replace("from './workers-ai'","from '"+waiUrl+"'").replace("from './qatar'","from '"+qUrl+"'"));
const d=await import(discUrl);const {products:samples}=await import(catUrl);

// ---------- Rules: search ----------
const cat=samples.map(p=>({...p,published:true,inStock:true}));
assert.ok(d.colourMatches('red','Wine'),'red family includes wine');assert.ok(d.colourMatches('white','Ivory'));assert.ok(!d.colourMatches('red','Sage'));
let f=d.parseSearchFallback('red flowy dress with sleeves for summer under 400',cat);
assert.deepEqual(f.colours,['red']);assert.ok(f.categories.includes('Occasion wear'),'dress -> occasion wear');assert.ok(f.fits.includes('Flared'),'flowy -> flared');
assert.equal(f.maxPrice,400);assert.ok(f.terms.includes('sleeves'));
let hits=d.rankSearch(cat,f,null,null);
assert.equal(hits[0].id,'p3','rose chanderi anarkali (flared, occasion wear) ranks first');assert.ok(hits.every(h=>cat.find(p=>p.id===h.id).price<=400),'budget is a hard limit');
f=d.parseSearchFallback('ivory kurta, no black',cat);assert.deepEqual(f.avoidColours,['black']);
hits=d.rankSearch(cat,f,null,null);assert.ok(!hits.some(h=>h.id==='p8'),'avoided colour removed');assert.ok(['p2','p7'].includes(hits[0].id));
// The model cannot invent categories or fabrics.
const clean=d.sanitizeFilters({categories:['Lehenga','occasion wear'],fabrics:['Velvet'],colours:['Red'],maxPrice:'abc',terms:['Sleeves']},cat,d.parseSearchFallback('x',cat));
assert.deepEqual(clean.categories,['Occasion wear']);assert.deepEqual(clean.fabrics,[]);assert.deepEqual(clean.colours,['red']);assert.equal(clean.maxPrice,0);assert.ok(clean.terms.includes('sleeves'));
// Out-of-stock pieces sink below in-stock ones.
hits=d.rankSearch(cat,d.parseSearchFallback('silk blend',cat),null,null);assert.equal(hits[0].id,'p1');
hits=d.rankSearch(cat.map(p=>p.id==='p1'?{...p,inStock:false}:p),d.parseSearchFallback('silk blend',cat),null,null);assert.equal(hits[0].id,'p5');
// Vector similarity reorders results when attributes tie.
const vec=new Map(cat.map((p,i)=>[p.id,Array.from({length:4},(_,j)=>j===i%4?1:0.1)]));
hits=d.rankSearch(cat,{...d.parseSearchFallback('something nice',cat),terms:[]},[0.1,0.1,1,0.1],vec);assert.equal(cat.findIndex(p=>p.id===hits[0].id)%4,2);

// ---------- Rules: feed ----------
assert.deepEqual(d.rankFeed(cat,{},null),{order:[],picks:[]},'no signals, no feed');
let feed=d.rankFeed(cat,{saved:['p1']},null);
assert.equal(feed.order.length,cat.length,'feed orders the whole catalogue');assert.ok(!feed.picks.some(p=>p.id==='p1'),'saved pieces are not re-picked');
assert.match(feed.picks[0].why,/^Because you saved The Gulmohar Silk Set/);
feed=d.rankFeed(cat,{purchased:['p6'],viewed:['p3']},null);assert.match(feed.picks[0].why,/bought The Everyday Cotton Kurta/,'purchases weigh most');
assert.equal(feed.order.at(-1)==='p6'||feed.order.indexOf('p6')>3,true,'bought piece pushed down');
// Diversity: no category more than twice in the first rows when alternatives exist.
const many=[...cat,...Array.from({length:6},(_,i)=>({id:'k'+i,name:'Kurta '+i,category:'Kurtas & sets',colour:'Blue',fabric:'Cotton',occasion:'Everyday',fit:'Relaxed',price:125,published:true,inStock:true}))];
feed=d.rankFeed(many,{saved:['p6']},null);const top=feed.order.slice(0,5).map(id=>many.find(p=>p.id===id).category);
assert.ok(top.filter(c=>c==='Kurtas & sets').length<=2,'diverse top: '+top.join());
assert.deepEqual(d.cleanSignals({viewed:['p1','p1','zz',5],saved:'nope',cart:['p2']},new Set(['p1','p2'])),{viewed:['p1'],saved:[],cart:['p2']});

// ---------- Rules: product copy ----------
const p1=cat[0];
let c=d.sanitizeCopy({description:'A deep wine silk blend salwar set with gold zari at the neckline, now only QAR 285! Perfect for weddings in Doha.',seoTitle:'Wine Silk Salwar Set With Gold Zari Neckline Embroidery | 4L',seoDescription:'x'.repeat(400),keywords:['Wine salwar suit','EID OUTFIT DOHA!!','wine salwar suit'],fit:'relaxed',occasions:['wedding','gala'],colour:'wine'},p1,['Eid','Wedding']);
assert.ok(!/QAR|285/.test(c.description),'prices removed');assert.ok(c.seoTitle.length<=60&&c.seoTitle.endsWith('| 4L Fashion Doha'),c.seoTitle);
assert.ok(c.seoDescription.length<=155);assert.equal(c.keywords,'wine salwar suit, eid outfit doha');assert.equal(c.fit,'Relaxed');assert.equal(c.occasion,'Wedding');assert.equal(c.colour,'Wine');
assert.equal(d.sanitizeCopy({description:'short'},p1,[]),null,'too-short copy rejected');
c=d.copyFallback(p1);assert.match(c.description,/Gulmohar/);assert.ok(c.seoTitle.length<=60);assert.ok(c.keywords.includes('wine'));

// ---------- API with real route code ----------
const sql=new DatabaseSync(':memory:');
for(const file of ['drizzle/0000_sad_nitro.sql','drizzle/0001_useful_guardsmen.sql'])for(const s of read(file).split('--> statement-breakpoint'))sql.exec(s);
const db={prepare(q){return {bind(...v){return {async all(){return {results:sql.prepare(q).all(...v)}},async first(){return sql.prepare(q).get(...v)||null},async run(){return sql.prepare(q).run(...v)},q,v}},async all(){return {results:sql.prepare(q).all()}},async first(){return sql.prepare(q).get()||null},async run(){return sql.prepare(q).run()},q,v:[]}},async batch(stmts){sql.exec('BEGIN');try{const r=stmts.map(s=>sql.prepare(s.q).run(...s.v));sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
const fetched=[];
globalThis.__testEnv={DB:db};globalThis.__testUser=null;globalThis.fetch=async(u)=>{fetched.push(String(u));return new Response(new Uint8Array([255,216,255]),{headers:{'content-type':'image/jpeg'}})};
const catalogSrc=ts.transpileModule(read('lib/catalog.ts'),{compilerOptions:{module:ts.ModuleKind.ES2022}}).outputText;
const ordersUrl=toUrl(read('lib/orders.ts')),notifyUrl=toUrl(read('lib/notify.ts').replace("from './orders'","from '"+ordersUrl+"'"));
const source=read('app/api/store/route.ts').replace("import { env } from 'cloudflare:workers';","const env=globalThis.__testEnv;").replace("import { waitUntil } from 'cloudflare:workers';","const waitUntil=p=>p.catch(()=>{});").replace("'../../../lib/integrations'","'"+toUrl(read('lib/integrations.ts'))+"'").replace("import {getCurrentUser} from '../../auth';","const getCurrentUser=async()=>globalThis.__testUser;")
  .replace("import {products,initialSettings,SIZES,RETIRED_SIZES,withCurrentPolicies} from '../../../lib/catalog';",catalogSrc.replaceAll('export ',''))
  .replace("'../../../lib/orders'","'"+ordersUrl+"'").replace("'../../../lib/notify'","'"+notifyUrl+"'").replace("'../../../lib/ai-features'","'"+aifUrl+"'").replace("'../../../lib/fit-ai'","'"+fitUrl+"'").replace("'../../../lib/qatar-ai'","'"+qaiUrl+"'").replace("'../../../lib/discovery-ai'","'"+discUrl+"'").replace("'../../../lib/qatar'","'"+qUrl+"'");
const mod=await import(toUrl(source));
let ip=1;const post=async(action,data={})=>{const r=await mod.POST(new Request('https://test.local/api/store',{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://test.local','cf-connecting-ip':'10.1.0.'+(ip++)},body:JSON.stringify({action,...data})}));return {status:r.status,data:await r.json()}};
const owner={userId:'owner',email:'owner@example.test'},alice={userId:'alice',email:'alice@example.test'};const as=u=>{globalThis.__testUser=u};
as(owner);sql.prepare('INSERT INTO records(id,kind,data,owner,created) VALUES(?,?,?,?,?)').run('owner','staff',JSON.stringify({email:owner.email,role:'owner',name:'Owner'}),'owner',new Date().toISOString());
assert.equal((await post('bootstrap')).status,200);as(null);

// Without Workers AI: rules still answer.
let r=await post('smartSearch',{q:'red flowy dress for summer'});
assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.source,'rules');assert.equal(r.data.results[0].id,'p3');
assert.equal((await post('smartSearch',{q:'x'})).status,400);
r=await post('feed',{signals:{saved:['p1'],viewed:['p3','bogus']}});assert.equal(r.status,200);assert.equal(r.data.source,'rules');assert.ok(r.data.picks.length>0);
assert.equal(sql.prepare("SELECT count(*) n FROM records WHERE kind='taste'").get().n,0,'guests: nothing stored');

// With a fake Workers AI binding.
const calls=[];const unit=(i,n=8)=>Array.from({length:n},(_,j)=>j===i?1:0.05);
const topic=t=>/anarkali|chanderi|flowy|rose|flared/i.test(t)?0:/kurta|cotton/i.test(t)?1:/silk|wine|wedding/i.test(t)?2:3;
globalThis.__testEnv.AI={async run(model,input){calls.push({model,input});
  if(model==='@cf/baai/bge-base-en-v1.5')return {data:input.text.map(t=>unit(topic(t)))};
  const sys=input.messages[0].content;
  if(sys.includes('into filters'))return {response:{categories:['Occasion wear','Lehenga'],colours:['red'],fits:['Flared'],terms:['sleeves'],maxPrice:0,rewrite:'Rose flowy anarkali with sleeves'}};
  if(sys.includes('product copy'))return {response:JSON.stringify({description:'A rose chanderi anarkali that flares from a fitted yoke, with sheer three-quarter sleeves and soft gota at the hem. It moves beautifully for evening functions.\n\nWear it to a Doha wedding with jhumkas and a light dupatta.',seoTitle:'Rose Chanderi Anarkali with Sleeves',seoDescription:'Rose chanderi anarkali with sheer sleeves and gota hem, a light flared silhouette for weddings and Eid evenings in Doha.',keywords:['rose anarkali','chanderi anarkali doha','wedding guest outfit qatar'],fit:'Flared',occasions:['Wedding']})};
  throw new Error('unexpected prompt');}};
r=await post('smartSearch',{q:'red flowy dress with sleeves'});
assert.equal(r.data.source,'ai');assert.equal(r.data.results[0].id,'p3');assert.deepEqual(r.data.filters.categories,['Occasion wear'],'invented category dropped');
const stored=sql.prepare("SELECT count(*) n FROM records WHERE kind='embedding'").get().n;assert.equal(stored,8,'every product embedded once');
const embedCalls=calls.filter(c=>c.model.includes('bge')).length;
await post('smartSearch',{q:'red flowy dress with sleeves'});assert.equal(calls.filter(c=>c.model.includes('bge')).length,embedCalls,'repeat search served from cache');
await post('smartSearch',{q:'cotton kurta for office'});assert.equal(calls.filter(c=>c.model.includes('bge')).length,embedCalls+1,'only the query is embedded; product vectors reused');
// Editing a product re-embeds just that product.
as(owner);const p2=JSON.parse(sql.prepare("SELECT data FROM records WHERE id='p2'").get().data);assert.equal((await post('save',{kind:'product',id:'p2',data:{...p2,keywords:'chikankari, office wear'}})).status,200);as(null);
calls.length=0;await post('smartSearch',{q:'chikankari office kurta'});assert.deepEqual(calls.filter(c=>c.model.includes('bge')).map(c=>c.input.text.length).sort(),[1,1],'one product + the query');

// Feed: signed-in shoppers get purchases and cross-device memory.
as(alice);
const order=await post('checkout',{requestId:crypto.randomUUID(),name:'Alice',email:alice.email,phone:'55551234',address:'Doha',items:[{variant:'p6-L',qty:1}]});assert.equal(order.status,200);
r=await post('feed',{signals:{viewed:['p3']}});assert.equal(r.data.source,'ai');assert.ok(!r.data.picks.some(p=>p.id==='p6'),'bought piece not re-picked');
assert.ok(r.data.picks.some(p=>/bought The Everyday Cotton Kurta/.test(p.why)));
assert.deepEqual(JSON.parse(sql.prepare("SELECT data FROM records WHERE id='taste-alice'").get().data).viewed,['p3']);
r=await post('feed',{signals:{}});assert.ok(r.data.order.length,'another device still gets the feed');
assert.equal((await post('tasteReset')).status,200);assert.equal(sql.prepare("SELECT count(*) n FROM records WHERE id='taste-alice'").get().n,0);

// Product copy: admins only, from an uploaded photo or the product's own photo URL.
assert.equal((await post('productCopy',{data:{name:'X'}})).status,403);
as(owner);assert.equal((await post('productCopy',{data:{name:''}})).status,400);
assert.equal((await post('productCopy',{data:{name:'X'},image:'http://evil/x.png'})).status,400);
r=await post('productCopy',{data:{id:'p3',name:'Saanjh Chanderi Anarkali',category:'Occasion wear',colour:'Rose',fabric:'Chanderi',price:320},image:'data:image/jpeg;base64,/9j/AAAA'});
assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.source,'ai');assert.equal(r.data.usedPhoto,true);
assert.equal(r.data.copy.seoTitle,'Rose Chanderi Anarkali with Sleeves | 4L Fashion Doha');assert.equal(r.data.copy.occasion,'Wedding');
const vision=calls.at(-1);assert.equal(vision.model,'@cf/meta/llama-4-scout-17b-16e-instruct');assert.equal(vision.input.messages[1].content[1].image_url.url,'data:image/jpeg;base64,/9j/AAAA');
r=await post('productCopy',{data:{name:'Saanjh',image:'https://images.example.test/a.jpg'}});assert.equal(r.status,200);assert.ok(fetched.includes('https://images.example.test/a.jpg'),'server fetches the photo when the browser could not');
assert.match(calls.at(-1).input.messages[1].content[1].image_url.url,/^data:image\/jpeg;base64,/);
// Model down: a basic draft from the fields.
globalThis.__testEnv.AI={async run(){throw new Error('down')}};
r=await post('productCopy',{data:{name:'Noor Kurta',colour:'Ivory',category:'Kurtas & sets'}});assert.equal(r.data.source,'rules');assert.match(r.data.copy.description,/Noor Kurta/);
console.log('Discovery AI tests passed');
