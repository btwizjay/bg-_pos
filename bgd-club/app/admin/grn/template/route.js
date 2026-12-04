import { getUser } from '@/lib/auth';

// A CSV with the columns a GRN reads, and two example lines (one received in full, one short).
export async function GET() {
  const user = await getUser();
  if (!user || user.role !== 'OWNER') return new Response('Not allowed', { status: 403 });
  const csv = [
    'name,brand,category,size,colour,sku,barcode,invoiced,received,cost,price',
    'AVI-MEN ELITE-XV1105-BLACK,AVI,,02,BLACK,XV1105-02,,2,2,2799.30,3999',
    'AVI-MEN ELITE-XV1105-BLACK,AVI,,03,BLACK,XV1105-03,,4,3,2799.30,3999',
  ].join('\r\n');
  return new Response(`﻿${csv}\r\n`, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="grn-lines-template.csv"' },
  });
}
