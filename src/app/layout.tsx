import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'EXTREME DRIVE — 3D Open World Racing & Car Combat',
  description:
    'AAA 3D browser driving game featuring a 9-biome open world, multiplayer racing, and Smash & Crash car combat.',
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
