'use client';
import { useState } from 'react';

export default function RefreshButton() {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function onRefresh() {
    setBusy(true);
    setMessage('Aggiornamento prezzi in corso...');
    try {
      const res = await fetch('/api/refresh');
      const data = await res.json();
      if (data && data.ok) {
        setMessage(`Prezzi aggiornati: ${data.prices_updated} su ${data.holdings_checked} posizioni`);
      } else {
        setMessage('Aggiornamento non riuscito.');
      }
    } catch {
      setMessage('Aggiornamento non riuscito.');
    }
    setTimeout(() => window.location.reload(), 1500);
  }
  return (
    <span>
      <button type="button" onClick={onRefresh} disabled={busy}>Aggiorna prezzi adesso</button>
      {message ? <span> {message}</span> : null}
    </span>
  );
}
