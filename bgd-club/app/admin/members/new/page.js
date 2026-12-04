import { redirect } from 'next/navigation';

// Registration moved to the full-screen counter flow at /register. Old links and bookmarks still work.
export default async function NewMember({ searchParams }) {
  const { phone } = await searchParams;
  redirect(phone ? `/register?phone=${encodeURIComponent(phone)}` : '/register');
}
