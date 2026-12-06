# Branded Gallery Dept. Members Console

Version 1.0, September 2026. Built by Ascendit Media (Private) Limited.

A standalone web application: the shop's till (point of sale) and its members club, in one. It has three parts:

1. **The QR code on the member tag** (`/join`). Every tag carries the same QR code. The cashier scans it with a signed-in phone or tablet and the registration flow opens (`/register`), full screen, in three steps: *01 The customer* (name and mobile, checked as it is typed so a returning customer is recognised at once), *02 A little more* (optional details), and *03 Over to the customer*, where the cashier turns the screen and the customer agrees and chooses WhatsApp updates themselves. The customer then sees their member card: member number, tier, founding status and benefits, which the cashier can also send to them on WhatsApp. Anyone who is not signed in, for example a customer scanning a tag or a printed Launch Arc invitation card (both open `/join`), can join on their own phone. See **Joining from the QR code** below. Staff not signed in can sign in at `/admin/login`.
2. **The admin console** (`/admin`). The owner and shop staff sign in here to manage everything.
3. **The point of sale** (`/pos`). The till: scan items and the member's ticket, take payment in cash, card, bank transfer or points, print the receipt. A member's bill earns points and moves them up tiers by itself. See **Point of sale** below.

## What the console does

| Area | Who | What it does |
|---|---|---|
| Point of sale | Everyone | The till at `/pos`: bills, payments, receipts, holds, returns and the cash drawer shift (see **Point of sale**) |
| Products | Everyone sees stock and takes in deliveries; owner adds products, prices and counts | Products with a variant per size and colour, SKU, barcode, stock and stock history; CSV import; QR price labels for the receipt printer |
| SKU report | Everyone (staff: today) | Every item out through the till, by SKU or entry by entry, to check against the paper stock ledgers; print or CSV |
| Buying | Owner | Goods received notes against supplier invoices: invoiced versus received, shortage claims, credit notes, payments due; suppliers with credit days |
| Sales | Owner | Bills and returns by date, cashier and payment, takings by payment method, best sellers, share sold to members, CSV export, void; every shift with its cash count |
| Dashboard | Everyone | Member counts, founding members, sign-ups today and this week, WhatsApp opt-ins, members by tier, latest registrations, birthdays in the next 7 days with a WhatsApp button |
| Returning member | Everyone | A full-screen visit flow, like registration (`/visit`): **01 Find the member** (scan their ticket QR code or type a mobile, member number or name; a scan moves straight on), **02 Record the bill** (the member at a glance, then purchase or refund, or "just checking in"), **03 All done** ("Good to see you", the updated card, a celebration when the bill takes them up a tier, Print ticket, Send on WhatsApp). The customer screen shows their card as soon as they are found, then the updated card |
| Counter | Everyone | The till screen: find a member by mobile or member number, see their tier and benefits, record a purchase or refund, then move to the next customer. If no one is found, register them with the number already filled in |
| Members | Everyone | Search by name, mobile, email or member number; filter by tier, founding status, WhatsApp opt-in and upcoming birthday (7 or 30 days) |
| Register a member | Everyone | The three-step counter flow at `/register`, ending with the member card. Scanning a tag opens it directly |
| Member page | Everyone | Edit details and notes, record purchases and refunds (tiers update automatically), full purchase history by page, WhatsApp button, see benefits and distance to the next tier. Staff can correct entries they recorded that day |
| Send an SMS | Everyone | On the member page: type a message and send it to the member's mobile through Text.lk, with a live count of SMS credits. The latest SMS to that member (birthday and manual) are listed under it, and every one is logged in Activity with who sent it |
| Member ticket | Everyone | **Print ticket** (under the member card, at the Counter and on the member page) prints an 80 mm receipt on the counter printer: member number, tier, joined date, masked mobile, tier benefits, distance to the next tier and a QR code of the member number. Scanning that QR code with the Zebra scanner into the Counter search opens the member |
| Member page | Owner | Fix a member at a tier, set or remove founding status, remove purchases, delete a member permanently |
| QR code | Everyone | View and download the QR code as SVG for the printer, or PNG |
| Tiers | Owner | Rename tiers, change spend thresholds and benefits, add or delete tiers |
| Settings | Owner | Set the founding member window and founding tier, edit the wording shown when someone who is not signed in scans a tag, and switch on and word the birthday SMS |
| Welcome SMS | Automatic | As soon as a member finishes registering, they get an SMS through Text.lk ("Welcome to Branded Gallery Dept., …", how to earn points by giving the cashier their mobile number, and "See you at Launch Arc."). Once per member. Wording and on/off in Settings |
| Birthday SMS | Automatic | At 9:00 Sri Lanka time, every member whose birthday is today gets an SMS through Text.lk (see below). The dashboard shows whether each one was sent |
| Team | Owner | Add staff or owners, change access, deactivate accounts, reset passwords |
| Purchases | Owner | Review every purchase and refund by date, team member and type, with totals. Entries above an amount set in Settings are marked Large |
| Activity | Owner | A log of every action in the console, searchable and filterable by person and action |
| Broadcasts | Owner | Send an SMS about a drop or an event to members who agreed to SMS updates (see below) |
| Events | Owner creates and sends; everyone runs the door | Personal invitations by SMS: each member gets their own link to an invitation with their name on it, answers there and gets an entry pass. Guest list with opens, answers and check-in at the door (see below) |
| Export | Owner | Download members as a CSV file for Excel: everyone, or only those matching the Members page filters |
| My account | Everyone | Change your own password |

