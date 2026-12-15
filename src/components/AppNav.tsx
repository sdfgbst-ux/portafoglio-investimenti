'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import SignOutButton from '@/components/SignOutButton';

const TABS = [
  { href: '/', label: 'Panoramica' },
  { href: '/posizioni', label: 'Posizioni' },
  { href: '/analisi', label: 'Analisi' },
  { href: '/dividendi', label: 'Dividendi' },
  { href: '/fiscalita', label: 'Fiscalità' },
  { href: '/strumenti', label: 'Strumenti' },
];

export default function AppNav({ email, isAdmin }: { email: string; isAdmin: boolean }) {
  const pathname = usePathname();
  return (
    <>
      <p className="subtitle">
        {email}{' '}
        {isAdmin && (<>· Amministratore · <Link href="/admin">Amministrazione</Link></>)}{' '}
        <SignOutButton />
      </p>
      <nav className="app-tabs" aria-label="Schermate del portafoglio">
        {TABS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className={pathname === t.href ? 'active' : ''}
            aria-current={pathname === t.href ? 'page' : undefined}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <p className="app-links">
        <Link href="/report">Report PDF</Link>{' · '}
        <Link href="/dossier">Dossier fiscale</Link>{' · '}
        <Link href="/backtest">Track record del metodo</Link>
      </p>
      <nav className="app-tabs-bottom" aria-label="Schermate del portafoglio">
        {TABS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className={pathname === t.href ? 'active' : ''}
            aria-current={pathname === t.href ? 'page' : undefined}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
