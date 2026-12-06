-- Branded Gallery Dept. members console: database schema (PostgreSQL)
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'STAFF' CHECK (role IN ('OWNER','STAFF')),
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tiers (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  min_spend  BIGINT NOT NULL DEFAULT 0 CHECK (min_spend >= 0),
  sort_order INT NOT NULL DEFAULT 0,
  benefits   TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS members (
  id               SERIAL PRIMARY KEY,
  full_name        TEXT NOT NULL,
  phone            TEXT NOT NULL UNIQUE,
  email            TEXT,
  birthday         DATE,
  city             TEXT,
  founding         BOOLEAN NOT NULL DEFAULT FALSE,
  source           TEXT NOT NULL DEFAULT 'QR' CHECK (source IN ('QR','STAFF')),
  tier_id          INT REFERENCES tiers(id) ON DELETE SET NULL,
  tier_locked      BOOLEAN NOT NULL DEFAULT FALSE,
  total_spend      BIGINT NOT NULL DEFAULT 0,
  consent_at       TIMESTAMPTZ NOT NULL,
  marketing_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  notes            TEXT NOT NULL DEFAULT '',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS members_created_idx ON members (created_at DESC);

CREATE TABLE IF NOT EXISTS purchases (
  id         SERIAL PRIMARY KEY,
  member_id  INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  amount     BIGINT NOT NULL CHECK (amount > 0),
  note       TEXT NOT NULL DEFAULT '',
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS purchases_member_idx ON purchases (member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS purchases_created_idx ON purchases (created_at DESC);
-- Refunds are stored as negative amounts, so any non-zero amount is allowed.
ALTER TABLE purchases DROP CONSTRAINT IF EXISTS purchases_amount_check;
ALTER TABLE purchases DROP CONSTRAINT IF EXISTS purchases_amount_nonzero;
ALTER TABLE purchases ADD CONSTRAINT purchases_amount_nonzero CHECK (amount <> 0);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_log (
  id         SERIAL PRIMARY KEY,
  user_id    INT REFERENCES users(id) ON DELETE SET NULL,
  action     TEXT NOT NULL,
  detail     TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_created_idx ON activity_log (created_at DESC);

-- SMS to members: the automatic birthday SMS, and ones the team sends from a member's page.
CREATE TABLE IF NOT EXISTS messages (
  id           SERIAL PRIMARY KEY,
  member_id    INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,
  channel      TEXT NOT NULL DEFAULT 'SMS' CHECK (channel IN ('SMS')),
  for_date     DATE NOT NULL,
  phone        TEXT NOT NULL,
  body         TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','FAILED')),
  provider_ref TEXT,
  error        TEXT NOT NULL DEFAULT '',
  sent_by      INT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS sent_by INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE messages ADD CONSTRAINT messages_kind_check CHECK (kind IN ('BIRTHDAY','MANUAL','WELCOME','POINTS','CODE','BROADCAST'));
-- A birthday SMS goes once per member per date, so a second run never texts anyone twice, and the welcome
-- SMS once per member. Manual SMS have no such limit.
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_member_id_kind_for_date_key;
CREATE UNIQUE INDEX IF NOT EXISTS messages_birthday_once_idx ON messages (member_id, for_date) WHERE kind = 'BIRTHDAY';
CREATE UNIQUE INDEX IF NOT EXISTS messages_welcome_once_idx ON messages (member_id) WHERE kind = 'WELCOME';
CREATE INDEX IF NOT EXISTS messages_for_date_idx ON messages (for_date DESC);
CREATE INDEX IF NOT EXISTS messages_member_idx ON messages (member_id, created_at DESC);

-- Points. Members earn points on every purchase, at their tier's rate per full Rs 100, and spend them at the
-- counter (1 point = Rs 1). Every change is one row in points_ledger; members.points_balance is their sum.
ALTER TABLE tiers ADD COLUMN IF NOT EXISTS points_per_100 INT NOT NULL DEFAULT 1 CHECK (points_per_100 >= 0);
ALTER TABLE members ADD COLUMN IF NOT EXISTS points_balance INT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS points_ledger (
  id          SERIAL PRIMARY KEY,
  member_id   INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  -- The purchase or refund that earned or returned these points. Removing the purchase removes them too.
  purchase_id INT REFERENCES purchases(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('EARN','REFUND','REDEEM','ADJUST','EXPIRE')),
  points      INT NOT NULL,
  -- Points per Rs 100 used for an EARN or REFUND, so a corrected bill is worked out the same way again.
  rate        NUMERIC(10,4),
  note        TEXT NOT NULL DEFAULT '',
  created_by  INT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS points_member_idx ON points_ledger (member_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS points_purchase_once_idx ON points_ledger (purchase_id) WHERE purchase_id IS NOT NULL;

-- One-time codes sent by SMS when a member spends points, so no one can spend them by knowing a mobile number.
CREATE TABLE IF NOT EXISTS points_codes (
  id         SERIAL PRIMARY KEY,
  member_id  INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  points     INT NOT NULL CHECK (points > 0),
  code_hash  TEXT NOT NULL,
  attempts   INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS points_codes_member_idx ON points_codes (member_id, created_at DESC);

-- Broadcasts: one SMS to every opted-in member who matches the chosen filters, for drops and events.
-- Each recipient is a row in messages (kind BROADCAST, status QUEUED until it is sent), so a broadcast that is
-- interrupted carries on where it stopped and nobody gets it twice.
CREATE TABLE IF NOT EXISTS broadcasts (
  id          SERIAL PRIMARY KEY,
  body        TEXT NOT NULL,
  audience    TEXT NOT NULL DEFAULT '',
  recipients  INT NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'SENDING' CHECK (status IN ('SENDING','DONE','STOPPED')),
  created_by  INT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS broadcasts_created_idx ON broadcasts (created_at DESC);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS broadcast_id INT REFERENCES broadcasts(id) ON DELETE CASCADE;
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_status_check;
ALTER TABLE messages ADD CONSTRAINT messages_status_check CHECK (status IN ('QUEUED','PENDING','SENT','FAILED'));
CREATE UNIQUE INDEX IF NOT EXISTS messages_broadcast_once_idx ON messages (broadcast_id, member_id) WHERE broadcast_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_broadcast_queue_idx ON messages (broadcast_id, status) WHERE broadcast_id IS NOT NULL;

-- Events and personal invitations. An event (Launch Arc) is sent by SMS as a broadcast with the event attached:
-- every recipient gets their own invitation row and token, and the SMS carries their personal link
-- (SITE_URL/i/<token>). The link opens their invitation, where they answer and get their entry pass.
CREATE TABLE IF NOT EXISTS events (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  starts_at  TIMESTAMPTZ NOT NULL,
  venue      TEXT NOT NULL DEFAULT '',
  tagline    TEXT NOT NULL DEFAULT '',
  details    TEXT NOT NULL DEFAULT '',
  map_url    TEXT NOT NULL DEFAULT '',
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_starts_idx ON events (starts_at DESC);

CREATE TABLE IF NOT EXISTS invitations (
  id             SERIAL PRIMARY KEY,
  event_id       INT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  member_id      INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  token          TEXT NOT NULL UNIQUE,
  sent_at        TIMESTAMPTZ,
  opened_at      TIMESTAMPTZ,
  last_opened_at TIMESTAMPTZ,
  open_count     INT NOT NULL DEFAULT 0,
  rsvp           TEXT CHECK (rsvp IN ('YES','NO')),
  rsvp_at        TIMESTAMPTZ,
  checked_in_at  TIMESTAMPTZ,
  checked_in_by  INT REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, member_id)
);
CREATE INDEX IF NOT EXISTS invitations_event_idx ON invitations (event_id, created_at DESC);
ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS event_id INT REFERENCES events(id) ON DELETE SET NULL;

-- Customers join by themselves from the QR code on the Launch Arc invitation cards (/join). A 6-digit code by
-- SMS proves the mobile is theirs before they join, or before an existing member sees their invitation.
CREATE TABLE IF NOT EXISTS phone_codes (
  id         SERIAL PRIMARY KEY,
  phone      TEXT NOT NULL,
  code_hash  TEXT NOT NULL,
  attempts   INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS phone_codes_phone_idx ON phone_codes (phone, created_at DESC);

-- ---------- Point of sale ----------
-- The console is now the till: products and stock, bills, payments, returns and cash drawer shifts. A bill for
-- a member also records their loyalty purchase (purchases), so points and tiers follow the bill by themselves.
-- Money is whole rupees, VAT inclusive, like the rest of the console.
CREATE TABLE IF NOT EXISTS products (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  brand      TEXT NOT NULL DEFAULT '',
  category   TEXT NOT NULL DEFAULT '',
  price      BIGINT NOT NULL DEFAULT 0 CHECK (price >= 0),
  cost       BIGINT NOT NULL DEFAULT 0 CHECK (cost >= 0),
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS products_name_idx ON products (lower(name));

-- One row per size and colour. The SKU is the shop's own code; the barcode is what is printed on the tag
-- (the maker's, or empty to scan the SKU). A variant's own price, when set, replaces the product price.
CREATE TABLE IF NOT EXISTS product_variants (
  id         SERIAL PRIMARY KEY,
  product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  size       TEXT NOT NULL DEFAULT '',
  colour     TEXT NOT NULL DEFAULT '',
  sku        TEXT NOT NULL UNIQUE,
  barcode    TEXT UNIQUE,
  price      BIGINT CHECK (price >= 0),
  stock      INT NOT NULL DEFAULT 0,
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_variants_product_idx ON product_variants (product_id);

-- A cashier's shift on the till: the float they start with, cash paid in or out, and the cash counted at the end.
CREATE TABLE IF NOT EXISTS shifts (
  id            SERIAL PRIMARY KEY,
  user_id       INT REFERENCES users(id) ON DELETE SET NULL,
  opening_float BIGINT NOT NULL DEFAULT 0 CHECK (opening_float >= 0),
  opened_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at     TIMESTAMPTZ,
  expected_cash BIGINT,
  counted_cash  BIGINT,
  note          TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS shifts_one_open_idx ON shifts (user_id) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS shifts_opened_idx ON shifts (opened_at DESC);

CREATE TABLE IF NOT EXISTS cash_moves (
  id         SERIAL PRIMARY KEY,
  shift_id   INT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  amount     BIGINT NOT NULL CHECK (amount <> 0),
  reason     TEXT NOT NULL DEFAULT '',
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A bill (SALE) or a return against one (RETURN). Amounts are positive for both kinds.
CREATE TABLE IF NOT EXISTS sales (
  id               SERIAL PRIMARY KEY,
  kind             TEXT NOT NULL DEFAULT 'SALE' CHECK (kind IN ('SALE','RETURN')),
  original_sale_id INT REFERENCES sales(id) ON DELETE SET NULL,
  member_id        INT REFERENCES members(id) ON DELETE SET NULL,
  shift_id         INT REFERENCES shifts(id) ON DELETE SET NULL,
  subtotal         BIGINT NOT NULL DEFAULT 0,
  discount         BIGINT NOT NULL DEFAULT 0,
  total            BIGINT NOT NULL DEFAULT 0,
  vat              BIGINT NOT NULL DEFAULT 0,
  -- SALE: points the member spent on it (1 point = Rs 1). RETURN: points given back.
  points_used      INT NOT NULL DEFAULT 0,
  cash_tendered    BIGINT NOT NULL DEFAULT 0,
  change_given     BIGINT NOT NULL DEFAULT 0,
  -- The loyalty entry this bill or return created for the member.
  purchase_id      INT REFERENCES purchases(id) ON DELETE SET NULL,
  status           TEXT NOT NULL DEFAULT 'DONE' CHECK (status IN ('DONE','VOID')),
  note             TEXT NOT NULL DEFAULT '',
  created_by       INT REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_by        INT REFERENCES users(id) ON DELETE SET NULL,
  voided_at        TIMESTAMPTZ,
  void_reason      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS sales_created_idx ON sales (created_at DESC);
CREATE INDEX IF NOT EXISTS sales_member_idx ON sales (member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS sales_shift_idx ON sales (shift_id);
CREATE INDEX IF NOT EXISTS sales_original_idx ON sales (original_sale_id) WHERE original_sale_id IS NOT NULL;

-- Each line keeps its own name, SKU and price, so the bill reads the same after the product changes.
-- discount is the line's own discount plus its share of the bill discount; total is what the line cost.
CREATE TABLE IF NOT EXISTS sale_items (
  id               SERIAL PRIMARY KEY,
  sale_id          INT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  variant_id       INT REFERENCES product_variants(id) ON DELETE SET NULL,
  name             TEXT NOT NULL,
  sku              TEXT NOT NULL DEFAULT '',
  qty              INT NOT NULL CHECK (qty > 0),
  unit_price       BIGINT NOT NULL CHECK (unit_price >= 0),
  discount         BIGINT NOT NULL DEFAULT 0,
  total            BIGINT NOT NULL,
  original_item_id INT REFERENCES sale_items(id) ON DELETE SET NULL,
  restocked        BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS sale_items_sale_idx ON sale_items (sale_id);
CREATE INDEX IF NOT EXISTS sale_items_original_idx ON sale_items (original_item_id) WHERE original_item_id IS NOT NULL;

-- How a bill was paid, or a return refunded. CASH is the amount applied to the bill (tendered less change).
CREATE TABLE IF NOT EXISTS sale_payments (
  id        SERIAL PRIMARY KEY,
  sale_id   INT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  method    TEXT NOT NULL CHECK (method IN ('CASH','CARD','BANK','POINTS')),
  amount    BIGINT NOT NULL CHECK (amount > 0),
  reference TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS sale_payments_sale_idx ON sale_payments (sale_id);

-- Every change to stock: sold, returned, received, counted, or a voided bill put back.
CREATE TABLE IF NOT EXISTS stock_moves (
  id         SERIAL PRIMARY KEY,
  variant_id INT NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  qty        INT NOT NULL CHECK (qty <> 0),
  kind       TEXT NOT NULL CHECK (kind IN ('SALE','RETURN','RECEIVE','ADJUST','VOID')),
  sale_id    INT REFERENCES sales(id) ON DELETE SET NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_moves_variant_idx ON stock_moves (variant_id, created_at DESC);

-- At the till a points code is checked first and spent with the bill, in the same transaction, so points are
-- never spent on a bill that was not completed.
ALTER TABLE points_codes ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE points_ledger ADD COLUMN IF NOT EXISTS sale_id INT REFERENCES sales(id) ON DELETE SET NULL;

-- Open SKUs: an item can be sold by any SKU the cashier scans or types, even one that is not in the catalogue,
-- at the price they enter. Such lines have no variant and never touch stock; open_sku marks them. Every line is
-- an outgoing record (receipt, time, SKU, price) for the end-of-day SKU report, so the same SKU may appear any
-- number of times on a bill or in a day.
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS open_sku BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS sale_items_sku_idx ON sale_items (upper(sku));

-- ---------- Goods received notes (GRN) ----------
-- Every delivery is recorded against its supplier invoice: what was invoiced and what actually arrived, line by
-- line. Posting a GRN adds only what arrived to stock (stock_moves kind RECEIVE, linked to the GRN). What was
-- invoiced but did not arrive is a shortage, valued at cost, to claim from the supplier as a credit note.
CREATE TABLE IF NOT EXISTS suppliers (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  phone       TEXT NOT NULL DEFAULT '',
  email       TEXT NOT NULL DEFAULT '',
  address     TEXT NOT NULL DEFAULT '',
  credit_days INT NOT NULL DEFAULT 0 CHECK (credit_days >= 0),
  notes       TEXT NOT NULL DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS grns (
  id            SERIAL PRIMARY KEY,
  supplier_id   INT NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  invoice_no    TEXT NOT NULL,
  invoice_date  DATE,
  received_date DATE NOT NULL,
  due_date      DATE,
  status        TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','POSTED','VOID')),
  note          TEXT NOT NULL DEFAULT '',
  -- The shortage claim: OPEN once posted with a shortage, SETTLED when the supplier's credit note arrives.
  claim_status  TEXT NOT NULL DEFAULT 'NONE' CHECK (claim_status IN ('NONE','OPEN','SETTLED')),
  credit_note   TEXT NOT NULL DEFAULT '',
  paid_at       DATE,
  paid_note     TEXT NOT NULL DEFAULT '',
  created_by    INT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  posted_by     INT REFERENCES users(id) ON DELETE SET NULL,
  posted_at     TIMESTAMPTZ,
  voided_by     INT REFERENCES users(id) ON DELETE SET NULL,
  voided_at     TIMESTAMPTZ,
  void_reason   TEXT NOT NULL DEFAULT '',
  UNIQUE (supplier_id, invoice_no)
);
CREATE INDEX IF NOT EXISTS grns_received_idx ON grns (received_date DESC, id DESC);

-- One line of the supplier invoice. Before posting it carries the item's details as entered; posting matches it
-- to a variant by SKU or barcode (or creates the product) and fills variant_id. Unit cost keeps the cents printed
-- on the invoice (for example 2,799.30).
CREATE TABLE IF NOT EXISTS grn_lines (
  id            SERIAL PRIMARY KEY,
  grn_id        INT NOT NULL REFERENCES grns(id) ON DELETE CASCADE,
  variant_id    INT REFERENCES product_variants(id) ON DELETE SET NULL,
  sku           TEXT NOT NULL,
  barcode       TEXT NOT NULL DEFAULT '',
  name          TEXT NOT NULL,
  brand         TEXT NOT NULL DEFAULT '',
  category      TEXT NOT NULL DEFAULT '',
  size          TEXT NOT NULL DEFAULT '',
  colour        TEXT NOT NULL DEFAULT '',
  invoiced_qty  INT NOT NULL CHECK (invoiced_qty >= 0),
  received_qty  INT NOT NULL CHECK (received_qty >= 0),
  unit_cost     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  selling_price BIGINT CHECK (selling_price >= 0),
  created_product BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS grn_lines_grn_idx ON grn_lines (grn_id, id);
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS grn_id INT REFERENCES grns(id) ON DELETE SET NULL;
-- The total printed on the supplier invoice. Suppliers round line amounts their own way, so it can differ by a
-- few cents from quantity x unit price; what is paid follows the printed total.
ALTER TABLE grns ADD COLUMN IF NOT EXISTS invoice_total NUMERIC(14,2);

-- Card machines and other payment providers (one per bank terminal, plus MintPay and the like). A CARD payment
-- names the machine it went through, so each machine's takings can be matched to its bank settlement.
CREATE TABLE IF NOT EXISTS pay_terminals (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  kind       TEXT NOT NULL DEFAULT 'CARD' CHECK (kind IN ('CARD','OTHER')),
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS terminal_id INT REFERENCES pay_terminals(id) ON DELETE SET NULL;
ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS card_type TEXT NOT NULL DEFAULT '';
ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS card_last4 TEXT NOT NULL DEFAULT '';
ALTER TABLE sale_payments ADD COLUMN IF NOT EXISTS approval_code TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS sale_payments_terminal_idx ON sale_payments (terminal_id) WHERE terminal_id IS NOT NULL;

-- Each time the cash drawer was opened without a sale ("No sale"), with who and why.
CREATE TABLE IF NOT EXISTS drawer_opens (
  id         SERIAL PRIMARY KEY,
  shift_id   INT REFERENCES shifts(id) ON DELETE CASCADE,
  reason     TEXT NOT NULL DEFAULT '',
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS drawer_opens_shift_idx ON drawer_opens (shift_id);

-- A note on a product for the owner and staff to see later (for example a delivery to check with the supplier).
ALTER TABLE products ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';

-- ---------- Unbranded collection ----------
-- Products are BRANDED (dealer stock with the dealer's barcodes) or UNBRANDED (the shop's own clothing, created
-- here with in-store barcodes). Every existing product is BRANDED.
CREATE TABLE IF NOT EXISTS unbranded_categories (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  code       TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z]{3}$'),
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0
);
ALTER TABLE products ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'BRANDED';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_kind_check') THEN
    ALTER TABLE products ADD CONSTRAINT products_kind_check CHECK (kind IN ('BRANDED','UNBRANDED'));
  END IF;
END $$;
ALTER TABLE products ADD COLUMN IF NOT EXISTS style_no INT UNIQUE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS floor TEXT CHECK (floor IN ('LADIES','MENS'));
ALTER TABLE products ADD COLUMN IF NOT EXISTS category_id INT REFERENCES unbranded_categories(id) ON DELETE SET NULL;
ALTER TABLE products ADD COLUMN IF NOT EXISTS photo TEXT;   -- a small JPEG as a data URL
CREATE INDEX IF NOT EXISTS products_kind_idx ON products (kind);
CREATE SEQUENCE IF NOT EXISTS unbranded_style_seq;
CREATE SEQUENCE IF NOT EXISTS unbranded_barcode_seq;

-- Every barcode a variant answers to: its PRIMARY in-store EAN-13 and any ALTERNATE (old-system stickers).
CREATE TABLE IF NOT EXISTS variant_barcodes (
  id         SERIAL PRIMARY KEY,
  variant_id INT NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  code       TEXT NOT NULL UNIQUE,
  kind       TEXT NOT NULL CHECK (kind IN ('PRIMARY','ALTERNATE')),
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS variant_barcodes_variant_idx ON variant_barcodes (variant_id);

-- Labels waiting to be printed (after an intake, or queued for a reprint).
CREATE TABLE IF NOT EXISTS label_queue (
  id         SERIAL PRIMARY KEY,
  variant_id INT NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  qty        INT NOT NULL CHECK (qty > 0),
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  printed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS label_queue_open_idx ON label_queue (created_at) WHERE printed_at IS NULL;

-- Roles: OWNER (everything), MANAGER (items, intake, barcode links, approvals), STAFF (the till).
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('OWNER','MANAGER','STAFF'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_hash TEXT;   -- approval PIN for managers and owners

-- Opening stock from an intake count.
ALTER TABLE stock_moves DROP CONSTRAINT IF EXISTS stock_moves_kind_check;
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_kind_check CHECK (kind IN ('SALE','RETURN','RECEIVE','ADJUST','VOID','OPENING'));

-- Each bill line remembers whether it was branded or unbranded, and quick sales are flagged.
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS item_kind TEXT NOT NULL DEFAULT 'BRANDED' CHECK (item_kind IN ('BRANDED','UNBRANDED'));
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS quick_sale BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS approved_by INT REFERENCES users(id) ON DELETE SET NULL;

-- The audit trail can point at what an action was about.
ALTER TABLE activity_log ADD COLUMN IF NOT EXISTS entity TEXT;
ALTER TABLE activity_log ADD COLUMN IF NOT EXISTS entity_id INT;
CREATE INDEX IF NOT EXISTS activity_log_created_idx ON activity_log (created_at DESC);
