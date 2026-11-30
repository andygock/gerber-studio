import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Gerber Studio (Alpha)',
  description: 'Gerber import, preview and SVG/DXF/PDF export workspace.',
};

// Global tokens/reset load once here; component styling stays in CSS Modules.
// The document language also supplies the locale context for assistive technology.
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-AU">
      <body>{children}</body>
    </html>
  );
}
