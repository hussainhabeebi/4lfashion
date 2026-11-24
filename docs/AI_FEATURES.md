# AI fit, styling and discovery features (Cloudflare Workers AI)

Three shopper features use the Worker's `AI` binding (Cloudflare Workers AI). The models handle language and vision. Rules in `lib/fit-ai.ts` make the final decision, so every answer is checked against live stock, size charts and budget. If Workers AI is unavailable, the features fall back to those rules.

| Feature | Where | Model |
|---|---|---|
| **Fit memory from returns** | Account → order → *Request a return or size exchange*; notes on every product page; *Your fit memory* in Account | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` |
| **Fits like my favourite** | Product page → *Fits like my favourite ✦* | `@cf/meta/llama-4-scout-17b-16e-instruct` (vision) |
| **Occasion planner** | `/pages/occasion-planner`, homepage banner, main navigation | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` |

## How each feature works

**Fit memory.** A signed-in customer picks the item and describes the fit, for example "too tight in the shoulders". The model extracts fit problems as `{area, direction}`. Anything outside the known areas and directions is dropped. Each problem is saved with the returned size and that product's cut, in a `fitProfile` record owned by the customer. On a product page, `fitAdvice()` turns this history into a note for each size, such as "In your fit, size M will likely feel snug at the chest", plus a suggested size. The threshold moves one size up or down when this product's cut is closer or looser than the returned piece. Customers can clear their fit memory from their account.

**Fits like my favourite.** The shopper photographs a garment laid flat, next to an A4 sheet, a bank card or a phone. The photo is shrunk in the browser to 1024 px, sent once and never stored. The vision model estimates chest, waist, hip and length. These numbers stay editable, and the shopper can also enter measurements without a photo. `matchFavourite()` subtracts the ease for the garment's cut to work out body measurements. It then finds the closest in-stock size on each product's size chart and ranks the pieces by how close the cut and garment type are.

**Occasion planner.** The shopper types a short brief, such as "Cousin's wedding in Kochi, December, outdoor, 3 events, budget QAR 1000". One model call reads the events, weather, colour etiquette and budget, and picks one in-stock product per event from a shortlist. `planLooks()` checks each pick: it must exist, be in stock, not repeat, not use an avoided colour and fit the budget. Any pick that fails is replaced with the best-scoring alternative. If the total is over budget, the planner swaps in cheaper pieces.

## Discovery: smart search, personalised feed, AI product copy

Code: `lib/discovery-ai.ts` (ranking rules and model calls), `app/discovery.tsx` (storefront hooks), `app/product-copy-ai.tsx` (admin panel). Tests: `node scripts/test-discovery.mjs`.

| Feature | Where | Model |
|---|---|---|
| **Natural-language search** | Header search, mobile search bar | `@cf/baai/bge-base-en-v1.5` (embeddings) + `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (reads the query) |
| **Personalised feed** | Homepage *Picked for you*, shop grid order under *Featured* | `@cf/baai/bge-base-en-v1.5` |
| **Product descriptions and SEO tags** | Admin → product editor → *Write with AI* | `@cf/meta/llama-4-scout-17b-16e-instruct` (vision) |

**Natural-language search.** Searches of two or more words (or one long word), such as "red flowy dress with sleeves for summer", go to the server after a short pause. Single short words keep the instant keyword filter. The text model turns the search into filters, using only the categories, fabrics, fits and occasions that exist in the catalogue: "dress" becomes Occasion wear, "flowy" becomes a Flared fit, "red" also matches Wine, Rose and Maroon. The search and every product are embedded, and products are ranked by meaning plus attribute and keyword matches. A budget ("under 300") and ruled-out colours ("no black") are hard limits. Out-of-stock pieces sink to the bottom. The page shows what was understood as chips. Results are cached for 6 hours per search and catalogue state.

**Personalised feed.** The browser sends the product IDs the shopper viewed, saved and added to the bag on this device. For signed-in shoppers, the server adds their past orders and remembers views and saves (record `taste-<user>`), so picks follow them across devices. Each product's likeness to these pieces comes from embedding similarity blended with shared category, colour, fabric, occasion, cut and price. Purchases weigh most, then the bag, saves and recent views. A diversity pass stops one category filling the top. The homepage shows the picks with a reason ("Because you bought …"), and the shop grid uses this order when the sort is *Featured*. Shoppers can choose *Not for me? Turn off*: nothing is sent after that, and signed-in history is deleted.

**Product descriptions and SEO tags.** In the product editor, *Write with AI* shrinks the main photo in the browser, or the server reads it from R2 or the photo URL. The vision model writes a 70–120 word description, an SEO title, an SEO description and 6–10 search keywords, and suggests colour, fabric, fit, occasions and care. The output is checked: prices are removed, the title is capped at 60 characters with "| 4L Fashion Doha", the snippet at 155 characters, and occasions must already exist. Staff review the draft and choose *Apply to product*. Writing fields are replaced, and product facts only fill empty fields. Nothing is saved until the product is saved. Keywords also feed search. Product pages (`/products/<id>`) now render the SEO title, description, keywords, canonical URL, share image and schema.org `Product` data on the server.

**Embeddings storage.** Product vectors are kept in D1 as `records` rows (`kind='embedding'`, id `emb:<product>`), about 6 KB each. A product is embedded again only when its name, category, colour, fabric, fit, occasions, keywords or description change. No extra Cloudflare resources (Vectorize, KV) are needed. For catalogues beyond a few thousand products, move the vectors to Vectorize.

**Limits.** Smart search: 30 requests per minute per IP address. Feed: 20. AI copy: 12 (admins only). Without the AI binding, everything falls back to the rules: keyword and attribute search, attribute-overlap feed, and a basic description built from the product fields.

### Discovery API

- `POST {action:"smartSearch", q}` returns `{query, filters, results:[{id, score, match}], source}`.
- `POST {action:"feed", signals:{viewed, saved, cart}}` returns `{order, picks:[{id, why, score}], source}`.
- `POST {action:"tasteReset"}` deletes the signed-in shopper's stored views and saves.
- `POST {action:"productCopy", data:{…product}, image?:"data:image/jpeg;base64,…"}` (admin) returns `{copy:{description, seoTitle, seoDescription, keywords, colour?, fabric?, fit?, occasion?, care?}, source, usedPhoto}`.

## Setup

- The binding is set in `vite.config.ts` (`ai: { binding: "AI" }`) and included in `dist/server/wrangler.json`. The existing deploy workflow ships it.
- The `CLOUDFLARE_API_TOKEN` used for deployment must include the **Workers AI** permission (Account → Workers AI → Read). Without it, the deploy fails.
- Usage is billed to the Cloudflare account under Workers AI pricing, which includes a free daily allowance. The AI endpoints accept 8 requests per minute per IP address.
- With `pnpm start`/`pnpm dev`, Wrangler sends AI calls to your Cloudflare account. If you are not logged in, the features use the rule-based fallbacks.

## API

- `POST /api/store` `{action:"return", data:{orderId, variant, type, reason}}` saves the request and returns `learned` when fit problems were found.
- `GET /api/store?action=fitProfile` / `POST {action:"fitProfileReset"}` read or clear the signed-in customer's fit memory.
- `POST {action:"fitPhoto", image:"data:image/jpeg;base64,…", reference:"a4"|"card"|"phone"|"none"}` returns `{measure, confidence, note}`.
- `POST {action:"occasionPlan", brief}` returns `{brief, looks, total, source:"ai"|"rules"}`.

Tests: `node scripts/test-ai.mjs` (included in `pnpm test`) uses a fake binding and makes no network calls.
