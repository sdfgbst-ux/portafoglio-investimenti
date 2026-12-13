import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Portafoglio Investimenti',
  description: 'Gestione portafoglio multi-utente: posizioni, dividendi, scenari, notizie e dati di compagnia da fonti verificate.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it">
      <body>
        <header style={{ padding: '16px 24px', borderBottom: '1px solid #ddd' }}>
          <strong>Portafoglio Investimenti</strong>
          <span style={{ marginLeft: 12, color: '#666' }}>Contenuto informativo, non consulenza finanziaria.</span>
        </header>
        <main style={{ maxWidth: 1100, margin: '0 auto', padding: 24 }}>{children}</main>
      </body>
    </html>
  );
}
