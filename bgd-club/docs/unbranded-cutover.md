# Retiring the old POS: cutover checklist

The old POS has no data we can bring across, so every unbranded item is counted into this console from scratch.

## Before count day
- [ ] Run the production migration (`npm run db:migrate`) and deploy this version.
- [ ] Owner: check **Unbranded → Categories** (Shirts SHT, T-Shirts TSH, Denim DNM, Trousers TRS, Kids KID, Party Wear PTY, Ladies Tops LTP, Accessories ACC). Add any missing; codes are fixed once styles use them.
- [ ] Owner: **Settings → Team**: make each manager a **Manager**; check every cashier is **Cashier**.
- [ ] Owner: **Settings**: decide whether **Allow quick sales** stays on.
- [ ] Test on the till computer: Zebra prints through QZ Tray, the scanner reads a printed unbranded label (13-digit, starting 29).
- [ ] Stock of labels: about one per unbranded piece, plus spares.
- [ ] Pick count day (ideally after closing), and give each manager a floor or a set of racks.

## Count day (intake)
- [ ] Stop selling unbranded items on the old POS. Note its final sales total for the day.
- [ ] For each rack: **Stock intake** → style → sizes and colours → quantities → **Save**. One style at a time.
- [ ] Items with an old sticker you want to keep using: either scan it into the intake (link it), or leave it for learn-on-scan at the till.
- [ ] Keep a paper tally per rack (pieces counted) to compare with **Unbranded → Stock report** afterwards.

## Labelling
- [ ] **Labels to print** → **Print on Zebra**, rack by rack. Stick labels on as they come out.
- [ ] **Mark these as printed** once each batch is on the clothes.
- [ ] Spot-check: scan ten random items at the till; each must come up at the right price.

## Switch-off
- [ ] First day on the new till only. Old stickers that do not scan: link them (manager approval). Untagged items: quick sale, then tag afterwards.
- [ ] End of day 1: **Shift report** and **Sales** show the Branded / Unbranded split. Check unbranded totals look right.
- [ ] After a week with no need for it, switch off the old POS. Keep its last report on file.
- [ ] Owner: review **Settings → Activity** (area Unbranded, and Manager approvals) weekly for the first month.
