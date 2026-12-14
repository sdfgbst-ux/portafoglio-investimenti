'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

// Eliminazione con conferma in pagina (due tocchi), senza la finestra di
// conferma del browser: funziona ovunque, anche dove window.confirm non
// è disponibile o viene chiusa automaticamente.
export default function DeleteButton({ table, id, label }: { table: string; id: string; label: string }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function onDelete() {
    setBusy(true);
    setError('');
    const supabase = createClient();
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) { setError(error.message); setBusy(false); setConfirming(false); return; }
    window.location.reload();
  }
  return (
    <span>
      {error ? <span style={{ color: 'red' }}>{error} </span> : null}
      {!confirming ? (
        <button type="button" onClick={() => setConfirming(true)} disabled={busy}>Elimina</button>
      ) : (
        <span>
          <span>Eliminare {label}? </span>
          <button type="button" onClick={onDelete} disabled={busy}>Conferma</button>{' '}
          <button type="button" onClick={() => setConfirming(false)} disabled={busy}>Annulla</button>
        </span>
      )}
    </span>
  );
}
