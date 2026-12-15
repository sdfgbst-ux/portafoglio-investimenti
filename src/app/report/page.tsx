import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { formatMoney, formatPct } from '@/lib/format';
import { signClass, valuationVerdictClass } from '@/lib/state-color';
import { holdingCost, holdingValue, holdingReturnPct } from '@/lib/calculations';
import { fetchFundamentals } from '@/lib/fundamentals';
import { computeTeamPrice } from '@/lib/team-pricing';
import Chart from '@/components/Chart';
import PrintButton from '@/components/PrintButton';
import SignOutButton from '@/components/SignOutButton';

// Report stile JPM del portafoglio: si apre qui e si scarica come PDF
// con il pulsante (stampa del browser -> "Salva come PDF").
// Tutti i dati sono reali e verificabili: prezzi Yahoo Finance, cambi BCE,
// dividendi e scenari generati in automatico, target consenso da company_data.
// Informativo, non consulenza finanziaria.
export const dynamic = 'force-dynamic';

type ReportSnapshot = {
  month: string;
  generated_at: string;
  positions: {
    ticker: string;
    name: string | null;
    quantity: number;
    average_price: number;
    currency: string;
    current_price: number | null;
    current_price_currency: string | null;
    value_eur: number | null;
    cost_eur: number;
    return_pct: number | null;
    dividends_12m_eur: number;
  }[];
  kpis: {
    total_value_eur: number;
    total_cost_eur: number;
    return_pct: number | null;
    dividends_12m_eur: number;
    positions_count: number;
  };
  fx_source: string;
  price_source: string;
};

const monthLabel = (m: string) =>
  new Date(m + '-01T00:00:00Z').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });

