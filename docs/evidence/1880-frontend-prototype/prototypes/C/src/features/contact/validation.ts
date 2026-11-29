// お問い合わせの入力の規則（clientとserverで共有する）。
export type ContactField = 'name' | 'email' | 'category' | 'agree';
export type ContactErrors = Partial<Record<ContactField, string>>;
export const CATEGORIES = [
  { id: 'product', label: '製品について' },
  { id: 'quote', label: '見積の依頼' },
  { id: 'other', label: 'その他' },
];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(v: string): string | undefined {
  if (!v.trim()) return 'メールアドレスを入力してください';
  if (!EMAIL.test(v)) return 'メールアドレスの形式が正しくありません（例：taro@example.com）';
  return undefined;
}

export function validateContact(v: { name: string; email: string; category: string; agree: boolean }): ContactErrors {
  const e: ContactErrors = {};
  if (!v.name.trim()) e.name = '氏名を入力してください';
  const email = validateEmail(v.email);
  if (email) e.email = email;
  if (!CATEGORIES.some((c) => c.id === v.category)) e.category = 'お問い合わせ種別を選んでください';
  if (!v.agree) e.agree = '利用規約への同意が必要です';
  return e;
}
