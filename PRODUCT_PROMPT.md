# Digital Bill Network — Final Build Prompt

Build one mobile-first Digital Bill Network for India. It replaces paper bills, handwritten receipts, transport notes, and bills scattered across WhatsApp chats.

The product is a digital bill book. It is a place to create a bill, save it, and send it. It is also a place for a customer to keep those bills and find them later.

## 0. Decisions already made

These are settled. Implement them. Do not reopen them during the build.

1. **One application.** One domain, one React app, one installable PWA, one manifest, one service worker, one icon, one registration, one login, one user id, one database identity.
2. **Two modes, not two accounts.** Every user has a customer wallet. The same user may own one or more businesses. A profile switch changes the active context. It never creates a second user.
3. **Customer mode is the default** after registration and whenever no business exists.
4. **Merchant mode is business setup plus a server-side trial.** The first saved business starts a 7-day trial. No payment screen appears during the first bill.
5. **The 30-second bill is the product.** From Merchant Home, a person can enter an amount and save a bill in under 30 seconds and in four taps or fewer. Every other feature must leave this path intact.
6. **Phone OTP is the account.** Indian mobile number is the primary identity. Email is optional. There is no separate merchant login.
7. **Money is integer paise.** Never store rupees as floating point.
8. **The server is the source of truth after sync.** The phone keeps an offline queue. A bill is shareable only after the server confirms it.
9. **Issued bills and uploaded papers are different kinds of documents.** An upload is never presented as a verified bill issued by this network.
10. **English UI in the first release.** Every user-facing string lives in translation files. Hindi and other Indian languages are added later by translation, not by a rewrite.
11. **One merchant subscription covers the user**, including every business that user owns. Plans differ by limits, not by hiding the main workflows.
12. **Staff logins are out of scope.** The owner is the only person who operates a business in this release.
13. **Each business has its own bill look and its own bilty look.** Quick Bill, Create Bill, and Speak Bill all print through the bill look. Every new bilty prints through the bilty look. The owner sets this once. Already shared documents keep the look they were sent with.

Suggested public URL shape: `https://yourdomain.com`. Use one origin for the app and for public bill links.

## 1. Product promise

Customer: "Save every bill in one place. Find it whenever you need it."

Merchant: "Create a bill. Save it. Send it in the format I set."

Transporter: "Create a bilty in my format and share it." Same app, same merchant mode. The bilty is a layout plus new trip details, not a separate product.

Write the interface in short English labels: Home, Create Bill, Quick Bill, Speak Bill, Scan Paper Bill, My Bills, Add Bill, Search, Save, Send, Switch Profile, Customer, Merchant, My bill look, Change look, Use my sample.

Use Indian numbering and dates: `₹1,250.00`, `1 Dec 2026`.

## 2. What this release deliberately leaves out

Ship the workflows in this prompt. Leave the following out so the app stays a bill book:

- Inventory, stock, catalogues that must be set up before a bill, purchase orders
- Udhaar, khata, ledgers, dues, accounting reports, profit and loss, dashboards, graphs
- Collecting the customer's payment inside the app (UPI, cards, payment links). Payment mode on a bill is a label
- GST e-invoice, IRN, e-way bill portal, HSN master, GSTR, or any screen that calls the document a Tax Invoice
- Payroll, branches, cashiers, staff invites, roles beyond the owner
- A second app, a second icon, `/merchant` and `/wallet` as separate applications
- Hindi UI copy, native iOS and Android shells, WhatsApp Business API, SMS reminders
- Selling or sharing identifiable purchase histories with anyone except the people the user explicitly sends a bill or a family share to
- A freeform page designer, drag-and-drop canvas, custom HTML, custom CSS, or per-bill redesign. The look is a saved layout of known blocks, set once per business

Transport notes, voice, OCR, family sharing, reminders, spending summary, offline create, subscriptions, and the admin panel are part of this release. Build them as the thin versions specified below, after the core bill loop works.

## 3. The only loop that must feel instant

Merchant Home → Quick Bill → amount → Save → server confirms → WhatsApp or share sheet → recipient opens the link with no install → recipient can save it into a customer wallet.