## How membership works

- **Member numbers** run in order: BGD-0001, BGD-0002 and so on.
- **Mobile numbers are the unique key.** One membership per number. Sri Lankan numbers are accepted in any common format (077 123 4567, +94 77 123 4567, 94771234567). Overseas numbers must start with +.
- **Founding members.** Anyone who registers between the founding window dates (set in Settings, Sri Lanka time, both days included) becomes a founding member. They start at the founding tier and never drop below it.
- **Tiers.** A member sits in the highest tier whose threshold their recorded spend has reached. Spend is every purchase since they joined, less refunds, and never resets by date. A member only moves down when their spend falls (a refund, or a purchase corrected or removed) or a threshold is raised. The owner can fix a member at any tier, which stops automatic changes for that member.
- **Corrections.** Owners can correct or remove any purchase. Staff can correct purchases they recorded themselves, on the same day. A refund cannot be more than the member has spent.
- **Default tiers**, all editable: Launch (from Rs 0), Orbit (Rs 150,000), Deviation (Rs 400,000), Discovery (Rs 1,000,000). Orbit is the default founding tier.

## Setting it up

You need Node.js 20 or newer and a PostgreSQL database.

```bash
npm install
cp .env.example .env        # then fill in the four values
npm run db:migrate          # creates the tables and default tiers; safe to run again
npm run db:create-owner -- "Your Name" you@example.com "a-strong-password"
npm run build
npm start                   # runs on port 3000
```

Then open `/admin`, sign in, and in **Settings** set the founding window dates.

### Environment variables

| Name | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `DATABASE_SSL` | `true` for hosted databases (Supabase, Neon, Azure) |
| `AUTH_SECRET` | At least 32 random characters. Generate with `openssl rand -base64 48`. Changing it signs everyone out |
| `SITE_URL` | The live address, for example `https://members.brandedgallery.lk`. **The QR code points to `SITE_URL/join`**, so set this before printing |
| `TEXTLK_API_KEY` | Optional. The API token from the Text.lk dashboard, for the birthday SMS |
| `TEXTLK_SENDER_ID` | Optional. The sender ID Text.lk approved, exactly as it shows there |
| `CRON_SECRET` | Optional. At least 16 random characters (`openssl rand -hex 24`). Protects the daily birthday job |

## Points

Members earn points on every purchase and spend them at the counter, in the spirit of Keells Nexus: the mobile number is the card.

