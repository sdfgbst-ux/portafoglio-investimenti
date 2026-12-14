import { formatMoney } from '@/lib/format';

// Sezione Fiscalità: stime indicative delle tasse sul portafoglio.
// Dividendi e plusvalenze nette al 26%; minusvalenze disponibili
// (zainetto, 4 anni) da compensare; bollo stimato 0,2% sul valore;
// ammissibilità di ogni titolo in un PIR (stimata dalla borsa).
// Stime, non consulenza fiscale: verifica con un commercialista.
export interface TaxDividendYear { year: string; total: number }
export interface TaxRealizedYear { year: string; net: number }
export interface TaxPirRow { ticker: string; name: string; eligible: boolean; reason: string }
export interface TaxPirSaving { ticker: string; name: string; annualDividendsEur: number; saving5yEur: number; eligible: boolean }

export default function TaxSection({
  dividendsByYear,
  realizedByYear,
  unusedLossesEur,
  pirRows,
  portfolioValueEur,
  pirSavings,
}: {
  dividendsByYear: TaxDividendYear[];
  realizedByYear: TaxRealizedYear[];
  unusedLossesEur: number;
  pirRows: TaxPirRow[];
  portfolioValueEur: number;
  pirSavings?: TaxPirSaving[];
}) {
  const TAX = 0.26;
  const years = [...new Set([...dividendsByYear.map((d) => d.year), ...realizedByYear.map((r) => r.year)])].sort().reverse();
  const divMap = new Map(dividendsByYear.map((d) => [d.year, d.total]));
  const gainMap = new Map(realizedByYear.map((r) => [r.year, r.net]));
  let totalDivTax = 0;
  let totalGainTax = 0;
  for (const y of years) {
    totalDivTax += (divMap.get(y) ?? 0) * TAX;
    const net = gainMap.get(y) ?? 0;
    if (net > 0) totalGainTax += net * TAX;
  }
  const bollo = portfolioValueEur * 0.002;
  return (
    <div>
      {years.length === 0 && pirRows.length === 0 ? (
        <p className="small">Le stime fiscali appaiono con il primo dividendo incassato o la prima vendita. L&apos;ammissibilità PIR dei titoli appare non appena inserisci una posizione.</p>
      ) : (
        <>
          {years.length > 0 && (
            <table className="mbb">
              <thead><tr><th>Anno</th><th className="num">Dividendi (EUR)</th><th className="num">Imposta dividendi (26%)</th><th className="num">Plusv. nette (EUR)</th><th className="num">Imposta plusv. (26%)</th></tr></thead>
              <tbody>
                {years.map((y) => {
                  const divs = divMap.get(y) ?? 0;
                  const net = gainMap.get(y) ?? 0;
                  return (
                    <tr key={y}>
                      <td>{y}</td>
                      <td className="num">{formatMoney(divs, 'EUR')}</td>
                      <td className="num">{formatMoney(divs * TAX, 'EUR')}</td>
                      <td className="num">{formatMoney(net, 'EUR')}</td>
                      <td className="num">{net > 0 ? formatMoney(net * TAX, 'EUR') : '—'}</td>
                    </tr>
                  );
                })}
                <tr>
                  <td><strong>Totale stimato</strong></td>
                  <td className="num"><strong>{formatMoney(dividendsByYear.reduce((s, d) => s + d.total, 0), 'EUR')}</strong></td>
                  <td className="num"><strong>{formatMoney(totalDivTax, 'EUR')}</strong></td>
                  <td className="num"><strong>{formatMoney(realizedByYear.reduce((s, r) => s + Math.max(0, r.net), 0), 'EUR')}</strong></td>
                  <td className="num"><strong>{formatMoney(totalGainTax, 'EUR')}</strong></td>
                </tr>
              </tbody>
            </table>
          )}
          <p><strong>Minusvalenze disponibili (zainetto): {formatMoney(unusedLossesEur, 'EUR')}</strong> — utilizzabili entro 4 anni per compensare le plusvalenze; le imposte indicate sopra non tengono conto di questa compensazione.</p>
          {portfolioValueEur > 0 && (
            <p><strong>Bollo stimato (0,2%): {formatMoney(bollo, 'EUR')}</strong> sul valore attuale del portafoglio di {formatMoney(portfolioValueEur, 'EUR')}.</p>
          )}
          {pirRows.length > 0 && (
            <>
              <h3>PIR — i tuoi titoli sono ammissibili?</h3>
              <table className="mbb">
                <thead><tr><th>Titolo</th><th>Ammissibile</th><th>Nota</th></tr></thead>
                <tbody>
                  {pirRows.map((r) => (
                    <tr key={r.ticker}>
                      <td><strong>{r.ticker}</strong><br /><span className="small">{r.name}</span></td>
                      <td>{r.eligible ? 'Sì' : 'No'}</td>
                      <td>{r.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="small">Nel PIR i dividendi e le plusvalenze sono esenti (0% invece di 26%) se tieni l&apos;investimento almeno 5 anni e almeno il 70% del piano è in imprese italiane o UE. L&apos;ammissibilità qui è stimata dalla borsa di quotazione.</p>
            </>
          )}
          {pirSavings && pirSavings.length > 0 && (
            <>
              <h3>Risparmio PIR stimato in 5 anni</h3>
              <table className="mbb">
                <thead><tr><th>Titolo</th><th className="num">Dividendi / anno</th><th className="num">Risparmio 5 anni</th><th>Idoneo PIR</th></tr></thead>
                <tbody>
                  {pirSavings.map((r) => (
                    <tr key={r.ticker}>
                      <td><strong>{r.ticker}</strong><br /><span className="small">{r.name}</span></td>
                      <td className="num">{formatMoney(r.annualDividendsEur, 'EUR')}</td>
                      <td className="num">{r.eligible ? formatMoney(r.saving5yEur, 'EUR') : '—'}</td>
                      <td>{r.eligible ? 'Sì' : 'No'}</td>
                    </tr>
                  ))}
                  <tr>
                    <td><strong>Totale stimato</strong></td>
                    <td className="num"><strong>{formatMoney(pirSavings.reduce((s, r) => s + r.annualDividendsEur, 0), 'EUR')}</strong></td>
                    <td className="num"><strong>{formatMoney(pirSavings.reduce((s, r) => s + (r.eligible ? r.saving5yEur : 0), 0), 'EUR')}</strong></td>
                    <td></td>
                  </tr>
                </tbody>
              </table>
              <p className="small">Stima sui soli dividendi: i dividendi attesi in 5 anni (crescita dei dividendi del titolo, o 5% se non verificabile) tassati al 26% fuori dal PIR e allo 0% dentro il PIR, se tieni 5 anni. Le plusvalenze in PIR sono esenti anche loro, ma non sono quantificate qui perché dipendono dal prezzo futuro. Limiti PIR: 40.000 € l&apos;anno, 200.000 € in totale.</p>
            </>
          )}
        </>
      )}
      <p className="small">Stime indicative, non consulenza fiscale. La regola delle minusvalenze è quella italiana: la perdita va prima coperta dai fondi comuni italiani e dalle gestioni, non è una compensazione libera come in altri Paesi. Il bollo per le banche italiane è 0,2% annuo (con minimo 34,20 € per persone fisiche).</p>
    </div>
  );
}