Judge every screen by whether it slows this loop. Merchant Home shows four large actions and no charts. Create Bill is the primary button. Quick Bill is the fastest form. Speak Bill, Scan Paper Bill, and Documents are present and secondary.

A new business already has a default look, so the first bill does not wait on layout setup. Changing the look is a separate, optional step. Quick Bill still asks for an amount and saves. The saved look is applied by the app, not re-picked on every bill.

## 4. Identity and profile switching

### Account

- Register and log in with Indian mobile OTP.
- Email is optional and can be used for export and receipt of subscription invoices.
- On first successful OTP, create the user and an empty customer wallet. Land in Customer mode.
- Session holds `activeContext`: `{ mode: "customer" }` or `{ mode: "merchant", businessId }`.
- Persist the last context on the user record and on the device. Restoring the app returns to that context.
- Switching is a single choice in the profile menu: Switch to Customer, Switch to Merchant. It is instant.
- Switching never creates a user, never deletes a document, and never moves a document from one owner to another.
- Customer wallet data and merchant documents both remain stored. The UI shows only the active context.
- If the user owns several businesses, merchant mode asks which business is active, then remembers it. Changing business is not a new login.
- A device shared by two people is not supported beyond normal logout. Logout clears the local session and does not delete unsynced drafts until the user confirms.

### Business setup

The first switch to Merchant mode with zero businesses opens a short setup:

- Business name (required)
- Business type (required): retail, grocery, garment, wholesale, distributor, manufacturer, service, transporter, other
- Mobile number (prefilled from the account, editable)

Then save, start the trial, create the default bill look and the default bilty look, and open Merchant Home.

The starting look follows the business type. Retail, grocery, garment, and service start from a narrow receipt. Wholesale, distributor, and manufacturer start from an A4 shop bill. Transporter starts from an A4 shop bill and a classic A4 bilty. The owner can replace either look immediately.

Later, from business settings, the owner may add address, GSTIN, logo, and a payment instruction line (UPI id or bank text shown on the bill). These fields are optional. A GSTIN only reveals optional tax fields on itemised bills. It does not turn the document into a tax invoice. Logo, address, phone, GSTIN, and payment instruction flow into the bill look and the bilty look. The owner does not type them twice.

All business types share one merchant mode. Transporter businesses use the same home, with the Documents section easy to reach.

## 5. Navigation

One responsive shell. The bottom navigation changes with the active context.

**Customer:** Home, My Bills, Search, Profile.

Customer Home shows only:

1. Add Bill
2. Scan QR
3. Upload Paper Bill

**Merchant:** Home, Bills, Documents, Profile.

Merchant Home shows:

- Business name
- Trial or subscription line, small, such as "6 days left"
- Today's issued-bill count and today's total
- Pending sync count and a simple online / offline state
- Recent bills
- Primary button: Create Bill
- Secondary actions: Quick Bill, Speak Bill, Scan Paper Bill
- A short Documents entry

Profile holds switcher, business list, My bill look, subscription, export, and delete account. It does not hold the create-bill form. My bill look is where the owner sets the bill format and the bilty format.

## 6. Document model

One `documents` table for everything, distinguished by `origin` and `doc_type`.

**Origin**

| Origin | Meaning | Shown as |
| --- | --- | --- |
| `merchant_issued` | Created in merchant mode as a new bill or transport note | Bill or the transport template name |
| `merchant_capture` | Photo of an old paper document recorded by the business | Scanned paper copy |
| `customer_upload` | Photo, image, or PDF the customer added to their own wallet | Uploaded bill |
| `family_copy` | A wallet copy someone shared with this user | Shared by {name} |

Never label `merchant_capture`, `customer_upload`, or `family_copy` as a verified bill issued by the network. PDF and detail screens state that in one plain sentence.

**doc_type:** `quick_bill`, `itemised_bill`, `transport_note`.

**Ownership**

- Merchant-issued and merchant-captured documents belong to a `business_id`. Only that business owner can update them.
- A customer wallet entry belongs to a `user_id`.
- Saving a shared bill creates a wallet snapshot. Later edits by the merchant do not rewrite the snapshot. The public link shows the latest issued version and a visible "Updated" mark when the version is greater than 1.
- The customer may remove a wallet entry. That does not delete the merchant's document.
- The merchant may void an issued document. Void keeps the row, hides it from "today's total", and leaves existing wallet snapshots readable, marked void.