- **Earning.** Each full Rs 100 of a bill earns the points set for the member's tier on the Tiers page. The defaults are Launch 1, Orbit 2, Deviation 3 and Discovery 5, so a Rs 10,000 bill earns 100 to 500 points. The tier the member was in before the bill sets the rate.
- **Value.** 1 point = Rs 1 at the counter. Points can be used once the balance reaches the minimum in Settings (500 by default).
- **Refunds and corrections.** A refund takes points back at the rate the member has earned them on average, and never more than their purchases have earned. Correcting a bill works its points out again; removing it removes them. Purchases recorded before points started earn nothing.
- **Spending.** At the point of sale, points are a way to pay: at Payment the cashier enters the points and presses **Text code to member**, the member reads out the 6-digit code (10 minutes, 5 tries, at most 3 codes in 10 minutes), and the points are spent with the bill when it is completed, never on a bill that was abandoned. For bills recorded by hand (Counter, member page, Returning member), the console approves the discount, the cashier takes it off the bill and records the amount the member paid.
- **SMS after each purchase.** "Thank you for shopping at Branded Gallery Dept., Amaya! You earned 104 points. Your balance is 104 points." Wording and on/off in Settings. Bills under Rs 100 send nothing. `{points}` also works in the birthday and welcome SMS.
- **Expiry.** Points expire after the months set in Settings (12 by default) with no purchase and no points spent. 0 means never. A daily job at `/api/cron/points` does this (02:00 Sri Lanka time on Vercel; elsewhere call it like the birthday job).
- **By hand.** The owner can add or take away points on a member's page, with a reason. Every change is in the member's points history and in Activity.

## Point of sale

The till runs in the same browser as the console, at `/pos` (**Point of sale** in the sidebar). Run `npm run db:migrate` once to add its tables.

**Before the first bill.** Add products under **Products**: one at a time (**New product**: sizes and colours become a variant each, with their own SKU and opening stock), or all at once with **Import from CSV** (columns name, price and any of brand, category, size, colour, sku, barcode, cost, stock; download the template there). Importing the same file again updates the items instead of duplicating them. Scan the maker's barcode into a variant's Barcode box, or print our QR price labels (**Print labels** on the product) on the receipt printer; the Zebra scanner reads both. In **Settings → Point of sale** set the receipt details, VAT (0 when not VAT registered; prices always include VAT) and how much staff may discount.

**Selling while stock is on paper.** The till never holds up a sale over stock (Settings → Point of sale → *Never hold up a sale over stock counts*, on by default). Products and stock counts can be added later. Scan or type any SKU: if the catalogue knows it, it is added at the catalogue price; if not, the till asks for the price from the tag (and a description if wanted) and sells it as an open SKU. The same SKU can go on a bill, or through the day, any number of times; each entry is saved as an outgoing line with its receipt number, time and price. Open SKUs never touch stock counts. Products imported without a selling price (for example straight from a supplier invoice, where the price column is cost) work the same way: the till asks for the price from the tag, and refuses to sell them at Rs 0. Set prices on the product page whenever there is time.

