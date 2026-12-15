import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { formatPct } from '@/lib/format';
import { signClass, qualityVerdictClass } from '@/lib/state-color';
import { runBacktest } from '@/lib/backtest';
import SignOutButton from '@/components/SignOutButton';

// Track record del metodo — backtest a 5 anni (Fase 2, punto 6).
// Pagina dedicata: il calcolo NON è in home e non la rallenta (la home
// ha solo un link). I numeri sono ricostruiti da serie storiche reali
// (Yahoo) e bilanci SEC EDGAR FY2021; dove manca la storia c'è 'n.d.',
// mai un numero inventato. Informativo, non consulenza finanziaria.
export const dynamic = 'force-dynamic';

const fmtDate = (iso: string) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });

export default async function BacktestPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const result = await runBacktest();
  const ranked = [...result.rows].sort((a, b) => {
    const sa = a.quality?.quality.score ?? -1;
    const sb = b.quality?.quality.score ?? -1;
    return sb - sa || a.ticker.localeCompare(b.ticker);
  });
  const scoredCount = result.rows.filter((r) => r.quality?.quality.score !== null).length;
  const verdictLine =
    result.top3Avg !== null && result.bottom3Avg !== null
      ? result.top3Avg > result.bottom3Avg
        ? `In questo campione i 3 titoli col punteggio più alto hanno reso in media di più dei 3 col punteggio più basso (${formatPct(result.top3Avg)} contro ${formatPct(result.bottom3Avg)}).`
        : `In questo campione i 3 titoli col punteggio più alto NON hanno reso più dei 3 col punteggio più basso (${formatPct(result.top3Avg)} contro ${formatPct(result.bottom3Avg)}): il punteggio di qualità, da solo, non ha previsto i rendimenti di questi 5 anni.`
      : 'Confronto migliori/peggiori non calcolabile: mancano dati per troppi titoli.';

  return (
    <main className="container">
      <p className="no-print"><Link href="/">← Torna al portafoglio</Link> · {user.email} <SignOutButton /></p>
      <h1>Track record del metodo</h1>
      <p className="subtitle">Backtest a 5 anni · classifica al {fmtDate(result.asOfDate)}, rendimenti al {fmtDate(result.endDate)}</p>

      <p>
        Il metodo del team avrebbe scelto bene? Questa pagina ricalcola il <strong>punteggio di qualità del dividendo</strong> come
        sarebbe stato il <strong>31 dicembre 2021</strong> — crescita dei dividendi 2017–2021, anni consecutivi di crescita fino al 2021,
        payout su EPS FY2021 e debito/FCF FY2021 — e misura il <strong>rendimento totale dei 5 anni successivi</strong> (prezzo +
        dividendi reinvestiti alla chiusura del giorno di stacco, senza tasse né commissioni).
      </p>
      <p className="small">
        Il <strong>giudizio del team di allora non è ricostruito</strong>: il target di consenso degli analisti di dicembre 2021 non è
        disponibile gratis da nessuna fonte verificabile, quindi la classifica usa il solo punteggio di qualità e lo dice.
      </p>

      <h2 className="section-title">Sintesi — media dei rendimenti totali a 5 anni</h2>
      <div className="kpi-grid">
        <div className="kpi">
          <div className="label">Migliori 3 per punteggio ({result.top3Tickers.join(', ') || 'n.d.'})</div>
          <div className="value">{result.top3Avg !== null ? formatPct(result.top3Avg) : 'n.d.'}</div>
        </div>
        <div className="kpi">
          <div className="label">Peggiori 3 per punteggio ({result.bottom3Tickers.join(', ') || 'n.d.'})</div>
          <div className="value">{result.bottom3Avg !== null ? formatPct(result.bottom3Avg) : 'n.d.'}</div>
        </div>
        <div className="kpi">
          <div className="label">Benchmark Euro Stoxx 50 (solo prezzo)</div>
          <div className="value">{result.benchmark.totalReturn !== null ? formatPct(result.benchmark.totalReturn.totalReturn) : 'n.d.'}</div>
        </div>
        <div className="kpi">
          <div className="label">Titoli con punteggio</div>
          <div className="value">{scoredCount} / {result.rows.length}</div>
        </div>
      </div>
      <p>{verdictLine}</p>

      <h2 className="section-title">Titoli — punteggio di allora e rendimento a 5 anni</h2>
      <table className="mbb">
        <thead>
          <tr>
            <th>Titolo</th>
            <th className="num">Punteggio dic 2021</th>
            <th>Giudizio di allora</th>
            <th className="num">Componenti</th>
            <th className="num">Rendimento totale 5 anni</th>
            <th className="num">di cui prezzo</th>
          </tr>
        </thead>
        <tbody>
          {ranked.map((r) => (
            <tr key={r.ticker}>
              <td>
                <strong>{r.ticker}</strong><br />
                <span className="small">{r.name} · {r.region} · {r.currency || 'n.d.'}</span>
                {r.error && <><br /><span className="small">{r.error}</span></>}
              </td>
              <td className="num">{r.quality?.quality.score !== null && r.quality?.quality.score !== undefined ? `${Math.round(r.quality.quality.score)}/100` : 'n.d.'}</td>
              <td className={qualityVerdictClass(r.quality?.quality.verdict)}>{r.quality?.quality.verdict ?? 'n.d.'}</td>
              <td className="num">{r.quality ? `${r.quality.componentsAvailable}/4` : 'n.d.'}</td>
              <td className={`num ${signClass(r.totalReturn?.totalReturn)}`}>{r.totalReturn !== null ? formatPct(r.totalReturn.totalReturn) : 'n.d.'}</td>
              <td className={`num ${signClass(r.totalReturn?.priceReturn)}`}>{r.totalReturn !== null ? formatPct(r.totalReturn.priceReturn) : 'n.d.'}</td>
            </tr>
          ))}
          <tr>
            <td><strong>{result.benchmark.ticker}</strong><br /><span className="small">{result.benchmark.name} · benchmark, solo prezzo</span></td>
            <td className="num">—</td>
            <td>—</td>
            <td className="num">—</td>
            <td className="num">{result.benchmark.totalReturn !== null ? formatPct(result.benchmark.totalReturn.totalReturn) : 'n.d.'}</td>
            <td className="num">{result.benchmark.totalReturn !== null ? formatPct(result.benchmark.totalReturn.priceReturn) : 'n.d.'}</td>
          </tr>
        </tbody>
      </table>
      <p className="small">
        Punteggio = crescita dividendo 5 anni (30 pt) + anni consecutivi di crescita (25 pt) + payout su EPS (25 pt) + debito/FCF (20 pt);
        le componenti senza dati sono escluse e il punteggio è rinormalizzato sulle disponibili. «Componenti» indica quante delle 4 voci
        avevano dati reali: un punteggio su 2/4 componenti vale meno di uno su 4/4. A parità di punteggio l'ordine è alfabetico per ticker.
        Rendimenti nella valuta di quotazione del titolo, non convertiti in euro.
      </p>

      {result.rows.some((r) => r.quality && r.quality.componentsAvailable < 4) && (
        <>
          <h2 className="section-title">Copertura dei dati — cosa mancava a dicembre 2021</h2>
          <table className="mbb">
            <thead><tr><th>Titolo</th><th className="num">Cresc. div. 5a</th><th className="num">Streak</th><th className="num">Payout EPS FY21</th><th className="num">Debito / FCF FY21</th></tr></thead>
            <tbody>
              {ranked.map((r) => (
                <tr key={r.ticker}>
                  <td><strong>{r.ticker}</strong></td>
                  <td className="num">{r.quality?.dividendGrowth5y !== null && r.quality?.dividendGrowth5y !== undefined ? formatPct(r.quality.dividendGrowth5y) : 'n.d.'}</td>
                  <td className="num">{r.quality ? `${r.quality.dividendStreakYears} anni` : 'n.d.'}</td>
                  <td className="num">
                    {r.quality && r.quality.eps !== null && r.quality.eps > 0 && r.quality.ttmDividend > 0
                      ? formatPct(r.quality.ttmDividend / r.quality.eps)
                      : 'n.d.'}
                  </td>
                  <td className="num">{r.quality?.debtToFcf !== null && r.quality?.debtToFcf !== undefined ? `${r.quality.debtToFcf.toFixed(1)}x` : 'n.d.'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {result.warnings.length > 0 && (
        <>
          <h2 className="section-title">Avvisi sui dati</h2>
          <ul>
            {result.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </>
      )}

      <h2 className="section-title">Caveat — leggere prima di trarre conclusioni</h2>
      <ul>
        <li><strong>Campione piccolo:</strong> 9 titoli soltanto, scelti tra quelli dei report del team. Con così pochi titoli un singolo caso (un taglio di dividendo nel 2020, un rally di settore) sposta le medie.</li>
        <li><strong>Titoli USA coperti meglio di quelli UE:</strong> per ASML, Enel, Allianz e Generali non esiste EDGAR, quindi payout e debito/FCF sono n.d. e il punteggio si basa sulle sole due componenti dividendo. I confronti tra USA e UE sono quindi sbilanciati.</li>
        <li><strong>Ricostruzione, non storia vissuta:</strong> i bilanci FY2021 (10-K) sono stati depositati nel 2022: a dicembre 2021 quei numeri non erano ancora noti. Il punteggio «di allora» è ricostruito con i dati disponibili oggi, non con quello che si sapeva allora.</li>
        <li><strong>Il passato non è una previsione:</strong> questi 5 anni includono il recupero post-Covid e il rialzo dei tassi, che ha favorito banche e assicurazioni. Un altro quinquennio può dare il risultato opposto.</li>
        <li><strong>Benchmark sottostimato:</strong> l'Euro Stoxx 50 qui è un indice di prezzo, senza dividendi; il suo rendimento totale vero sarebbe più alto.</li>
        <li><strong>Valute diverse:</strong> i rendimenti sono nella valuta di quotazione (USD per i titoli USA, EUR per quelli europei e per il benchmark) e non sono convertiti in euro; il cambio EUR/USD si è mosso nel periodo.</li>
        <li><strong>Senza tasse né commissioni:</strong> i dividendi sono reinvestiti alla chiusura del giorno di stacco; tasse, commissioni e spread non sono considerati.</li>
      </ul>

      <p className="small">
        Fonti: prezzi e dividendi storici da Yahoo Finance (serie giornaliere dal 2011); EPS, cassa operativa, capex e debito FY2021 da SEC EDGAR
        (company facts, 10-K). Giudizio del team di allora non ricostruibile (consenso dicembre 2021 non disponibile gratis).
        Calcolo eseguito il {new Date(result.computedAt).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })} e
        memorizzato per 24 ore. Backtest informativo, non consulenza finanziaria.
      </p>
    </main>
  );
}
