import { env } from 'cloudflare:workers';
import { waitUntil } from 'cloudflare:workers';
import {getCurrentUser} from '../../auth';
import {products,initialSettings,SIZES,RETIRED_SIZES,withCurrentPolicies} from '../../../lib/catalog';
import {applyCancellation,applyReturn,addEvent,customerCanCancel,staffCanCancel,statusEvent,timelineOf,isReturnStatus,ORDER_STATUSES,NOTIFY_EVENTS,RETURN_REASONS} from '../../../lib/orders';
import {notifyCustomer,notifyStore,notifyConfig,sendEmail,sendWhatsApp} from '../../../lib/notify';
import {readFitIssues,measureGarmentPhoto,planOccasion,describeOutfitPhoto} from '../../../lib/ai-features';
import {cleanReview,reviewerName,summariesByProduct,publicReview,reviewSummary,sortReviews,reviewFitIssue,REVIEWABLE_ORDER,REVIEW_STATUSES,cleanLook,lookDiscount,cleanVideo,searchProducts} from '../../../lib/discovery';
import {addSignals,type FitProfile} from '../../../lib/fit-ai';
import {qatarMonth,festivalsAround,FESTIVALS,sanitizeMembers,sanitizeTiers,groupTotals,groupCode,mergePicks,topPicks,festivalWant,monthWardrobe} from '../../../lib/qatar';
import {listIntegrations,recentDeliveries,publicIntegration,cleanIntegrationInput,newApiKey,newSigningSecret,keyPrefix,sha256Hex,dispatchEvent,emitForAction} from '../../../lib/integrations';
import {dressGuide,monthGuide,festivalKit,welcomeKit,themeMatch,styleSearch} from '../../../lib/qatar-ai';
export const dynamic='force-dynamic';
const db=()=>{if(!env.DB)throw Error('Database unavailable');return env.DB};
const json=(x:any,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store'}});
// Cloudflare Workers AI binding; absent locally or when not configured, in which case the AI features fall back to rules.
const workersAi=()=>(env as any).AI;
// Simple per-IP limit for the AI endpoints so the paid models cannot be hammered.
async function aiAllowed(req:Request,limit=8,bucket='ai'){const ip=req.headers.get('cf-connecting-ip')||'local',minute=new Date().toISOString().slice(0,16),id=bucket+'-rate:'+ip+':'+minute;await db().prepare("INSERT INTO records(id,kind,data,owner,created) VALUES(?,?,'{\"n\":1}',NULL,?) ON CONFLICT(id) DO UPDATE SET data=json_set(data,'$.n',json_extract(data,'$.n')+1)").bind(id,'aiRate',new Date().toISOString()).run();const r:any=await db().prepare('SELECT data FROM records WHERE id=?').bind(id).first();if(Math.random()<0.05)await db().prepare("DELETE FROM records WHERE kind='aiRate' AND created<?").bind(new Date(Date.now()-3600e3).toISOString()).run();return JSON.parse(r?.data||'{}').n<=limit;}
// Buyable products with their in-stock sizes (for size-aware kits and group orders).
async function buyableSized(){const ps=await buyable(),vs:any[]=(await db().prepare('SELECT product,size FROM variants WHERE stock>0').all()).results;return ps.map((p:any)=>({...p,sizes:[...new Set(vs.filter(v=>v.product===p.id&&!RETIRED_SIZES.includes(v.size)).map(v=>v.size))]}));}
// Short-lived cache for AI answers that are the same for every shopper (month and festival guides).
async function cachedAi(key:string,hours:number,make:()=>Promise<any>){const r:any=await db().prepare('SELECT data,created FROM records WHERE id=?').bind('cache:'+key).first();if(r&&Date.now()-Date.parse(r.created)<hours*3600e3)return JSON.parse(r.data);const v=await make();if(v.source==='ai')await db().prepare("INSERT INTO records(id,kind,data,owner,created) VALUES(?,'aiCache',?,NULL,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,created=excluded.created").bind('cache:'+key,JSON.stringify(v),new Date().toISOString()).run();return v;}
async function upcomingEvents(days=75){const today=new Date().toISOString().slice(0,10),until=new Date(Date.now()+days*864e5).toISOString().slice(0,10);return (await rows('communityEvent')).filter((e:any)=>e.date>=today&&e.date<=until).sort((a:any,b:any)=>a.date.localeCompare(b.date)).map((e:any)=>({id:e.id,name:e.name,date:e.date,venue:e.venue||'',organiser:e.organiser||'',link:e.link||'',festival:e.festival||''}));}
const qatarToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Qatar'}).format(new Date());
const qatarYear=()=>Number(new Intl.DateTimeFormat('en-GB',{year:'numeric',timeZone:'Asia/Qatar'}).format(new Date()));
// Each member is its own record (owner = the group id), so simultaneous joins never conflict.
async function groupMembers(groupId:string){return (await db().prepare("SELECT data,id FROM records WHERE kind='groupMember' AND owner=? ORDER BY created").bind(groupId).all()).results.map((r:any)=>({...JSON.parse(r.data),id:r.id}));}
async function getGroup(code:string){const id='group-'+String(code||'').toUpperCase().replace(/[^A-Z0-9]/g,''),r:any=await db().prepare("SELECT data,owner FROM records WHERE id=? AND kind='group'").bind(id).first();return r?{...JSON.parse(r.data),owner:r.owner,raw:r.data,members:await groupMembers(id)}:null;}
// Optimistic save: only writes if nobody changed the group since it was read.
async function saveGroup(g:any,next:any){const {owner,raw,members,...clean}=next;const r:any=await db().prepare('UPDATE records SET data=? WHERE id=? AND data=?').bind(JSON.stringify(clean),'group-'+g.code,g.raw).run();return (r?.meta?.changes??r?.changes??0)>0;}
async function groupView(g:any,full:boolean){const cfg:any=await settings(),ps=await rows('product'),lines=g.members.map((m:any)=>({...m,price:Number(ps.find((p:any)=>p.id===m.productId)?.price||0)}));
return {code:g.code,name:g.name,organisation:g.organisation,event:g.event,date:g.date,deadline:g.deadline,theme:g.theme,status:g.status,created:g.created,
products:g.productIds.map((id:string)=>ps.find((p:any)=>p.id===id)).filter(Boolean).map((p:any)=>({id:p.id,name:p.name,price:p.price,image:p.image,colour:p.colour,fabric:p.fabric})),
members:lines.map((m:any)=>full?m:{id:m.id,name:String(m.name).split(' ')[0],productId:m.productId,size:m.size,colour:m.colour,qty:m.qty}),
totals:groupTotals(lines,sanitizeTiers(cfg.groupTiers)),tiers:sanitizeTiers(cfg.groupTiers),organiserPhone:full?g.phone:undefined,isOrganiser:full};}
async function fitProfileOf(userId:string):Promise<FitProfile>{const r:any=await db().prepare("SELECT data FROM records WHERE id=?").bind('fit-'+userId).first();return r?JSON.parse(r.data):{signals:[]};}
// Products a shopper can actually buy: published, with at least one in-stock current size.
async function buyable(){const ps=await rows('product'),vs:any[]=(await db().prepare('SELECT * FROM variants WHERE stock>0').all()).results;return ps.filter((p:any)=>p.published!==false&&vs.some(v=>v.product===p.id&&!RETIRED_SIZES.includes(v.size)));}
async function rows(kind:string){let r=await db().prepare('SELECT * FROM records WHERE kind=? ORDER BY created DESC').bind(kind).all();return r.results.map((r:any)=>({...JSON.parse(r.data),id:r.id,owner:r.owner,created:r.created}));}
async function write(kind:string,id:string,data:any,owner:string|null=null){await db().prepare('INSERT INTO records(id,kind,data,owner,created) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').bind(id,kind,JSON.stringify(data),owner,new Date().toISOString()).run();}
async function initialised(){return !!(await db().prepare("SELECT id FROM records WHERE id='store-initialized'").first());}
async function settings(){return withCurrentPolicies((await rows('settings'))[0]||initialSettings);}
// Owner/administrator only (not store managers): team access and platform API keys.
async function teamAdmin(){const u=await getCurrentUser();if(!u)return false;return (await rows('staff')).some((r:any)=>r.email.toLowerCase()===u.email.toLowerCase()&&['owner','admin'].includes(r.role));}
async function admin(){let u=await getCurrentUser();if(!u)return false; const roles=await rows('staff');return roles.some((r:any)=>r.email.toLowerCase()===u.email.toLowerCase()&&['owner','admin','manager'].includes(r.role));}
// Save an order change only if nobody changed it meanwhile (version guard); restock in the same transaction.
async function commitOrder(prev:any,next:any,restock:{variant:string,qty:number}[]=[]){const v=Number(prev.version||0),guard="COALESCE(json_extract(data,'$.version'),0)=?";const {id:_i,owner:_o,created:_c,...data}={...next,version:v+1};const stmts=restock.map(x=>db().prepare(`UPDATE variants SET stock=stock+? WHERE id=? AND EXISTS(SELECT 1 FROM records WHERE id=? AND ${guard})`).bind(x.qty,x.variant,prev.id,v));stmts.push(db().prepare(`UPDATE records SET data=? WHERE id=? AND kind='order' AND ${guard}`).bind(JSON.stringify(data),prev.id,v));await db().batch(stmts);const saved=await getOrder(prev.id);if(Number(saved?.version||0)!==v+1)throw Error('This order was just changed by someone else. Refresh and try again.');return saved}
async function getOrder(id:string){const x:any=await db().prepare("SELECT * FROM records WHERE id=? AND kind='order'").bind(String(id||'')).first();return x?{...JSON.parse(x.data),id:x.id,owner:x.owner,created:x.created}:null}
// Record notification results on the order timeline (staff-only entries).
async function logSends(o:any,results:any[]){const real=results.filter(x=>!x.skipped);if(!real.length)return o;let next=o;for(const x of real)next=addEvent(next,{type:'notify',internal:true,message:(x.channel==='email'?'Email':'WhatsApp')+(x.ok?' sent to ':' failed to ')+(x.to||'customer')+(x.ok?'':' · '+x.error)});try{return await commitOrder(o,next)}catch{return o}}
async function sendFor(o:any,event:any,only?:('email'|'whatsapp')[]){try{const cfg:any=await settings();const results=await notifyCustomer(env as any,o,event,cfg,only);return {order:await logSends(o,results),results}}catch(e:any){return {order:o,results:[{channel:'email',ok:false,error:e.message}]}}}
async function audit(action:string){const u=await getCurrentUser();await write('activity',crypto.randomUUID(),{action,actor:u?.email||'guest'});}
// Discovery: published looks and shoppable videos, and the star summary per product.
async function liveLooks(){return (await rows('look')).filter((l:any)=>l.active!==false).map(({owner:_o,created:_c,...l}:any)=>l);}
async function liveVideos(){return (await rows('shopVideo')).filter((v:any)=>v.active!==false).map(({owner:_o,created:_c,...v}:any)=>v);}
export async function GET(req:Request){try{const url=new URL(req.url),action=url.searchParams.get('action')||'catalog';
if(action==='catalog'){const [ps,vs,st,init,user,isAdmin,looks,videos,reviews]=await Promise.all([rows('product'),db().prepare('SELECT * FROM variants').all().then(r=>r.results),settings(),initialised(),getCurrentUser(),admin(),liveLooks(),liveVideos(),rows('review')]);return json({products:ps,variants:vs,settings:st,seeded:ps.length>0||init,user,isAdmin,looks,videos,ratings:summariesByProduct(reviews)});}
// Approved reviews for one product (newest first) with the star and fit breakdown.
if(action==='reviews'){const id=String(url.searchParams.get('product')||''),all=(await rows('review')).filter((r:any)=>r.product===id);const ok=all.filter((r:any)=>r.status==='Approved');return json({summary:reviewSummary(ok),reviews:sortReviews(ok.map(publicReview)).slice(0,100)});}
if(action==='account'){const u=await getCurrentUser();if(!u)return json({error:'Sign in required'},401);return json({orders:(await rows('order')).filter((x:any)=>x.owner===u.userId).map((o:any)=>({...o,timeline:timelineOf(o,false)})),profile:(await rows('profile')).find((x:any)=>x.owner===u.userId)||{},returns:(await rows('return')).filter((x:any)=>x.owner===u.userId),reviews:(await rows('review')).filter((x:any)=>x.owner===u.userId).map((r:any)=>({id:r.id,product:r.product,variant:r.variant,orderId:r.orderId,rating:r.rating,status:r.status}))});}
if(action==='qatarMonth'){const m=qatarMonth(),cfg:any=await settings(),ps=await buyable(),key=new Date().toISOString().slice(0,7);
const g=await cachedAi('qatar-month:'+key,12,()=>monthGuide(workersAi(),m,ps));
// Re-check cached picks against live stock.
const w=monthWardrobe(m),picks=mergePicks(g.picks,ps,topPicks(ps,w.want,4,(p:any)=>p.fabric+' for '+w.climate.month+' in Doha.'),4);
const fest=festivalsAround(m,qatarYear(),cfg.festivalDates||{},qatarToday());
return json({...g,picks,festivals:fest.map(({id,name,communities,when,soon,dress,date})=>({id,name,communities,when,soon,dress,date})),events:await upcomingEvents(),welcome:cfg.welcomeCoupon?{code:cfg.welcomeCoupon,text:cfg.welcomeText||''}:null});}
if(action==='group'){const g=await getGroup(url.searchParams.get('code')||'');if(!g)return json({error:'Group not found. Check the link with your organiser.'},404);const u=await getCurrentUser();return json(await groupView(g,!!u&&(u.userId===g.owner||await admin())));}
if(action==='myGroups'){const u=await getCurrentUser();if(!u)return json({groups:[]});return json({groups:await Promise.all((await rows('group')).filter((g:any)=>g.owner===u.userId).map(async(g:any)=>({code:g.code,name:g.name,event:g.event,date:g.date,status:g.status,members:(await groupMembers(g.id)).length})))});}
if(action==='fitProfile'){const u=await getCurrentUser();if(!u)return json({signals:[]});return json(await fitProfileOf(u.userId));}
if(action==='track'){const id=url.searchParams.get('id'),email=url.searchParams.get('email');let o=(await rows('order')).find((x:any)=>x.id===id&&x.email.toLowerCase()===email?.toLowerCase());return o?json({id:o.id,status:o.status,created:o.created,tracking:o.tracking||'',carrier:o.carrier||''}):json({error:'Order not found. Check your reference and email.'},404);}
if(action==='admin'){if(!await admin())return json({error:'Administrator access required'},403);const kinds=['product','order','return','orderReturn','customer','expense','staff','activity','coupon','review','subscriber','stockMovement','journal','group','communityEvent','look','shopVideo'];const all=await Promise.all(kinds.map(rows));const gi=kinds.indexOf('group');all[gi]=await Promise.all(all[gi].map(async(g:any)=>({...g,members:await groupMembers(g.id)})));
return json({...Object.fromEntries(kinds.map((k,i)=>[k,all[i]])),settings:await settings(),notifyConfig:notifyConfig(env as any),integration:await Promise.all((await listIntegrations(db())).map(async(x:any)=>publicIntegration(x,await recentDeliveries(db(),x.id)))),googleUsers:(await db().prepare('SELECT id,email,name FROM auth_users ORDER BY name').all()).results,variants:(await db().prepare('SELECT * FROM variants').all()).results});}
return json({error:'Unknown action'},400);
}catch(e:any){return json({error:e.message},500)}}
// Platform webhooks (Leadvyne etc.): after a successful change, push the matching events in the background.
const EMITTING=['checkout','pos','orderCancel','orderReturn','orderStatus','orderRefund','orderTest','orderDelete','save','deleteProduct','stock'];
const later=(p:Promise<unknown>)=>{try{waitUntil(p)}catch{p.catch(()=>{})}};
// Saves a product's colour/size variants. Each colour of the same dress is a set of
// variant rows under one product. Rows removed in the editor are deleted unless they
// have been sold (those keep order history and are set to zero stock instead).
async function saveVariants(id:string,body:any){
  const main=String(body.data.colour||'').trim(),price=Math.round(Number(body.data.price)*100);
  const existing=((await db().prepare('SELECT v.id,v.colour,v.size,(SELECT COUNT(*) FROM order_lines o WHERE o.variant=v.id) AS sold FROM variants v WHERE v.product=?').bind(id).all()).results||[]) as any[];
  const kept=new Set(body.variants.map((v:any)=>v.id).filter(Boolean));
  for(const r of Array.isArray(body.removeVariants)?body.removeVariants:[]){const e=existing.find(x=>x.id===r);if(!e||kept.has(r))continue;await db().prepare(Number(e.sold)>0?'UPDATE variants SET stock=0 WHERE id=?':'DELETE FROM variants WHERE id=?').bind(r).run();}
  const slug=(c:string)=>c.toUpperCase().replace(/[^A-Z0-9]+/g,'').slice(0,12)||'C';
  for(const v of body.variants){
    if(!Number.isInteger(v.stock)||v.stock<0)throw Error('Stock must be a non-negative integer');
    let vid=v.id;
    if(!vid){const base=id+'-'+v.colour+'-'+v.size,clash=existing.find(x=>x.id===base);vid=!clash||(clash.colour===v.colour&&clash.size===v.size)?base:base+'-'+crypto.randomUUID().slice(0,6);}
    // The main colour keeps the original barcode pattern; other colours get their own.
    const plain='4L-'+id+'-'+v.size,barcode=v.colour===main?(v.barcode||plain):(v.barcode&&v.barcode!==plain?v.barcode:'4L-'+id+'-'+slug(v.colour)+'-'+v.size);
    await db().prepare('INSERT INTO variants(id,product,size,colour,stock,price,barcode) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET colour=excluded.colour,size=excluded.size,stock=excluded.stock,price=excluded.price,barcode=excluded.barcode').bind(vid,id,v.size,v.colour,v.stock,price,barcode).run();
  }
}
export async function POST(req:Request){const copy=req.clone();const res=await handlePost(req);
if(res.ok){try{const body:any=await copy.json();if(EMITTING.includes(body?.action)){const result=await res.clone().json();later(emitForAction(env.DB as any,body.action,body,result,{appUrl:(env as any).APP_URL}))}}catch{}}
return res;}
async function handlePost(req:Request){try{if(req.headers.get('origin')&&req.headers.get('origin')!==new URL(req.url).origin)return json({error:'Invalid origin'},403);const body:any=await req.json();const {action}=body;
if(action==='bootstrap'){const u=await getCurrentUser();if(!u)return json({error:'Sign in with Google to initialise the store'},401);if(!await admin())return json({error:'Owner or administrator access required. Configure OWNER_EMAIL and sign in with that Google account.'},403);if((await rows('product')).length||await initialised())return json({error:'Already initialised'},409);const now=new Date().toISOString(),stmts:any[]=[db().prepare('INSERT INTO records(id,kind,data,owner,created) VALUES(?,?,?,?,?)').bind('store-initialized','setup','{}',u.userId,now)];for(const p of products){stmts.push(db().prepare('INSERT INTO records(id,kind,data,owner,created) VALUES(?,?,?,?,?)').bind(p.id,'product',JSON.stringify({...p,published:true,brand:'4L Fashion',care:'Gentle hand wash separately. Dry in shade.',description:'A considered addition to your wardrobe, selected for effortless elegance and everyday comfort.'}),null,now));for(const [i,size] of SIZES.entries())stmts.push(db().prepare('INSERT INTO variants(id,product,size,colour,stock,price,barcode) VALUES(?,?,?,?,?,?,?)').bind(p.id+'-'+size,p.id,size,p.colour,10+i,Math.round(p.price*100),'4L'+p.id.toUpperCase()+size));}stmts.push(db().prepare('INSERT INTO records(id,kind,data,owner,created) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind('store-settings','settings',JSON.stringify(initialSettings),null,now));await db().batch(stmts);return json({ok:true});}
if(action==='checkout'||action==='pos'){if(!/^[a-f0-9-]{36}$/i.test(body.requestId||''))return json({error:'A valid checkout request ID is required'},400);const orderId='4L-'+body.requestId.replaceAll('-','').toUpperCase();const existing=(await rows('order')).find((o:any)=>o.id===orderId);if(existing)return existing.email===String(body.email).toLowerCase()?json(existing):json({error:'Request already used'},409);const pos=action==='pos';if(pos&&!await admin())return json({error:'Access denied'},403);const u=await getCurrentUser();if(!body.email||!body.name||(!pos&&(!body.phone||!body.address)))return json({error:'Complete your contact and delivery details'},400);if(!Array.isArray(body.items)||!body.items.length||body.items.length>50)return json({error:'Invalid cart'},400);
const unique=new Map<string,number>();for(const x of body.items){if(!Number.isInteger(x.qty)||x.qty<1||x.qty>50)return json({error:'Invalid quantity'},400);unique.set(x.variant,(unique.get(x.variant)||0)+x.qty)}
const lines=[];for(const [id,qty] of unique){const v:any=await db().prepare('SELECT * FROM variants WHERE id=?').bind(id).first();if(!v||v.stock<qty||RETIRED_SIZES.includes(v.size))return json({error:'An item is no longer available in the requested quantity'},409);const p=(await rows('product')).find((p:any)=>p.id===v.product);if(!p||!p.published)return json({error:'Product unavailable'},409);lines.push({variant:id,qty,price:v.price,name:p.name,size:v.size,colour:v.colour,image:p.image,code:p.code||''});}
const cfg=await settings();let subtotal=lines.reduce((n,x)=>n+x.price*x.qty,0),discount=0;
// Shop the look: complete looks in the bag earn their bundle saving (online only; the coupon applies to what remains).
const productOf:Record<string,string>={};for(const x of lines){const v:any=await db().prepare('SELECT product FROM variants WHERE id=?').bind(x.variant).first();productOf[x.variant]=v?.product||''}
const bundle=pos?{discount:0,looks:[] as any[]}:lookDiscount(await liveLooks(),lines.map(x=>({product:productOf[x.variant],price:x.price,qty:x.qty})));
if(body.coupon){const cp=body.coupon.toUpperCase();let c=(await rows('coupon')).find((x:any)=>x.code===cp&&x.active&&(!x.expires||new Date(x.expires)>new Date()));if(cp===cfg.coupon)discount=Math.round((subtotal-bundle.discount)*cfg.couponPercent/100);else if(c)discount=Math.round((subtotal-bundle.discount)*Math.min(100,Math.max(0,c.percent))/100);else return json({error:'Coupon is invalid or expired'},400);}discount+=bundle.discount;
const shipping=pos||(cfg.freeShipping>0&&subtotal>=cfg.freeShipping*100)?0:Math.round(cfg.shipping*100),wrap=body.giftWrap?1000:0,total=subtotal-discount+shipping+wrap,id=orderId;
const order={name:body.name,email:body.email.toLowerCase(),phone:body.phone||'',address:String(body.address||'In-store purchase').slice(0,600),addressDetails:body.addressDetails&&typeof body.addressDetails==='object'?Object.fromEntries(['addrFlat','addrBuilding','addrStreet','addrZone','area','addrLandmark'].map(k=>[k,String(body.addressDetails[k]??'').slice(0,200)])):undefined,slot:body.slot||'',items:lines,subtotal,discount,...(bundle.discount?{bundleDiscount:bundle.discount,looks:bundle.looks}:{}),shipping,giftWrap:!!body.giftWrap,giftMessage:String(body.giftMessage||'').slice(0,500),measurements:String(body.measurements||'').slice(0,1000),total,currency:'QAR',source:pos?'POS':'Online',status:pos?'Completed':'Confirmed',payment:pos?body.payment||'Cash':'Cash on delivery',paid:pos,tracking:'',carrier:'',version:0,timeline:[{at:new Date().toISOString(),type:'created',message:pos?'Sale completed at POS':'Order placed online',by:pos?u?.email:'Customer'}]};
// The guard CHECK and batch transaction prevent overselling under concurrent checkout.
const stmts:any[]=[];for(const x of lines)stmts.push(db().prepare('UPDATE variants SET stock=stock-? WHERE id=?').bind(x.qty,x.variant));stmts.push(db().prepare('INSERT INTO records(id,kind,data,owner,created) VALUES(?,?,?,?,?)').bind(id,'order',JSON.stringify(order),u?.userId||null,new Date().toISOString()));for(const x of lines)stmts.push(db().prepare('INSERT INTO order_lines(id,order_id,variant,quantity) VALUES(?,?,?,?)').bind(crypto.randomUUID(),id,x.variant,x.qty));try{await db().batch(stmts)}catch(e){const duplicate=(await rows('order')).find((o:any)=>o.id===id&&o.email===order.email);if(duplicate)return json(duplicate);throw e}
await write('customer','customer-'+order.email,{name:order.name,email:order.email,phone:order.phone});await audit('Created '+id);
if(!pos){try{const cfg:any=await settings();const sent=[...await notifyCustomer(env as any,{id,...order} as any,'confirmed',cfg),...await notifyStore(env as any,{id,...order} as any,cfg)];const saved=await getOrder(id);if(saved)await logSends(saved,sent)}catch{}}
return json({id,...order});}
if(action==='subscribe'){if(!body.email||!/^.+@.+\..+$/.test(body.email))return json({error:'Valid email required'},400);await write('subscriber','sub-'+String(body.email).toLowerCase(),{email:body.email,variant:body.variant||null,type:body.variant?'back-in-stock':'newsletter'});return json({ok:true});}
// Photo review with fit feedback. Only for a piece the signed-in customer received; one review
// per customer per product (editing it sends it back for approval). Shown after staff approve it.
if(action==='review'){const u=await getCurrentUser();if(!u)return json({error:'Please sign in to write a review'},401);
const o=await getOrder(body.orderId);if(!o||o.owner!==u.userId)return json({error:'Order not found'},404);
if(!REVIEWABLE_ORDER.includes(o.status))return json({error:'You can review a piece once it has been delivered'},400);
const line=(o.items||[]).find((l:any)=>l.variant===body.variant);if(!line)return json({error:'This piece is not in that order'},400);
const v:any=await db().prepare('SELECT product FROM variants WHERE id=?').bind(line.variant).first();if(!v)return json({error:'This piece is no longer in the catalogue'},409);
const r=cleanReview(body);if(typeof r==='string')return json({error:r},400);
const id='review-'+u.userId+'-'+v.product,prev:any=await db().prepare("SELECT data FROM records WHERE id=? AND kind='review'").bind(id).first(),before=prev?JSON.parse(prev.data):null;
const review={...r,product:v.product,productName:line.name,orderId:o.id,variant:line.variant,size:line.size||'',colour:line.colour||'',name:reviewerName(o.name||u.fullName||u.displayName),email:u.email,status:'Pending',reply:before?.reply||''};
await write('review',id,review,u.userId);
// "Runs small/large" also teaches this shopper's fit memory, once per review.
let learned=false;const issue=reviewFitIssue(r.fit);if(issue&&line.size&&before?.fit!==r.fit){try{const p:any=(await rows('product')).find((x:any)=>x.id===v.product);
await write('fitProfile','fit-'+u.userId,addSignals(await fitProfileOf(u.userId),[{...issue,size:line.size,productId:v.product,productName:line.name,fit:String(p?.fit||''),category:String(p?.category||''),at:new Date().toISOString()}]),u.userId);learned=true}catch(e){console.warn('Fit memory update failed',e)}}
return json({ok:true,id,status:'Pending',learned});}
// Customer review photos go to R2 (signed in, rate-limited); they show only once the review is approved.
if(action==='reviewPhoto'){const u=await getCurrentUser();if(!u)return json({error:'Please sign in'},401);if(!await aiAllowed(req,10,'upload'))return json({error:'Too many photos at once. Please wait a minute.'},429);
const m=String(body.image||'').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);if(!m||m[2].length>2_800_000)return json({error:'Add a JPEG, PNG or WebP photo under 2 MB'},400);
const bucket=(env as any).BUCKET;if(!bucket)return json({error:'Photo uploads are not available right now'},503);
const key=crypto.randomUUID();await bucket.put(key,Uint8Array.from(atob(m[2]),c=>c.charCodeAt(0)),{httpMetadata:{contentType:m[1]}});return json({url:'/api/media/'+key});}
// Visual search: the vision model describes the outfit in a shopper's photo, then the catalogue is ranked against it.
if(action==='photoSearch'){if(!await aiAllowed(req))return json({error:'Too many requests. Please wait a minute and try again.'},429);
const image=String(body.image||'');if(!/^data:image\/(jpeg|png|webp);base64,/.test(image)||image.length>2_800_000)return json({error:'Upload a JPEG, PNG or WebP photo under 2 MB.'},400);
if(!workersAi())return json({error:'Search by photo is not available right now. Try typing what you are looking for.'},503);
const d=await describeOutfitPhoto(workersAi(),image);if(!d)return json({error:'We could not read that photo. Try a clearer picture of the outfit.'},422);
const ps=await buyable(),vs:any[]=(await db().prepare('SELECT product,colour FROM variants WHERE stock>0').all()).results;
const ranked=searchProducts(ps,d.terms.join(' '),(p:any)=>[p.colour,...vs.filter(v=>v.product===p.id).map(v=>v.colour)],'any');
return json({description:d.description,terms:d.terms,ids:ranked.slice(0,24).map(x=>(x.product as any).id)});}
if(action==='profile'||action==='return'){const u=await getCurrentUser();if(!u)return json({error:'Please sign in'},401);if(action==='profile'){
// Saved customer details: only known fields, each length-limited, merged into what is already saved
// (so saving from checkout keeps marketing preferences and vice versa).
const limits:Record<string,number>={name:120,email:160,phone:40,addrFlat:20,addrBuilding:20,addrStreet:20,addrZone:20,area:60,addrLandmark:300,address:400,marketing:3};
const src=body.data&&typeof body.data==='object'?body.data:{},clean:Record<string,string>={};
for(const [k,max] of Object.entries(limits)){const v=(src as any)[k];if(typeof v==='string'||typeof v==='number')clean[k]=String(v).trim().slice(0,max)}
if('marketing' in clean&&clean.marketing!=='on')clean.marketing='';
const prev:any=await db().prepare("SELECT data FROM records WHERE id=? AND kind='profile'").bind('profile-'+u.userId).first();
const profile={...(prev?JSON.parse(prev.data):{}),...clean};await write('profile','profile-'+u.userId,profile,u.userId);return json({ok:true,profile});}const o=(await rows('order')).find((x:any)=>x.id===body.data.orderId&&x.owner===u.userId);if(!o)return json({error:'Order not found'},404);const returnId=crypto.randomUUID();await write(action,returnId,{...body.data,status:'Pending'},u.userId);
if(action==='return'){
// Fit memory: read fit problems from the reason and remember them against the returned size and cut.
try{const line=o.items.find((l:any)=>l.variant===body.data.variant)||(o.items.length===1?o.items[0]:null);
if(line?.size){const v:any=await db().prepare('SELECT product FROM variants WHERE id=?').bind(line.variant).first(),p:any=v?(await rows('product')).find((x:any)=>x.id===v.product):null;
const {issues,source}=await readFitIssues(workersAi(),String(body.data.reason||''),[line.name,p?.fit&&p.fit+' fit',p?.category].filter(Boolean).join(', '));
if(issues.length){const at=new Date().toISOString(),profile=addSignals(await fitProfileOf(u.userId),issues.map(i=>({...i,size:line.size,productId:v?.product||'',productName:line.name,fit:String(p?.fit||''),category:String(p?.category||''),at})));
await write('fitProfile','fit-'+u.userId,profile,u.userId);await write('return',returnId,{...body.data,status:'Pending',fitIssues:issues,fitSource:source},u.userId);
return json({ok:true,learned:issues});}}}catch(e){console.warn('Fit memory update failed',e);}}
return json({ok:true});}
if(action==='fitProfileReset'){const u=await getCurrentUser();if(!u)return json({error:'Please sign in'},401);await db().prepare('DELETE FROM records WHERE id=?').bind('fit-'+u.userId).run();return json({ok:true});}
if(action==='fitPhoto'){if(!await aiAllowed(req))return json({error:'Too many requests. Please wait a minute and try again.'},429);
const image=String(body.image||'');if(!/^data:image\/(jpeg|png|webp);base64,/.test(image)||image.length>2_800_000)return json({error:'Upload a JPEG, PNG or WebP photo under 2 MB.'},400);
if(!workersAi())return json({error:'Photo measuring is not available right now. Enter the measurements by hand.'},503);
const r=await measureGarmentPhoto(workersAi(),image,String(body.reference||'none'));
if(!r)return json({error:'We could not read the garment in that photo. Lay it flat, photograph from straight above with the whole garment in frame, or enter measurements by hand.'},422);
return json(r);}
if(action==='occasionPlan'){if(!await aiAllowed(req))return json({error:'Too many requests. Please wait a minute and try again.'},429);
const brief=String(body.brief||'').trim();if(brief.length<8||brief.length>600)return json({error:'Describe your occasion in 8 to 600 characters.'},400);
const ps=await buyable();if(!ps.length)return json({error:'The collection is being prepared. Please check back soon.'},409);
const cfg:any=await settings();return json(await planOccasion(workersAi(),brief,ps,cfg.currency||'QAR'));}
// ---------- Life in Qatar (Workers AI) ----------
if(['dressGuide','welcomeKit','groupTheme','festivalKit','styleSearch'].includes(action)&&!await aiAllowed(req))return json({error:'Too many requests. Please wait a minute and try again.'},429);
// Homepage "Ask the 4L stylist": free-text shopping search with AI picks (rules fallback).
if(action==='styleSearch'){const q=String(body.question||'').trim();if(q.length<3||q.length>300)return json({error:'Describe what you are looking for in 3 to 300 characters.'},400);const ps=await buyable();if(!ps.length)return json({error:'The collection is being prepared. Please check back soon.'},409);return json(await styleSearch(workersAi(),q,ps,qatarMonth()));}
if(action==='dressGuide'){const q=String(body.question||'').trim();if(q.length<4||q.length>400)return json({error:'Ask your question in 4 to 400 characters.'},400);const ps=await buyable();if(!ps.length)return json({error:'The collection is being prepared. Please check back soon.'},409);return json(await dressGuide(workersAi(),q,ps,qatarMonth()));}
if(action==='festivalKit'){const cfg:any=await settings(),m=qatarMonth(),f=festivalsAround(m,qatarYear(),cfg.festivalDates||{},qatarToday()).find(x=>x.id===body.festival);if(!f)return json({error:'Unknown festival'},400);const ps=await buyable();if(!ps.length)return json({error:'The collection is being prepared. Please check back soon.'},409);
const events=(await upcomingEvents(120)).filter((e:any)=>!e.festival||e.festival===f.id);
const kit=await cachedAi('festival:'+f.id+':'+new Date().toISOString().slice(0,7),12,()=>festivalKit(workersAi(),f,ps,events));
return json({...kit,picks:mergePicks(kit.picks,ps,topPicks(ps,festivalWant(f),4,(p:any)=>p.colour+' '+String(p.fabric||'').toLowerCase()+' for '+f.name+'.'),4),festival:{id:f.id,name:f.name,when:f.when,dress:f.dress,communities:f.communities},events:events.filter((e:any)=>e.festival===f.id||!f.date||Math.abs(Date.parse(e.date)-Date.parse(f.date))<10*864e5)});}
if(action==='welcomeKit'){const members=sanitizeMembers(body.members);if(!members.length)return json({error:'Add at least one family member.'},400);const ps=await buyableSized();if(!ps.length)return json({error:'The collection is being prepared. Please check back soon.'},409);
const cfg:any=await settings(),kit=await welcomeKit(workersAi(),members,Math.max(0,Math.min(20000,Number(body.budget)||0)),ps,qatarMonth());return json({...kit,welcome:cfg.welcomeCoupon?{code:cfg.welcomeCoupon,text:cfg.welcomeText||''}:null});}
if(action==='groupTheme'){const theme=String(body.theme||'').trim();if(theme.length<3||theme.length>200)return json({error:'Describe the theme in 3 to 200 characters.'},400);const ps=await buyable();if(!ps.length)return json({error:'The collection is being prepared. Please check back soon.'},409);return json(await themeMatch(workersAi(),theme,ps));}
if(action==='groupCreate'){const u=await getCurrentUser();if(!u)return json({error:'Sign in with Google to start a group order'},401);if(!await aiAllowed(req,5,'group'))return json({error:'Too many requests. Please wait a minute.'},429);
const d=body.data||{},ps=await buyable(),ids=[...new Set((Array.isArray(d.productIds)?d.productIds:[]).map(String))].filter(id=>ps.some((p:any)=>p.id===id)).slice(0,4);
const name=String(d.name||'').trim().slice(0,80),phone=String(d.phone||'').replace(/[^\d+]/g,'').slice(0,16),date=String(d.date||''),deadline=String(d.deadline||'');
if(!name||!ids.length||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{4}-\d{2}-\d{2}$/.test(deadline)||deadline>date||phone.replace(/\D/g,'').length<8)return json({error:'Add a group name, at least one piece, the event date, a join deadline on or before it, and your phone number.'},400);
let code=groupCode();while(await getGroup(code))code=groupCode();
await write('group','group-'+code,{code,name,organisation:String(d.organisation||'').slice(0,80),event:String(d.event||'').slice(0,80),date,deadline,theme:String(d.theme||'').slice(0,200),productIds:ids,phone,organiserName:u.displayName||'',organiserEmail:u.email,status:'open',created:new Date().toISOString()},u.userId);
await audit('Group order '+code+' created');return json({ok:true,code});}
if(action==='groupJoin'){if(!await aiAllowed(req,20,'group'))return json({error:'Too many requests. Please wait a minute.'},429);
{const g=await getGroup(body.code);if(!g)return json({error:'Group not found'},404);
if(g.status!=='open'||g.deadline<new Date().toISOString().slice(0,10))return json({error:'This group is no longer taking sizes. Contact your organiser.'},409);
if(g.members.length>=300)return json({error:'This group is full.'},409);
const name=String(body.name||'').trim().slice(0,60),phone=String(body.phone||'').replace(/[^\d+]/g,'').slice(0,16),qty=Number(body.qty||1),productId=String(body.productId||'');
if(!name||phone.replace(/\D/g,'').length<8||!Number.isInteger(qty)||qty<1||qty>5||!g.productIds.includes(productId))return json({error:'Enter your name, phone number, piece and a quantity from 1 to 5.'},400);
const v:any=await db().prepare('SELECT size,colour FROM variants WHERE product=? AND size=? AND colour=?').bind(productId,String(body.size||''),String(body.colour||'')).first();
if(!v||RETIRED_SIZES.includes(v.size))return json({error:'Choose an available size and colour.'},400);
const id=crypto.randomUUID();await write('groupMember',id,{name,phone,productId,size:v.size,colour:v.colour,qty,note:String(body.note||'').slice(0,140)},'group-'+g.code);
return json({ok:true,member:{id}});}}
if(action==='groupUpdate'){const u=await getCurrentUser();if(!u)return json({error:'Please sign in'},401);
for(let attempt=0;attempt<4;attempt++){const g=await getGroup(body.code);if(!g)return json({error:'Group not found'},404);const staff=await admin();if(g.owner!==u.userId&&!staff)return json({error:'Only the organiser or store staff can change this group'},403);
const organiserStatuses=['open','closed','submitted'],staffStatuses=[...organiserStatuses,'confirmed','ready','completed','cancelled'];
let next={...g};if(body.removeMember){if(['open','closed'].includes(g.status)||staff){await db().prepare("DELETE FROM records WHERE id=? AND kind='groupMember' AND owner=?").bind(String(body.removeMember),'group-'+g.code).run();next.members=g.members.filter((m:any)=>m.id!==body.removeMember);}else return json({error:'This order has been sent to 4L. Ask the store to change it.'},400);}
if(body.status){if(!(staff?staffStatuses:organiserStatuses).includes(body.status)||(!staff&&['confirmed','ready','completed','cancelled'].includes(g.status)))return json({error:'That status change is not allowed'},400);next.status=body.status;if(body.status==='submitted')next.submitted=new Date().toISOString();}
if(staff&&typeof body.staffNote==='string')next.staffNote=body.staffNote.slice(0,300);
if(!body.status&&body.staffNote===undefined)return json(await groupView(next,true));
if(await saveGroup(g,next)){if(body.status)await audit('Group order '+g.code+' '+body.status);return json(await groupView({...next,raw:JSON.stringify(next)},true));}}
return json({error:'Busy. Please try again.'},503);}
if(action==='orderCancel'){const u=await getCurrentUser()
if(!u)return json({error:'Please sign in to cancel an order'},401)
const o=await getOrder(body.id),staff=await admin()
if(!o||(!staff&&o.owner!==u.userId))return json({error:'Order not found'},404)
if(o.status==='Cancelled')return json({error:'This order is already cancelled'},400)
if(staff?!staffCanCancel(o):!customerCanCancel(o))return json({error:staff?'This order has already shipped. Use a return instead.':'This order is already being prepared, so it can no longer be cancelled online. Message us on WhatsApp and we will help.'},400)
let cancel:Record<string,number>|undefined
if(body.items){if(typeof body.items!=='object')return json({error:'Choose the items to cancel'},400);cancel={};for(const [k,q] of Object.entries(body.items)){const n=Number(q);if(!Number.isInteger(n)||n<0)return json({error:'Invalid quantity'},400);cancel[k]=n}}
const res=applyCancellation(o,cancel)
if(!res.cancelledUnits)return json({error:'Choose at least one item to cancel'},400)
const reason=String(body.reason||'').trim().slice(0,300),names=res.restock.map(x=>{const l=o.items.find((i:any)=>i.variant===x.variant);return x.qty+' × '+(l?.name||x.variant)+(l?.size?' ('+l.size+')':'')}).join(', ')
let next:any={...res.order,cancelReason:res.allGone?reason||o.cancelReason||'':o.cancelReason}
next=addEvent(next,{type:'cancel',by:staff?u.email:'Customer',message:(res.allGone&&!cancel?'Order cancelled':res.allGone?'Remaining items cancelled · order cancelled':'Cancelled '+names)+(reason?' · Reason: '+reason:'')})
let saved=await commitOrder(o,next,res.restock)
await audit('Order '+o.id+(res.allGone?' cancelled':' items cancelled'))
let sent:any[]=[]
if(staff?body.notify!==false:true){const r=await sendFor(saved,res.allGone?'cancelled':'items_cancelled');saved=r.order;sent=r.results}
if(!staff){try{const cfg:any=await settings();const n:any={storeAlerts:true,...(cfg.notifications||{})},to=n.storeEmail||cfg.email;if(n.storeAlerts&&to){const msg=(res.allGone?'Customer cancelled order ':'Customer cancelled '+names+' from order ')+o.id+(reason?' · Reason: '+reason:'');await sendEmail(env as any,to,(res.allGone?'Order cancelled · ':'Items cancelled · ')+o.id,'<p>'+msg.replace(/[<>&]/g,'')+'</p>',msg)}}catch{}}
return json({ok:true,order:staff?saved:{...saved,timeline:timelineOf(saved,false)},notifications:staff?sent:[]})
}
if(!await admin())return json({error:'Administrator access required'},403);
// ---------- Platform integrations (API keys + webhooks) ----------
if(typeof action==='string'&&action.startsWith('integration')){if(!await teamAdmin())return json({error:'Only the owner or an administrator can manage platform connections.'},403)
const getInt=async()=>{const r:any=await db().prepare("SELECT * FROM records WHERE id=? AND kind='integration'").bind(String(body.id||'')).first();return r?{...JSON.parse(r.data),id:r.id,created:r.created}:null}
const save=async(x:any)=>{const {id,created:_c,owner:_o,deliveries:_d,...data}=x;await write('integration',id,data)}
const view=async(x:any)=>publicIntegration(x,await recentDeliveries(db(),x.id))
if(action==='integrationCreate'){const c=cleanIntegrationInput(body.data);if(c.error)return json({error:c.error},400)
if((await listIntegrations(db())).length>=20)return json({error:'You can have up to 20 connections. Disconnect one you no longer use.'},400)
const apiKey=newApiKey(),signingSecret=newSigningSecret(),id='integration-'+crypto.randomUUID()
const x={...c.value,keyHash:await sha256Hex(apiKey),keyPrefix:keyPrefix(apiKey),secret:signingSecret,id,created:new Date().toISOString()}
await save(x);await audit('Platform connection '+x.name+' created');return json({ok:true,integration:await view(x),apiKey,signingSecret})}
const x=await getInt();if(!x)return json({error:'Connection not found'},404)
if(action==='integrationUpdate'){const c=cleanIntegrationInput(body.data||{},x);if(c.error)return json({error:c.error},400);const next={...x,...c.value};await save(next);await audit('Platform connection '+next.name+' updated');return json({ok:true,integration:await view(next)})}
if(action==='integrationRotate'){if(body.what==='secret'){const signingSecret=newSigningSecret();const next={...x,secret:signingSecret,rotated:new Date().toISOString()};await save(next);await audit('Platform connection '+x.name+' signing secret replaced');return json({ok:true,integration:await view(next),signingSecret})}
const apiKey=newApiKey(),next={...x,keyHash:await sha256Hex(apiKey),keyPrefix:keyPrefix(apiKey),rotated:new Date().toISOString(),lastUsed:''};await save(next);await audit('Platform connection '+x.name+' API key replaced');return json({ok:true,integration:await view(next),apiKey})}
if(action==='integrationReveal'){await audit('Platform connection '+x.name+' signing secret viewed');return json({ok:true,signingSecret:x.secret})}
if(action==='integrationTest'){if(!x.webhookUrl)return json({error:'Add a webhook URL first. The API key works without one.'},400)
const [r]=await dispatchEvent(db() as any,'ping',{message:'Test event from '+((await settings() as any).name||'4L Fashion')+'. Your webhook is connected.'},{only:x.id})
return json({ok:!!r?.ok,result:r,integration:await view(x),error:r?.ok?undefined:'The platform did not accept the test: '+(r?.error||'no response')},r?.ok?200:400)}
if(action==='integrationDelete'){await db().batch([db().prepare("DELETE FROM records WHERE id=? AND kind='integration'").bind(x.id),db().prepare("DELETE FROM records WHERE kind='webhookDelivery' AND owner=?").bind(x.id)]);await audit('Platform connection '+x.name+' disconnected');return json({ok:true})}
return json({error:'Unknown action'},400)}
if(action==='deleteProduct'){const id=String(body.id||'');const p=await db().prepare("SELECT id,data FROM records WHERE id=? AND kind='product'").bind(id).first<{id:string;data:string}>();if(!p)return json({error:'Product not found'},404);await db().batch([db().prepare('DELETE FROM variants WHERE product=?').bind(id),db().prepare("DELETE FROM records WHERE id=? AND kind='product'").bind(id)]);await audit('Deleted product '+(JSON.parse(p.data).name||id));return json({ok:true,id});}
// Permanently erase a customer's personal data. Orders are kept for sales/accounting but anonymised.
if(action==='deleteCustomer'){const c:any=await db().prepare("SELECT id,data FROM records WHERE id=? AND kind='customer'").bind(String(body.id||'')).first();if(!c)return json({error:'Customer not found'},404)
const email=String(JSON.parse(c.data).email||'').trim().toLowerCase()
if(email&&(await rows('staff')).some((r:any)=>String(r.email||'').toLowerCase()===email))return json({error:'This email belongs to a staff member. Remove them from Staff & permissions first.'},400)
const users:string[]=email?(await db().prepare('SELECT id FROM auth_users WHERE lower(email)=?').bind(email).all()).results.map((r:any)=>r.id):[]
const orders=(await rows('order')).filter((o:any)=>(email&&String(o.email||'').toLowerCase()===email)||(o.owner&&users.includes(o.owner)))
const stmts:any[]=[db().prepare("DELETE FROM records WHERE id=? AND kind='customer'").bind(c.id)]
if(email)stmts.push(db().prepare("DELETE FROM records WHERE kind='subscriber' AND lower(json_extract(data,'$.email'))=?").bind(email))
for(const o of orders){const {id:_i,owner:_o,created:_c,...d}=o;const anon={...d,name:'Deleted customer',email:'',phone:'',address:'',addressDetails:{},giftMessage:'',measurements:'',customerDeleted:true,timeline:(d.timeline||[]).map((e:any)=>e.type==='notify'?{...e,message:e.message.replace(/ to .*?( · |$)/,' to customer$1')}:e)}
stmts.push(db().prepare("UPDATE records SET data=?,owner=NULL WHERE id=? AND kind='order'").bind(JSON.stringify(anon),o.id))}
for(const uid of users){stmts.push(db().prepare("DELETE FROM records WHERE owner=? AND kind IN ('profile','fitProfile','return','review')").bind(uid),db().prepare('DELETE FROM auth_sessions WHERE user_id=?').bind(uid),db().prepare('DELETE FROM auth_users WHERE id=?').bind(uid))}
await db().batch(stmts);await audit('Customer data permanently deleted · '+orders.length+' order(s) anonymised');return json({ok:true,orders:orders.length})
}
if(action==='reviewStatus'){const r:any=await db().prepare("SELECT data FROM records WHERE id=? AND kind='review'").bind(String(body.id||'')).first();if(!r)return json({error:'Review not found'},404);
if(!REVIEW_STATUSES.includes(body.status))return json({error:'Invalid review status'},400);const d={...JSON.parse(r.data),status:body.status,...(typeof body.reply==='string'?{reply:body.reply.trim().slice(0,500)}:{})};
await db().prepare("UPDATE records SET data=? WHERE id=? AND kind='review'").bind(JSON.stringify(d),body.id).run();await audit('Review '+body.status.toLowerCase()+' · '+(d.productName||d.product));return json({ok:true});}
if(action==='deleteReview'){await db().prepare("DELETE FROM records WHERE id=? AND kind='review'").bind(String(body.id||'')).run();await audit('Review deleted');return json({ok:true});}
if(action==='deleteLook'||action==='deleteVideo'){await db().prepare('DELETE FROM records WHERE id=? AND kind=?').bind(String(body.id||''),action==='deleteLook'?'look':'shopVideo').run();await audit((action==='deleteLook'?'Look':'Video')+' deleted');return json({ok:true});}
if(action==='deleteCommunityEvent'){await db().prepare("DELETE FROM records WHERE id=? AND kind='communityEvent'").bind(String(body.id||'')).run();return json({ok:true});}
if(action==='save'){const allowed=['product','settings','coupon','expense','staff','journal','communityEvent','look','shopVideo'];if(!allowed.includes(body.kind))return json({error:'Invalid record type'},400);let id=body.id||crypto.randomUUID();
if(body.kind==='look'||body.kind==='shopVideo'){const ids=(await rows('product')).map((p:any)=>p.id),c=body.kind==='look'?cleanLook(body.data,ids):cleanVideo(body.data,ids);if(typeof c==='string')return json({error:c},400);body.data=c;}if(body.kind==='journal'){const lines=body.data.lines;if(!Array.isArray(lines)||lines.length<2||lines.some((x:any)=>!x.account||!Number.isFinite(x.debit)||!Number.isFinite(x.credit)||x.debit<0||x.credit<0)||Math.round(lines.reduce((n:number,x:any)=>n+x.debit-x.credit,0)*100)!==0)return json({error:'Journal debits and credits must balance'},400);const previous:any=await db().prepare('SELECT data FROM records WHERE id=?').bind(id).first();if(previous)return previous.data===JSON.stringify(body.data)?json({ok:true,id,duplicate:true}):json({error:'Posted journals are immutable. Add a reversing entry.'},409);}if(body.kind==='staff'&&id==='owner')return json({error:'Owner cannot be changed here'},400);if(body.kind==='settings'&&(!Number.isFinite(body.data.shipping)||body.data.shipping<0||body.data.freeShipping<0||body.data.couponPercent<0||body.data.couponPercent>100))return json({error:'Invalid shipping or discount values'},400);if(body.kind==='communityEvent'){const e=body.data||{};if(!String(e.name||'').trim()||!/^\d{4}-\d{2}-\d{2}$/.test(String(e.date||'')))return json({error:'Event name and date are required'},400);body.data={name:String(e.name).trim().slice(0,100),date:e.date,venue:String(e.venue||'').slice(0,100),organiser:String(e.organiser||'').slice(0,100),link:/^https:\/\//.test(String(e.link||''))?String(e.link).slice(0,300):'',festival:String(e.festival||'').slice(0,20)}}
if(body.kind==='product'&&(!body.data.name||!Number.isFinite(Number(body.data.price))||Number(body.data.price)<0))return json({error:'Product name and non-negative price required'},400);if(body.kind==='product'){const code=String(body.data.code??'').trim().replace(/\s+/g,' ');if(code.length>40)return json({error:'SKU code must be 40 characters or fewer'},400);if(code){const clash=(await rows('product')).find((x:any)=>x.id!==id&&String(x.code||'').trim().toLowerCase()===code.toLowerCase());if(clash)return json({error:'SKU code '+code+' is already used by '+clash.name},409);}body.data={...body.data,code};}if(body.kind==='staff'){const actor=await getCurrentUser();const team=await rows('staff');const actorRole=team.find((s:any)=>s.email.toLowerCase()===actor?.email.toLowerCase())?.role;if(!['owner','admin'].includes(actorRole))return json({error:'Only owners and administrators can manage team access'},403);if(!['admin','manager','viewer'].includes(body.data?.role))return json({error:'Invalid role'},400);const email=String(body.data.email||'').trim().toLowerCase(),name=String(body.data.name||'').trim();if(!name||!/^\S+@\S+\.\S+$/.test(email))return json({error:'Enter a name and valid Google email'},400);if(body.id&&!team.some((s:any)=>s.id===body.id))return json({error:'Team member not found'},404);if(team.some((s:any)=>s.email.toLowerCase()===email&&s.id!==id))return json({error:'This email already has a team role. Edit the existing member.'},409);body.data={name,email,role:body.data.role};}if(body.kind==='product'&&body.variants){const main=String(body.data.colour||'').trim();body.variants=body.variants.map((v:any)=>({...v,colour:String(v.colour||main).trim(),size:String(v.size||'').trim()}));if(body.variants.some((v:any)=>!v.colour||!v.size))return json({error:'Every variant needs a colour and a size'},400);const keys=body.variants.map((v:any)=>(v.colour+'/'+v.size).toLowerCase());if(new Set(keys).size!==keys.length)return json({error:'Each colour and size combination must be unique'},400);}await write(body.kind,id,body.data);if(body.kind==='product'&&body.variants){await saveVariants(id,body);}await audit('Updated '+body.kind+' '+id);return json({ok:true,id});}
if(action==='stock'){if(!Number.isInteger(body.delta)||body.delta===0)return json({error:'Enter a whole-number stock adjustment'},400);if(!/^[a-f0-9-]{36}$/i.test(body.operationId||''))return json({error:'Operation ID required'},400);const receipt='sync-'+body.operationId;const found=await db().prepare('SELECT id FROM records WHERE id=?').bind(receipt).first();if(found)return json({ok:true,duplicate:true});const v=await db().prepare('SELECT id FROM variants WHERE id=?').bind(body.id).first();if(!v)return json({error:'Variant not found'},404);try{await db().batch([db().prepare('UPDATE variants SET stock=stock+? WHERE id=?').bind(body.delta,body.id),db().prepare('INSERT INTO records(id,kind,data,owner,created) VALUES(?,?,?,?,?)').bind(receipt,'syncReceipt',JSON.stringify({action:'stock'}),null,new Date().toISOString()),db().prepare('INSERT INTO records(id,kind,data,owner,created) VALUES(?,?,?,?,?)').bind(body.operationId,'stockMovement',JSON.stringify({variant:body.id,delta:body.delta,reason:body.reason||'Manual adjustment'}),null,new Date().toISOString())]);}catch(e){const done=await db().prepare('SELECT id FROM records WHERE id=?').bind(receipt).first();if(!done)throw e;}await audit('Stock adjustment '+body.id);return json({ok:true});}
if(action==='orderStatus'){const o=await getOrder(body.id)
if(!o)return json({error:'Order missing'},404)
if(isReturnStatus(o.status)&&body.status!==o.status)return json({error:'This order has returns. Its status is set by the returns.'},400)
if(!ORDER_STATUSES.includes(body.status)&&!(isReturnStatus(body.status)&&body.status===o.status))return json({error:'Invalid status'},400)
if(o.status==='Cancelled'&&body.status!=='Cancelled')return json({error:'Cancelled orders cannot be reopened'},400)
const u=await getCurrentUser(),by=u?.email||'Staff'
if(body.status==='Cancelled'){if(o.status==='Cancelled')return json({ok:true,order:o})
const res=applyCancellation(o),reason=String(body.reason||'').trim().slice(0,300)
let saved=await commitOrder(o,addEvent({...res.order,cancelReason:reason},{type:'cancel',by,message:'Order cancelled'+(reason?' · Reason: '+reason:'')}),res.restock)
await audit('Order '+body.id+' Cancelled')
let sent:any[]=[];if(body.notify!==false){const r=await sendFor(saved,'cancelled');saved=r.order;sent=r.results}
return json({ok:true,order:saved,notifications:sent})
}
const str=(v:any,d:string)=>v===undefined||v===null?d:String(v).slice(0,120)
let next:any={...o,status:body.status,tracking:str(body.tracking,o.tracking||''),carrier:str(body.carrier,o.carrier||''),paid:body.paid===undefined?!!o.paid:!!body.paid}
const changed=o.status!==next.status
if(changed)next=addEvent(next,{type:'status',by,message:'Marked as '+next.status+(next.status==='Shipped'&&(next.carrier||next.tracking)?' · '+[next.carrier,next.tracking&&'tracking '+next.tracking].filter(Boolean).join(' · '):'')})
else if(next.tracking!==(o.tracking||'')||next.carrier!==(o.carrier||''))next=addEvent(next,{type:'tracking',by,message:'Tracking updated · '+[next.carrier,next.tracking].filter(Boolean).join(' · ')})
if(next.paid!==!!o.paid)next=addEvent(next,{type:'payment',by,message:next.paid?'Payment collected · '+(o.payment||''):'Marked as unpaid'})
let saved=await commitOrder(o,next)
await audit('Order '+body.id+' '+body.status)
let sent:any[]=[];const ev=changed?statusEvent(next.status):null
if(ev&&body.notify!==false){const r=await sendFor(saved,ev);saved=r.order;sent=r.results}
return json({ok:true,order:saved,notifications:sent})
}
if(action==='orderNote'){const o=await getOrder(body.id);if(!o)return json({error:'Order missing'},404)
const text=String(body.note||'').trim().slice(0,1000);if(!text)return json({error:'Write a note first'},400)
const u=await getCurrentUser()
return json({ok:true,order:await commitOrder(o,addEvent(o,{type:'note',internal:true,by:u?.email||'Staff',message:text}))})
}
// Test orders: staff can flag an order as a test so it is kept out of sales figures, and delete it once flagged.
if(action==='orderTest'){const o=await getOrder(body.id);if(!o)return json({error:'Order missing'},404)
const test=body.test!==false;if(!!o.test===test)return json({ok:true,order:o})
const u=await getCurrentUser()
const saved=await commitOrder(o,addEvent({...o,test},{type:'note',internal:true,by:u?.email||'Staff',message:test?'Marked as a test order':'Test flag removed'}))
await audit('Order '+o.id+(test?' marked as test':' unmarked as test'));return json({ok:true,order:saved})
}
if(action==='orderDelete'){const o=await getOrder(body.id);if(!o)return json({error:'Order missing'},404)
if(!o.test)return json({error:'Only test orders can be deleted. Mark it as a test order first.'},400)
const restock=o.status==='Cancelled'?[]:(o.items||[]).map((l:any)=>({variant:l.variant,qty:Math.max(0,l.qty-(l.cancelledQty||0))})).filter((x:any)=>x.qty>0)
await db().batch([...restock.map((x:any)=>db().prepare('UPDATE variants SET stock=stock+? WHERE id=?').bind(x.qty,x.variant)),db().prepare('DELETE FROM order_lines WHERE order_id=?').bind(o.id),db().prepare("DELETE FROM records WHERE id=? AND kind='order'").bind(o.id)])
await audit('Test order '+o.id+' deleted'+(restock.length?' · stock returned':''));return json({ok:true,restocked:restock.reduce((n:number,x:any)=>n+x.qty,0)})
}
if(action==='orderReturn'){
// Staff-processed return after delivery: restock the exact variants, record the return and reduce the
// order's net sale in ONE batch. Every statement is guarded by the order version, so a concurrent change
// (or a duplicate submit) writes nothing. Owner/admin only.
const u=await getCurrentUser();if(!u)return json({error:'Please sign in'},401)
const role=(await rows('staff')).find((s:any)=>String(s.email||'').toLowerCase()===u.email.toLowerCase())?.role
if(!['owner','admin'].includes(role))return json({error:'Only owners and administrators can process returns'},403)
if(!/^[a-f0-9-]{36}$/i.test(String(body.requestId||'')))return json({error:'A return request ID is required'},400)
const returnId='ret-'+String(body.requestId).toLowerCase()
const existing:any=await db().prepare("SELECT * FROM records WHERE id=? AND kind='orderReturn'").bind(returnId).first()
if(existing){const d=JSON.parse(existing.data);return d.orderId===String(body.id)?json({ok:true,duplicate:true,order:await getOrder(d.orderId),return:{...d,id:existing.id,created:existing.created}}):json({error:'Request already used'},409)}
const o=await getOrder(body.id);if(!o)return json({error:'Order not found'},404)
const reason=String(body.reason||'');if(!(RETURN_REASONS as readonly string[]).includes(reason))return json({error:'Choose a return reason'},400)
const note=String(body.note||'').trim().slice(0,500)
const res=applyReturn(o,body.items);if('error' in res)return json({error:res.error},400)
for(const l of res.lines){if(!await db().prepare('SELECT id FROM variants WHERE id=?').bind(l.variant).first())return json({error:l.name+(l.size?' ('+l.size+')':'')+' no longer exists in the catalogue, so it cannot be restocked. Re-create the product size first.'},409)}
const staff:any=(await rows('staff')).find((s:any)=>String(s.email||'').toLowerCase()===u.email.toLowerCase())
const now=new Date().toISOString(),rec={orderId:o.id,customer:o.name,email:o.email,items:res.lines,qty:res.qty,amount:res.amount,reason,note,processedBy:u.email,processedByName:staff?.name||u.displayName||u.email,refundDueAdded:!!o.paid}
const what=res.lines.map(l=>l.qty+' × '+l.name+(l.size?' ('+l.size+')':'')).join(', ')
let next:any=addEvent({...res.order,returnIds:[...(o.returnIds||[]),returnId]},{type:'return',by:u.email,message:'Returned '+what+' · refund QAR '+(res.amount/100).toFixed(2)+' · '+reason+(o.paid?' · refund due':'')})
if(note)next=addEvent(next,{type:'note',by:u.email,internal:true,message:'Return note: '+note})
const v=Number(o.version||0),guard="EXISTS(SELECT 1 FROM records WHERE id=? AND kind='order' AND COALESCE(json_extract(data,'$.version'),0)=?)"
const {id:_i,owner:_o,created:_c,...data}={...next,version:v+1}
const stmts=res.lines.map(l=>db().prepare('UPDATE variants SET stock=stock+? WHERE id=? AND '+guard).bind(l.qty,l.variant,o.id,v))
stmts.push(db().prepare('INSERT INTO records(id,kind,data,owner,created) SELECT ?,?,?,?,? WHERE '+guard).bind(returnId,'orderReturn',JSON.stringify(rec),null,now,o.id,v))
stmts.push(db().prepare("UPDATE records SET data=? WHERE id=? AND kind='order' AND COALESCE(json_extract(data,'$.version'),0)=?").bind(JSON.stringify(data),o.id,v))
await db().batch(stmts)
// The return row is inserted only when the order version still matched, in the same transaction as the
// restock and order update, so its presence (with our data) is the proof that everything was applied.
const saved=await getOrder(o.id),mine:any=await db().prepare("SELECT data FROM records WHERE id=? AND kind='orderReturn'").bind(returnId).first()
if(!mine)return json({error:'This order was just changed by someone else. Refresh and try again.'},409)
if(mine.data!==JSON.stringify(rec))return json({ok:true,duplicate:true,order:saved,return:{...JSON.parse(mine.data),id:returnId}})
await audit('Return '+returnId+' for order '+o.id+': '+what+' · QAR '+(res.amount/100).toFixed(2))
return json({ok:true,order:saved,return:{...rec,id:returnId,created:now}})
}
if(action==='orderRefund'){const o=await getOrder(body.id);if(!o)return json({error:'Order missing'},404)
if(!o.refundDue)return json({error:'No refund is due on this order'},400)
const u=await getCurrentUser(),amt=o.refundDue
let saved=await commitOrder(o,addEvent({...o,refundDue:0,refunded:(o.refunded||0)+amt},{type:'refund',by:u?.email||'Staff',message:'Refund of QAR '+(amt/100).toFixed(2)+' marked as issued'+(body.method?' · '+String(body.method).slice(0,60):'')}))
let sent:any[]=[];if(body.notify!==false){const r=await sendFor(saved,'refund');saved=r.order;sent=r.results}
return json({ok:true,order:saved,notifications:sent})
}
if(action==='notifyTest'){const cfg:any=await settings(),ch=body.channel==='whatsapp'?'whatsapp':'email',to=String(body.to||'').trim()
const text='This is a test message from '+(cfg.name||'4L Fashion')+'. Order notifications are working.'
const r=ch==='email'?await sendEmail(env as any,to,'Test message · '+(cfg.name||'4L Fashion'),'<p>'+text+'</p>',text):await sendWhatsApp(env as any,to,text,['there','TEST',text])
return json({ok:r.ok,notifications:[r],error:r.ok?undefined:r.error},r.ok?200:400)
}
if(action==='orderNotify'){const o=await getOrder(body.id);if(!o)return json({error:'Order missing'},404)
if(!NOTIFY_EVENTS.some(e=>e.key===body.event))return json({error:'Unknown message type'},400)
const only=(Array.isArray(body.channels)?body.channels:['email','whatsapp']).filter((c:any)=>c==='email'||c==='whatsapp')
const r=await sendFor(o,body.event,only)
return json({ok:true,order:r.order,notifications:r.results})
}
if(action==='returnStatus'){const r=(await rows('return')).find((x:any)=>x.id===body.id);if(!r)throw Error('Return missing');await write('return',r.id,{...r,status:body.status,note:body.note||''});await audit('Return '+r.id+' '+body.status);return json({ok:true});}
return json({error:'Unknown action'},400);
}catch(e:any){return json({error:/CHECK constraint|stock/i.test(e.message)?'Stock changed. Please refresh and try again.':e.message},400)}}
