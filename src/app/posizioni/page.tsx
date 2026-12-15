import Link from 'next/link';
import { formatMoney, formatPct } from '@/lib/format';
import { signClass } from '@/lib/state-color';
import AppNav from '@/components/AppNav';
import PositionsTable from '@/components/PositionsTable';
import AllocationChart from '@/components/AllocationChart';
import OrdersList from '@/components/OrdersList';
import HoldingForm from '@/components/HoldingForm';
import ClosedHoldingForm from '@/components/ClosedHoldingForm';
import DeleteButton from '@/components/DeleteButton';
import WatchlistForm from '@/components/WatchlistForm';
import {
  loadAuth,
  loadCore,
  loadFundamentalsData,
  loadRebalance,
  loadWatchlist,
  loadPositionsRows,
} from '@/lib/portfolio';

export default async function Posizioni({ searchParams }: { searchParams?: { add?: string; name?: string } }) {
  const addTicker = (searchParams?.add ?? '').trim().toUpperCase();
  const addName = (searchParams?.name ?? '').trim();
  const { supabase, user, isAdmin } = await loadAuth();
  const core = await loadCore(supabase, user.id);
  const { rows, holdingsList, dividendsList, scenariosList, closedWithGain, realizedByYear, yearlyReturn, allocationItems, totalAlloc } = core;
  const { fundamentalsList, qualityList } = await loadFundamentalsData(
    core.holdingsList, core.companyDataList, core.scenariosList, core.valueEurByHoldingId, core.totalValue, core.hasVerifiedPrice, core.toEur,
  );
  const { rebalancePlan, rebalanceNotes, ordersReady, ordersSkipped } = loadRebalance(allocationItems, rows, totalAlloc, core.toEur);
  const { watchlistFundamentals } = await loadWatchlist(supabase, user.id);
  const positionsRows = loadPositionsRows(rows, fundamentalsList);
  // Dettaglio per riga della tabella Posizioni (master-detail): scenari,
  // dividendi, tesi e qualità di ogni titolo, dai dati già caricati sopra.
  const holdingDetails = holdingsList.map((h: any) => ({
    holdingId: h.id,
    ticker: h.ticker,
    name: h.name ?? null,
    currency: h.currency,
    currentPrice: h.current_price != null ? Number(h.current_price) : null,
    notes: (h as any).notes ?? null,
    scenarios: scenariosList.filter((s: any) => s.holding_id === h.id).map((s: any) => ({
      id: s.id,
      scenario: s.scenario,
      target_price: s.target_price != null ? Number(s.target_price) : null,
      target_currency: s.target_currency ?? null,
      probability: s.probability != null ? Number(s.probability) : null,
      source: s.source ?? null,
    })),
    dividends: dividendsList.filter((d: any) => d.holding_id === h.id).map((d: any) => ({
      id: d.id,
      amount: Number(d.amount ?? 0),
      currency: d.currency ?? h.currency,
      payment_date: d.payment_date,
    })),
    quality: qualityList.find((x: any) => x.holding.id === h.id)?.q ?? null,
  }));

  return (
    <main className="container">
      <h1>Posizioni</h1>
      <AppNav email={user.email ?? ''} isAdmin={isAdmin} />
      <section>
        <h2 className="section-title">Posizioni</h2>
        {rows.length === 0 ? <p>Nessuna posizione. Aggiungi la prima posizione qui sotto.</p> : <PositionsTable rows={positionsRows} details={holdingDetails} />}
        {allocationItems.length > 0 ? (<><h3>Allocazione</h3><AllocationChart items={allocationItems} /></>) : null}
        {rebalancePlan.length > 0 && (
          <>
            <h3>Piano di ribilanciamento</h3>
            <table className="mbb">
              <thead><tr><th>Titolo</th><th className="num">Attuale</th><th className="num">Obiettivo</th><th>Azione</th><th className="num">Importo</th></tr></thead>
              <tbody>
                {rebalancePlan.map((p) => (
                  <tr key={p.label}>
                    <td><strong>{p.label}</strong></td>
                    <td className="num">{p.actual.toFixed(1)}%</td>
                    <td className="num">{p.target.toFixed(0)}%</td>
                    <td>{p.delta > 0 ? 'Compra' : 'Vendi'}</td>
                    <td className="num">{formatMoney(Math.abs(p.delta), 'EUR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">Per tornare agli obiettivi di allocazione, con importi in euro. Vengono mostrate solo le operazioni sopra i 100 € e oltre 1 punto percentuale di distanza.</p>
          </>
        )}
        <h3>Lista ordini — ribilanciamento</h3>
        <OrdersList orders={ordersReady} skipped={ordersSkipped} />
        {rebalanceNotes.length > 0 && (
          <p className="small"><strong>Ribilanciamento:</strong> {rebalanceNotes.map((n) => `${n.label} è al ${n.actual.toFixed(1)}% contro un obiettivo del ${n.target.toFixed(0)}% (${n.diff >= 0 ? '+' : ''}${n.diff.toFixed(1)} punti)`).join('; ')}.</p>
        )}
        <details className="secondary" open={addTicker !== ''}><summary>Aggiungi posizione</summary>
          <HoldingForm initialTicker={addTicker} initialName={addName} />
        </details>
      </section>
      <details className="secondary">
        <summary>Storico: posizioni passate e rendimento per anno</summary>
        <ClosedHoldingForm />
        <h3>Posizioni passate</h3>
        <table className="mbb">
          <thead><tr><th>Ticker</th><th>Nome</th><th className="num">Qtà</th><th className="num">Prezzo medio</th><th className="num">Prezzo vendita</th><th>Data vendita</th><th className="num">Dividendi</th><th className="num">Guadagno</th><th className="num">Rendimento</th><th></th></tr></thead>
          <tbody>
            {closedWithGain.map((c: any) => (
              <tr key={c.id}>
                <td>{c.ticker}</td>
                <td>{c.name}</td>
                <td className="num">{c.quantity}</td>
                <td className="num">{formatMoney(Number(c.average_price), c.currency)}</td>
                <td className="num">{formatMoney(Number(c.sell_price), c.currency)}</td>
                <td>{new Date(c.sell_date).toLocaleDateString('it-IT')}</td>
                <td className="num">{formatMoney(Number(c.dividends_received ?? 0), c.currency)}</td>
                <td className={`num ${signClass(c.gain)}`}>{formatMoney(c.gain, c.currency)}</td>
                <td className={`num ${signClass(c.ret)}`}>{c.ret != null ? formatPct(c.ret) : '—'}</td>
                <td><DeleteButton table="closed_holdings" id={c.id} label={`posizione ${c.ticker}`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Rendimento per anno</h3>
        <table className="mbb">
          <thead><tr><th>Anno</th><th className="num">Valore inizio</th><th className="num">Valore fine</th><th className="num">Dividendi</th><th className="num">Rendimento</th></tr></thead>
          <tbody>
            {yearlyReturn.map((y: any) => (
              <tr key={y.year}>
                <td>{y.year}</td>
                <td className="num">{formatMoney(y.startValue, 'EUR')}</td>
                <td className="num">{formatMoney(y.endValue, 'EUR')}</td>
                <td className="num">{formatMoney(y.dividends, 'EUR')}</td>
                <td className={`num ${signClass(y.ret)}`}>{y.ret != null ? formatPct(y.ret) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Guadagno realizzato per anno</h3>
        <table className="mbb">
          <thead><tr><th>Anno</th><th>Valuta</th><th className="num">Guadagno realizzato</th></tr></thead>
          <tbody>
            {Object.entries(realizedByYear).sort(([a], [b]) => b.localeCompare(a)).map(([year, byCurrency]) => Object.entries(byCurrency).map(([currency, total]) => (
              <tr key={`${year}-${currency}`}><td>{year}</td><td>{currency}</td><td className="num">{formatMoney(total, currency)}</td></tr>
            )))}
          </tbody>
        </table>
      </details>
      <section>
        <h2 className="section-title">Watchlist — titoli da seguire</h2>
        {watchlistFundamentals.length === 0 ? (
          <p>La watchlist è vuota: puoi seguire titoli senza possederli. Aggiungi il primo titolo qui sotto.</p>
        ) : (
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Prezzo</th><th>1 mese</th><th>3 mesi</th><th>Min 52s</th><th>Max 52s</th><th>Div. 12m</th><th>Rendimento</th><th>Prezzo obiettivo</th><th></th></tr></thead>
            <tbody>
              {watchlistFundamentals.map((x) => (
                <tr key={x.w.id}>
                  <td><strong>{x.w.ticker}</strong><br /><span className="small">{x.w.name ?? x.f?.name ?? ''}</span></td>
                  <td>{x.f ? formatMoney(x.f.price, x.f.currency || 'EUR') : 'n.d.'}</td>
                  <td><span className={signClass(x.f?.change1m)}>{x.f?.change1m != null ? formatPct(x.f.change1m) : 'n.d.'}</span></td>
                  <td><span className={signClass(x.f?.change3m)}>{x.f?.change3m != null ? formatPct(x.f.change3m) : 'n.d.'}</span></td>
                  <td>{x.f?.low52 != null ? formatMoney(x.f.low52, x.f.currency || 'EUR') : 'n.d.'}</td>
                  <td>{x.f?.high52 != null ? formatMoney(x.f.high52, x.f.currency || 'EUR') : 'n.d.'}</td>
                  <td>{x.f ? formatMoney(x.f.ttmDividend, x.f.currency || 'EUR') : 'n.d.'}</td>
                  <td>{x.f?.dividendYield != null ? formatPct(x.f.dividendYield) : 'n.d.'}</td>
                  <td>{(x.w as any).target_price != null ? (<>{formatMoney(Number((x.w as any).target_price), x.f?.currency || 'EUR')}{x.f && Number((x.w as any).target_price) > 0 ? (x.f.price <= Number((x.w as any).target_price) ? <span className="stat-good"> — raggiunto</span> : ` (${(((Number((x.w as any).target_price) / x.f.price) - 1) * 100).toFixed(1)}%)`) : ''}</>) : '—'}</td>
                  <td><Link href={`/posizioni?add=${x.w.ticker}&name=${encodeURIComponent(x.w.name ?? x.f?.name ?? '')}`}>Aggiungi al portafoglio</Link>{' '}<DeleteButton table="watchlist" id={x.w.id} label={x.w.ticker} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <details>
          <summary>Aggiungi titolo da seguire</summary>
          <WatchlistForm />
        </details>
        <p className="small">Dati live da Yahoo Finance a ogni apertura. La watchlist è personale: solo tu vedi i tuoi titoli.</p>
      </section>
    </main>
  );
}
