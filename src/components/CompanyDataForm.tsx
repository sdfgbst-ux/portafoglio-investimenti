'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export default function CompanyDataForm({ ticker, currency }: { ticker: string; currency: string }) {
  const [fcf, setFcf] = useState('');
  const [eps, setEps] = useState('');
  const [debt, setDebt] = useState('');
  const [target, setTarget] = useState('');
  const [analysts, setAnalysts] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  function num(v: string) { return v === '' ? null : Number(v); }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    const supabase = createClient();
    const { error: delErr } = await supabase.from('company_data').delete().eq('ticker', ticker);
    if (delErr) { setMessage(delErr.message); setBusy(false); return; }
    const { error } = await supabase.from('company_data').insert({
      ticker,
      name: ticker,
      fcf: num(fcf),
      fcf_currency: currency,
      eps: num(eps),
      eps_currency: currency,
      total_debt: num(debt),
      debt_currency: currency,
      consensus_target: num(target),
      consensus_target_currency: currency,
      consensus_analysts: analysts === '' ? null : Number(analysts),
      source_name: sourceName,
      source_url: sourceUrl === '' ? null : sourceUrl,
      verified_at: new Date().toISOString(),
    });
    if (error) { setMessage(error.message); setBusy(false); return; }
    setMessage('Dati compagnia salvati.');
    window.location.reload();
  }

  return (
    <form onSubmit={onSave}>
      <strong>Dati compagnia {ticker}</strong>{' '}
      <label>FCF <input type="number" step="any" value={fcf} onChange={(e) => setFcf(e.target.value)} /></label>{' '}
      <label>EPS <input type="number" step="any" value={eps} onChange={(e) => setEps(e.target.value)} /></label>{' '}
      <label>Debito totale <input type="number" step="any" value={debt} onChange={(e) => setDebt(e.target.value)} /></label>{' '}
      <label>Target consenso <input type="number" step="any" value={target} onChange={(e) => setTarget(e.target.value)} /></label>{' '}
      <label>N. analisti consenso <input type="number" step="1" value={analysts} onChange={(e) => setAnalysts(e.target.value)} /></label>{' '}
      <label>Fonte <input value={sourceName} onChange={(e) => setSourceName(e.target.value)} required placeholder="es. comunicato IR" /></label>{' '}
      <label>URL fonte <input type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} /></label>{' '}
      <button type="submit" disabled={busy}>Salva dati compagnia</button>
      {message ? <span>{message}</span> : null}
    </form>
  );
}
