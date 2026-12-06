import { q } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { listCategories } from '@/lib/unbranded';
import UnbrandedTabs from '../UnbrandedTabs';
import IntakeForm from './IntakeForm';

export const metadata = { title: 'Stock intake | Branded Gallery Dept. Console' };
export const dynamic = 'force-dynamic';

// Managers: count unbranded stock into the console. ?style=ID opens an existing style; ?sizes=&colours= prefill
// the grid (after Duplicate style); ?alt=CODE links an old sticker scanned at the till to the item entered.
export default async function Intake({ searchParams }) {
  await requireUser('MANAGER');
  const sp = await searchParams;
  const [cats, { rows: styles }] = await Promise.all([
    listCategories(),
    q(`SELECT p.id, p.name, p.style_no, p.price, p.floor, c.name AS category FROM products p LEFT JOIN unbranded_categories c ON c.id = p.category_id
       WHERE p.kind = 'UNBRANDED' AND p.active ORDER BY p.style_no DESC LIMIT 500`),
  ]);
  const styleId = Number(sp.style) || null;
  let existing = [];
  if (styleId) {
    const { rows } = await q('SELECT size, colour, stock FROM product_variants WHERE product_id = $1 AND active ORDER BY id', [styleId]);
    existing = rows;
  }
  const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20);
  return (
    <>
      <UnbrandedTabs />
      <div className="page-head"><div><h1>Stock intake</h1><p>Choose the style (or create it), add its sizes and colours, type how many of each are here, then save. Labels are queued for printing.</p></div></div>
      <IntakeForm
        categories={cats.map((c) => ({ id: c.id, name: c.name, code: c.code }))}
        styles={styles.map((s) => ({ id: s.id, label: `${String(s.style_no).padStart(4, '0')} · ${s.name}${s.category ? ` · ${s.category}` : ''}`, price: Number(s.price) }))}
        initialStyle={styleId}
        existing={existing}
        presetSizes={list(sp.sizes)}
        presetColours={list(sp.colours)}
        altCode={String(sp.alt || '').trim().slice(0, 60)}
      />
    </>
  );
}
