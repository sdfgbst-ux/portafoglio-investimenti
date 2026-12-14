import { formatMoney } from '@/lib/format';

// Sezione Fiscalità: stime indicative delle tasse sul portafoglio.
// Dividendi e plusvalenze nette al 26%; minusvalenze disponibili
// (zainetto, 4 anni) da compensare; bollo stimato 0,2% sul valore;
// ammissibilità di ogni titolo in un PIR (stimata dalla borsa).
// Stime, non consulenza fiscale: verifica con un commercialista.
export interface TaxDividendYear { year: string; total: number }
export interface TaxRealizedYear { year: string; net: number }
export interface TaxPirRow { ticker: string; name: string; eligible: boolean; reason: string }

export default function TaxSection({
  dividendsByYear,
  realizedByYear,
  unusedLossesEur,
  pirRows,
  portfolioValueEur,
}: {
  dividendsByYear: TaxDividendYear[];
  realizedByYear: TaxRealizedYear[];
  unusedLossesEur: number;
  pirRows: TaxPirRow[];
  portfolioValueEur: number;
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
        <p className="small">Le stime fiscali appaiono con il primo dividendo incassato o la prima vendita. Le aliquote: 26% su dividendi e plusvalenze, 12,5% sui titoli di Stato italiani e UE.</p>
      ) : (
        <>
          {years.length > 0 && (
            <table className="mbb">
              <thead><tr><th>Anno</th><th className="num">Dividendi (EUR)</th><th className="num">Imposta dividendi 26%</th><th className="num">Plusvalenze nette (EUR)</th><th className="num">Imposta plusvalenze 26%</th></tr></thead>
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
                  <td className="num"><strong>{formatMoney(realizedByYear.reduce((s, r) => s + r.net, 0), 'EUR')}</strong></td>
                  <td className="num"><strong>{formatMoney(totalGainTax, 'EUR')}</strong></td>
                </tr>
              </tbody>
            </table>
          )}
          <p><strong>Minusvalenze disponibili (zainetto): {formatMoney(unusedLossesEur, 'EUR')}</strong> — stima delle perdite realizzate negli ultimi 4 anni non ancora compensate da plusvalenze. Compensano le prossime plusvalenze, entro 4 anni dalla perdita.</p>
          {portfolioValueEur > 0 && (
            <p><strong>Bollo stimato: {formatMoney(bollo, 'EUR')} all&apos;anno</strong> — 0,2% del valore del portafoglio, si paga ogni anno anche senza vendere.</p>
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
        </>
      )}
      <p className="small">Stime indicative, non consulenza fiscale. I dividendi esteri possono aver già subito una ritenuta alla fonte (es. 15% USA con modulo W-8BEN): in Italia si paga il 26% con il credito per quanto già pagato all&apos;estero. I titoli di Stato italiani e UE pagano il 12,5% invece del 26%. Verifica la tua situazione con un commercialista.</p>
    </div>
  );
}
