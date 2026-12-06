// Creates the tables and seeds default tiers and settings. Safe to run more than once.
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is not set.'); process.exit(1); }
const client = new pg.Client({ connectionString: url, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined });
await client.connect();
try {
  const sql = fs.readFileSync(path.join(process.cwd(), 'db', 'schema.sql'), 'utf8');
  await client.query(sql);

  const { rows } = await client.query('SELECT count(*)::int AS n FROM tiers');
  if (rows[0].n === 0) {
    const tiers = [
      ['Launch', 0, 1, 'Welcome to the club\nLaunch Arc event invitations\nNew arrivals alerts on WhatsApp'],
      ['Orbit', 150000, 2, 'Everything in Launch\nEarly access to every drop\nComplimentary gift wrapping'],
      ['Deviation', 400000, 3, 'Everything in Orbit\nPrivate shopping hours\nComplimentary alterations\nBirthday gesture'],
      ['Discovery', 1000000, 4, 'Everything in Deviation\nPersonal stylist on WhatsApp\nFirst look at brand launches'],
    ];
    for (const t of tiers) await client.query('INSERT INTO tiers (name, min_spend, sort_order, benefits) VALUES ($1,$2,$3,$4)', t);
    console.log('Seeded default tiers.');
  }

  const orbit = await client.query("SELECT id FROM tiers WHERE name='Orbit'");
  const defaults = {
    program_name: 'Branded Gallery Dept. Members',
    founding_start: '',
    founding_end: '',
    founding_tier_id: orbit.rows[0] ? String(orbit.rows[0].id) : '',
    welcome_heading: 'Launch Arc',
    event_line: 'Dec/26',
    welcome_text: 'Ask our cashier to join the members club.',
    large_purchase_rs: '250000',
    privacy_text: 'We use your details only to run your membership and, if you agree, to tell you about new arrivals and Launch events. We never sell your data. You can ask us to update or delete your details at any time.',
    // Off until the owner switches it on in Settings, once Text.lk has approved the sender ID.
    birthday_sms_on: '',
    birthday_sms_text: 'Happy birthday {first_name}! Wishing you a wonderful day from all of us at Branded Gallery Dept.',
    // On from the start: new members get it as soon as Text.lk is connected.
    welcome_sms_on: 'true',
    welcome_sms_text: 'Welcome to Branded Gallery Dept., {first_name}! Each time you come back, give the cashier your mobile number to earn points. See you at Launch Arc.',
    points_min_redeem: '500',
    // Points expire after this many months without a purchase or a points spend. 0 means never.
    points_expiry_months: '12',
    points_sms_on: 'true',
    points_sms_text: 'Thank you for shopping at Branded Gallery Dept., {first_name}! You earned {earned} points. Your balance is {points} points.',
    // Point of sale. Prices include VAT; 0 means the shop is not VAT registered and receipts show no VAT line.
    pos_shop_name: 'Branded Gallery Dept.',
    pos_address: 'A1 Highway, Nittambuwa',
    pos_phone: '',
    pos_vat_pct: '0',
    pos_vat_no: '',
    pos_receipt_footer: 'Exchanges within 14 days with this receipt and tags attached. Worth the drive.',
    // Staff can give up to this discount on a bill without the owner. Owners have no limit.
    pos_staff_max_discount_pct: '10',
    // Sell even when the console's stock count says none are left (counts are often behind at first).
    pos_allow_negative_stock: 'true',
    // Unbranded collection: a manager-approved sale of an untagged item by category and price.
    pos_quick_sale_enabled: 'true',
  };
  for (const [k, v] of Object.entries(defaults)) {
    await client.query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING', [k, v]);
  }
  // Customers no longer register themselves: replace the old self-registration wording if it was never edited,
  // and drop settings that only the old customer form used.
  await client.query("UPDATE settings SET value=$1 WHERE key='welcome_text' AND value = ANY($2)",
    [defaults.welcome_text, [
      'Register below to join the Branded Gallery Dept. members club. It takes less than a minute.',
      'To join the Branded Gallery Dept. members club, ask our cashier at the counter. It takes less than a minute.',
    ]]);
  // The tag page now leads with the Launch Arc event; replace the old heading if it was never edited.
  await client.query("UPDATE settings SET value=$1 WHERE key='welcome_heading' AND value='You found us first.'", [defaults.welcome_heading]);
  await client.query("DELETE FROM settings WHERE key IN ('registration_open','success_text')");
  // Points start at 1 per Rs 100 for every tier. Once, give the default higher tiers their higher rates;
  // after that the owner sets them on the Tiers page.
  const seeded = await client.query("SELECT 1 FROM settings WHERE key = 'points_rates_seeded'");
  if (seeded.rows.length === 0) {
    for (const [name, rate] of [['Launch', 1], ['Orbit', 2], ['Deviation', 3], ['Discovery', 5]]) {
      await client.query('UPDATE tiers SET points_per_100 = $2 WHERE name = $1', [name, rate]);
    }
    await client.query("INSERT INTO settings (key, value) VALUES ('points_rates_seeded', 'true')");
    console.log('Set points rates for the default tiers.');
  }
  // The starting unbranded categories, once (the owner edits them under Unbranded, Categories).
  const cats = await client.query('SELECT count(*)::int AS n FROM unbranded_categories');
  if (cats.rows[0].n === 0) {
    const start = [['Shirts', 'SHT'], ['T-Shirts', 'TSH'], ['Denim', 'DNM'], ['Trousers', 'TRS'], ['Kids', 'KID'], ['Party Wear', 'PTY'], ['Ladies Tops', 'LTP'], ['Accessories', 'ACC']];
    for (const [i, [name, code]] of start.entries()) {
      await client.query('INSERT INTO unbranded_categories (name, code, sort_order) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [name, code, i + 1]);
    }
    console.log('Added the starting unbranded categories.');
  }
  console.log('Database ready.');
} finally {
  await client.end();
}
