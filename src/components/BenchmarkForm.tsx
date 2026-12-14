'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { BENCHMARKS } from '@/lib/benchmarks';

// Scelta del benchmark di confronto per il grafico Andamento.
// Salvata in profiles.benchmark; il grafico e il confronto a 90 giorni usano quella scelta.
export default function BenchmarkForm({ current }: { current: string }) {
  const [value, setValue] = useState(current);
  const [message, setMessage] = useState('');
  const supabase = createClient();

  async function save() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setMessage('Effettua il login.'); return; }
    const { error } = await supabase.from('profiles').update({ benchmark: value }).eq('id', user.id);
    setMessage(error ? `Errore: ${error.message}` : 'Benchmark salvato.');
    if (!error) window.location.reload();
  }

  return (
    <span>
      <label>
        Benchmark:{' '}
        <select value={value} onChange={(e) => setValue(e.target.value)}>
          {Object.entries(BENCHMARKS).map(([symbol, name]) => (
            <option key={symbol} value={symbol}>{name}</option>
          ))}
        </select>
      </label>{' '}
      <button type="button" onClick={save}>Salva</button>
      {message && <span> {message}</span>}
    </span>
  );
}
