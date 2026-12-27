import type { Metadata, Viewport } from 'next';
import './globals.css';
import './motorsport.css';
import './workshop.css';

export const metadata: Metadata = {
  title: 'EXTREME DRIVE — 3D Open World Racing & Car Combat',
  description:
    'AAA 3D driving game featuring a 9-biome open world, multiplayer racing, and Smash & Crash car combat.',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'EXTREME DRIVE',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#ecece8',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased bg-slate-950 text-white">{children}</body>
    </html>
  );
}
