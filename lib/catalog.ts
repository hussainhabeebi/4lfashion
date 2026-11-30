// Sizes the store sells, smallest first. XS and S were retired: existing XS/S
// stock records are kept but hidden and cannot be ordered.
export const SIZES=['M','L','XL','XXL','3XL','4XL','5XL','6XL'];
export const RETIRED_SIZES=['XS','S'];
// Occasions a product can be tagged with (several allowed, stored comma-separated in `occasion`).
export const occasions=['Eid','Wedding','Onam','Everyday'];
export const occasionList=(v:unknown)=>String(v||'').split(',').map(s=>s.trim()).filter(Boolean);
// Standard occasions first, then any custom occasions used on products.
export const allOccasions=(products:{occasion?:unknown}[])=>[...new Set([...occasions,...products.flatMap(p=>occasionList(p.occasion))])];
// ---- Colour variations: one product listing can be sold in several colours. ----
// Each colour is a set of variant rows (colour + size + stock). `colourImages` on the
// product holds a JSON map of colour -> list of photo URLs (older products: one URL), and `retiredColours` lists colours
// removed from sale that still have past orders.
const SWATCHES:Record<string,string>={Wine:'#713449',Maroon:'#6b1e2e',Ivory:'#e7dfc6',Cream:'#efe6d2',Rose:'#c99490',Pink:'#e3a5b5',Peach:'#f0b89a',Sage:'#879383',Mint:'#a8d5ba',Gold:'#bc9b5f',Mustard:'#d0a43c',Blue:'#6f88a5',Navy:'#22314f','Sky blue':'#9cc3e0',Teal:'#2f7a7a',Green:'#3f6b45','Bottle green':'#1f4b35',Black:'#292726',White:'#f8f7f3',Grey:'#9a9692',Beige:'#d8c7a8',Brown:'#6e4b36',Red:'#b3262e',Orange:'#dd7a32',Yellow:'#e8c94a',Purple:'#6a3f7a',Lavender:'#b8a6d9',Lilac:'#c4a7d6',Magenta:'#b0306f',Silver:'#c0c0c0'};
/** CSS colour for a swatch dot; falls back to the name itself (e.g. "teal"). */
export const swatchColour=(name:unknown)=>{const n=String(name||'').trim(),k=Object.keys(SWATCHES).find(x=>x.toLowerCase()===n.toLowerCase());return k?SWATCHES[k]:n.toLowerCase().replace(/\s+/g,'')};
/** Photos per colour: {colour: [url, ...]}. Older products saved one URL per colour ({colour: url}); both are read. */
export function colourPhotoSets(v:unknown):Record<string,string[]>{let o:unknown=v;if(typeof v==='string'){try{o=JSON.parse(v||'{}')}catch{o={}}}if(!o||typeof o!=='object'||Array.isArray(o))return {};const out:Record<string,string[]>={};for(const [k,x] of Object.entries(o as Record<string,unknown>)){const list=(Array.isArray(x)?x:typeof x==='string'?[x]:[]).map(u=>String(u||'').trim()).filter(Boolean).filter((u,i,a)=>a.indexOf(u)===i);if(k.trim()&&list.length)out[k.trim()]=list}return out}
/** First photo of each colour (for swatches and single-photo uses). */
export const parseColourImages=(v:unknown):Record<string,string>=>Object.fromEntries(Object.entries(colourPhotoSets(v)).map(([k,l])=>[k,l[0]]));
/** Photos uploaded for a colour (exact name first, then case-insensitive), or []. */
export const colourPhotos=(p:{colourImages?:unknown},colour:string)=>{const m=colourPhotoSets(p.colourImages),k=colour in m?colour:Object.keys(m).find(x=>x.toLowerCase()===String(colour||'').trim().toLowerCase());return k?m[k]:[]};
/** Product page gallery for a colour: its own photo set, else the main product photos. */
export const galleryFor=(p:{image?:unknown;gallery?:unknown;colourImages?:unknown},colour:string)=>{const own=colourPhotos(p,colour);return own.length?own:[String(p.image||''),...String(p.gallery||'').split(',')].map(x=>x.trim()).filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i)};
export const retiredColours=(p:{retiredColours?:unknown}):string[]=>Array.isArray(p?.retiredColours)?p.retiredColours.map(String):[];
/** Colours a product is offered in: its main colour first, then the others in stock-row order. */
export function productColours(p:{id:string;colour?:unknown;retiredColours?:unknown},variants:{product:string;colour:string}[]){const gone=retiredColours(p),main=String(p.colour||'').trim();const list=[...new Set(variants.filter(v=>v.product===p.id).map(v=>v.colour))].filter(c=>c&&!gone.includes(c));return list.includes(main)||!list.length?[main,...list.filter(c=>c!==main)].filter(Boolean):list;}
/** Photo to show for a colour: its own photo, or the product's main photo. */
export const colourPhoto=(p:{image?:unknown;colourImages?:unknown},colour:string)=>colourPhotos(p,colour)[0]||String(p.image||'');
export const categories=['All pieces','Salwar suits','Kurtas & sets','Occasion wear','Everyday essentials'];
export const products=[
{id:'p1',name:'The Gulmohar Silk Set',category:'Salwar suits',price:285,oldPrice:345,colour:'Wine',fabric:'Silk blend',occasion:'Wedding',fit:'Relaxed',image:'https://images.unsplash.com/photo-1585487000160-6ebcfceb0d03?fm=webp&fit=crop&w=800&q=72',tag:'Bestseller'},
{id:'p2',name:'Noor Embroidered Kurta',category:'Kurtas & sets',price:195,oldPrice:0,colour:'Ivory',fabric:'Cotton',occasion:'Everyday',fit:'Regular',image:'https://images.unsplash.com/photo-1585487000160-6ebcfceb0d03?fm=webp&fit=crop&w=800&q=72',tag:'New arrival'},
{id:'p3',name:'Saanjh Chanderi Anarkali',category:'Occasion wear',price:320,oldPrice:390,colour:'Rose',fabric:'Chanderi',occasion:'Wedding',fit:'Flared',image:'https://images.unsplash.com/photo-1595777457583-95e059d581b8?fm=webp&fit=crop&w=800&q=72',tag:'The festive edit'},
{id:'p4',name:'Zoya Everyday Co-ord',category:'Everyday essentials',price:165,oldPrice:0,colour:'Sage',fabric:'Linen blend',occasion:'Everyday',fit:'Relaxed',image:'https://images.unsplash.com/photo-1539109136881-3be0616acf4b?fm=webp&fit=crop&w=800&q=72',tag:'New arrival'},
{id:'p5',name:'Meher Occasion Set',category:'Occasion wear',price:395,oldPrice:450,colour:'Gold',fabric:'Silk blend',occasion:'Eid',fit:'Regular',image:'https://images.unsplash.com/photo-1595777457583-95e059d581b8?fm=webp&fit=crop&w=800&q=72',tag:'Limited edition'},
{id:'p6',name:'The Everyday Cotton Kurta',category:'Kurtas & sets',price:125,oldPrice:0,colour:'Blue',fabric:'Cotton',occasion:'Everyday',fit:'Relaxed',image:'https://images.unsplash.com/photo-1483985988355-763728e1935b?fm=webp&fit=crop&w=800&q=72',tag:'Everyday favourite'},
{id:'p7',name:'Onam Kasavu Salwar Set',category:'Salwar suits',price:245,oldPrice:0,colour:'Ivory',fabric:'Cotton',occasion:'Onam',fit:'Regular',image:'https://images.unsplash.com/photo-1483985988355-763728e1935b?fm=webp&fit=crop&w=800&q=72',tag:'Heritage edit'},
{id:'p8',name:'Aaira Evening Ensemble',category:'Occasion wear',price:425,oldPrice:0,colour:'Black',fabric:'Georgette',occasion:'Eid',fit:'Regular',image:'https://images.unsplash.com/photo-1595777457583-95e059d581b8?fm=webp&fit=crop&w=800&q=72',tag:'After dark'}
];
// Privacy policy shown at /privacy (Markdown-style, rendered by app/policy-text.tsx).
// Structure follows the store's supplied policy; each section describes what this site
// actually does. Saved settings without this version show this text until the settings
// are next saved in the admin; after that the admin's own edits are kept.
export const PRIVACY_POLICY_VERSION=3;
export const PRIVACY_POLICY = `## Who we are

Our website address is: https://4lfashion.com.qa. 4L Fashion is a clothing store in Doha, Qatar. When we say "we" or "us" in this policy, we mean 4L Fashion.

## What we collect

- **Orders:** your name, email address, phone number, delivery address, the items you buy and any notes you add (such as measurements or a gift message). We use these to process, deliver and support your order.
- **Your account:** if you sign in with Google, we receive your name and email address from Google. We do not receive your Google password.
- **Saved details:** if you are signed in and tick **Save my details** at checkout (or save them under My Account), we keep your name, phone number and delivery address on your account so they are filled in next time. You can change them under My Account at any time.
- **Returns and exchanges:** the details you give us when you request a return or size exchange.
- **Updates:** your email address if you sign up for our newsletter or a back-in-stock alert.

## Comments and reviews

If you are signed in and leave a review, we store the review together with your account details. Reviews are seen by our team and are not published automatically. We do not use Gravatar or any other profile-picture service.

## Media

Product photos on this website are uploaded by our team. Customers cannot upload images to the website.

## Cookies

- When you sign in, we set one secure cookie that keeps you signed in for 30 days. Each time you come back, the 30 days start again (at most once a day), so you stay signed in while you keep visiting. It is removed when you sign out.
- While you are signing in with Google, a temporary cookie is used to protect the sign-in. It expires after 10 minutes.
- Your shopping bag and wishlist are saved in your browser's local storage on your own device, so they are still there when you come back. They are not sent to us until you place an order.
- If you check out without signing in and tick **Save my details**, your name, email, phone number and delivery address are saved in your browser's local storage on that device only, so they are filled in next time. Choose **Not you? Forget these details** at checkout to remove them.

We do not use advertising or tracking cookies.

## Embedded content from other websites

Some pages use content from other services, such as fonts from Google Fonts and some images from Unsplash. When your browser loads this content, those services can see your IP address and browser details, as if you had visited their website.

## Who we share your data with

We only share your data with the services we need to run the store:

- **Cloudflare**, which hosts this website and stores its data.
- **Google**, if you choose to sign in with Google.
- **Resend**, which sends our order and account emails.
- **WhatsApp (Meta)**, if we send you order updates on WhatsApp.
- **Delivery partners**, who receive your name, phone number and address to deliver your order.

We do not sell your personal data.

## How long we retain your data

We keep order records for as long as we need them for delivery, returns, accounting and our legal obligations. Account, review and subscription details are kept until you ask us to delete them or unsubscribe.

## What rights you have over your data

You can ask us for a copy of the personal data we hold about you, ask us to correct it, or ask us to delete it. This does not include data we are obliged to keep for administrative, legal, or security purposes. To make a request, contact us through the Contact page or on WhatsApp.

## Where your data is sent

Your data is processed by the services listed above, which may store it on servers outside Qatar. We only share what each service needs to do its job.`;
// Terms & conditions shown at /terms, as supplied by the store (typos fixed, lists formatted).
export const TERMS_POLICY_VERSION=2;
export const TERMS_POLICY=`The products and services that feature on 4L Fashions are offered to you by https://4lfashion.com.qa/. 4L Fashions is a registered company in Qatar Ministry of Commerce and Industry 251805, and is governed according to Qatar law.

## General

1. Welcome to our website. Please read the Terms and Conditions in full before you use this website. By using 4lfashion.com.qa site, you agree to be bound by these Terms and Conditions.
2. These Terms and Conditions do not affect your statutory rights.
3. We reserve the right to change these Terms and Conditions from time to time. All changes will be posted on this page and your use of this website after changes have been posted will constitute your agreement to the modified Terms and Conditions.

## Registration

1. To register with 4lfashion.com.qa, you must be eighteen years old and above.
2. You must ensure all information provided on registration is correct.
3. You must inform us immediately of any updates to the information that you provided when registering with us.
4. 4lfashion.com.qa has the right to suspend or cancel your registration.
5. 4lfashion.com.qa may suspend or cancel your registration immediately at our reasonable discretion or if you breach any of your obligations under these Terms and Conditions.

## Account and Security

1. You sign in to 4lfashion.com.qa with your Google account. We do not create or store a password for you.
2. You must keep your Google account secure and must not share access to it with anyone.
3. You are responsible for all activities and orders made while signed in with your account.
4. If you suspect anybody is using your account, inform us immediately at info@4LFashion.com.qa

## Intellectual Property

1. The content of 4lfashion.com.qa site is protected by copyright, trademarks, database and other intellectual property rights. You may retrieve and display the content of the 4lfashion.com.qa site on a computer screen, store such content in electronic form on disk or print one copy of such content for your own personal, non-commercial use, provided you keep intact all and any copyright and proprietary notices.
2. You may not reproduce, modify, copy or distribute or use for commercial purposes any of the materials or content on the 4lfashion.com.qa site without permission from 4lfashion.com.qa
3. No license is granted to you in these Terms and Conditions to use any trademark of 4lfashion.com.qa

## Availability

1. 4lfashion.com.qa aims to offer the best service possible to you, however we make no promise that the services at 4lfashion.com.qa site will meet your requirements. 4lfashion.com.qa cannot guarantee that the service will be fault free.
2. If a fault occurs in the service, you should report it to us at info@4LFashion.com.qa and we will attempt to correct the fault as soon as we can.
3. Your access to 4lfashion.com.qa site may be occasionally restricted to allow for repairs, maintenance or the introduction of new facilities or services. We will attempt to restore the service as soon as we can.

## Return/Defect/Cancellation/Warranty

We hope this never happens, and aim for it to never happen.

All products purchased from 4L Fashions are eligible for a return request within **2 hours of delivery**, subject to the following terms and conditions:

- The request must be submitted within 2 hours of receiving the order.
- Products must be unused, unworn and in their original condition, with all tags attached.
- Exchanges are subject to inspection and approval.
- If the requested replacement size is available, we will arrange an exchange.
- If the required size is unavailable, a refund may be arranged subject to approval.
- Please contact our support team with your order number and exchange request.`;
// Saved settings show each current policy until it is next saved in the admin (which keeps
// the version markers), so later admin edits are kept.
export function withCurrentPolicies<T extends Record<string,any>>(settings:T):T{const privacy=Number(settings?.privacyPolicyVersion)>=PRIVACY_POLICY_VERSION,terms=Number(settings?.termsPolicyVersion)>=TERMS_POLICY_VERSION;if(privacy&&terms)return settings;return {...settings,privacyPolicyVersion:PRIVACY_POLICY_VERSION,termsPolicyVersion:TERMS_POLICY_VERSION,policies:{...(settings?.policies||{}),...(privacy?{}:{Privacy:PRIVACY_POLICY}),...(terms?{}:{Terms:TERMS_POLICY})}};}
export const initialSettings={privacyPolicyVersion:PRIVACY_POLICY_VERSION,termsPolicyVersion:TERMS_POLICY_VERSION,name:'4L Fashion',currency:'QAR',announcement:'',heroTitle:'For every version of you.',heroSubtitle:'Thoughtfully chosen. Beautifully worn. Discover a wardrobe that feels like you.',shipping:10,freeShipping:0,coupon:'WELCOME10',couponPercent:10,whatsapp:'97431480006',email:'info@4LFashion.com.qa',address:'Al Mana Building, Building 70, Zone 26, Street 310, Old Airport Street, Doha, Qatar',headerLocation:"Doha, Qatar",navSaleLabel:"The sale edit",heroEyebrow:"ROOTED IN TRADITION. STYLED FOR TODAY.",heroButton:"Explore the new collection",heroNote:"THE NEW SEASON EDIT — 2026",benefits:"Quick delivery across Qatar\nPersonal support for size exchanges\nThoughtfully curated, always",newsletterEyebrow:"A LITTLE SOMETHING, JUST FOR YOU",newsletterTitle:"Good style. Better company.",newsletterText:"New collections, styling notes and lovely little surprises. In your inbox.",footerTagline:"Everyday elegance.\nExtraordinary you.",footerLocation:"DOHA, QATAR",footerContactTitle:"Come say hello",footerAddress:"Al Mana Building · No. 70\nZone 26 · Street 310\nOld Airport Street, Doha, Qatar",footerPhones:"+974 3148 0006\n+974 3148 0005",footerCopyright:"Wear your story.",footerBottomNote:"Qatar · QAR",sizeChart:[{size:'M',bust:36,waist:30,hip:40},{size:'L',bust:38,waist:32,hip:42},{size:'XL',bust:40,waist:34,hip:44},{size:'XXL',bust:42,waist:36,hip:46},{size:'3XL',bust:44,waist:38,hip:48},{size:'4XL',bust:46,waist:40,hip:50},{size:'5XL',bust:48,waist:42,hip:52},{size:'6XL',bust:50,waist:44,hip:54}],policies:{Shipping:'Qatar delivery rates and timelines are confirmed at checkout. International delivery is available by enquiry. Contact our Doha team for assistance.',Returns:'Please contact our team with your order number to request a return or size exchange. Items must be unworn with tags attached. Final eligibility and timelines are confirmed by the store.',Privacy:PRIVACY_POLICY,Terms:TERMS_POLICY}};
