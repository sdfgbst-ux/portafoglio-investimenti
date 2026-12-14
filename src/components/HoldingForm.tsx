'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { AMBIGUOUS_TICKERS } from '@/lib/sources';
import TickerSearch from '@/components/TickerSearch';

// Modulo per aggiungere una posizione. La valuta è obbligatoria ed è
// quella della borsa di quotazione (EUR per Borsa Italiana, USD per NYSE...).
// Se il ticker è ambiguo (es. PST), mostra l'avviso e suggerisce il simbolo completo.
export default function HoldingForm({ initialTicker = '', initialName = '' }: { initialTicker?: string; initialName?: string }) {
  const [ticker, setTicker] = useState(initialTicker);
  const [name, setName] = useState(initialName);
  const [quantity, setQuantity] = useState('');
  const [averagePrice, setAveragePrice] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [message, setMessage] = useState('');
  const supabase = createClient();
  const warning = AMBIGUOUS_TICKERS[ticker.trim().toUpperCase()];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setMessage('Effettua il login.'); return; }
    const { error } = await supabase.from('holdings').insert({
      user_id: user.id, ticker: ticker.trim().toUpperCase(), name,
      quantity: Number(quantity), average_price: Number(averagePrice), currency,
    });
    setMessage(error ? `Errore: ${error.message}` : 'Posizione aggiunta. Il prezzo attuale resta n.d. finché non è verificato.');
  }

  return (
    <form onSubmit={submit} className="card">
      <h2>Aggiungi posizione</h2>
      <TickerSearch onSelect={(pick) => { setTicker(pick.symbol); setName(pick.name); }} />
      {warning && <p className="warning">{warning}</p>}
      <input placeholder="Ticker (es. PST.MI)" value={ticker} onChange={(e) => setTicker(e.target.value)} required />
      <input placeholder="Nome (es. Poste Italiane)" value={name} onChange={(e) => setName(e.target.value)} required />
      <input placeholder="Quantità" type="number" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
      <input placeholder="Prezzo medio" type="number" step="any" value={averagePrice} onChange={(e) => setAveragePrice(e.target.value)} required />
      <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
        <option value="EUR">EUR</option><option value="USD">USD</option><option value="GBP">GBP</option><option value="CHF">CHF</option>
      </select>
      <button type="submit">Aggiungi</button>
      {message && <p>{message}</p>}
    </form>
  );
}
