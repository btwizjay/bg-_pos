import { getUser } from '@/lib/auth';

// A CSV with the columns the import reads and two example rows, to fill in with Excel.
export async function GET() {
  const user = await getUser();
  if (!user || user.role !== 'OWNER') return new Response('Not allowed', { status: 403 });
  const csv = [
    'name,brand,category,size,colour,sku,barcode,price,cost,stock',
    'Oversized Tee,BGD,Tees,M,Black,,,7990,3200,6',
    'Oversized Tee,BGD,Tees,L,Black,,,7990,3200,4',
  ].join('\r\n');
  return new Response(`﻿${csv}\r\n`, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="products-template.csv"' },
  });
}
