import { cookies } from 'next/headers';

export type Theme = 'light' | 'dark';

// テーマはserverで決めて<html data-theme>に出す（初期のちらつきとhydrationの不一致を避ける）。
export async function currentTheme(): Promise<Theme> {
  const value = (await cookies()).get('theme')?.value;
  return value === 'dark' ? 'dark' : 'light';
}