**Money and totals**

Store `amount_paise` and line amounts as integers.

Itemised lines:

- quantity: decimal with up to 3 places
- rate_paise
- discount_paise, optional, default 0
- tax_percent, optional, hidden unless the business has a GSTIN, default none

Calculation, done only in application code, shared by client preview and server:

- `line_base = half_up(quantity * rate_paise) - discount_paise`
- `line_tax = half_up(line_base * tax_percent / 100)` when tax is set, otherwise 0
- `total = sum(line_base + line_tax)`
- Reject a line or a bill whose total is negative
- Quick bill total is the entered amount. It has no lines

Half-up means 0.5 paise rounds away from zero. Use the same function on client and server. Add tests for quantities that are not whole numbers, discounts, and tax rounding.

**Numbers and tokens**

- Internal ids are UUIDs.
- Public URLs use a random unguessable token of at least 128 bits. Never put a sequential id in a URL, QR, or API response used by the client router for public pages.
- Human bill numbers (`BILL-000123`) are allocated by the server per business when the document first syncs. Offline drafts show "Number pending" until then. Clients do not invent the next sequence.
- Each save carries a client-generated idempotency key. The unique key is `(business_id, idempotency_key)` for merchant documents and `(user_id, idempotency_key)` for wallet uploads. A retry returns the original document.

**Look snapshot**

When a merchant document is saved, copy the current layout onto the document as `layout_snapshot`, including its version. The public page and the PDF render that snapshot. A later change to My bill look affects only documents created after the change. Wallet snapshots keep the look they saved.

**Versions**

Edits increment `version`, store the previous snapshot in `document_versions`, and regenerate the canonical PDF from the document's layout snapshot. Public token stays the same. Editing bill data does not switch the document onto a newer look.

## 7. My bill look

This is the owner's format for documents they create and share. It is stored on the business. Two looks:

| Look | Used by |
| --- | --- |
| Bill | Quick Bill, Create Bill, Speak Bill |
| Bilty | LR / Bilty, and the other transport templates, which change the title only |

One active bill look and one active bilty look per business. A second business owned by the same user has its own looks. Customer uploads and scanned paper copies keep the original file. They do not pass through these looks.

### What the owner can change

The look is an ordered list of known blocks, plus paper size, one accent colour, a logo, a header line, a footer line, and column labels. The owner can show a block, hide it, and move it up or down.

Bill blocks: logo and name, address and phone, GSTIN, title with number and date, customer, items, total, payment, note, payment instruction, footer, signature.

Bilty blocks: logo and name, address and phone, title with number and date, consignor, consignee, from and to, vehicle and driver, goods, freight with advance and balance, note, footer, signature.

Two lines are always present and cannot be hidden or edited. On a bill: "This is a bill for sharing. It is not a GST e-invoice." On a bilty: "Shared transport note. Not an e-way bill."

Item columns come from this fixed set: item, quantity, rate, discount, tax, amount. The owner can rename a label to match their paper, for example Particulars, Nos, or Rs. A label is at most 24 characters. Tax stays hidden unless the business has a GSTIN.

Paper size is one of 80mm, A5, or A4. Accent is one of six named colours. Empty blocks are left out of the rendered bill, so a quick bill with only an amount shows the header, the amount, and the footer, in the owner's look, without an empty item table.

There is no free placement, no custom HTML, and no design canvas. If a sample uses a flourish the block list cannot represent, the owner still gets a clean bill with the same fields and order, not a photograph of the sample with new numbers typed on top.

### Three ways to set it

From Profile → My bill look, the owner sees a live preview of each look with sample figures. They can also open Change look from the share screen of a bill or bilty they just saved. Either path updates the business default.

1. **Ready look.** Pick a preset and save. Bill presets: Simple receipt (80mm), Shop bill (A4), Item list (A4). Bilty presets: Classic LR / Bilty (A4), Short transport receipt (A5).
2. **Use my sample.** Attach a photo or PDF of a bill or bilty the business already uses. This is the path for "make it look like mine."
3. **Edit this look.** Change blocks, labels, paper, colour, header, and footer on the current look. Save replaces the active version.

