import { ContactForm } from '@/frontend/features/contact/ContactForm';
import styles from './page.module.scss';

export default function Home() {
  return (
    <main className={styles.main}>
      <h1>お問い合わせ</h1>
      <p>製品・見積についてのお問い合わせを受け付けています。2営業日以内に返信します。</p>
      <ContactForm />
    </main>
  );
}
