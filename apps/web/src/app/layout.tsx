import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ArbitrageAuto Dashboard',
  description: 'Shadow-first funding arbitrage control plane',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body>
        <header className="header">
          <strong>ArbitrageAuto</strong>
          <span className="badge">SHADOW</span>
        </header>
        <main className="main">{children}</main>
      </body>
    </html>
  );
}