The first bill never requires this step. After the first successful share, Merchant Home may show one dismissible line: "Make it look like your paper bill."

### Use my sample

1. The owner attaches one photo or PDF, within the normal 10 MB file limit.
2. The file is stored privately on the layout as the reference sample. It is never placed on the shared bill, the public page, or the PDF.
3. An extraction job suggests paper size, which blocks appear, column labels, header text, and footer text. It does not copy the sample's customer, amounts, or trip into the layout.
4. The phone shows the sample and a live preview. On a narrow screen they are stacked, sample first.
5. The owner ticks the blocks to keep, reorders them, and renames labels.
6. The owner confirms their own details: business name, address, phone, logo, and GSTIN if they have one. Each suggested detail is off until they accept it. Details from the sample must not overwrite the business profile silently.
7. Save makes this the active look for that family. The next Quick Bill or the next bilty uses it.

Worked example. Ramesh uploads his old bilty. The app suggests A4, consignor, consignee, from and to, vehicle, a goods table, and freight. He hides driver, renames Goods to "Said to contain", sets the footer to "Subject to Delhi jurisdiction", and replaces the printed firm name with "Ramesh Roadlines". He saves. The next bilties he creates use that look with a new consignor, route, and freight. A bilty he already shared still shows the previous footer.

If extraction fails, the sample stays attached for comparison and the editor opens on the closest preset. The owner can still save.

### Render once

One layout document drives three surfaces: the in-app preview, the public page, and the canonical PDF. The server PDF is produced from that same layout snapshot and the same totals. Preview and PDF must show the same title, blocks, labels, totals, and footer. A quick bill, an itemised bill, and a spoken bill are the same renderer with different filled fields.

Layout versions are stored. Keep the last 20 versions per look. The document stores the version it was issued with.

### Offline

The active look and its version are cached with the business. An offline create stamps the cached snapshot, so the preview the owner saw is the document that later syncs. The server keeps that version if it already knows it. If the phone sends a version the server does not have, the server uses the current active look and the share screen refreshes after sync.

## 8. Merchant workflows

### Create Bill and Quick Bill

Quick Bill fields: amount (required), description, customer name, payment mode. All except amount are optional. Customer mobile is optional everywhere. Walk-in is allowed. No product master and no customer master are required.

Create Bill is the same document with optional line items. Recent item names, recent customers (by name or mobile), and recent payment modes can be reused from this business. Reuse is a suggestion list, not a setup step.

Payment mode values: Cash, UPI, Card, Bank, Credit, Other. Stored as a label.

Save stamps the active bill look onto the document. The form itself stays amount-first.

On save, online:

1. Validate and compute totals in code.
2. Persist with the idempotency key and the layout snapshot.
3. Allocate the bill number.
4. Generate the canonical PDF in that look, and the public token.
5. Show Send: WhatsApp, the device share sheet, copy link, download PDF, and the bill QR.

The share screen shows the bill in the owner's bill look, with Change look as a secondary action. Saving a new look updates the business default. The bill just saved keeps the snapshot it was created with, unless the owner explicitly applies the new look to this bill before sending.

On save, offline: follow the sync contract in section 11. The Send actions that need a public URL stay disabled with the text "Saved on this phone. Send after sync." The offline preview still uses the cached bill look.

### Speak Bill

Speak Bill opens a recorder, then an editable bill form.

1. Capture speech with a replaceable speech-to-text provider. Browser speech may be used where it works. iOS Safari must have a server provider path, because browser speech is unreliable there.
2. A replaceable extractor turns the transcript into `{ customerName, paymentMode, items: [{ name, quantity, rateRupees }], note }`.
3. The screen shows the transcript and the fields. The user can edit anything.
4. Totals are computed by the shared calculator, never by the extractor.
5. If speech or extraction fails, the form stays empty and usable. A single spoken amount becomes a quick bill draft.
6. Save uses the same issued-bill path as Create Bill.

The first speech locale is English. The provider interface accepts a locale so Indian languages can be added later. The UI remains English.

### Scan Paper Bill (merchant)

