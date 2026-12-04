import DrawerKick from './DrawerKick';

export const metadata = { title: 'Cash drawer', robots: { index: false, follow: false } };

// Printed to the receipt printer to open the cash drawer: the printer's driver is set to open the drawer when
// it prints. The page is as short as the printer allows, so it uses almost no paper.
export default function Drawer() {
  return <DrawerKick />;
}