export default async function ReportPage({ searchParams }: { searchParams?: { month?: string; user?: string } }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
  const isAdmin = profile?.role === 'admin';

  // Mesi con report salvato: i propri; l'admin vede anche quelli degli utenti
  // (policy RLS reports_select_own_or_admin). "Corrente" = dati live, come oggi.
  const { data: reportRows } = await supabase.from('reports').select('user_id, month').order('month', { ascending: false });
  const reportRowsList = reportRows ?? [];
  const selectedUserId =
    isAdmin && searchParams?.user && reportRowsList.some((r) => r.user_id === searchParams.user)
      ? searchParams.user
      : user.id;
  const monthsForUser = [...new Set(reportRowsList.filter((r) => r.user_id === selectedUserId).map((r) => r.month))];
  const selectedMonth =
    searchParams?.month && monthsForUser.includes(searchParams.month) ? searchParams.month : 'corrente';
  let reportUsers: { id: string; email: string }[] = [];
  if (isAdmin && reportRowsList.length > 0) {
    const ids = [...new Set(reportRowsList.map((r) => r.user_id))];
    const { data: usersRows } = await supabase.from('profiles').select('id, email').in('id', ids).order('email');
    reportUsers = usersRows ?? [];
  }
  const selectedUserEmail =
    reportUsers.find((u) => u.id === selectedUserId)?.email ?? profile?.email ?? user.email;

  const monthSelector = (
    <form method="get" className="no-print" style={{ margin: '12px 0' }}>
      {isAdmin && reportUsers.length > 1 && (
        <label>
          Utente{' '}
          <select name="user" defaultValue={selectedUserId}>
            {reportUsers.map((u) => (
              <option key={u.id} value={u.id}>{u.email}</option>
            ))}
          </select>{' '}
        </label>
      )}
      <label>
        Mese{' '}
        <select name="month" defaultValue={selectedMonth}>
          <option value="corrente">Corrente (dati live)</option>
          {monthsForUser.map((m) => (
            <option key={m} value={m}>{monthLabel(m)}</option>
          ))}
        </select>
      </label>{' '}
      <button type="submit">Mostra</button>
    </form>
  );

  // Mese passato: mostra lo snapshot salvato, non i dati live.
  if (selectedMonth !== 'corrente') {
    const { data: report } = await supabase
      .from('reports')
      .select('snapshot, created_at')
      .eq('user_id', selectedUserId)
      .eq('month', selectedMonth)
      .maybeSingle();
    const snap = report?.snapshot as ReportSnapshot | null;
    if (snap && snap.positions && snap.kpis) {
      return (
        <main className="container">
          <p className="no-print"><Link href="/">← Torna al portafoglio</Link> · {user.email} <SignOutButton /></p>
          <h1>Report del portafoglio</h1>
          <p className="subtitle">Report stile JPM · {monthLabel(selectedMonth)} · {selectedUserEmail}</p>
          <p><strong>Snapshot del mese — dati salvati, non live.</strong><br /><span className="small">Salvato il {new Date(snap.generated_at).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}. Prezzi: {snap.price_source}; cambi: {snap.fx_source}.</span></p>
          <p><PrintButton /></p>
          {monthSelector}
          <h2 className="section-title">Sintesi</h2>
          <div className="kpi-grid">
            <div className="kpi"><div className="label">Valore totale</div><div className="value">{formatMoney(snap.kpis.total_value_eur, 'EUR')}</div></div>
            <div className="kpi"><div className="label">Costo totale</div><div className="value">{formatMoney(snap.kpis.total_cost_eur, 'EUR')}</div></div>
            <div className="kpi"><div className="label">Rendimento</div><div className="value">{snap.kpis.return_pct != null ? formatPct(snap.kpis.return_pct) : '—'}</div></div>
            <div className="kpi"><div className="label">Dividendi 12 mesi</div><div className="value">{formatMoney(snap.kpis.dividends_12m_eur, 'EUR')}</div></div>
          </div>
          <h2 className="section-title">Posizioni ({snap.kpis.positions_count})</h2>
          {snap.positions.length === 0 ? <p>Nessuna posizione.</p> : (
            <table className="mbb">
              <thead><tr><th>Titolo</th><th className="num">Qtà</th><th className="num">Prezzo medio</th><th className="num">Attuale</th><th className="num">Valore EUR</th><th className="num">Rend.</th><th className="num">Dividendi 12m EUR</th></tr></thead>
              <tbody>
                {snap.positions.map((p) => (
                  <tr key={p.ticker}>
                    <td><strong>{p.ticker}</strong><br /><span className="small">{p.name}</span></td>
                    <td className="num">{p.quantity}</td>
                    <td className="num">{formatMoney(p.average_price, p.currency)}</td>
                    <td className="num">{p.current_price != null ? formatMoney(p.current_price, p.current_price_currency ?? p.currency) : '—'}</td>
                    <td className="num">{p.value_eur != null ? formatMoney(p.value_eur, 'EUR') : '—'}</td>
                    <td className="num">{p.return_pct != null ? formatPct(p.return_pct) : '—'}</td>
                    <td className="num">{formatMoney(p.dividends_12m_eur, 'EUR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="small">Snapshot del mese {selectedMonth}, generato automaticamente il giorno 1 del mese dal cron mensile. Report in stile JPM, informativo, non consulenza finanziaria e non un documento JPMorgan.</p>
        </main>
      );
    }
    // Se lo snapshot manca (non dovrebbe succedere: il mese era in elenco),
    // si ricade sulla vista live corrente.
  }
  const { data: holdings } = await supabase.from('holdings').select('*').eq('user_id', user.id).order('ticker');
  const { data: dividends } = await supabase.from('dividends').select('*').eq('user_id', user.id).order('payment_date', { ascending: false });
  const { data: scenarios } = await supabase.from('scenarios').select('*').eq('user_id', user.id);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { data: snapshots } = await supabase.from('snapshots').select('*').eq('user_id', user.id).gte('snapshot_date', ninetyDaysAgo).order('snapshot_date');
  const { data: newsItems } = await supabase.from('news_items').select('*').in('ticker', (holdings ?? []).map((h) => h.ticker)).order('published_at', { ascending: false }).limit(5);
  const holdingsList = holdings ?? [];
  const dividendsList = dividends ?? [];
  const scenariosList = scenarios ?? [];
  const snapshotsList = snapshots ?? [];
  const newsList = newsItems ?? [];
  const tickers = [...new Set(holdingsList.map((h) => h.ticker))];
  const { data: companyData } = await supabase.from('company_data').select('*').in('ticker', tickers);
  const companyDataList = companyData ?? [];
  const { data: fxRows } = await supabase.from('fx_rates').select('*').order('as_of', { ascending: false });
  const fxMap: Record<string, number> = { EUR: 1 };
  for (const row of fxRows ?? []) {
    if (!(row.base_currency in fxMap)) fxMap[row.base_currency] = Number(row.rate);
  }
  const toEur = (amount: number, currency: string): number | null => {
    const rate = fxMap[currency];
    return rate == null ? null : amount * rate;
  };
  const rows = holdingsList.map((h) => {
    const dividendsReceived = dividendsList.filter((d) => d.holding_id === h.id).reduce((s, d) => s + Number(d.amount ?? 0), 0);
    const calc = { ticker: h.ticker, quantity: Number(h.quantity), averagePrice: Number(h.average_price), currency: h.currency, currentPrice: h.current_price != null ? Number(h.current_price) : null, dividendsReceived };
    return { ...h, cost: holdingCost(calc), value: holdingValue(calc), ret: holdingReturnPct(calc), dividendsReceived };
  });
  let totalCost = 0;
  let totalValue = 0;
  let totalDivs = 0;
  for (const r of rows) {
    totalCost += toEur(r.cost, r.currency) ?? 0;
    if (r.value != null) totalValue += toEur(r.value, r.current_price_currency ?? r.currency) ?? 0;
  }
  for (const d of dividendsList) totalDivs += toEur(Number(d.amount ?? 0), d.currency) ?? 0;
  const hasPrice = rows.some((r) => r.value != null);
  const totalRet = hasPrice && totalCost > 0 ? (totalValue + totalDivs - totalCost) / totalCost : null;
  const fundamentalsList = await Promise.all(holdingsList.map(async (holding) => ({
    holding,
    f: await fetchFundamentals(holding.ticker),
    cd: companyDataList.find((c) => c.ticker === holding.ticker),
  })));
  const teamPricingList = fundamentalsList.map((x) => {
    const baseScenario = scenariosList.find((s) => s.holding_id === x.holding.id && s.scenario === 'base');
    return {
      holding: x.holding,
      tp: computeTeamPrice({
        price: x.f?.price ?? null,
        ttmDividend: x.f?.ttmDividend ?? null,
        dividendEvents: x.f?.dividendEvents ?? [],
        consensusTarget: x.cd?.consensus_target != null ? Number(x.cd.consensus_target) : null,
        scenarioBase: baseScenario?.target_price != null ? Number(baseScenario.target_price) : null,
        low52: x.f?.low52 ?? null,
        high52: x.f?.high52 ?? null,
      }),
    };
  });
  const dividendsByYear: Record<string, number> = {};
  for (const d of dividendsList) {
    const y = String(d.payment_date).slice(0, 4);
    dividendsByYear[y] = (dividendsByYear[y] ?? 0) + (toEur(Number(d.amount ?? 0), d.currency) ?? 0);
  }
  const chartData = snapshotsList.map((s) => ({ date: s.snapshot_date, value: Number(s.total_value_eur) }));
  const today = new Date().toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <main className="container">
      <p className="no-print"><Link href="/">← Torna al portafoglio</Link> · {user.email} <SignOutButton /></p>
      <h1>Report del portafoglio</h1>
      <p className="subtitle">Report stile JPM · {today} · {profile?.email ?? user.email}</p>
      <p><PrintButton /></p>
      {monthSelector}
      <h2 className="section-title">Sintesi</h2>
      <div className="kpi-grid">
        <div className="kpi"><div className="label">Valore totale</div><div className="value">{formatMoney(totalValue, 'EUR')}</div></div>
        <div className="kpi"><div className="label">Costo totale</div><div className="value">{formatMoney(totalCost, 'EUR')}</div></div>
        <div className="kpi"><div className="label">Rendimento</div><div className="value">{totalRet != null ? formatPct(totalRet) : '—'}</div></div>
        <div className="kpi"><div className="label">Dividendi incassati</div><div className="value">{formatMoney(totalDivs, 'EUR')}</div></div>
      </div>
      <h2 className="section-title">Andamento — ultimi 90 giorni</h2>
      {chartData.length > 0 ? <Chart data={chartData} /> : <p>Ancora nessuno storico.</p>}
      <h2 className="section-title">Posizioni</h2>
      {rows.length === 0 ? <p>Nessuna posizione.</p> : (
        <table className="mbb">
          <thead><tr><th>Titolo</th><th className="num">Qtà</th><th className="num">Prezzo medio</th><th className="num">Attuale</th><th className="num">Valore</th><th className="num">Rend.</th><th className="num">Dividendi</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><strong>{r.ticker}</strong><br /><span className="small">{r.name}</span></td>
                <td className="num">{r.quantity}</td>
                <td className="num">{formatMoney(r.average_price, r.currency)}</td>
                <td className="num">{r.value != null ? formatMoney(r.current_price, r.current_price_currency ?? r.currency) : '—'}</td>
                <td className="num">{r.value != null ? formatMoney(r.value, r.currency) : '—'}</td>
                <td className="num">{r.ret != null ? formatPct(r.ret) : '—'}</td>
                <td className="num">{formatMoney(r.dividendsReceived, r.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h2 className="section-title">Fondamentali</h2>
      {fundamentalsList.length === 0 ? <p>Nessun fondamentale.</p> : (
        <table className="mbb">
          <thead><tr><th>Titolo</th><th className="num">Prezzo</th><th className="num">1 mese</th><th className="num">3 mesi</th><th className="num">Min 52s</th><th className="num">Max 52s</th><th className="num">Div. 12m</th><th className="num">Rendimento</th><th className="num">Cresc. div. 5a</th><th className="num">FCF</th><th className="num">EPS</th><th className="num">Debito</th><th className="num">Target consenso</th></tr></thead>
          <tbody>
            {fundamentalsList.map((x) => (
              <tr key={x.holding.id}>
                <td><strong>{x.holding.ticker}</strong></td>
                <td className="num">{x.f ? formatMoney(x.f.price, x.f.currency || 'EUR') : 'n.d.'}</td>
                <td className="num">{x.f?.change1m != null ? formatPct(x.f.change1m) : 'n.d.'}</td>
                <td className="num">{x.f?.change3m != null ? formatPct(x.f.change3m) : 'n.d.'}</td>
                <td className="num">{x.f?.low52 != null ? formatMoney(x.f.low52, x.f.currency || 'EUR') : 'n.d.'}</td>
                <td className="num">{x.f?.high52 != null ? formatMoney(x.f.high52, x.f.currency || 'EUR') : 'n.d.'}</td>
                <td className="num">{x.f ? formatMoney(x.f.ttmDividend, x.f.currency || 'EUR') : 'n.d.'}</td>
                <td className="num">{x.f?.dividendYield != null ? formatPct(x.f.dividendYield) : 'n.d.'}</td>
                <td className="num">{x.f?.dividendGrowth5y != null ? formatPct(x.f.dividendGrowth5y) : 'n.d.'}</td>
                <td className="num">{x.cd?.fcf != null ? formatMoney(Number(x.cd.fcf), 'EUR') : 'n.d.'}</td>
                <td className="num">{x.cd?.eps ?? 'n.d.'}</td>
                <td className="num">{x.cd?.total_debt != null ? formatMoney(Number(x.cd.total_debt), 'EUR') : 'n.d.'}</td>
                <td className="num">{x.cd?.consensus_target != null ? formatMoney(Number(x.cd.consensus_target), x.holding.currency) : 'n.d.'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h2 className="section-title">Prezzo obiettivo del team</h2>
      {teamPricingList.length === 0 ? <p>Nessun obiettivo.</p> : (
        <>
          <table className="mbb">
            <thead><tr><th>Titolo</th><th className="num">Consenso</th><th className="num">Base scenari</th><th className="num">DDM</th><th className="num">Obiettivo team</th><th className="num">Upside</th><th>Giudizio</th></tr></thead>
            <tbody>
              {teamPricingList.map((x) => (
                <tr key={x.holding.id}>
                  <td><strong>{x.holding.ticker}</strong></td>
                  <td className="num">{x.tp.consensus != null ? formatMoney(x.tp.consensus, x.holding.currency) : 'n.d.'}</td>
                  <td className="num">{x.tp.scenarioBase != null ? formatMoney(x.tp.scenarioBase, x.holding.currency) : 'n.d.'}</td>
                  <td className="num">{x.tp.ddm != null ? formatMoney(x.tp.ddm, x.holding.currency) : 'n.d.'}</td>
                  <td className="num"><strong>{x.tp.composite != null ? formatMoney(x.tp.composite, x.holding.currency) : 'n.d.'}</strong></td>
                  <td className={`num ${signClass(x.tp.upside)}`}>{x.tp.upside != null ? formatPct(x.tp.upside) : 'n.d.'}</td>
                  <td className={valuationVerdictClass(x.tp.verdict)}>{x.tp.verdict}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small">Metodo del team: Consenso 50%, Base scenari 35%, DDM a due stadi 15% (dividendi reali, crescita CAGR limitata 0–6%, tasso richiesto 8%, voto DDM dentro il range reale a 52 settimane). Scenari: bear = minimo 52 settimane, base = consenso o centro range, bull = massimo 52 settimane.</p>
        </>
      )}
      <h2 className="section-title">Dividendi per anno (EUR)</h2>
      {Object.keys(dividendsByYear).length === 0 ? <p>Nessun dividendo registrato.</p> : (
        <table className="mbb">
          <thead><tr><th>Anno</th><th className="num">Totale</th></tr></thead>
          <tbody>
            {Object.entries(dividendsByYear).sort(([a], [b]) => b.localeCompare(a)).map(([year, total]) => (
              <tr key={year}><td>{year}</td><td className="num">{formatMoney(total, 'EUR')}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      <h2 className="section-title">Notizie finanziarie recenti</h2>
      {newsList.length === 0 ? <p className="small">Nessuna notizia.</p> : newsList.map((n) => (
        <article key={n.id} className="news-item">
          <span className="news-tag">{n.ticker}</span>
          <h3><a href={n.source_url} target="_blank" rel="noreferrer">{n.title}</a></h3>
          <p className="news-meta">{n.source_name} · {new Date(n.published_at).toLocaleDateString('it-IT')}</p>
        </article>
      ))}
      <p className="small">Fonti: prezzi, variazioni, min/max 52 settimane e dividendi da Yahoo Finance; cambi da Frankfurter (BCE); notizie da Google News RSS (solo finanziarie); FCF, EPS, debito e target consenso da bilancio o inserimento manuale. Report in stile JPM, informativo, non consulenza finanziaria e non un documento JPMorgan.</p>
    </main>
  );
}