Capture a photo, pick an image, or pick a PDF. Store the original file. Create an extraction job. Show the extracted fields for review: bill number, date, business name, customer name, amount, items, whatever was found. The user corrects and saves. The saved document is `merchant_capture`. It enters the business document list. It is not counted as today's issued sale unless the user explicitly chooses "Record as today's bill" after review. Default is off.

### Transport notes

Documents is a list of transport notes plus create. Templates:

- Transport receipt
- LR / Bilty
- Consignment note
- Delivery challan
- Proof of delivery
- Freight receipt

These are titles on `transport_note`, not separate apps and not separate layout editors. Fields: consignor, consignee, from, to, vehicle number, driver name, goods description, quantity, freight, advance, balance, date, document number. Each title marks a small set of fields as required; the rest are optional and omitted when empty. Remember recent consignors, consignees, vehicles, and routes for this business.

Create Bilty opens the last-used title, which starts as LR / Bilty, and the saved bilty look. The owner enters the new trip details and saves. The next bilty opens in that same look. Changing the look is My bill look, or Change look on the share screen. It is not a step inside every create.

The fixed line "Shared transport note. Not an e-way bill." stays on every transport PDF and public page.

Share uses the same public link, WhatsApp, and PDF path as bills, after sync. The recipient sees the owner's bilty look.

### Merchant list

Bills lists this business's issued and captured documents, newest first, with sync state. Search matches bill number, customer name, item name, and amount.

## 9. Customer wallet

Customer Home actions:

1. **Add Bill.** Manual entry: amount, date, business name, note, optional photo. Origin `customer_upload`. For a bill the user was handed and wants to remember.
2. **Scan QR.** Camera scans a bill QR or a business QR.
3. **Upload Paper Bill.** Photo, image, or PDF. Same review-before-save path as merchant scan. Origin `customer_upload`.

My Bills shows wallet entries, newest first, with an origin label on each row. Search covers business name, note, bill number, item name, and amount across the wallet.

When a merchant shares a link:

1. The recipient opens it in the browser. No login and no install.
2. They see the bill.
3. Save to My Bills creates a snapshot in their wallet if they are logged in.
4. A guest can save on this phone. The app then offers registration. After OTP, ask to move those guest saves into the account. Merge on public token or file hash. Skip duplicates.

A logged-in save syncs to the account. Guest saves carry the same local sync states and are not described as backed up.

### Public pages

`/s/{token}` opens one document rendered with that document's layout snapshot. The visitor sees the owner's bill look or bilty look: paper-shaped layout, visible blocks, their labels, logo, header, footer, totals, and void state. Hide the customer's mobile number. Customer name appears only when the issuer typed one. A customer upload still shows the uploaded file and the confirmed fields, not a merchant look.

Open Graph and link previews use the business name and the words "Digital bill" only. They do not include the amount, items, or customer name.

`/b/{token}` is the business QR target: business name, type, and a short line that bills arrive as links. If the visitor is logged in they can remember this business. Scanning it does not create a bill and does not reveal the business's documents.

Bill QR encodes the `/s/{token}` URL. Business QR encodes `/b/{token}`.

WhatsApp share is a `wa.me` link whose message is the business name plus the public URL. Also use the operating system share sheet. Do not integrate the WhatsApp Business API in this release.

Anyone can open a public link without the PWA. Creating and listing bills requires login.

## 10. QR scanning

Customer Scan QR accepts both QR types. Merchant mode can also scan a bill QR to open it. Invalid or unknown codes show a one-line failure and stay on the scanner.

## 11. Offline and sync

One service worker caches the app shell. Document data is not cached as a blind HTTP cache of API responses. The offline store is IndexedDB, keyed by user id, so two accounts on one browser do not read each other's queues.

Merchant, while offline, can create quick bills, itemised bills, and transport notes, view local documents, and edit drafts that have never synced.

Each local document has exactly one of these user-visible states:

- Saved on this phone
- Waiting to sync
- Synced
- Sync failed — tap to retry

Rules:

- "Synced" is allowed only after the server returns success for that idempotency key.
- A retry of the same key cannot create a second document.
- Share link, bill QR, and canonical PDF exist only in the Synced state.
- The client may show an on-screen preview while offline. The downloaded canonical PDF is the server file.
- When the app comes online, or the user returns to it, flush the queue. Use background sync where the browser supports it. The foreground flush is required anyway.
- The server rejects a new issued document when the merchant subscription is inactive. The phone keeps the draft and explains why. It does not drop the draft and it does not create a partial server row.
- Customer mode caches the shell, shows wallet entries already stored locally, and queues uploads the same way.

