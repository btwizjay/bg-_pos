import { NextResponse } from 'next/server';
import { SESSION_COOKIE, verifySession } from './lib/session';

export async function middleware(req) {
  const { pathname } = req.nextUrl;
  const isProtected = pathname.startsWith('/register') || pathname.startsWith('/display') || pathname.startsWith('/visit') || pathname.startsWith('/pos') || (pathname.startsWith('/admin') && !pathname.startsWith('/admin/login'));
  if (isProtected) {
    const payload = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
    if (!payload) {
      const url = req.nextUrl.clone();
      url.pathname = '/admin/login';
      // Registration returns to where it started after signing in; the console always starts at the dashboard.
      url.search = pathname.startsWith('/register') ? '?next=/register' : pathname.startsWith('/display') ? '?next=/display' : pathname.startsWith('/visit') ? '?next=/visit' : pathname.startsWith('/pos') ? '?next=/pos' : '';
      return NextResponse.redirect(url);
    }
  }
  return NextResponse.next();
}

export const config = { matcher: ['/admin/:path*', '/register', '/register/:path*', '/display', '/visit', '/visit/:path*', '/pos', '/pos/:path*'] };
