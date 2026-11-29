'use client';
import { useActionState, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { submitContact, type ContactState } from './actions';
import { CATEGORIES, validateContact, validateEmail, type ContactErrors, type ContactField } from './validation';

const errorId = (f: ContactField) => `${f}-error`;

function FieldError({ field, errors }: { field: ContactField; errors: ContactErrors }) {
  return errors[field] ? <p id={errorId(field)} className="text-sm text-destructive">{errors[field]}</p> : null;
}

export function ContactForm() {
  const [state, action, pending] = useActionState<ContactState, FormData>(submitContact, { status: 'idle' });
  const [errors, setErrors] = useState<ContactErrors>({});
  const [summary, setSummary] = useState('');
  const [focusTick, setFocusTick] = useState(0);
  const [values, setValues] = useState({ name: '', email: '', category: '', agree: false });
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (focusTick) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusTick]);

  useEffect(() => {
    if (state.status === 'error') {
      setErrors(state.fieldErrors);
      setSummary(`${state.message}：${Object.values(state.fieldErrors).join('、')}`);
      setFocusTick((n) => n + 1);
    } else if (state.status === 'ok') {
      setErrors({});
      setSummary('');
    }
  }, [state]);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    const found = validateContact(values);
    if (Object.keys(found).length) {
      e.preventDefault();
      setErrors(found);
      setSummary(`入力内容に誤りがあります（${Object.keys(found).length}件）`);
      setFocusTick((n) => n + 1);
    }
  };
  const a11y = (f: ContactField, extra?: string) => ({
    'aria-invalid': errors[f] ? true : undefined,
    'aria-describedby': [extra, errors[f] ? errorId(f) : undefined].filter(Boolean).join(' ') || undefined,
  });

  return (
    <form ref={formRef} action={action} onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <div role="alert" className="empty:hidden rounded-lg border border-destructive p-4 text-destructive">{summary}</div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="name">氏名<span className="font-normal text-muted-foreground">（必須）</span></Label>
        <Input id="name" name="name" autoComplete="name" required value={values.name} onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))} {...a11y('name')} />
        <FieldError field="name" errors={errors} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="email">メールアドレス<span className="font-normal text-muted-foreground">（必須）</span></Label>
        <Input id="email" name="email" type="email" autoComplete="email" required value={values.email}
          onChange={(e) => setValues((v) => ({ ...v, email: e.target.value }))}
          onBlur={() => setErrors((er) => ({ ...er, email: values.email ? validateEmail(values.email) : er.email }))} {...a11y('email', 'email-description')} />
        <p id="email-description" className="text-sm text-muted-foreground">返信に使います</p>
        <FieldError field="email" errors={errors} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="category">お問い合わせ種別<span className="font-normal text-muted-foreground">（必須）</span></Label>
        <Select name="category" value={values.category} onValueChange={(category) => setValues((v) => ({ ...v, category }))}>
          <SelectTrigger id="category" className="w-full" {...a11y('category')}>
            <SelectValue placeholder="選んでください" />
          </SelectTrigger>
          <SelectContent>
            {CATEGORIES.map((c) => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <FieldError field="category" errors={errors} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="date">希望日</Label>
        <Input id="date" name="date" type="date" aria-describedby="date-description" />
        <p id="date-description" className="text-sm text-muted-foreground">任意。年・月・日を入力します</p>
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Checkbox id="agree" name="agree" checked={values.agree} onCheckedChange={(c) => setValues((v) => ({ ...v, agree: c === true }))} {...a11y('agree')} />
          <Label htmlFor="agree">利用規約に同意する</Label>
        </div>
        <FieldError field="agree" errors={errors} />
      </div>
      <Button type="submit" disabled={pending} className="self-start">送信</Button>
      <div role="status" className="font-bold text-success">{state.status === 'ok' ? '送信しました。担当者から連絡します。' : ''}</div>
    </form>
  );
}