iPhone and iPad Safari may delete website data, including IndexedDB, under storage pressure, and more readily when the site is not installed to the Home Screen. On the first local-only save, tell the user to add the app to the Home Screen and to open it online so bills can be stored in their account. Do not promise that "this phone" is a permanent archive.

Sync status on Merchant Home is the count of Waiting and Failed items.

## 12. Files, OCR, and voice providers

Store originals in S3-compatible object storage. Postgres stores the object key, checksum, mime type, and size. Limit uploads to 10 MB. Accept JPEG, PNG, WEBP, and PDF.

OCR is an async job behind a provider interface. For a paper bill, the job writes suggested fields. Saving is a separate user action after review. A failed job still saves the file and allows fully manual entry.

For Use my sample, the job writes a layout suggestion only: paper size, blocks, labels, header, and footer. It does not create a bill. Sample files stay private to the business. A sample extraction counts toward the monthly OCR limit.

Voice transcription and extraction are separate provider interfaces from the calculator. Failures fall back to the manual form.

Provider choice is configuration, not hard-coded business logic. Record job status for the admin screen: queued, running, failed, done. Failures store an error code, not the document body, in the admin view.

## 13. Trial and subscription

Customer mode is free forever, including after a merchant trial ends.

The trial starts when the first business is saved, using the server clock, for 7 times 24 hours. One trial per verified mobile number. Deleting an account does not grant that number a second trial for 90 days. Keep a hash of the number for that purpose, not the raw number, after deletion.

States: `trialing`, `active`, `past_due`, `expired`.

During `trialing` and `active`, all merchant create flows work, up to the plan limits. The trial uses Pro limits.

From day 5, Merchant Home shows a quiet reminder. On expiry, the next attempt to create a merchant document opens the plan choice. Viewing, downloading, and sharing documents that already exist stays available. Customer mode stays available. No merchant data is deleted.

`past_due` lasts 48 hours after a failed renewal, with create still allowed. Then `expired`.

Initial prices, editable from admin:

| Plan | Price | Limits |
| --- | --- | --- |
| Customer wallet | ₹0 | Fair personal use |
| Merchant trial | ₹0 for 7 days | Pro limits |
| Merchant Plus | ₹99 per month | 1 business, 300 new merchant documents per month, 50 OCR jobs per month |
| Merchant Pro | ₹199 per month | 5 businesses, 2,000 new merchant documents per month, 300 OCR jobs per month |

Both paid plans include quick bills, itemised bills, voice, paper capture, transport notes, bill look, bilty look, sample-based layout, QR, PDF, offline create, and sharing. Voice, transport, and custom looks are not a plan upsell.

Payment provider is an adapter. Use Razorpay Subscriptions for the first provider. Verify webhook signatures. Process webhook events idempotently. Store subscription id and status. Do not store card or UPI credentials. Subscription invoices may show GST as required for the software fee. That tax is about the subscription, not about the user's bills.

A subscribed user remains the same user id. Subscribing does not create a business or a second account.

The client clock must not extend a trial. All entitlement checks happen on the server when a document is created or synced.

## 14. Reminders, spending, family

These stay simple and optional.

**Reminders.** On a wallet entry the user can set a warranty date or a return date and a short note. The reminder appears in an in-app list, Due soon, on the customer home when the date is near. Web Push is optional and only after permission. No SMS. A reminder is met if it appears in the app; delivery outside the app is not required for this release.

**Monthly spending.** On customer Search or a small summary reached from My Bills, show this month's total. Count a wallet entry only when it has a user-confirmed amount and a date. Show the line "Includes bills you saved and uploads you confirmed." Exclude void snapshots. Do not infer spending from a failed OCR.

**Family sharing.** A user can create one family group and invite another registered adult by mobile number. The invitee accepts or declines. The owner then shares specific wallet entries. Each share is a `family_copy` snapshot. Revoke removes that access. Do not share an entire merchant customer list. Do not add a person who has not accepted. Record consent as the acceptance of the invite and of each share.

