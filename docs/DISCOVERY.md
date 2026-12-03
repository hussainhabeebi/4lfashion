# Discovery and social proof

Shared rules live in `lib/discovery.ts` (pure functions, covered by `scripts/test-discovery.mjs`). Storefront parts are in `app/discovery.tsx`; admin screens in `app/discovery-admin.tsx`.

## Search

- **Typo-tolerant search.** Each word may have one typo (4–5 letters) or two (6+). Matches by prefix while typing. Common spellings are mapped (shalwar/kameez → salwar, kurti → kurta, maroon → wine, bridal/nikah → wedding…). Every word must match; results are ranked by relevance (name and SKU count most). Instant suggestions appear under the desktop search box. When nothing matches, the shop page offers "Search for … instead".
- **Search by photo.** The camera button sends a downscaled photo to Workers AI (`describeOutfitPhoto`). The vision model names the garment, colour, fabric and occasion, and in-stock pieces are ranked by those words. Rate-limited like the other AI features. Without the `AI` binding it says so and asks the shopper to type instead.

## Photo reviews with fit feedback

- Customers review from **My orders** once an order is Delivered, Completed or Partially Returned. Each review has stars, a fit answer (runs small / true to size / runs large), text and up to 3 photos. Photos are converted to WebP in the browser and stored in R2.
- One review per customer per product. Editing it sends it back for approval.
- Every review starts as **Pending**. Staff approve, reject, reply to or delete it in **Admin → Reviews**. Only approved reviews count anywhere.
- Shoppers see the reviewer's first name and last initial, a "Verified buyer" mark, size and colour. Emails are never shown.
- Product cards show the star average. The product page shows the score, the star breakdown, a fit meter, a strip of customer photos, sorting, and "Customers say: Runs small" next to the sizes. The fit verdict needs at least two votes and a clear majority.
- A "runs small" or "runs large" answer is also added to that customer's fit memory, so it feeds the existing per-size fit notes.
- Deleting a customer erases their reviews.

## Shop the look

- **Admin → Looks & videos.** A look has 2–4 pieces, a discount of 0–50%, an optional note and an optional photo. Shoppers choose a size per piece and add the whole look at once. Looks appear on the homepage and on the page of each piece in them.
- Pricing is done on the server at checkout. Each complete set in the bag (one of every piece) gets the look's percentage off those pieces. The biggest discount is applied first, no piece counts in two looks, and the cheapest units are used. A coupon applies to what remains. The order stores `bundleDiscount` and `looks`, and `discount` includes the bundle saving, so invoices and reports stay consistent.
- POS sales are never repriced by looks.

## Shoppable videos

- **Admin → Looks & videos.** Each video has a caption, an https MP4 link, an optional cover image, 1–6 tagged pieces, a position, and a show/hide switch. Products that have their own video link join the reel automatically.
- On the homepage, tiles play muted while on screen. They don't autoplay when the shopper has reduced motion or data saver on. Tapping one opens a full-screen viewer with sound, previous/next and the tagged pieces.
- Host the clips on a video CDN. The store's own `/api/media` route serves images and does not support the range requests Safari needs for video.
