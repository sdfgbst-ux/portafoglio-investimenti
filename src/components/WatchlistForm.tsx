'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { AMBIGUOUS_TICKERS } from '@/lib/sources';
import TickerSearch from '@/components/TickerSearch';

export default function WatchlistForm() {
  const [ticker, setTicker] = useState('');
  const [name, setName] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [message, setMessage] = useState('');
  const supabase = createClient();
  const warning = AMBIGUOUS_TICKERS[ticker.trim().toUpperCase()];
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMessage('');
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setMessage('Devi essere autenticato.'); return; }
    const { error } = await supabase.from('watchlist').insert({ user_id: user.id, ticker: ticker.trim().toUpperCase(), name: name.trim() || null, target_price: targetPrice ? Number(targetPrice) : null });
    if (error) { setMessage(`Errore: ${error.message}`); return; }
    setMessage('Titolo aggiunto alla watchlist.');
    setTicker('');
    setName('');
    setTargetPrice('');
    setTimeout(() => window.location.reload(), 1000);
  }
  return (
    <form onSubmit={onSubmit} className="card">
      <h2>Aggiungi titolo da seguire</h2>
      <TickerSearch onSelect={(pick) => { setTicker(pick.symbol); setName(pick.name); }} />
      {warning && <p className="warning">{warning}</p>}
      <label>Ticker<input required value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} placeholder="MSFT" /></label>
      <label>Nome (facoltativo)<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Microsoft" /></label>
      <label>Prezzo obiettivo d&apos;acquisto (facoltativo)<input type="number" step="any" value={targetPrice} onChange={(e) => setTargetPrice(e.target.value)} placeholder="es. 380" /></label>
      <button type="submit">Aggiungi alla watchlist</button>
      {message && <p>{message}</p>}
    </form>
  );
}
