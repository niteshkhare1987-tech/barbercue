# Unified inventory: gap table and rules

Written before building, from the code at `15d586ac`, and kept as the reference for the redesign.
The existing engine is **extended**. There is one stock ledger (`inventory_movements`) and one set of
products; no parallel system.

## Gap table

| # | Requirement | Already there | Extended | Added |
|---|---|---|---|---|
| 1 | One system, existing features kept | Ledger, catalog, scanner, recipes, predictions, analytics in ten tabs | Same screens stay reachable from the shortcuts | Overview / Products / Activity shell |
| 2 | Overview | `report`, `dashboard`, `predictions` per shop | Counts exclude archived products | One call for value, counts, needs attention, purchase list and activity, for one or all branches |
| 3 | Products list | Search, low-stock filter, cursor paging, catalog images | Search also by brand and barcode | Status, brand, supplier and expiry filters; sorting; duplicate detection; owner Excel/CSV import with preview |
| 4 | Product details | Edit, history, stock movements | Edit keeps to details, never stock | One detail call: margin, batches, recipes, last purchase, other branches, waiting approvals |
| 5 | Add product | Manual form, camera barcode lookup, catalog submission | Units bottle, tube, kit and custom; use "both"; unknown cost | One-step add with opening stock; purchase units (2 boxes of 6 = 12); invoice photo and voice as reviewable drafts |
| 6 | Purchases | A single PURCHASE movement with a supplier | Supplier details | Orders, deliveries, part deliveries, payments, returns to supplier, invoice files, price history, WhatsApp order text |
| 7 | Recipes and consumption | Recipes, automatic deduction, staff recording, one record per service per visit | Several products of one category; a correction can say the materials were used up | Recipe versions kept with each completed service; counter sales and customer returns |
| 8 | Counts, losses, transfers | Damage, expiry, wastage, return kinds; shelf transfer | "Lost"; batches are real, not estimated | Counts with approval, manager approvals, first-expiry-first-out, branch transfers with receipt |
| 9 | Reports | 30-day dashboard, forecast, analytics CSV | Forecast uses real batches | Twelve reports, Excel and PDF, service capacity, purchase list less what is on order |
| 10 | Activity ledger | Append-only, searchable by product and reference | Names the person and the document | Date, person, type and branch filters |
| 11 | Safety | Row locks, idempotency keys, tenant checks, owner/admin only | Managers may operate; sensitive changes wait for the owner | Expired stock cannot be used, sold or transferred |
| 12 | Tests | Inventory, forecast, upload, usage suites | Two expectations changed: the forecast's stock at risk (real batches), and unit costs may have four decimals | Suites for everything above |

## Rules

**Costing: weighted average at acquisition cost.** Every delivery blends its unit cost into the
product's average; stock leaving is valued at the average at that moment. Averages keep four
decimals, so 2 boxes of 6 at Rs 500 a box is exactly Rs 1,000 of stock again. A purchase's discount
and charges are shared across its lines by value. GST is part of the cost unless the purchase says
the shop reclaims it. The selling price is never used for valuation.

**Unknown cost stays unknown.** Stock can be received without a price. It is not valued by a guess:
the product is marked, and valuation and reports say how many products are affected. When the shop
learns the price it can be set once, and the change is audited. If only part of a product's stock has
a known cost, the known average is shown and the product stays marked.

**Batches.** A database trigger on the ledger keeps `inventory_batches`, so no writer can skip it, and
the sum of a product's batches always equals its stock. Stock leaves by first expiry. Services, sales
and transfers cannot take a batch past its use-by date: the printed expiry or, once opened, the
product's shelf life after opening. Expired stock stays counted, is shown apart, and leaves only by a
write-off, supplier return or correction. Stock from before this change was placed in batches by
assuming the newest deliveries are what is left, as the old expiry estimates did.

**Nothing silently overwrites stock.** Editing a product cannot change its quantity. A count posts its
difference as an adjustment with a reason, compared with the stock at the moment of counting, so
sales made in between are not lost.

**Once only.** Every action that moves stock or money needs an idempotency key. A repeated request
returns the first result; the same key with different content is refused.

**Consumed is consumed.** Cancelling or correcting a completed service never puts materials back by
itself. The person correcting it chooses. A customer's return goes back on the shelf only for the
lines marked so.

**Who may do what** (enforced by the server)

| | Owner / delegated admin | Manager (`SalonStaff.roleInSalon`) | Barber |
|---|---|---|---|
| See stock, add products, purchases, counts, sales, transfers | yes | yes | no |
| Write-offs and corrections | applied | waits for approval | no |
| Approve, set an unknown cost, alert settings | yes | no | no |
| Record products for a visit | yes | own visits | own visits |

**Drafts.** Invoice photos are read on FastQue's own server with Tesseract, the reader field tracking
already uses. Speech is turned into text by the phone. Both only fill a form that a person checks;
neither saves anything. Neither costs money or needs an outside account.

**In the app.** `OwnerInventoryScreen` holds Overview, Products and Activity; every other page opens in
`OwnerInventoryPageScreen`. Managers reach the same pages from their own tab, which appears only when
the server says they may manage a branch. The old panels (recipes, usage, predictions, charts, the
barcode catalogue) are reused inside these pages.

## Known limits

- A counter sale is its own record. It is not added to the customer's service invoice or to the shop's
  revenue figures.
- Invoice reading handles one photo at a time and printed English best; the photo is not kept by the
  reader. A purchase can have files attached separately.
- Product and invoice pictures are chosen from the phone's photos. The app's camera permission text says
  no picture is saved, so taking one in the app needs new wording and a new build.
- PDF exports are in English; Excel exports are in English or Hindi.
- Without a connection the last loaded figures stay on screen with their time, and an entry that fails
  can be sent again without being counted twice. Entries are not queued while offline.
- A product's written explanation in the detailed forecast comes from the server in English and is left
  out in Hindi; the figures it describes are shown.
