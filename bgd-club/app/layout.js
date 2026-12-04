import localFont from 'next/font/local';
import { Major_Mono_Display } from 'next/font/google';
import './globals.css';

const poppins = localFont({
  src: [
    { path: './fonts/Poppins-Light.ttf', weight: '300', style: 'normal' },
    { path: './fonts/Poppins-Regular.ttf', weight: '400', style: 'normal' },
    { path: './fonts/Poppins-Medium.ttf', weight: '500', style: 'normal' },
    { path: './fonts/Poppins-Bold.ttf', weight: '700', style: 'normal' },
  ],
  variable: '--font-poppins',
  display: 'swap',
});

// The Launch Arc event typeface. Used only for the words Launch Arc (see app/LaunchArcText.js).
const launchArc = Major_Mono_Display({ weight: '400', subsets: ['latin'], variable: '--font-launch-arc', display: 'block' }); // block: never flash a fallback font before the glitch-in

export const metadata = {
  title: 'Branded Gallery Dept.',
  description: 'Branded Gallery Dept. members club',
};

export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#100F0D' };

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${poppins.variable} ${launchArc.variable}`}>
      <body>{children}</body>
    </html>
  );
}
