import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { formatMoney } from '@/lib/format';
import { holdingValue } from '@/lib/calculations';
import { listingCountry } from '@/lib/tax';
import PrintButton from '@/components/PrintButton';
import ExportButton from '@/components/ExportButton';
import SignOutButton from '@/components/SignOutButton';

// Dossier fiscale per il commercialista: quattro quadri in EUR, tutti
// calcolati dai dati reali dell'app (posizioni, dividendi e vendite
// registrati), con stima dell'imposta al 26% e dell'IVAFE allo 0,2%.
// Stime indicative, non consulenza fiscale: verifica con un commercialista.
// IVAFE e quadro RW usano i valori correnti delle posizioni: se l'anno
// selezionato non è quello corrente, i valori non sono di fine anno
// e la pagina lo dice esplicitamente.
export const dynamic = 'force-dynamic';

const TAX = 0.26;
const IVAFE = 0.002;

const round2 = (n: number) => Math.round(n * 100) / 100;
const fmtDate = (d: string) => {
  try {
    return new Date(d).toLocaleDateString('it-IT');
  } catch {
    return d;
  }
};

export default async function DossierPage({ searchParams }: { searchParams?: { year?: string } }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();

  const { data: holdings } = await supabase.from('holdings').select('*').eq('user_id', user.id).order('ticker');
  const { data: dividends } = await supabase.from('dividends').select('*').eq('user_id', user.id).order('payment_date', { ascending: false });
  const { data: closedHoldings } = await supabase.from('closed_holdings').select('*').eq('user_id', user.id).order('sell_date', { ascending: false });
  const { data: fxRows } = await supabase.from('fx_rates').select('*').order('as_of', { ascending: false });
  const holdingsList = holdings ?? [];
  const dividendsList = dividends ?? [];
  const closedList = closedHoldings ?? [];
  const fxMap: Record<string, number> = { EUR: 1 };
  for (const row of fxRows ?? []) {
    if (!(row.base_currency in fxMap)) fxMap[row.base_currency] = Number(row.rate);
  }
  const toEur = (amount: number, currency: string): number | null => {
    const rate = fxMap[currency];
    return rate == null ? null : amount * rate;
  };

  // Anni disponibili: anni con dividendi o vendite registrati, più l'anno corrente.
  const currentYear = String(new Date().getFullYear());
  const years = [...new Set([
    ...dividendsList.map((d) => String(d.payment_date).slice(0, 4)),
    ...closedList.map((c) => String(c.sell_date).slice(0, 4)),
    currentYear,
  ])].sort().reverse();
  const selectedYear = searchParams?.year && years.includes(searchParams.year) ? searchParams.year : currentYear;
  const isCurrentYear = selectedYear === currentYear;

  // Quadro RT: plusvalenze nette realizzate nell'anno (vendite chiuse).
  // Stessa logica della sezione Fiscalità in home: guadagno = (prezzo di
  // vendita - prezzo medio) * quantità + dividendi incassati sulla posizione.
  const rtRows = closedList
    .filter((c) => String(c.sell_date).slice(0, 4) === selectedYear)
    .map((c) => {
      const gain = (Number(c.sell_price) - Number(c.average_price)) * Number(c.quantity) + Number(c.dividends_received ?? 0);
      return { ticker: c.ticker, name: c.name ?? '', sellDate: String(c.sell_date), gainEur: toEur(gain, c.currency ?? 'EUR') };
    });
  const rtConvertible = rtRows.every((r) => r.gainEur != null);
  const rtNet = rtRows.reduce((s, r) => s + (r.gainEur ?? 0), 0);
  const rtTax = rtNet > 0 ? rtNet * TAX : 0;

  // Quadro Dividendi: dividendi incassati nell'anno, in EUR.
  const holdingById = new Map(holdingsList.map((h) => [h.id, h]));
  const divRows = dividendsList
    .filter((d) => String(d.payment_date).slice(0, 4) === selectedYear)
    .map((d) => {
      const h = holdingById.get(d.holding_id);
      return {
        ticker: h?.ticker ?? 'n.d.',
        name: h?.name ?? '',
        paymentDate: String(d.payment_date),
        amountEur: toEur(Number(d.amount ?? 0), d.currency ?? 'EUR'),
      };
    });
  const divConvertible = divRows.every((r) => r.amountEur != null);
  const divTotal = divRows.reduce((s, r) => s + (r.amountEur ?? 0), 0);
  const divTax = divTotal * TAX;

  // IVAFE e quadro RW: titoli esteri (quotati fuori dall'Italia) con il
  // valore corrente in EUR. IVAFE stimata allo 0,2% del valore.
  const foreignRows = holdingsList
    .filter((h) => listingCountry(h.ticker).isForeign)
    .map((h) => {
      const value = holdingValue({
        ticker: h.ticker,
        quantity: Number(h.quantity),
        averagePrice: Number(h.average_price),
        currency: h.currency,
        currentPrice: h.current_price != null ? Number(h.current_price) : null,
        dividendsReceived: 0,
      });
      const valueEur = value != null ? toEur(value, h.current_price_currency ?? h.currency) : null;
      return {
        ticker: h.ticker,
        name: h.name ?? '',
        country: listingCountry(h.ticker).country,
        valueEur,
        ivafeEur: valueEur != null ? valueEur * IVAFE : null,
      };
    });
  const ivafeConvertible = foreignRows.every((r) => r.valueEur != null);
  const ivafeTotal = foreignRows.reduce((s, r) => s + (r.ivafeEur ?? 0), 0);
  const rwTotal = foreignRows.reduce((s, r) => s + (r.valueEur ?? 0), 0);

  const hasAnyData = rtRows.length > 0 || divRows.length > 0 || foreignRows.length > 0;

  // Export CSV: gli stessi quattro quadri, separatore ";" e BOM (come l'export del portafoglio).
  const exportSections = [
    {
      title: `Dossier fiscale ${selectedYear} - RT Plusvalenze`,
      headers: ['Titolo', 'Nome', 'Data vendita', 'Plusvalenza netta EUR', 'Imposta stimata 26% EUR'],
      rows: [
        ...rtRows.map((r) => [r.ticker, r.name, fmtDate(r.sellDate), r.gainEur != null ? round2(r.gainEur) : null, r.gainEur != null && r.gainEur > 0 ? round2(r.gainEur * TAX) : null]),
        ['Totale stimato', '', '', rtConvertible ? round2(rtNet) : null, round2(rtTax)],
      ],
    },
    {
      title: `Dossier fiscale ${selectedYear} - Dividendi`,
      headers: ['Titolo', 'Nome', 'Data pagamento', 'Dividendo EUR', 'Imposta stimata 26% EUR'],
      rows: [
        ...divRows.map((r) => [r.ticker, r.name, fmtDate(r.paymentDate), r.amountEur != null ? round2(r.amountEur) : null, r.amountEur != null ? round2(r.amountEur * TAX) : null]),
        ['Totale stimato', '', '', divConvertible ? round2(divTotal) : null, round2(divTax)],
      ],
    },
    {
      title: `Dossier fiscale ${selectedYear} - IVAFE`,
      headers: ['Titolo', 'Nome', 'Paese', 'Valore EUR', 'IVAFE stimata 0,2% EUR'],
      rows: [
        ...foreignRows.map((r) => [r.ticker, r.name, r.country, r.valueEur != null ? round2(r.valueEur) : null, r.ivafeEur != null ? round2(r.ivafeEur) : null]),
        ['Totale stimato', '', '', ivafeConvertible ? round2(rwTotal) : null, round2(ivafeTotal)],
      ],
    },
    {
      title: `Dossier fiscale ${selectedYear} - Quadro RW`,
      headers: ['Titolo', 'Nome', 'Paese', 'Valore EUR'],
      rows: [
        ...foreignRows.map((r) => [r.ticker, r.name, r.country, r.valueEur != null ? round2(r.valueEur) : null]),
        ['Totale stimato', '', '', ivafeConvertible ? round2(rwTotal) : null],
      ],
    },
  ];

  const today = new Date().toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <main className="container">
      <p className="no-print"><Link href="/">← Torna al portafoglio</Link> · {user.email} <SignOutButton /></p>
      <h1>Dossier fiscale {selectedYear}</h1>
      <p className="subtitle">Per il commercialista · {today} · {profile?.email ?? user.email}</p>
      <p><strong>Stime indicative calcolate dai dati reali dell&apos;app</strong> (posizioni, dividendi incassati e vendite registrati). Non sono consulenza fiscale e non sostituiscono la dichiarazione: verifica ogni cifra con il commercialista prima di usarla.</p>
      <p className="no-print"><PrintButton /> <ExportButton filename={`dossier-fiscale-${selectedYear}.csv`} sections={exportSections} /></p>
      <form method="get" className="no-print" style={{ margin: '12px 0' }}>
        <label>
          Anno{' '}
          <select name="year" defaultValue={selectedYear}>
            {years.map((y) => (
              <option key={y} value={y}>{y}{y === currentYear ? ' (corrente)' : ''}</option>
            ))}
          </select>
        </label>{' '}
        <button type="submit">Mostra</button>
      </form>

      {!hasAnyData && (
        <p>Nessun dato fiscale per il {selectedYear}: ancora nessun dividendo incassato, nessuna vendita registrata e nessun titolo estero in portafoglio. I quadri si compilano da soli quando registri il primo dividendo, la prima vendita o la prima posizione estera.</p>
      )}

      <h2 className="section-title">Quadro RT — Plusvalenze</h2>
      {rtRows.length === 0 ? (
        <p>Nessuna vendita registrata nel {selectedYear}.</p>
      ) : (
        <>
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Data vendita</th><th className="num">Plusvalenza netta (EUR)</th><th className="num">Imposta stimata 26%</th></tr></thead>
            <tbody>
              {rtRows.map((r, i) => (
                <tr key={`${r.ticker}-${r.sellDate}-${i}`}>
                  <td><strong>{r.ticker}</strong><br /><span className="small">{r.name}</span></td>
                  <td>{fmtDate(r.sellDate)}</td>
                  <td className="num">{r.gainEur != null ? formatMoney(r.gainEur, 'EUR') : 'n.d.'}</td>
                  <td className="num">{r.gainEur != null && r.gainEur > 0 ? formatMoney(r.gainEur * TAX, 'EUR') : '—'}</td>
                </tr>
              ))}
              <tr>
                <td><strong>Totale stimato</strong></td>
                <td></td>
                <td className="num"><strong>{rtConvertible ? formatMoney(rtNet, 'EUR') : 'n.d.'}</strong></td>
                <td className="num"><strong>{formatMoney(rtTax, 'EUR')}</strong></td>
              </tr>
            </tbody>
          </table>
          <p className="small">Plusvalenza netta per vendita: (prezzo di vendita − prezzo medio) × quantità + dividendi incassati sulla posizione. L&apos;imposta stimata è il 26% del totale netto dell&apos;anno, solo se positivo: le minusvalenze dell&apos;anno compensano le plusvalenze e quelle non compensate si portano avanti 4 anni (zainetto). {!rtConvertible && 'Alcune vendite non sono convertibili in euro (cambio non disponibile): il totale è parziale.'}</p>
        </>
      )}

      <h2 className="section-title">Dividendi</h2>
      {divRows.length === 0 ? (
        <p>Nessun dividendo incassato nel {selectedYear}.</p>
      ) : (
        <>
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Data pagamento</th><th className="num">Dividendo (EUR)</th><th className="num">Imposta stimata 26%</th></tr></thead>
            <tbody>
              {divRows.map((r, i) => (
                <tr key={`${r.ticker}-${r.paymentDate}-${i}`}>
                  <td><strong>{r.ticker}</strong><br /><span className="small">{r.name}</span></td>
                  <td>{fmtDate(r.paymentDate)}</td>
                  <td className="num">{r.amountEur != null ? formatMoney(r.amountEur, 'EUR') : 'n.d.'}</td>
                  <td className="num">{r.amountEur != null ? formatMoney(r.amountEur * TAX, 'EUR') : 'n.d.'}</td>
                </tr>
              ))}
              <tr>
                <td><strong>Totale stimato</strong></td>
                <td></td>
                <td className="num"><strong>{divConvertible ? formatMoney(divTotal, 'EUR') : 'n.d.'}</strong></td>
                <td className="num"><strong>{formatMoney(divTax, 'EUR')}</strong></td>
              </tr>
            </tbody>
          </table>
          <p className="small">Dividendi incassati nell&apos;anno, convertiti in euro al cambio dell&apos;app. I dividendi esteri possono aver già subito una ritenuta alla fonte (es. 15% USA con modulo W-8BEN): in Italia si paga il 26% con il credito per quanto già pagato all&apos;estero. {!divConvertible && 'Alcuni dividendi non sono convertibili in euro (cambio non disponibile): il totale è parziale.'}</p>
        </>
      )}

      <h2 className="section-title">IVAFE — Imposta sul valore delle attività finanziarie estere</h2>
      {!isCurrentYear && (
        <p><strong>Attenzione: l&apos;anno selezionato ({selectedYear}) non è quello corrente.</strong> I valori sotto sono quelli correnti, non di fine {selectedYear}: l&apos;app non conserva uno storico dei valori di fine anno. Usali solo come riferimento e verifica il valore al 31 dicembre {selectedYear} con il commercialista o l&apos;estratto conto del broker.</p>
      )}
      {foreignRows.length === 0 ? (
        <p>Nessun titolo estero in portafoglio: l&apos;IVAFE stimata è 0 €.</p>
      ) : (
        <>
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Paese</th><th className="num">Valore (EUR)</th><th className="num">IVAFE stimata 0,2%</th></tr></thead>
            <tbody>
              {foreignRows.map((r) => (
                <tr key={r.ticker}>
                  <td><strong>{r.ticker}</strong><br /><span className="small">{r.name}</span></td>
                  <td>{r.country}</td>
                  <td className="num">{r.valueEur != null ? formatMoney(r.valueEur, 'EUR') : 'n.d.'}</td>
                  <td className="num">{r.ivafeEur != null ? formatMoney(r.ivafeEur, 'EUR') : 'n.d.'}</td>
                </tr>
              ))}
              <tr>
                <td><strong>Totale stimato</strong></td>
                <td></td>
                <td className="num"><strong>{ivafeConvertible ? formatMoney(rwTotal, 'EUR') : 'n.d.'}</strong></td>
                <td className="num"><strong>{formatMoney(ivafeTotal, 'EUR')}</strong></td>
              </tr>
            </tbody>
          </table>
          <p className="small">IVAFE stimata allo 0,2% annuo del valore dei titoli quotati fuori dall&apos;Italia, sul valore corrente in euro (prezzo corrente × quantità, cambio dell&apos;app). Il valore da dichiarare è quello al 31 dicembre; i titoli senza prezzo corrente sono indicati come &apos;n.d.&apos; e non entrano nel totale. {!ivafeConvertible && 'Alcuni titoli non sono convertibili in euro (cambio non disponibile): il totale è parziale.'}</p>
        </>
      )}

      <h2 className="section-title">Quadro RW — Attività finanziarie estere</h2>
      {!isCurrentYear && (
        <p><strong>Attenzione: i valori sono quelli correnti, non di fine {selectedYear}</strong> (vedi nota IVAFE sopra).</p>
      )}
      {foreignRows.length === 0 ? (
        <p>Nessun titolo estero da indicare nel quadro RW.</p>
      ) : (
        <>
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Paese di quotazione</th><th className="num">Valore (EUR)</th></tr></thead>
            <tbody>
              {foreignRows.map((r) => (
                <tr key={r.ticker}>
                  <td><strong>{r.ticker}</strong><br /><span className="small">{r.name}</span></td>
                  <td>{r.country}</td>
                  <td className="num">{r.valueEur != null ? formatMoney(r.valueEur, 'EUR') : 'n.d.'}</td>
                </tr>
              ))}
              <tr>
                <td><strong>Totale stimato</strong></td>
                <td></td>
                <td className="num"><strong>{ivafeConvertible ? formatMoney(rwTotal, 'EUR') : 'n.d.'}</strong></td>
              </tr>
            </tbody>
          </table>
          <p className="small">Elenco dei titoli esteri in portafoglio con paese di quotazione (stimato dal suffisso del ticker: es. senza suffisso USA, .DE Germania, .PA Francia, .AS Paesi Bassi, .L Regno Unito, .SW Svizzera) e valore corrente in euro. Il paese è quello della borsa di quotazione, non necessariamente quello dell&apos;emittente: verifica con il commercialista. I titoli italiani (.MI) non rientrano nel quadro RW.</p>
        </>
      )}

      <p className="small">Fonti: posizioni, dividendi e vendite registrati nell&apos;app; prezzi correnti da Yahoo Finance; cambi da Frankfurter (BCE). Aliquote usate: 26% su dividendi e plusvalenze nette, IVAFE 0,2% sul valore dei titoli esteri. I titoli di Stato italiani e UE pagano il 12,5% invece del 26% e qui non sono distinti: segnalalo al commercialista se ne possiedi. Stime indicative, non consulenza fiscale.</p>
    </main>
  );
}
