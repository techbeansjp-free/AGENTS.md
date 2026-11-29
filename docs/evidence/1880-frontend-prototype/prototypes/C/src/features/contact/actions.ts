'use server';
import { validateContact, type ContactErrors } from './validation';

export type ContactState = { status: 'idle' } | { status: 'ok' } | { status: 'error'; message: string; fieldErrors: ContactErrors };

// 試作のserver処理：taken@example.comは登録済みとして拒否する（server errorの表示の確認用）。
export async function submitContact(_prev: ContactState, form: FormData): Promise<ContactState> {
  const values = {
    name: String(form.get('name') ?? ''),
    email: String(form.get('email') ?? ''),
    category: String(form.get('category') ?? ''),
    agree: form.get('agree') === 'on',
  };
  const fieldErrors = validateContact(values);
  if (Object.keys(fieldErrors).length) return { status: 'error', message: '入力内容に誤りがあります', fieldErrors };
  if (values.email.toLowerCase() === 'taken@example.com') {
    return { status: 'error', message: '送信できませんでした', fieldErrors: { email: 'このメールアドレスは登録済みです' } };
  }
  return { status: 'ok' };
}
