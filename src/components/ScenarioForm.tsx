'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { expectedTarget, upsideDownside } from '@/lib/calculations';

// Scenari bear / base / bull con probabilità e target price.
// Il valore atteso ponderato e l'upside/downside sono calcolati in pagina,
// nella valuta del target (di norma uguale alla valuta della posizione).
export default function ScenarioForm({ holdingId, currentPrice, currency }: { holdingId: string; currentPrice: number | null; currency: string }) {
  const [scenarios, setScenarios] = useState([
    { scenario: 'bear' as const, targetPrice: '', probability: '0.25' },
    { scenario: 'base' as const, targetPrice: '', probability: '0.50' },
    { scenario: 'bull' as const, targetPrice: '', probability: '0.25' },
  ]);
  const [message, setMessage] = useState('');
  const supabase = createClient();

  useEffect(() => {
    async function load() {
      const { data } = await supabase.from('scenarios').select('scenario, target_price, probability').eq('holding_id', holdingId);
      if (!data) return;
      setScenarios((prev) => prev.map((s) => {
        const found = data.find((d: any) => d.scenario === s.scenario);
        return found ? { ...s, targetPrice: String(found.target_price ?? ''), probability: String(found.probability ?? s.probability) } : s;
      }));
    }
    load();
  }, [holdingId]);

  const parsed = scenarios.filter((s) => s.targetPrice !== '').map((s) => ({ scenario: s.scenario, targetPrice: Number(s.targetPrice), probability: Number(s.probability) }));
  const expected = expectedTarget(parsed);

  async function save() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setMessage('Effettua il login.'); return; }
    for (const s of parsed) {
      await supabase.from('scenarios').upsert({ user_id: user.id, holding_id: holdingId, scenario: s.scenario, target_price: s.targetPrice, target_currency: currency, probability: s.probability, source: 'Modello interno / consenso analisti (citare la fonte)' }, { onConflict: 'holding_id,scenario' });
    }
    setMessage('Scenari salvati.');
  }

  return (
    <div className="card">
      <h2>Scenari price target ({currency})</h2>
      {scenarios.map((s, i) => (
        <div key={s.scenario}>
          <strong>{s.scenario}</strong>{' '}
          <input placeholder="Target" type="number" step="any" value={s.targetPrice} onChange={(e) => { const next = [...scenarios]; next[i] = { ...next[i], targetPrice: e.target.value }; setScenarios(next); }} />
          <input placeholder="Probabilità (0-1)" type="number" step="0.01" min="0" max="1" value={s.probability} onChange={(e) => { const next = [...scenarios]; next[i] = { ...next[i], probability: e.target.value }; setScenarios(next); }} />
          <span>{upsideDownside(currentPrice, Number(s.targetPrice) ?? 0) !== null ? `${((upsideDownside(currentPrice, Number(s.targetPrice) ?? 0) as number) * 100).toFixed(1)} %` : 'n.d.'}</span>
        </div>
      ))}
      <p>Valore atteso ponderato: {expected !== null ? `${expected.toFixed(2)} ${currency}` : 'n.d.'}</p>
      <button onClick={save}>Salva scenari</button>
      {message && <p>{message}</p>}
    </div>
  );
}
