/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // qz-tray (the till's cash drawer) tries an optional add-on, lna, inside a try/catch; it is not needed.
  webpack(config) {
    config.resolve.fallback = { ...(config.resolve.fallback || {}), lna: false };
    return config;
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      { source: '/admin/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      // The signage video is large: browsers keep it for a day instead of downloading it again on each reload.
      { source: '/signage/video.mp4', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }] },
    ];
  },
};
export default nextConfig;
