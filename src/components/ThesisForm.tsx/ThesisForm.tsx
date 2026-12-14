'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

// Nota di tesi per una posizione: perché la possiedi, in due righe.
// Salvata in holdings.notes; è la tesi del team per quel titolo.
export default function ThesisForm({ holdingId, ticker, initial }: { holdingId: string; ticker: string; initial: string | null }) {
  const [note, setNote] = useState(initial ?? '');
  const [message, setMessage] = useState('');
  const supabase = createClient();

  async function save() {
    const { error } = await supabase.from('holdings').update({ notes: note.trim() || null }).eq('id', holdingId);
    setMessage(error ? `Errore: ${error.message}` : 'Tesi salvata.');
  }

  return (
    <div>
      <h3>{ticker}</h3>
      <textarea
        placeholder={`Perché possiedi ${ticker}? (tesi del team, due righe)`}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        style={{ width: '100%' }}
      />
      <button type="button" onClick={save}>Salva tesi</button>
      {message && <span> {message}</span>}
    </div>
  );
}
