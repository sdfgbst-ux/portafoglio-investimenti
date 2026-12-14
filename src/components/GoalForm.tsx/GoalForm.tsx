'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

// Crea un obiettivo: valore del portafoglio o dividendo annuo da raggiungere
// entro una data. Il versamento mensile richiesto è calcolato dall'app.
export default function GoalForm() {
  const [type, setType] = useState<'valore' | 'dividendo'>('valore');
  const [target, setTarget] = useState('');
  const [date, setDate] = useState('');
  const [message, setMessage] = useState('');
  const supabase = createClient();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setMessage('Effettua il login.'); return; }
    const { error } = await supabase.from('goals').insert({
      user_id: user.id,
      type,
      target_value: Number(target),
      target_date: date || null,
    });
    setMessage(error ? `Errore: ${error.message}` : 'Obiettivo creato.');
    if (!error) window.location.reload();
  }

  return (
    <form onSubmit={submit} className="card">
      <h2>Nuovo obiettivo</h2>
      <select value={type} onChange={(e) => setType(e.target.value as 'valore' | 'dividendo')}>
        <option value="valore">Valore del portafoglio (€)</option>
        <option value="dividendo">Dividendo annuo (€/anno)</option>
      </select>
      <input placeholder="Obiettivo (es. 50000)" type="number" step="any" value={target} onChange={(e) => setTarget(e.target.value)} required />
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <button type="submit">Crea obiettivo</button>
      {message && <p>{message}</p>}
    </form>
  );
}
