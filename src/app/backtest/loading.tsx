// Stato di caricamento di /backtest: la pagina è un Server Component che
// ricalcola il backtest a ogni caricamento (punteggio di qualità da EDGAR
// + rendimenti Yahoo) e impiega ~8 s al primo caricamento; senza questo
// file la pagina restava bianca e sembrava rotta. Next.js mostra questo
// fallback in automatico mentre page.tsx è in attesa. La logica di
// page.tsx non è toccata.
export default function BacktestLoading() {
  return (
    <main className="container">
      <h1>Track record del metodo</h1>
      <p role="status" aria-live="polite">
        Calcolo del backtest in corso… i dati EDGAR e Yahoo richiedono alcuni secondi.
      </p>
    </main>
  );
}
