import AppNav from '@/components/AppNav';
import DeleteButton from '@/components/DeleteButton';
import DividendExport from '@/components/DividendExport';
import DividendForm from '@/components/DividendForm';
import DividendsChart from '@/components/DividendsChart';
import { formatMoney } from '@/lib/format';
import { loadAuth, loadCore, loadFundamentalsData } from '@/lib/portfolio';

export default async function Dividendi() {
  const { supabase, user, isAdmin } = await loadAuth();
  const {
    holdingsList,
    dividendsList,
    dividendsByYear,
    dividendsChartData,
    companyDataList,
    scenariosList,
    valueEurByHoldingId,
    totalValue,
    hasVerifiedPrice,
    toEur,
  } = await loadCore(supabase, user.id);
  const { dividendCalendar, calendarMonths, calendarByMonth } = await loadFundamentalsData(
    holdingsList,
    companyDataList,
    scenariosList,
    valueEurByHoldingId as Map<string, number>,
    totalValue,
    hasVerifiedPrice,
    toEur,
  );

  return (
    <main className="container">
      <h1>Dividendi</h1>
      <AppNav email={user.email ?? ''} isAdmin={isAdmin} />

      <section id="calendario">
        <h2 className="section-title">Calendario dividendi</h2>
        {dividendCalendar.length === 0 ? (
          <p className="small">Nessun dividendo atteso nei prossimi 12 mesi dai dati disponibili. Le date sono stimate dalle date reali di pagamento dell'anno scorso (stesso giorno +1 anno, +3 mesi per i pagatori trimestrali) e gli importi sono quelli dell'ultimo pagamento per le quantità possedute.</p>
        ) : (
          <>
            <table className="mbb">
              <thead><tr><th>Data stimata</th><th>Titolo</th><th className="num">Importo atteso</th><th>Valuta</th></tr></thead>
              <tbody>
                {dividendCalendar.map((e, i) => (
                  <tr key={`${e.ticker}-${e.date}-${i}`}><td>{new Date(e.date).toLocaleDateString('it-IT')}</td><td><strong>{e.ticker}</strong></td><td className="num">{formatMoney(e.amount, e.currency)}</td><td>{e.currency}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="small">Date e importi stimati dalle date reali di pagamento dell'anno scorso; l'importo netto accreditato può differire per la ritenuta alla fonte.</p>
            <h3>Vista mensile — prossimi 12 mesi</h3>
            <div className="month-grid">
              {calendarMonths.map((m) => {
                const entries = calendarByMonth.get(m.key) ?? [];
                return (
                  <div key={m.key} className="month-cell">
                    <div className="month-label">{m.label}{m.year !== new Date().getFullYear() ? ` ${m.year}` : ''}</div>
                    {entries.length === 0 ? (
                      <div className="small month-empty">—</div>
                    ) : (
                      <ul className="month-list">
                        {entries.map((e, i) => (
                          <li key={`${e.ticker}-${e.date}-${i}`}><strong>{e.ticker}</strong> · {formatMoney(e.amount, e.currency)}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      <section id="dividendi">
        <h2 className="section-title">Dividendi per anno</h2>
        <DividendsChart data={dividendsChartData} /><DividendExport dividends={dividendsList} />
        <table className="mbb">
          <thead><tr><th>Anno</th><th>Valuta</th><th className="num">Totale</th><th className="num">Pagamenti</th></tr></thead>
          <tbody>
            {Object.entries(dividendsByYear).sort(([a], [b]) => b.localeCompare(a)).map(([year, byCurrency]) => Object.values(byCurrency).map((entry) => (
              <tr key={`${year}-${entry.currency}`}><td>{year}</td><td>{entry.currency}</td><td className="num">{formatMoney(entry.total, entry.currency)}</td><td className="num">{entry.count}</td></tr>
            )))}
          </tbody>
        </table>
      </section>

      <section id="dividendi-ricevuti">
        <h2 className="section-title">Dividendi ricevuti</h2>
        {dividendsList.length === 0 ? (
          <p className="small">Nessun dividendo registrato.</p>
        ) : (
          <table className="mbb">
            <thead><tr><th>Ticker</th><th className="num">Importo</th><th>Valuta</th><th>Data pagamento</th><th></th></tr></thead>
            <tbody>
              {dividendsList.map((d: any) => (
                <tr key={d.id}>
                  <td>{holdingsList.find((h: any) => h.id === d.holding_id)?.ticker ?? '—'}</td>
                  <td className="num">{formatMoney(Number(d.amount ?? 0), d.currency)}</td>
                  <td>{d.currency}</td>
                  <td>{new Date(d.payment_date).toLocaleDateString('it-IT')}</td>
                  <td><DeleteButton table="dividends" id={d.id} label="dividendo" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <h3>Registra un dividendo</h3>
        {holdingsList.length === 0 ? (
          <p className="small">Aggiungi la prima posizione per registrare un dividendo.</p>
        ) : (
          holdingsList.map((h: any) => (
            <DividendForm key={h.id} holdingId={h.id} ticker={h.ticker} />
          ))
        )}
      </section>
    </main>
  );
}
