'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
export default function DividendForm({ holdingId, ticker }: { holdingId: string; ticker: string }) {
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [paymentDate, setPaymentDate] = useState('');
  const [message, setMessage] = useState('');
  const supabase = createClient();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setMessage('Effettua il login.'); return; }
    const { error } = await supabase.from('dividends').insert({ user_id: user.id, holding_id: holdingId, ticker, amount: Number(amount), currency, payment_date: paymentDate || new Date().toISOString().slice(0, 10) });
    setMessage(error ? `Errore: ${error.message}` : 'Dividendo registrato.');
  }
  return (
    <form onSubmit={submit} className="card">
      <h3>Registra dividendo — {ticker}</h3>
      <input placeholder="Importo" type="number" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} required />
      <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
        <option value="EUR">EUR</option><option value="USD">USD</option><option value="GBP">GBP</option><option value="CHF">CHF</option>
      </select>
      <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
      <button type="submit">Registra dividendo</button>
      {message && <p>{message}</p>}
    </form>
  );
}
