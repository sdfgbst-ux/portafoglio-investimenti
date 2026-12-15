import Link from 'next/link';
import AppNav from '@/components/AppNav';
import GuardrailsForm from '@/components/GuardrailsForm';
import ImportCsv from '@/components/ImportCsv';
import ExportButton from '@/components/ExportButton';
import BenchmarkForm from '@/components/BenchmarkForm';
import {
  loadAuth,
  loadCore,
  loadFundamentalsData,
  loadGuardrails,
  loadWatchlist,
  loadExportSections,
} from '@/lib/portfolio';

// Strumenti: guardrail, import CSV, export, report PDF, benchmark.
// Carica solo i dati che servono a queste sezioni: niente snapshot/grafico,
// niente news, niente avvisi, niente analisi, niente obiettivi.
export default async function Strumenti() {
  const { supabase, user, profile, isAdmin, benchmarkSymbol, benchmarkLabel } = await loadAuth();
  const {
    holdingsList,
    dividendsList,
    scenariosList,
    yearlyReturn,
    rows,
    allocationItems,
    totalAlloc,
    valueEurByHoldingId,
    totalValue,
    hasVerifiedPrice,
    toEur,
    companyDataList,
  } = await loadCore(supabase, user.id);
  const [{ fundamentalsList }, { watchlistFundamentals }] = await Promise.all([
    loadFundamentalsData(holdingsList, companyDataList, scenariosList, valueEurByHoldingId as Map<string, number>, totalValue, hasVerifiedPrice, toEur),
    loadWatchlist(supabase, user.id),
  ]);
  const { guardrailThresholds, guardrailBreaches } = loadGuardrails(profile, allocationItems, fundamentalsList, totalAlloc);
  const exportSections = loadExportSections(rows, scenariosList, dividendsList, yearlyReturn, watchlistFundamentals, holdingsList);

  return (
    <main className="container">
      <h1>Strumenti</h1>
      <AppNav email={user.email ?? ''} isAdmin={isAdmin} />

      <section>
        <h2 className="section-title">Guardrail di costruzione</h2>
        {guardrailBreaches.length === 0 ? (
          <p className="small"><span className="stat-good">Tutti i guardrail rispettati</span>: nessuna posizione oltre il {guardrailThresholds.maxPositionWeight}% del portafoglio, nessun settore oltre il {guardrailThresholds.maxSectorWeight}%, nessun titolo che paga dividendi sotto il rendimento minimo del {guardrailThresholds.minYield}%. Il controllo gira ogni mattina alle 07:25 e segnala i superamenti negli Avvisi.</p>
        ) : (
          <ul>
            {guardrailBreaches.map((b, i) => (
              <li key={`${b.kind}-${b.ticker}-${i}`}><span className="stat-bad">{b.message}</span></li>
            ))}
          </ul>
        )}
        <GuardrailsForm current={guardrailThresholds} />
        <p className="small">Il settore di ogni posizione si imposta con &quot;Modifica&quot; in <Link href="/posizioni">Posizioni</Link> (es. Banche, Energia, Beni di consumo). Senza settore, il guardrail per settore ignora la posizione.</p>
      </section>

      <section>
        <h2 className="section-title">Importa da CSV (broker)</h2>
        <ImportCsv />
        <p className="small">Carica un CSV del broker (o il modello scaricabile): colonne ticker, quantità, prezzo medio, valuta, data, nome, settore. I ticker già presenti vengono saltati, mai sovrascritti. I prezzi vengono aggiornati dal refresh delle 07:25.</p>
      </section>

      <section>
        <h2 className="section-title">Esporta</h2>
        <p className="small">Scarica l&apos;intero portafoglio in un unico file CSV (si apre in Excel): posizioni, scenari, dividendi, rendimento per anno e watchlist.</p>
        <ExportButton filename="portafoglio.csv" sections={exportSections} />
      </section>

      <section>
        <h2 className="section-title">Report PDF</h2>
        <p className="small">Il report stile JPM del portafoglio, con fondamentali, scenari e rendimento: si apre nella pagina dedicata e si scarica in PDF da lì.</p>
        <p><Link href="/report">Apri il report del portafoglio</Link></p>
      </section>

      <section>
        <h2 className="section-title">Benchmark di confronto</h2>
        <p className="small">L&apos;indice usato nel grafico Andamento e nei confronti a 90 giorni. Indice attuale: {benchmarkLabel} ({benchmarkSymbol}).</p>
        <BenchmarkForm current={benchmarkSymbol} />
      </section>
    </main>
  );
}
