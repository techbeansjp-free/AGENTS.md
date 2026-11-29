import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { currentTheme } from './theme';
import '@/frontend/design/generated/tokens.css';
import '@/frontend/design/styles/global.scss';

export const metadata: Metadata = { title: '出発点' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const theme = await currentTheme();
  return (
    <html lang="ja" data-theme={theme}>
      <body>{children}</body>
    </html>
  );
}
