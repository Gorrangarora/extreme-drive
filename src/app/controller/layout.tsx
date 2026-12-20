import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'Extreme Pad — EXTREME DRIVE Mobile Emulator',
  description: 'Horizontal wireless gamepad & gyroscope emulator for EXTREME DRIVE.',
  manifest: '/controller-manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Extreme Pad',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export default function ControllerLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
