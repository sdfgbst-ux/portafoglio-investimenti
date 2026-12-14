'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type Holding = { id: string; ticker: string; quantity: number; average_price: number; target_allocation?: number | null; sector?: string | null };

export default function HoldingActions({ holding }: { holding: Holding }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [quantity, setQuantity] = useState(String(holding.quantity));
  const [averagePrice, setAveragePrice] = useState(String(holding.average_price));
  const [targetAllocation, setTargetAllocation] = useState(holding.target_allocation !== null && holding.target_allocation !== undefined ? String(holding.target_allocation) : '');
  const [sector, setSector] = useState(holding.sector ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSave() {
    setBusy(true);
    setError('');
    const supabase = createClient();
    const target = targetAllocation === '' ? null : Number(targetAllocation);
    if (target !== null && (Number.isNaN(target) || target < 0 || target > 100)) { setError('Obiettivo di allocazione tra 0 e 100%.'); setBusy(false); return; }
    const { error } = await supabase.from('holdings').update({ quantity: Number(quantity), average_price: Number(averagePrice), target_allocation: target, sector: sector.trim() || null }).eq('id', holding.id);
    if (error) { setError(error.message); setBusy(false); return; }
    window.location.reload();
  }

  async function onDelete() {
    setBusy(true);
    setError('');
    const supabase = createClient();
    const { error } = await supabase.from('holdings').delete().eq('id', holding.id);
    if (error) { setError(error.message); setBusy(false); setConfirming(false); return; }
    window.location.reload();
  }

  if (editing) {
    return (
      <span>
        <label>Quantita <input type="number" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>{' '}
        <label>Prezzo medio <input type="number" step="any" value={averagePrice} onChange={(e) => setAveragePrice(e.target.value)} /></label>{' '}
        <label>Obiettivo allocazione % <input type="number" step="any" value={targetAllocation} onChange={(e) => setTargetAllocation(e.target.value)} placeholder="es. 25" /></label>{' '}
        <label>Settore <input type="text" value={sector} onChange={(e) => setSector(e.target.value)} placeholder="es. Banche" /></label>{' '}
        <button type="button" onClick={onSave} disabled={busy}>Salva</button>{' '}
        <button type="button" onClick={() => setEditing(false)}>Annulla</button>
        {error ? <span style={{ color: 'red' }}>{error}</span> : null}
      </span>
    );
  }
  if (confirming) {
    return (
      <span>
        Eliminare {holding.ticker}? Verranno eliminati anche dividendi e scenari collegati.{' '}
        <button type="button" onClick={onDelete} disabled={busy}>Conferma</button>{' '}
        <button type="button" onClick={() => setConfirming(false)}>Annulla</button>
        {error ? <span style={{ color: 'red' }}>{error}</span> : null}
      </span>
    );
  }
  return (
    <span>
      <button type="button" onClick={() => setEditing(true)}>Modifica</button>{' '}
      <button type="button" onClick={() => setConfirming(true)} disabled={busy}>Elimina</button>
      {error ? <span style={{ color: 'red' }}>{error}</span> : null}
    </span>
  );
}
