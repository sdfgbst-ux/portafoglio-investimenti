import Link from 'next/link';
import { formatMoney, formatPct } from '@/lib/format';
import { signClass } from '@/lib/state-color';
import AppNav from '@/components/AppNav';
import RefreshButton from '@/components/RefreshButton';
import MarkAlertsRead from '@/components/MarkAlertsRead';
import Chart from '@/components/Chart';
import GoalForm from '@/components/GoalForm';
import DeleteButton from '@/components/DeleteButton';
import NewsList from '@/components/NewsList';
import {
  loadAuth,
  loadCore,
  loadBenchmark,
  loadFundamentalsData,
  loadAlerts,
  loadNews,
  loadGoals,
  loadGuardrails,
  loadWatchlist,
} from '@/lib/portfolio';

export default async function Panoramica() {
  const { supabase, user, profile, isAdmin, benchmarkSymbol, benchmarkLabel } = await loadAuth();
  const core = await loadCore(supabase, user.id);
  const { chartData, totalCost, totalValue, totalDivs, totalRet, hasVerifiedPrice, totalsPartial, holdingsList } = core;
  const { benchmarkData, portRet90, benchRet } = await loadBenchmark(chartData, benchmarkSymbol);
  const { ttmDivEur, weightedYield, projectionRows, weightedGrowth5y, dividendCalendar, fundamentalsList } = await loadFundamentalsData(
    core.holdingsList, core.companyDataList, core.scenariosList, core.valueEurByHoldingId, totalValue, hasVerifiedPrice, core.toEur,
  );
  const { alertsList, unreadAlerts } = await loadAlerts(supabase, user.id);
  const newsList = await loadNews(supabase, core.tickers);
  const { goalCalcs } = await loadGoals(supabase, user.id, totalValue, hasVerifiedPrice, ttmDivEur, weightedYield);
  const { guardrailBreaches } = loadGuardrails(profile, core.allocationItems, fundamentalsList, core.totalAlloc);
  const { watchlistFundamentals } = await loadWatchlist(supabase, user.id);
  const histStart = chartData.length > 0 ? chartData[0] : null;
  const histLast = chartData.length > 0 ? chartData[chartData.length - 1] : null;
  const histMinPoint = chartData.length > 0 ? chartData.reduce((a: { date: string; value: number }, b: { date: string; value: number }) => (b.value < a.value ? b : a)) : null;
  const histMaxPoint = chartData.length > 0 ? chartData.reduce((a: { date: string; value: number }, b: { date: string; value: number }) => (b.value > a.value ? b : a)) : null;
  const histMin = histMinPoint?.value ?? null;
  const histMax = histMaxPoint?.value ?? null;

  // Striscia "Cosa richiede attenzione": solo voci reali, al massimo 3.
  const todayIso = new Date().toISOString().slice(0, 10);
  const in7Iso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const divsSoon = dividendCalendar.filter((e: any) => e.date >= todayIso && e.date <= in7Iso);
  const targetsHit = watchlistFundamentals.filter((x: any) => x.w.target_price != null && x.f?.price != null && x.f.price <= Number(x.w.target_price));
  const attentionItems: { href: string; text: string }[] = [];
  if (unreadAlerts > 0) attentionItems.push({ href: '#avvisi', text: `${unreadAlerts} ${unreadAlerts === 1 ? 'nuovo avviso' : 'nuovi avvisi'} da leggere` });
  if (guardrailBreaches.length > 0) attentionItems.push({ href: '/strumenti', text: `${guardrailBreaches.length} ${guardrailBreaches.length === 1 ? 'guardrail superato' : 'guardrail superati'}: ${guardrailBreaches[0].message}` });
  if (divsSoon.length > 0) attentionItems.push({ href: '/dividendi', text: `${divsSoon.length} ${divsSoon.length === 1 ? 'dividendo' : 'dividendi'} in arrivo entro 7 giorni` });
  if (targetsHit.length > 0) attentionItems.push({ href: '/posizioni', text: `Target di acquisto raggiunto per ${targetsHit.map((x: any) => x.w.ticker).join(', ')}` });
  const attentionShown = attentionItems.slice(0, 3);

  // Checklist di primo avvio: i passi 1 e 2 sono due strade per lo stesso
  // risultato (almeno una posizione); il passo 3 è fatto con un obiettivo.
  const hasPositions = holdingsList.length > 0;
  const hasGoal = goalCalcs.length > 0;
  const showChecklist = !hasPositions || !hasGoal;

  // Variazioni dei KPI, solo da dati già caricati.
  const lastSnap = chartData.length > 0 ? chartData[chartData.length - 1] : null;
  const prevSnap = chartData.length > 1 ? chartData[chartData.length - 2] : null;
  const retDay = lastSnap && prevSnap && prevSnap.value > 0 ? (lastSnap.value - prevSnap.value) / prevSnap.value : null;
  const ret90 = lastSnap && histStart && histStart.value > 0 && chartData.length > 1 ? (lastSnap.value - histStart.value) / histStart.value : null;
  const thisYear = String(new Date().getFullYear());
  const lastYear = String(new Date().getFullYear() - 1);
  let divsThisYear = 0;
  let divsLastYear = 0;
  for (const d of core.dividendsList) {
    const eur = core.toEur(Number(d.amount ?? 0), d.currency ?? 'EUR');
    if (eur == null) continue;
    const y = String(d.payment_date).slice(0, 4);
    if (y === thisYear) divsThisYear += eur;
    else if (y === lastYear) divsLastYear += eur;
  }
  const divsYoY = divsLastYear > 0 ? (divsThisYear - divsLastYear) / divsLastYear : null;

  return (
    <main className="container">
      <h1>Il mio portafoglio</h1>
      <AppNav email={user.email ?? ''} isAdmin={isAdmin} />
      <p className="headline">
        {hasVerifiedPrice && totalRet != null
          ? `Il portafoglio vale ${formatMoney(totalValue, 'EUR')}, ${totalRet >= 0 ? '+' : ''}${formatPct(totalRet)} sul costo`
          : 'Nessun prezzo verificato: aggiorna i prezzi per vedere il valore'}
      </p>
      <div className="kpi-grid">
        <div className="kpi"><div className="label">Valore totale</div><div className="value">{formatMoney(totalValue, 'EUR')}</div>
          {retDay != null && <div className={`small ${signClass(retDay)}`}>{retDay >= 0 ? '▲' : '▼'} {formatPct(Math.abs(retDay))} vs ieri</div>}
          {ret90 != null && <div className={`small ${signClass(ret90)}`}>{ret90 >= 0 ? '▲' : '▼'} {formatPct(Math.abs(ret90))} vs 90 giorni fa</div>}
        </div>
        <div className="kpi"><div className="label">Costo totale</div><div className="value">{formatMoney(totalCost, 'EUR')}</div></div>
        <div className="kpi"><div className="label">Rendimento</div><div className={`value ${signClass(totalRet)}`}>{totalRet != null ? formatPct(totalRet) : '—'}</div></div>
        <div className="kpi"><div className="label">Dividendi incassati</div><div className="value">{formatMoney(totalDivs, 'EUR')}</div>
          {divsYoY != null && <div className={`small ${signClass(divsYoY)}`}>{divsYoY >= 0 ? '▲' : '▼'} {formatPct(Math.abs(divsYoY))} vs anno scorso</div>}
        </div>
      </div>
      <section>
        <h2 className="section-title">Cosa richiede attenzione</h2>
        {attentionShown.length === 0 ? (
          <p className="small">Niente richiede attenzione.</p>
        ) : (
          <ul>
            {attentionShown.map((item) => (
              <li key={item.href + item.text}><Link href={item.href}>{item.text}</Link></li>
            ))}
          </ul>
        )}
      </section>
      {showChecklist && (
        <section>
          <h2 className="section-title">Per iniziare</h2>
          <ul>
            <li>{hasPositions ? <span className="stat-good">✓ Fatto — </span> : ''}Importa il portafoglio (Fineco o CSV): <Link href="/strumenti">vai a Strumenti</Link></li>
            <li>{hasPositions ? <span className="stat-good">✓ Fatto — </span> : ''}Aggiungi la prima posizione: <Link href="/posizioni?add=">vai a Posizioni</Link></li>
            <li>{hasGoal ? <span className="stat-good">✓ Fatto — </span> : ''}Imposta un obiettivo: <Link href="#obiettivi">vai a Obiettivi</Link></li>
          </ul>
        </section>
      )}
      {totalsPartial && <p className="small">Alcuni totali sono parziali: manca un cambio per una valuta.</p>}
      <RefreshButton />
      <p className="small">Prezzi: Yahoo Finance. Cambi: Frankfurter (BCE). Notizie: Google News RSS.</p>
      <section id="avvisi">
        <h2 className="section-title">Avvisi{unreadAlerts > 0 ? ` (${unreadAlerts} nuovi)` : ''}</h2>
        {alertsList.length === 0 ? (
          <p className="small">Nessun avviso. Il controllo delle 07:25 segnala qui un titolo che si muove oltre il 5% in un giorno, un target raggiunto o un dividendo atteso entro 7 giorni.</p>
        ) : (
          <>
            <ul>
              {alertsList.map((a: any) => (
                <li key={a.id} style={a.is_read ? {} : { fontWeight: 700 }}>
                  {new Date(a.created_at).toLocaleDateString('it-IT')} — {a.message}
                </li>
              ))}
            </ul>
            {unreadAlerts > 0 && <MarkAlertsRead />}
          </>
        )}
      </section>
      <section>
        <h2 className="section-title">Andamento — storico</h2>
        {chartData.length > 0 ? <Chart data={chartData} benchmark={benchmarkData} benchmarkName={benchmarkLabel} /> : <p>Ancora nessuno storico: lo storico compare quando il portafoglio ha almeno una posizione con prezzo verificato.</p>}
        {chartData.length > 0 && (
          <div className="kpi-grid">
            <div className="kpi"><div className="label">90 giorni fa</div><div className="value">{histStart ? formatMoney(histStart.value, 'EUR') : 'n.d.'}</div><div className="small">{histStart?.date ?? ''}</div></div>
            <div className="kpi"><div className="label">Minimo (90 gg)</div><div className="value">{histMin != null ? formatMoney(histMin, 'EUR') : 'n.d.'}</div><div className="small">{histMinPoint?.date ?? ''}</div></div>
            <div className="kpi"><div className="label">Massimo (90 gg)</div><div className="value">{histMax != null ? formatMoney(histMax, 'EUR') : 'n.d.'}</div><div className="small">{histMaxPoint?.date ?? ''}</div></div>
            <div className="kpi"><div className="label">Oggi</div><div className="value">{histLast ? formatMoney(histLast.value, 'EUR') : 'n.d.'}</div><div className="small">{histLast?.date ?? ''}</div></div>
          </div>
        )}
        <p className="small">Ultimo aggiornamento: {chartData.length > 0 ? chartData[chartData.length - 1].date : '—'} · {chartData.length} giorni registrati (ultimi 90) · Storico ricostruito dai prezzi reali Yahoo Finance, con cambi reali BCE.</p>
        {portRet90 != null && benchRet != null && (<p className="benchmark-note">Negli ultimi 90 giorni: portafoglio <strong>{portRet90 >= 0 ? '+' : ''}{formatPct(portRet90)}</strong> · {benchmarkLabel} <strong>{benchRet >= 0 ? '+' : ''}{formatPct(benchRet)}</strong> · Differenza <strong>{portRet90 - benchRet >= 0 ? '+' : ''}{formatPct(portRet90 - benchRet)}</strong></p>)}
      </section>
      <section>
        <h2 className="section-title">Proiezione con dividendi reinvestiti</h2>
        {holdingsList.length === 0 ? (
          <p className="small">La proiezione appare con la prima posizione: valore del portafoglio tra 10 e 20 anni reinvestendo i dividendi, in tre scenari.</p>
        ) : (
          <>
            <table className="mbb">
              <thead><tr><th>Orizzonte</th><th className="num">Bear (+2%/anno)</th><th className="num">Base (+6%/anno)</th><th className="num">Bull (+10%/anno)</th><th className="num">Dividendo / anno (base)</th></tr></thead>
              <tbody>
                {projectionRows.map((p) => (
                  <tr key={p.years}>
                    <td><strong>{p.years} anni</strong></td>
                    <td className="num">{formatMoney(p.bearValue, 'EUR')}</td>
                    <td className="num">{formatMoney(p.baseValue, 'EUR')}</td>
                    <td className="num">{formatMoney(p.bullValue, 'EUR')}</td>
                    <td className="num">{formatMoney(p.baseDividend, 'EUR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">Ipotesi: rendimento di capitale bear +2%, base +6%, bull +10% l&apos;anno; dividendi reinvestiti ogni anno e in crescita del {weightedGrowth5y != null ? `${(weightedGrowth5y * 100).toFixed(1)}%` : '5%'} l&apos;anno (crescita media ponderata dei dividendi del portafoglio, o 5% se non verificabile). Valore attuale {formatMoney(hasVerifiedPrice ? totalValue : 0, 'EUR')}, dividendi annui {formatMoney(ttmDivEur, 'EUR')}. Non è una previsione: è una proiezione con ipotesi esplicite, senza versamenti aggiuntivi.</p>
          </>
        )}
      </section>
      <section id="obiettivi">
        <h2 className="section-title">Obiettivi</h2>
        {goalCalcs.length === 0 ? (
          <p className="small">Nessun obiettivo: crea il primo qui sotto, per esempio un valore del portafoglio o un dividendo annuo da raggiungere entro una data.</p>
        ) : (
          <table className="mbb">
            <thead><tr><th>Obiettivo</th><th className="num">Target</th><th>Scadenza</th><th className="num">Ora</th><th className="num">Versamento mensile</th><th className="num">Avanzamento</th><th></th></tr></thead>
            <tbody>
              {goalCalcs.map((x: any) => (
                <tr key={x.goal.id}>
                  <td>{x.goal.type === 'valore' ? 'Valore del portafoglio' : 'Dividendo annuo'}</td>
                  <td className="num">{formatMoney(Number(x.goal.target_value), 'EUR')}</td>
                  <td>{x.goal.target_date ? new Date(x.goal.target_date).toLocaleDateString('it-IT') : '—'}</td>
                  <td className="num">{x.goal.type === 'valore' ? formatMoney(hasVerifiedPrice ? totalValue : 0, 'EUR') : formatMoney(ttmDivEur, 'EUR')}</td>
                  <td className="num">{x.calc.monthly != null ? formatMoney(x.calc.monthly, 'EUR') : 'n.d.'}</td>
                  <td className="num">{x.calc.progress != null ? formatPct(x.calc.progress) : '—'}</td>
                  <td><DeleteButton table="goals" id={x.goal.id} label="obiettivo" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {goalCalcs.length > 0 && <p className="small">{goalCalcs.map((x: any) => x.calc.note).join(' ')}</p>}
        <GoalForm />
      </section>
      <section>
        <h2 className="section-title">Notizie finanziarie</h2>
        {newsList.length === 0 ? <p className="small">Nessuna notizia disponibile.</p> : <NewsList items={newsList} />}
        <p className="small">Solo notizie di borsa e di società.</p>
      </section>
      <p className="small">Automatico ogni mattina alle 07:25: prezzi (Yahoo Finance), cambi (Frankfurter/BCE), notizie finanziarie (Google News), dividendi rilevati, scenari da range 52 settimane, snapshot giornalieri e avvisi (movimento oltre il 5%, target raggiunto, dividendo atteso). Restano manuali: le posizioni, i bilanci caricati e i dati compagnia (FCF, EPS, debito, target consenso) non disponibili gratis online. Nessun servizio a pagamento.</p>
    </main>
  );
}
