'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

// Soglie dei guardrail di costruzione del portafoglio, salvate in profiles.
// Predefinite: peso max per posizione 25%, per settore 40%, rendimento minimo 2%.
export default function GuardrailsForm({ current }: { current: { maxPositionWeight: number; maxSectorWeight: number; minYield: number } }) {
  const [maxPosition, setMaxPosition] = useState(String(current.maxPositionWeight));
  const [maxSector, setMaxSector] = useState(String(current.maxSectorWeight));
  const [minYield, setMinYield] = useState(String(current.minYield));
  const [message, setMessage] = useState('');
  const supabase = createClient();

  async function save() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setMessage('Effettua il login.'); return; }
    const { error } = await supabase.from('profiles').update({
      max_position_weight: Number(maxPosition),
      max_sector_weight: Number(maxSector),
      min_yield: Number(minYield),
    }).eq('id', user.id);
    setMessage(error ? `Errore: ${error.message}` : 'Guardrail salvati.');
    if (!error) window.location.reload();
  }

  return (
    <span>
      <label>Peso max posizione % <input type="number" step="any" value={maxPosition} onChange={(e) => setMaxPosition(e.target.value)} /></label>{' '}
      <label>Peso max settore % <input type="number" step="any" value={maxSector} onChange={(e) => setMaxSector(e.target.value)} /></label>{' '}
      <label>Rendimento minimo % <input type="number" step="any" value={minYield} onChange={(e) => setMinYield(e.target.value)} /></label>{' '}
      <button type="button" onClick={save}>Salva guardrail</button>
      {message && <span> {message}</span>}
    </span>
  );
}
