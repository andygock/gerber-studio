import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Gerber Studio',
  description: 'A local-first Gerber workspace for physically accurate artwork.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-AU">
      <body>{children}</body>
    </html>
  );
}
