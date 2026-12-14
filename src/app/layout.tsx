import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Portafoglio',
  description: 'Gestione portafoglio multi-utente: posizioni, dividendi, scenari, notizie e dati di confronto con l\'indice.',
  appleWebApp: { capable: true, title: 'Portafoglio', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#0b2a4a',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it">
      <body>
        <header className="site-header"><div className="site-header-inner"><strong>Portafoglio Investimenti</strong><span>Contenuto informativo, non consulenza finanziaria.</span></div></header>
        {children}
      </body>
    </html>
  );
}
