import AppNav from '@/components/AppNav';
import TaxSection from '@/components/TaxSection';
import { loadAuth, loadCore, loadFundamentalsData, loadTaxData } from '@/lib/portfolio';

// Schermata Fiscalità: stime fiscali sul portafoglio (dividendi e
// plusvalenze per anno al 26%, zainetto delle minusvalenze, bollo stimato,
// ammissibilità PIR e risparmio PIR stimato in 5 anni).
// Carica solo i dati che servono: niente snapshot, news, watchlist,
// avvisi, analisi o obiettivi.
export default async function FiscalitaPage() {
  const { supabase, user, isAdmin } = await loadAuth();
  const {
    holdingsList, companyDataList, scenariosList,
    dividendsEurByYear, closedWithGain,
    totalValue, hasVerifiedPrice, toEur, valueEurByHoldingId,
  } = await loadCore(supabase, user.id);
  const { pirSavingsRows } = await loadFundamentalsData(
    holdingsList, companyDataList, scenariosList, valueEurByHoldingId as Map<string, number>, totalValue, hasVerifiedPrice, toEur,
  );
  const { dividendsEurByYearList, realizedEurByYearList, unusedLossesEur, pirRows } =
    loadTaxData(dividendsEurByYear, closedWithGain, holdingsList, toEur);

  return (
    <main className="container">
      <h1>Fiscalità</h1>
      <AppNav email={user.email ?? ''} isAdmin={isAdmin} />
      <section>
        <h2 className="section-title">Fiscalità</h2>
        <TaxSection dividendsByYear={dividendsEurByYearList} realizedByYear={realizedEurByYearList} unusedLossesEur={unusedLossesEur} pirRows={pirRows} portfolioValueEur={hasVerifiedPrice ? totalValue : 0} pirSavings={pirSavingsRows} />
      </section>
    </main>
  );
}
