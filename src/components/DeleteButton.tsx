'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export default function DeleteButton({ table, id, label }: { table: string; id: string; label: string }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function onDelete() {
    if (!window.confirm(`Eliminare ${label}?`)) return;
    setBusy(true);
    setError('');
    const supabase = createClient();
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) { setError(error.message); setBusy(false); return; }
    window.location.reload();
  }
  return (
    <span>
      {error ? <span style={{ color: 'red' }}>{error} </span> : null}
      <button type="button" onClick={onDelete} disabled={busy}>Elimina</button>
    </span>
  );
}