## 15. PWA

One manifest, one icon, one service worker, one install.

- Android Chrome: show the install prompt when the browser allows it.
- iPhone Safari: show short Add to Home Screen steps. Do not pretend an automatic install exists.
- Desktop browsers: the same app, usable at a narrow and a wide width. The layout is designed for a phone first.

Installing does not create a new account or a second mode.

## 16. Admin

A separate internal area for operators, with its own login, not the profile switcher.

The admin can see:

- Users: mobile (masked), created date, last context, trial and subscription state
- Businesses: name, type, owner, document counts, plan usage
- OCR and sync failures: counts, error codes, timestamps
- Business category list used by setup
- Abuse reports filed from a public bill page
- System health of API, database, queue, and storage
- Audit log of admin reads, subscription changes, and account deletions

Admin views show metadata. They do not show document images, line items, customer names, customer phone numbers, or PDF contents. There is no break-glass document viewer in this release.

## 17. Privacy and security

Follow the Digital Personal Data Protection Act, 2023, in the product's actual behavior:

- At registration, record consent to store bills, uploads, and the phone number for the purposes of the account, sharing, and subscription.
- Encrypt in transit with HTTPS. Encrypt object storage and backups at rest.
- Public links are secrets. Support revoking a token, which issues a new one and kills the old URL.
- Rate-limit OTP, public token lookups, and share creation.
- A user can export their wallet and their businesses as a ZIP of PDFs plus a JSON manifest.
- Account deletion has a 7-day undo, then deletes personal data. Retain the mobile hash for 90 days only to enforce one trial. Retain financial records of the software subscription as required for tax. Backups expire within 30 days.
- Audit authentication failures, share creation, token revoke, void, export, deletion, subscription changes, and admin access.
- Isolate every query by `user_id` or by owned `business_id`. Add tests where user A cannot read user B's wallet, business, upload, or public token guess.
- Do not sell purchase histories.
- Do not put customer mobile numbers on public pages.
- A sample attached to a look is visible only to that business owner. It often contains someone else's old bill, so it is not shown on the shared document and not shown in admin.

Abuse report on a public page stores the token, a reason, and the reporter's contact if they give one. It does not copy the document into the admin detail view.

## 18. Architecture

Modular monolith. One repository. Two deployable processes are acceptable: the API and the web app. Workers run in the API process or as a worker entrypoint in the same codebase.

**Web:** React, TypeScript, Vite, React Router, Tailwind CSS, TanStack Query, IndexedDB, vite-plugin-pwa.

**API:** Node.js, NestJS, REST, PostgreSQL, Redis, S3-compatible storage, a queue for OCR, PDF, and webhooks.

**Suggested modules:** auth, users, businesses, layouts, documents, wallet, sharing, files, ocr, voice, reminders, family, billing, notifications, admin, audit.

**Suggested tables:** users, businesses, layouts, layout_versions, documents, document_items, document_files, document_versions, document_shares, wallet_entries, extraction_jobs, reminder_settings, family_groups, family_members, family_shares, subscriptions, billing_events, notification_preferences, abuse_reports, audit_logs, otp_challenges.

`layouts` holds the active bill look and bilty look for one business: family, paper, accent, block order, labels, header, footer, logo file, sample file. `layout_versions` holds the last 20 saved versions. `documents.layout_snapshot` is a copy of the version used at save, so rendering never joins to the live layout.

`businesses.owner_user_id` is the only membership in this release. Do not build a staff-invite flow. A `business_members` table is unnecessary until staff exist.

Indexes and constraints that matter: unique idempotency keys, unique public tokens, unique `(business_id, display_number)`, foreign keys, and a check that `merchant_issued` and `transport_note` rows have a `business_id`.

API contracts to write before feature work, as OpenAPI:

- OTP start and verify
- Me, context switch, businesses CRUD
- Layouts get, save, and sample extraction for the bill look and the bilty look
- Documents create, patch, void, list, sync batch
- Public document read by token
- Wallet save, list, delete entry
- Upload and extraction review
- Share revoke
- Subscription checkout and webhook
- Family invite, accept, share, revoke
- Export and delete account

Amount fields in JSON are paise integers.

## 19. Build order

