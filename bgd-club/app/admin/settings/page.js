import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { smsReady } from '@/lib/sms';
import { smsParts, fillTemplate } from '@/lib/format';
import { birthdayText, DEFAULT_BIRTHDAY_SMS } from '@/lib/birthdays';
import { welcomeText, DEFAULT_WELCOME_SMS } from '@/lib/welcome';
import { DEFAULT_POINTS_SMS } from '@/lib/points';
import { saveSettings, sendTestSms, sendBirthdaysNow } from '../owner-actions';
import Flash from '../Flash';
import SettingsTabs from '../SettingsTabs';

export default async function Settings({ searchParams }) {
  await requireUser('OWNER');
  const sp = await searchParams;
  const s = await getSettings();
  const { rows: tiers } = await q('SELECT id, name FROM tiers ORDER BY min_spend');
  const connected = smsReady();
  const smsText = s.birthday_sms_text || DEFAULT_BIRTHDAY_SMS;
  // A typical first name of eight letters, to estimate the length members receive.
  const sms = smsParts(birthdayText(smsText, 'Example1'));
  const welcomeSmsText = s.welcome_sms_text || DEFAULT_WELCOME_SMS;
  const welcomeSms = smsParts(welcomeText(welcomeSmsText, { id: 1234, full_name: 'Example1', tier: 'Discovery' }));
  const pointsSmsText = s.points_sms_text || DEFAULT_POINTS_SMS;
  const pointsSms = smsParts(fillTemplate(pointsSmsText, { first_name: 'Example1', earned: '1,000', points: '12,500', member_no: 'BGD-1234' }));
  return (
    <>
      <SettingsTabs />
      <div className="page-head"><div><h1>Settings</h1><p>Controls the point of sale, how founding membership works, what someone who is not signed in sees when they scan the QR code, points, and the SMS members get.</p></div></div>
      <Flash ok={sp.ok} err={sp.err} />
      <form action={saveSettings}>
        <div className="card">
          <h2>Programme</h2>
          <div className="form">
            <div className="field"><label>Programme name</label><input name="program_name" defaultValue={s.program_name} /></div>
            <div className="field"><label>Mark purchases and refunds for review from (Rs)</label><input name="large_purchase_rs" inputMode="numeric" defaultValue={s.large_purchase_rs || '250000'} /><div className="hint">Entries of this amount or more are marked Large on the Purchases page. Nothing is blocked at the counter.</div></div>
          </div>
        </div>
        <div className="card">
          <h2>Point of sale</h2>
          <p className="small muted" style={{ marginTop: -6 }}>What the receipt says, VAT, and how far staff can discount a bill at the till.</p>
          <div className="form cols">
            <div className="field"><label htmlFor="pos_shop_name">Shop name on receipts</label><input id="pos_shop_name" name="pos_shop_name" defaultValue={s.pos_shop_name || 'Branded Gallery Dept.'} /></div>
            <div className="field"><label htmlFor="pos_address">Address</label><input id="pos_address" name="pos_address" defaultValue={s.pos_address ?? 'A1 Highway, Nittambuwa'} /></div>
            <div className="field"><label htmlFor="pos_phone">Phone</label><input id="pos_phone" name="pos_phone" defaultValue={s.pos_phone || ''} /></div>
          </div>
          <div className="form cols" style={{ marginTop: 14 }}>
            <div className="field"><label htmlFor="pos_vat_pct">VAT (%)</label><input id="pos_vat_pct" name="pos_vat_pct" inputMode="decimal" defaultValue={s.pos_vat_pct ?? '0'} /><div className="hint">Prices include VAT. 0 if the shop is not VAT registered; receipts then show no VAT line.</div></div>
            <div className="field"><label htmlFor="pos_vat_no">VAT registration number</label><input id="pos_vat_no" name="pos_vat_no" defaultValue={s.pos_vat_no || ''} /></div>
            <div className="field"><label htmlFor="pos_staff_max_discount_pct">Staff can discount a bill up to (%)</label><input id="pos_staff_max_discount_pct" name="pos_staff_max_discount_pct" inputMode="numeric" defaultValue={s.pos_staff_max_discount_pct ?? '10'} /><div className="hint">Item and bill discounts together. Owners have no limit.</div></div>
          </div>
          <div className="form" style={{ marginTop: 14 }}>
            <div className="field"><label htmlFor="pos_receipt_footer">Receipt footer</label><input id="pos_receipt_footer" name="pos_receipt_footer" defaultValue={s.pos_receipt_footer ?? ''} /><div className="hint">For example the exchange policy.</div></div>
            <label className="check"><input type="checkbox" name="pos_allow_negative_stock" defaultChecked={s.pos_allow_negative_stock !== ''} /> Never hold up a sale over stock counts</label>
            <label className="check"><input type="checkbox" name="pos_quick_sale_enabled" defaultChecked={s.pos_quick_sale_enabled !== '' && s.pos_quick_sale_enabled !== 'false'} /> Allow quick sales (an untagged unbranded item by category and price, approved by a manager, flagged in reports)</label>
            <div className="hint" style={{ marginTop: -8 }}>Keep this on while stock is kept on paper. Every SKU sells freely, any number of times, including SKUs not in the catalogue (the cashier enters the price), and each one is recorded for the SKU report. Turn it off only once the counts in Products are right: then the till refuses to sell more than the count.</div>
          </div>
        </div>
        <div className="card">
          <h2>Founding members</h2>
          <p className="small muted" style={{ marginTop: -6 }}>Anyone who registers between these dates (Sri Lanka time, both days included) becomes a founding member, starts at the founding tier and never drops below it.</p>
          <div className="form cols">
            <div className="field"><label>Founding window opens</label><input type="date" name="founding_start" defaultValue={s.founding_start} /></div>
            <div className="field"><label>Founding window closes</label><input type="date" name="founding_end" defaultValue={s.founding_end} /></div>
            <div className="field">
              <label>Founding tier</label>
              <select name="founding_tier_id" defaultValue={s.founding_tier_id}>
                <option value="">No special tier</option>
                {tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          </div>
        </div>
        <div className="card">
          <h2>QR page wording</h2>
          <p className="small muted" style={{ marginTop: -6 }}>Shown when someone who is not signed in scans a tag or a Launch Arc invitation card. Customers join there on their own phone, with a code by SMS. Signed-in staff go straight to the registration form.</p>
          <div className="form">
            <div className="field"><label>Event name</label><input name="welcome_heading" defaultValue={s.welcome_heading} /><div className="hint">Shown large in the Launch Arc typeface, always in capitals.</div></div>
            <div className="field"><label>Date line</label><input name="event_line" defaultValue={s.event_line} placeholder="Dec/26" /><div className="hint">Shown under the event name, for example Dec/26. Leave empty to hide it.</div></div>
            <div className="field"><label>Message</label><input name="welcome_text" defaultValue={s.welcome_text} /><div className="hint">One short line, shown on the customer screen at the counter. The QR page shows the join form instead.</div></div>
            <div className="field"><label>Privacy note</label><textarea name="privacy_text" defaultValue={s.privacy_text} /><div className="hint">Shown to the customer where they agree to join: on the registration screen and on the QR page. Have this reviewed against Sri Lanka&apos;s Personal Data Protection Act before launch.</div></div>
          </div>
        </div>
        <div className="card">
          <h2>Birthday SMS</h2>
          <p className="small muted" style={{ marginTop: -6 }}>Every member with a birthday and a Sri Lankan mobile gets this SMS at 9:00 on their birthday (Sri Lanka time), sent through Text.lk. Each member gets it once a year. Keep it a greeting: members who did not opt in to updates did not agree to offers.</p>
          {!connected && <div className="warn">Text.lk is not connected yet, so nothing is sent. Add TEXTLK_API_KEY and TEXTLK_SENDER_ID to the app&apos;s environment once Text.lk approves the sender ID.</div>}
          <div className="form">
            <label className="check"><input type="checkbox" name="birthday_sms_on" defaultChecked={s.birthday_sms_on === 'true'} /> Send birthday SMS</label>
            <div className="field">
              <label htmlFor="birthday_sms_text">Message</label>
              <textarea id="birthday_sms_text" name="birthday_sms_text" maxLength={480} defaultValue={smsText} />
              <div className="hint">{'{first_name}'} becomes the member&apos;s first name. Up to 160 characters of plain English is one SMS. Sinhala, Tamil or emoji fit only 70, so they cost more. The saved message is about {sms.parts} SMS {sms.parts === 1 ? 'credit' : 'credits'} per member{sms.unicode ? ', because it has Sinhala, Tamil, emoji or other special characters' : ''}.</div>
            </div>
          </div>
        </div>
        <div className="card">
          <h2>Points</h2>
          <p className="small muted" style={{ marginTop: -6 }}>Members earn points on every purchase, at the rate set for their tier on the Tiers page. A point is worth Rs 1 at the counter, and spending points needs a code sent to the member&apos;s phone.</p>
          <div className="form cols">
            <div className="field"><label htmlFor="points_min_redeem">Points can be used from</label><input id="points_min_redeem" name="points_min_redeem" inputMode="numeric" defaultValue={s.points_min_redeem ?? '500'} /><div className="hint">The balance a member needs before they can spend points.</div></div>
            <div className="field"><label htmlFor="points_expiry_months">Points expire after (months without a visit)</label><input id="points_expiry_months" name="points_expiry_months" inputMode="numeric" defaultValue={s.points_expiry_months ?? '12'} /><div className="hint">A purchase or spending points counts as a visit. 0 means points never expire.</div></div>
          </div>
          <div className="form" style={{ marginTop: 14 }}>
            <label className="check"><input type="checkbox" name="points_sms_on" defaultChecked={s.points_sms_on === 'true'} /> Text members their points after each purchase</label>
            <div className="field">
              <label htmlFor="points_sms_text">Message</label>
              <textarea id="points_sms_text" name="points_sms_text" maxLength={480} defaultValue={pointsSmsText} />
              <div className="hint">{'{first_name}'} becomes the member&apos;s first name, {'{earned}'} the points this bill earned and {'{points}'} their new balance. About {pointsSms.parts} SMS {pointsSms.parts === 1 ? 'credit' : 'credits'} per purchase{pointsSms.unicode ? ', because it has Sinhala, Tamil, emoji or other special characters' : ''}. Bills under Rs 100 earn no points and send no SMS.</div>
            </div>
          </div>
        </div>
        <div className="card">
          <h2>Welcome SMS</h2>
          <p className="small muted" style={{ marginTop: -6 }}>Sent through Text.lk to every new member with a Sri Lankan mobile, as soon as they finish registering at the counter. Each member gets it once.</p>
          <div className="form">
            <label className="check"><input type="checkbox" name="welcome_sms_on" defaultChecked={s.welcome_sms_on === 'true'} /> Send a welcome SMS when someone joins</label>
            <div className="field">
              <label htmlFor="welcome_sms_text">Message</label>
              <textarea id="welcome_sms_text" name="welcome_sms_text" maxLength={480} defaultValue={welcomeSmsText} />
              <div className="hint">{'{first_name}'} becomes the member&apos;s first name, {'{member_no}'} their member number (BGD-0012) and {'{tier}'} their tier. The saved message is about {welcomeSms.parts} SMS {welcomeSms.parts === 1 ? 'credit' : 'credits'} per member{welcomeSms.unicode ? ', because it has Sinhala, Tamil, emoji or other special characters' : ''}.</div>
            </div>
          </div>
        </div>
        <div className="actions"><button className="btn" type="submit">Save settings</button></div>
      </form>
      {connected && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>Try the SMS</h2>
          <p className="small muted" style={{ marginTop: -6 }}>Save any changes above first. The test uses your own first name, and member number BGD-0001 for the welcome SMS.</p>
          <form action={sendTestSms} className="actions">
            <select name="which" aria-label="Which SMS to test" defaultValue="welcome">
              <option value="welcome">Welcome SMS</option>
              <option value="birthday">Birthday SMS</option>
            </select>
            <input name="phone" inputMode="tel" placeholder="077 123 4567" aria-label="Mobile for the test SMS" required />
            <button className="btn ghost" type="submit">Send a test SMS</button>
          </form>
          <form action={sendBirthdaysNow} className="actions" style={{ marginTop: 12 }}>
            <button className="btn ghost" type="submit">Send today&apos;s birthday SMS now</button>
            <span className="small muted">Instead of waiting for 9:00. Members already texted today are skipped, and ones Text.lk refused earlier are tried again.</span>
          </form>
        </div>
      )}
    </>
  );
}
