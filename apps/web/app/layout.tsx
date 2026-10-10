import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Gerber Studio',
  description: 'Gerber import, preview and SVG/DXF export workspace.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-AU">
      <body>{children}</body>
    </html>
  );
}
