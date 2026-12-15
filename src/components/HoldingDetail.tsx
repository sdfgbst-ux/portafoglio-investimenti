'use client';
import { formatMoney, formatPct } from '@/lib/format';
import { qualityVerdictClass } from '@/lib/state-color';
import ScenarioForm from '@/components/ScenarioForm';
import ThesisForm from '@/components/ThesisForm';
import DeleteButton from '@/components/DeleteButton';
import type { DividendQuality } from '@/lib/dividend-quality';

// Dettaglio di una posizione, mostrato dentro la riga espansa della tabella
// Posizioni. Usa solo i dati già caricati dalla pagina (scenari, dividendi,
// tesi, qualità): nessun nuovo fetch qui. ScenarioForm ricarica i propri
// scenari come già faceva nella sezione dedicata, ora spostata qui dentro.

export type HoldingScenario = {
  id: string;
  scenario: string;
  target_price: number | null;
  target_currency: string | null;
  probability: number | null;
  source: string | null;
};

export type HoldingDividend = {
  id: string;
  amount: number;
  currency: string;
  payment_date: string;
};

export type HoldingDetailData = {
  holdingId: string;
  ticker: string;
  name: string | null;
  currency: string;
  currentPrice: number | null;
  notes: string | null;
  scenarios: HoldingScenario[];
  dividends: HoldingDividend[];
  quality: DividendQuality | null;
};

export default function HoldingDetail({ detail }: { detail: HoldingDetailData }) {
  const expected = detail.scenarios.reduce((sum, s) => sum + Number(s.target_price ?? 0) * Number(s.probability ?? 0), 0);
  const expectedCurrency = detail.scenarios[0]?.target_currency ?? detail.currency;
  const totalsByCurrency = new Map<string, number>();
  for (const d of detail.dividends) {
    totalsByCurrency.set(d.currency, (totalsByCurrency.get(d.currency) ?? 0) + Number(d.amount ?? 0));
  }
  const q = detail.quality;

  return (
    <div style={{ width: '100%' }}>
      <h3>{detail.ticker} — {detail.name ?? 'n.d.'}</h3>
      <h4>Qualità del dividendo</h4>
      {q == null || q.score == null ? (
        <p>Qualità dividendo: n.d. — {q?.verdict ?? 'n.d.'}</p>
      ) : (
        <>
          <p><strong>{q.score.toFixed(0)} / 100 — <span className={qualityVerdictClass(q.verdict)}>{q.verdict}</span></strong></p>
          <ul>
            {q.components.map((c) => (
              <li key={c.label}>{c.label}: {c.value}{c.points != null ? ` (${c.points}/${c.maxPoints} pt)` : ''}</li>
            ))}
          </ul>
        </>
      )}
      <h4>Scenari</h4>
      {detail.scenarios.length === 0 ? (
        <p className="small">Nessuno scenario per questo titolo.</p>
      ) : (
        <>
          <table className="mbb">
            <thead><tr><th>Scenario</th><th className="num">Prezzo target</th><th className="num">Probabilità</th><th>Fonte</th><th></th></tr></thead>
            <tbody>
              {detail.scenarios.map((s) => (
                <tr key={s.id}>
                  <td>{s.scenario}</td>
                  <td className="num">{formatMoney(Number(s.target_price ?? 0), s.target_currency ?? detail.currency)}</td>
                  <td className="num">{formatPct(Number(s.probability ?? 0))}</td>
                  <td>{s.source ?? '—'}</td>
                  <td><DeleteButton table="scenarios" id={s.id} label={s.scenario ?? 'scenario'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>Valore atteso: {formatMoney(expected, expectedCurrency)}</p>
        </>
      )}
      <ScenarioForm holdingId={detail.holdingId} currentPrice={detail.currentPrice} currency={detail.currency} />
      <h4>Dividendi ricevuti</h4>
      {detail.dividends.length === 0 ? (
        <p className="small">Nessun dividendo ricevuto per questo titolo.</p>
      ) : (
        <>
          <table className="mbb">
            <thead><tr><th>Data pagamento</th><th className="num">Importo</th></tr></thead>
            <tbody>
              {detail.dividends.map((d) => (
                <tr key={d.id}>
                  <td>{new Date(d.payment_date).toLocaleDateString('it-IT')}</td>
                  <td className="num">{formatMoney(Number(d.amount ?? 0), d.currency ?? detail.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>Totale ricevuto: {[...totalsByCurrency.entries()].map(([cur, tot]) => formatMoney(tot, cur)).join(' + ')}</p>
        </>
      )}
      <h4>Nota di tesi</h4>
      <ThesisForm holdingId={detail.holdingId} ticker={detail.ticker} initial={detail.notes} />
    </div>
  );
}
