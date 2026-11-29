import { ContactForm } from '@/features/contact/ContactForm';

export default function Home() {
  return (
    <main className="mx-auto max-w-[var(--sys-size-content-narrow)] px-4 py-6 md:py-12">
      <h1 className="mb-4 text-xl font-bold">お問い合わせ</h1>
      <p className="mb-6">製品・見積についてのお問い合わせを受け付けています。2営業日以内に返信します。</p>
      <ContactForm />
    </main>
  );
}