**SKU report** (Sales → SKU report; for staff, in the sidebar and the till's top bar). Everything that left the shop through the till, to check against the hard-copy ledgers: **By SKU** (units out, units back, net, bills, sold and refunded, first and last time, a tick box per SKU) or **Every entry** (time, receipt, SKU, quantity, price, discount, line total, cashier). Print it, or download it as CSV for Excel; returns are negative there, so column totals are the net. Voided bills are left out. Staff see today; the owner chooses any days and cashier.

**Price labels and shop barcodes.** Every item has a shop barcode worked out from its id (12 digits starting with 2, a valid in-store UPC, shown on its product page as "tag"); the till and GRN scanning accept it. A tag carries the maker's barcode when that is a number (UPC/EAN) and the shop barcode otherwise, so every tag prints as a short, thick Code 128 barcode. Labels print on the **Zebra** (38 x 23 mm stickers, two across, page 77.5 x 26 mm, 203 dpi; barcodes sized to whole printer dots) or the receipt printer. Print them from a posted GRN (**Print price labels**, one per unit received), a product (**Print labels**), or the Products page (**Print labels for all stock**, or for the brand or search shown). **Adjust position** nudges the print if it lands off the stickers; it is remembered on that computer.

**Card machines and MintPay.** Under **Settings → Card machines** the owner lists each bank card machine and providers such as MintPay. At payment the cashier taps the machine, the amount is filled with what is left to pay, and they note the card type, last 4 digits and approval code from the slip (a provider asks only for a reference). A bill can be split over several machines, bank transfer, points and cash. Receipts, the shift (Z) report and **Sales** show the takings of each machine, to match against each bank's settlement. Card refunds name the machine too.

**Cash drawer.** The drawer plugs into the receipt printer and opens whenever it prints: every receipt, a cash sale with printing off, and **Open drawer** on the till, which asks why and logs it on the shift report. Set up once on the till computer: the receipt printer as the Windows default, *open cash drawer before printing* in its driver, and the till opened with `scripts/open-till.cmd` (Edge with silent printing, so no print dialog).

**A shift.** Each cashier opens a shift with the float in the drawer. Bills need an open shift, so every rupee belongs to one drawer count. **Shift** shows takings by payment method and what the drawer should hold; record cash paid in or out there. **Close shift** asks for the cash counted and prints the shift (Z) report with any difference. The owner sees every shift under **Sales → Shifts**.

**A bill.** One box takes everything: an item's barcode or SKU adds it (`3*` before it adds three), the member's ticket QR or mobile number puts them on the bill, anything else searches products and members. Tap a line to change the quantity, discount it (% or Rs) or remove it; **F4** discounts the whole bill. Staff discounts above the limit in Settings need the owner. **Hold** parks a bill while the customer tries something on; **Holds** brings it back. The bill is kept in the browser, so a reload never loses it.

**Payment** (**F8**). Any mix of points (with the member's SMS code), card, bank transfer and cash, with quick buttons for exact cash and round notes; the change is worked out. **Complete sale** saves the bill, takes the items out of stock, records the member's loyalty purchase (what they paid apart from points, so they earn points and move up tiers exactly as before), texts them their points, and prints the receipt. The receipt's QR code is its number.

**The server checks every bill.** Prices come from the database, not the till; totals, discounts, stock and payment are worked out again before anything is saved, all in one transaction.

**Returns.** **Returns** in the till: scan the receipt's QR code, choose what is coming back and whether each item goes back on the shelf, and how the money goes back. Each line is refunded at what it cost after discounts, and never more than was bought. If points paid for the bill, the same share comes back as points and the rest as money; the member's spend, tier and points go down with it. Exchanges are a return and then a new bill.

**Void** (owner, on the bill under **Sales**): for a bill entered by mistake. Stock goes back and the loyalty purchase and points are undone. A bill with returns needs those voided first.

## Unbranded collection

The shop's own clothing (not dealer stock) is sold, stocked and audited here. Products are **BRANDED** (dealer barcodes, unchanged) or **UNBRANDED**.

- **Styles** belong to a category (owner-editable, 3-letter code), have a style number, floor (ladies / men's), price, optional cost and photo, and one variant per size and colour.
- **Barcodes**: each variant gets a PRIMARY in-store EAN-13 (`29` + 10-digit sequence + check digit, never a maker's number) and can have ALTERNATE barcodes (old-system stickers). SKUs read like `UB-SHT-0042-M-BLK`.
- **Stock intake** (Unbranded → Stock intake, managers): style, sizes x colours grid, quantities; makes variants, barcodes and OPENING stock moves, and queues labels. **Duplicate style** copies a style for quick entry.
- **Labels to print**: the queue from intakes and reprints, printed on the Zebra as ZPL through QZ Tray (EAN-13 drawn by the printer, with the store name). Browser print stays as a fallback.
- **Learn-on-scan**: an unknown sticker at the till can be linked to an unbranded item as an alternate barcode, approved by a manager signing in with their own login; managers can open an intake with the sticker filled in.
- **Quick sale** (switchable in Settings): an untagged item by category and price, approved by a manager, flagged on the bill and in reports; no stock moves.
- **Reports**: Branded / Unbranded split and filter on Sales, the shift (Z) report, the SKU report and their CSVs; the unbranded stock report (on hand, sold, value at cost and retail) with CSV; the activity log (audit) with area/date filters, CSV and print-to-PDF.
- **Roles**: Cashier (STAFF) sells and does returns; Manager adds intake, labels, sticker links, approvals, receiving and the SKU report; Owner everything.
- **Tests**: `npm test` (development database only). Demo data: `npm run db:seed-unbranded-dev` (refuses any non-local database).
- Staff guide: `docs/unbranded-staff-guide.md`. Cutover from the old POS: `docs/unbranded-cutover.md`.

## Goods received notes (GRN)

**Buying** in the owner's sidebar records every delivery against its supplier invoice. Run `npm run db:migrate` once to add its tables.

1. **Suppliers** tab: add the supplier once, with its credit days (they set each GRN's payment due date).
2. **New GRN**: copy the top of the invoice: supplier, invoice number and date, the day the goods arrived, and the **invoice total as printed**.
3. **Lines**: upload a CSV (name, sku, invoiced, received, cost, price, and any of brand, category, size, colour, barcode; the template is on the page), or scan the tags one by one. Count what arrived and correct the **Received** column. A line the catalogue does not know becomes a new product when the GRN is posted, at the selling price on the line.
4. **Post**: only what was received goes into stock, each move linked to the GRN. Existing products keep their selling price; their cost becomes this invoice's. Posted lines cannot change.
5. **Shortages**: invoiced but not received, valued at the invoice's unit cost (with its cents). **Shortage claim** prints a letter to the supplier asking for a credit note; record the credit note number when it arrives.
6. **Payment**: what is due follows the printed invoice total (suppliers round line amounts their own way, so the lines can be a few cents off; the GRN shows the difference). Mark it paid with the date and cheque or reference. The GRN list shows what is still to pay, what is overdue and open claims.

A GRN entered by mistake can be voided by the owner: its stock comes back out; products it created stay. Each product's stock history links to the GRN that brought it in.

## Broadcasts

**Broadcasts** (owner only, in the sidebar) sends one SMS about a drop or an event to every member who agreed to SMS updates ("Send me Transmissions by SMS" at registration, or the tick box on their page), optionally only one tier or only founding members. Overseas numbers are left out.

- `{first_name}` and `{points}` are filled in for each member. The page shows a preview, the SMS credits and the cost before anything is sent, and the owner types the number of recipients to confirm.
- Sending happens batch by batch while the broadcast's page is open. Closing the page pauses it; opening it again carries on. Nobody is texted twice, even with the page open twice. Sending pauses from 21:00 to 08:00 and carries on in the morning.
- **Stop the broadcast** ends it; anything not yet sent is marked as not sent. Each broadcast lists the members it failed for, with the reason.
- Keep a way to stop in the message, for example "To stop these SMS, tell our cashier.", and untick the member's SMS updates box when they ask.

## Event invitations (Launch Arc)

Every invited member gets an SMS with **their own link** (`SITE_URL/i/<code>`). It opens a personal invitation: a kraft envelope addressed to them, sealed with a wax B mark. Pressing the seal splits it along the B's diagonal cut and the card slides out with their name, the event, the date, their tier and points. They answer **I will be there** or **I cannot make it**. Saying yes shows their **entry pass**, a QR code of their member number. The invitation also has Add to calendar, Directions and a one-tap **Stop SMS updates**.

1. Run `npm run db:migrate` once (it adds the events and invitations tables).
2. **Events** (sidebar) → **New event**. The form starts with Launch Arc, 5 December, 10:30. Then press **Preview the invitation** to see it as a sample member does.
3. **Send invitations by SMS** opens Broadcasts with the event chosen. Narrow it by tier or founding if you like, check the preview and cost, type the number and send. `{link}` in the message becomes each member's link. The default message is one SMS:
   *"Amaya, you are invited to Launch Arc. Sat 5 Dec, 10:30 onwards. Your personal invitation: https://…/i/Ab3dE6fG"*
4. Send it again later: members already sent this invitation are left out, so it reaches only new members and anyone it failed for.

Invitations follow the same rules as broadcasts: only members who agreed to SMS updates, Sri Lankan mobiles, no sending from 21:00 to 08:00. To invite someone else (for example a member who did not opt in but asked to come), use **Add a guest** on the event page. Then copy their link from the guest list and send it on WhatsApp or from their member page.

**The event page** shows SMS sent, opened, coming, not coming and arrived, plus the guest list. **At the door**, any signed-in staff can search the guest list by name, mobile or member number, or scan the entry pass with the Zebra scanner into the search box, then tap **Arrived**. Opens by the team or by link previews are not counted. Editing the event changes every invitation already sent, because the details are read live.

## Joining from the QR code

The printed Launch Arc invitation cards and the member tags both open `/join`. Signed-in staff go straight to the counter registration. A customer sees the Launch Arc poster with **Join the members club**:

1. They type their mobile. **Already a member**: "You are already registered." They can press **Open my Launch Arc invitation**, get a code by SMS, and their personal invitation opens. **Not a member**: a 6-digit code is sent by SMS.
2. They type the code, then their name, birthday if they like, **I agree to join** and, if they want, **Send me Transmissions by SMS**.
3. They become a member (founding if inside the founding window), marked as joined from the QR code in Activity. Their personal invitation to the next event opens at once, sealed envelope and all. The welcome SMS carries their invitation link, so it is two SMS credits instead of one.

Without an upcoming event they see their member number instead. Overseas numbers are asked to see the cashier, because codes go only to Sri Lankan mobiles. Each code costs one SMS credit.

## Birthday SMS

Every member with a birthday on file and a Sri Lankan mobile gets one SMS on their birthday, at 9:00 Sri Lanka time, sent through [Text.lk](https://text.lk). Members born on 29 February get theirs on 28 February in other years. Overseas numbers are skipped. Each member is texted at most once a year, even if the job runs twice.

To switch it on:

1. Once Text.lk approves the sender ID, add `TEXTLK_API_KEY`, `TEXTLK_SENDER_ID` and `CRON_SECRET` to the app's environment, and run `npm run db:migrate` (the Docker image does this by itself).
2. In **Settings**, tick **Send birthday SMS**, check the wording and save. Use **Send a test SMS** to see it on your own phone.
3. Make sure something calls the daily job:
   - **Vercel:** `vercel.json` already schedules it at 03:30 UTC (9:00 in Sri Lanka). Vercel sends `CRON_SECRET` by itself. On the Hobby plan it may run any time within that hour.
   - **Azure or a VPS:** have n8n (or cron) call `GET https://<SITE_URL>/api/cron/birthdays` daily at 9:00 Sri Lanka time with the header `Authorization: Bearer <CRON_SECRET>`.

If the job missed a day or Text.lk refused a message, the owner can press **Send today's birthday SMS now** in Settings. Every run is listed in **Activity**. When Text.lk does not answer at all, the message is marked *not confirmed* and is not sent again, because it may already have gone out: check the Text.lk dashboard.

Keep the message a greeting. Members who did not opt in to updates have not agreed to offers, so a discount or promotion in this SMS would need their consent under the Personal Data Protection Act. Plain English up to 160 characters is one SMS; Sinhala, Tamil or emoji cut that to 70, so the same greeting costs two or three times as much.

## Customer screen (the POS display that faces the customer)

When no transaction is going on, the customer-facing display rests on the Launch Arc screen. At the point of sale it shows the bill line by line as it is scanned (with the member's name and points and what there is to pay), then "Thank you" with the change and the points earned, then Launch Arc again. The first scan of a bill brings it up by itself. **Turn off** (in the console sidebar, the till's top bar and the registration sidebar) hands the display to another program; **Turn on** brings it back.

During a registration it comes up by itself at step 3 (even if it was off) with the agreement, then shows the member card for 15 seconds, then rests on Launch Arc again. The cashier's typing and the console never appear on it.

One-time setup on the POS computer:

1. Double-click `scripts/pos-customer-screen.reg` (as an administrator) and accept the prompts. Close and reopen Edge. At `edge://policy` the three settings should show as OK. They let the console, and only the console, open its window on the second display and go full screen by itself.
2. In Edge, sign in to the console and press **Set up customer screen** in the sidebar. Allow Edge to manage windows on all displays if asked. Launch Arc opens full screen on the customer display with a short "set up" note.

Every day: nothing to do. Bills at the point of sale and registrations bring the screen up by themselves.

Without the Edge settings the window still opens on the customer display but keeps its title bar; pressing **Enter** while it is selected makes it full screen.

The customer display at the shop is not a touch screen, so the customer reads the agreement there and tells the cashier, who ticks for them; it is recorded as confirmed by the cashier after the customer read it on the customer display. On a touch screen the customer can tap and confirm themselves. Without a customer screen, step 3 falls back to turning the cashier's screen round.

All windows must be in the same browser on the same computer: they talk to each other directly, without the server.

## Hosting options

- **Azure Container Apps**, the same as the Ascendit CRM: build the included `Dockerfile`. It runs the database setup and then starts the app.
- **Vercel** with a Supabase or Neon database: import the repository, add the environment variables, and run `npm run db:migrate` and `db:create-owner` once from your machine against the live database.
- **Any VPS** (for example Hostinger): install Node.js and PostgreSQL, follow the setup steps above, and keep it running with `pm2 start "npm start" --name bgd-members` behind Nginx with HTTPS.

Point your domain (or a subdomain such as `members.`) at the host, and make sure HTTPS is on. Sign-in cookies are secure-only in production.

## Before launch checklist

- [ ] `SITE_URL` set to the live domain, and the QR page in the console shows the right link
- [ ] QR downloaded as **SVG (standard)** and sent to the printer. Test the printed tag with at least five different phones. The inverted (white on black) version is less reliable on some phones and failed a standard decoder in testing.
- [ ] Founding window dates set in Settings
- [ ] Each cashier signed in on the counter phone or tablet, and a test scan opens the registration form. Sessions last 12 hours, so cashiers sign in again at the start of each day
- [ ] Privacy wording reviewed against Sri Lanka's Personal Data Protection Act
- [ ] Staff accounts created, and the test owner removed or its password changed
- [ ] Database backups switched on at the database provider

## Security notes

- Passwords are hashed with bcrypt. Sessions last 12 hours.
- Staff cannot see Settings, Tiers, Team, Activity or Export, and cannot delete anything.
- There must always be at least one active owner. Owners cannot remove their own owner access.
- Customers can join by themselves only after proving the mobile is theirs with an SMS code (6 digits, 10 minutes, 5 tries, at most 3 codes per number in 10 minutes and 6 a day, 8 per connection an hour). Seeing whether a number is a member shows only yes or no. A member's name and invitation need the code. The sign-in form allows 10 attempts per 15 minutes per connection.
- CSV exports protect against spreadsheet formula injection.
- The console is marked noindex so search engines do not list it.

## Built for later

The database already stores purchases, tiers, consent and WhatsApp opt-in, so a member-facing portal (members signing in to see their own tier and benefits) can be added on top without changing the data.

## Project structure

```
app/join/            where the tag QR code lands: sends signed-in staff to registration, shows everyone else a short note (public)
app/pos/             the till: bills and payment, receipts, returns, shifts and the shift report, price labels (staff only)
app/register/        the full-screen counter registration flow and the welcome member card (staff only)
app/admin/           the console: dashboard, members, products, sales, tiers, settings, QR, team, activity, account
app/api/cron/        the daily jobs (birthday SMS, points expiry), called by a scheduler
lib/                 database, sessions, tier rules, points, the till (pos.js, pos-calc.js), products and CSV import, phone formatting, QR generation, Text.lk SMS, birthday and welcome SMS
db/schema.sql        database tables
scripts/             database setup and owner account creation
public/brand/        logo files
```
