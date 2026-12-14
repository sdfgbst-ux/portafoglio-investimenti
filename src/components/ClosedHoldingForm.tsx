'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
export default function ClosedHoldingForm() {
  const [ticker, setTicker] = useState('');
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [averagePrice, setAveragePrice] = useState('');
  const [sellPrice, setSellPrice] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [sellDate, setSellDate] = useState('');
  const [dividendsReceived, setDividendsReceived] = useState('');
  const [message, setMessage] = useState('');
  const supabase = createClient();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setMessage('Effettua il login.'); return; }
    const { error } = await supabase.from('closed_holdings').insert({ user_id: user.id, ticker: ticker.trim().toUpperCase(), name, quantity: Number(quantity), average_price: Number(averagePrice), sell_price: Number(sellPrice), currency, purchase_date: purchaseDate || null, sell_date: sellDate || null, dividends_received: dividendsReceived ? Number(dividendsReceived) : 0 });
    setMessage(error ? `Errore: ${error.message}` : 'Posizione passata salvata.');
  }
  return (
    <form onSubmit={submit} className="card">
      <h3>Salva una posizione passata (venduta)</h3>
      <input placeholder="Ticker (es. PST.MI)" value={ticker} onChange={(e) => setTicker(e.target.value)} required />
      <input placeholder="Nome (es. Poste Italiane)" value={name} onChange={(e) => setName(e.target.value)} required />
      <input placeholder="Quantità" type="number" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
      <input placeholder="Prezzo medio di acquisto" type="number" step="any" value={averagePrice} onChange={(e) => setAveragePrice(e.target.value)} required />
      <input placeholder="Prezzo di vendita" type="number" step="any" value={sellPrice} onChange={(e) => setSellPrice(e.target.value)} required />
      <select value={currency} onChange={(e) => setCurrency(e.target.value)}><option value="EUR">EUR</option><option value="USD">USD</option><option value="GBP">GBP</option><option value="CHF">CHF</option></select>
      <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
      <input type="date" value={sellDate} onChange={(e) => setSellDate(e.target.value)} />
      <input placeholder="Dividendi incassati sulla posizione (opzionale)" type="number" step="any" value={dividendsReceived} onChange={(e) => setDividendsReceived(e.target.value)} />
      <button type="submit">Salva posizione passata</button>
      {message && <p>{message}</p>}
    </form>
  );
}