Build in this order inside the same release. Do not skip ahead to admin, voice, or billing UI before a real bill can be created, opened anonymously, and saved.

1. Schema, OTP auth, user, business, default looks, context switch, entitlement skeleton.
2. The shared layout renderer, then online quick bill, server PDF, public link, WhatsApp share, and customer save of that link. Preview, public page, and PDF use this renderer.
3. Itemised calculator, shared tests, edit, void, versions. Edits re-render the stored layout snapshot.
4. Offline queue, idempotent sync, cached look, visible sync states, share locked until synced.
5. My bill look: presets, show, hide, reorder, labels, header, footer. Confirm an old share does not change.
6. Customer add and upload, My Bills, search.
7. OCR review flow for customer and merchant, then Use my sample for the bill look and the bilty look.
8. Speak Bill with replaceable providers and manual fallback. It uses the bill look.
9. Transport create using the saved bilty look.
10. Trial clock, Razorpay, expiry behavior.
11. Reminders, spending summary, family share.
12. PWA install behavior, admin metadata, export, deletion.
13. The acceptance list below, on a phone-sized viewport and on a desktop browser.

Use real persistence. Do not finish on mock screens or a fake API.

## 20. Tests that define done

Automated:

- Itemised totals, including fractional quantity, discount, tax half-up, and negative rejection
- The same totals from the shared calculator and the API
- Repeating an idempotency key returns one document
- A sync retry does not duplicate
- User A cannot read user B's business, wallet, file, or unlisted token
- Trial expiry uses the server clock
- Expired users can read and share old merchant documents and cannot create a new one
- Expired users can use the customer wallet
- Public payload omits customer mobile
- Wallet save stores a snapshot that does not change when the merchant later edits
- Profile switch does not change document ownership
- Guest merge does not duplicate a token already in the wallet
- A new business can issue a quick bill on the default look without opening My bill look
- A document stores a layout snapshot. Saving a new look leaves that document's public render and PDF on the old title, footer, and block list
- User A cannot read user B's layout or sample file
- A quick bill omits empty item, customer, and note blocks
- The fixed legal line is present when every hideable block is hidden

Product acceptance:

1. A new user registers once with OTP and lands in Customer mode.
2. They can open a shared bill without an account.
3. They can save it after login, and it appears in My Bills.
4. They can switch to Merchant mode, create a business, and see a trial that matches the server.
5. They can create a quick bill in under 30 seconds, and the share page uses their default look.
6. They can create an itemised bill and a voice bill, edit the draft, and save. Both use the bill look.
7. They can attach a sample bill, accept their own business details, hide a block, rename a column, and save that as the bill look. The next bill they share uses it. The sample image is absent from the public page.
8. They can attach a sample bilty, set a footer, and save the bilty look. Two new bilties created afterwards match that look, with different trip details.
9. They can change the look again. A bill already shared still shows the previous look.
10. They can photograph a paper bill, correct the fields, and save it as an upload or a capture, clearly labeled.
11. They can share on WhatsApp. Another phone can open the link without installing anything and sees the same blocks and totals as the PDF.
12. They can create an LR / Bilty and share it in the saved bilty look.
13. They can create a bill with the network disabled, see "Saved on this phone" in the cached look, reconnect, sync once, and then share.
14. A failed sync can be retried without a duplicate.
15. Switching back to Customer mode shows the wallet, including earlier saves.
16. After a forced expired trial, customer mode still works and old bills still open in the look they were sent with.
17. They can set a warranty reminder and see it in the app, and share one selected bill with an accepting family member.
18. An unrelated user cannot open a private document or another business's sample.
19. The PWA installs on Android Chrome where the prompt exists, and iPhone users get Home Screen instructions.
20. A search of the UI source shows user-facing sentences coming from the English translation file, with Indian currency and date formatting.

## 21. Done means

One user. One application. One link. A customer wallet and, when they want it, a merchant business on that same account.

A customer can receive and save a bill. That same person can start a business in a minute, create a bill, and send it. They can set how their bill looks, and how their bilty looks, once. The next one they create and share uses that format. They can switch back to Customer mode without losing either side.

The app is ready when the acceptance list is true against a real API, a real database, and a real phone browser. A screen that only looks correct is not done.
