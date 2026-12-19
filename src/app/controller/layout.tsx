import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'EXTREME DRIVE — Mobile Gaming Emulator',
  description: 'Wireless mobile console gamepad and telemetry HUD for EXTREME DRIVE.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export default function ControllerLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <>{children}</>;
}
