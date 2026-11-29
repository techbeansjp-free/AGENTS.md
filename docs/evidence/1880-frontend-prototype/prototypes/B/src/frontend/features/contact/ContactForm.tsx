'use client';
import { useActionState, useEffect, useRef, useState, type FormEvent } from 'react';
import { Form } from 'react-aria-components';
import { Button } from '@/frontend/ui/Button/Button';
import { Checkbox } from '@/frontend/ui/Checkbox/Checkbox';
import { DateField } from '@/frontend/ui/DateField/DateField';
import { Select } from '@/frontend/ui/Select/Select';
import { TextField } from '@/frontend/ui/TextField/TextField';
import { submitContact, type ContactState } from './actions';
import { CATEGORIES, validateContact, validateEmail, type ContactErrors } from './validation';
import styles from './ContactForm.module.scss';

export function ContactForm() {
  const [state, action, pending] = useActionState<ContactState, FormData>(submitContact, { status: 'idle' });
  const [errors, setErrors] = useState<ContactErrors>({});
  const [summary, setSummary] = useState('');
  const [focusTick, setFocusTick] = useState(0);
  const [values, setValues] = useState({ name: '', email: '', category: '', agree: false });
  const formRef = useRef<HTMLFormElement>(null);

  // 誤りを示した後、最初の誤りの項目へfocusを移す。
  useEffect(() => {
    if (!focusTick) return;
    const root = formRef.current?.querySelector('[data-invalid]');
    const target = root?.matches('input,button') ? root : root?.querySelector<HTMLElement>('input:not([type=hidden]),button,[role=spinbutton]');
    (target as HTMLElement | null | undefined)?.focus();
  }, [focusTick]);

  // serverの結果を項目の誤りと通知に反映する。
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

  return (
    <Form ref={formRef} action={action} onSubmit={onSubmit} validationBehavior="aria" className={styles.form}>
      <div role="alert" className={styles.summary}>{summary}</div>
      <TextField name="name" label="氏名" isRequired autoComplete="name" value={values.name}
        onChange={(name) => setValues((v) => ({ ...v, name }))} isInvalid={Boolean(errors.name)} errorMessage={errors.name} />
      <TextField name="email" type="email" label="メールアドレス" isRequired autoComplete="email" value={values.email}
        onChange={(email) => setValues((v) => ({ ...v, email }))}
        onBlur={() => setErrors((er) => ({ ...er, email: values.email ? validateEmail(values.email) : er.email }))}
        isInvalid={Boolean(errors.email)} errorMessage={errors.email} description="返信に使います" />
      <Select name="category" label="お問い合わせ種別" isRequired options={CATEGORIES} placeholder="選んでください"
        selectedKey={values.category || null} onSelectionChange={(k) => setValues((v) => ({ ...v, category: String(k ?? '') }))}
        isInvalid={Boolean(errors.category)} errorMessage={errors.category} />
      <DateField name="date" label="希望日" description="任意。年・月・日を入力します" />
      <Checkbox name="agree" isSelected={values.agree} onChange={(agree) => setValues((v) => ({ ...v, agree }))} errorMessage={errors.agree}>
        利用規約に同意する
      </Checkbox>
      <Button type="submit" isPending={pending}>送信</Button>
      <div role="status" className={styles.status}>{state.status === 'ok' ? '送信しました。担当者から連絡します。' : ''}</div>
    </Form>
  );
}
