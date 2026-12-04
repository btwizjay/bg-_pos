import { displayPhone } from '@/lib/format';

export default function MemberFields({ m = {} }) {
  return (
    <div className="form cols">
      <div className="field"><label htmlFor="fullName">Full name</label><input id="fullName" name="fullName" required defaultValue={m.full_name} /></div>
      <div className="field"><label htmlFor="phone">Mobile number</label><input id="phone" name="phone" type="tel" required defaultValue={displayPhone(m.phone)} placeholder="077 123 4567" /></div>
      <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" defaultValue={m.email || ''} /></div>
      <div className="field"><label htmlFor="birthday">Birthday</label><input id="birthday" name="birthday" type="date" defaultValue={m.birthday || ''} /></div>
      <div className="field"><label htmlFor="city">Home town</label><input id="city" name="city" defaultValue={m.city || ''} /></div>
      <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="notes">Notes</label><textarea id="notes" name="notes" defaultValue={m.notes || ''} placeholder="Sizes, preferences, brands they love" /></div>
      <label className="check" style={{ gridColumn: '1 / -1' }}><input type="checkbox" name="marketing" defaultChecked={!!m.marketing_opt_in} /> Wants new arrivals and Launch invitations by SMS</label>
    </div>
  );
}
