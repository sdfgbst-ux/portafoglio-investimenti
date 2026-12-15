// Dati compagnia automatici da SEC EDGAR (solo titoli USA).
// Fonte gratuita: SEC EDGAR company facts (XBRL dei 10-K).
// Regole di estrazione verificate il 14 dic 2026 (vedi report di ricerca
// ~/workspace/research_notes/fineco-edgar-analisi-20261214/report.md §2),
// con due correzioni scoperte in verifica (vedi sotto):
// - per ogni concetto, righe con fp == 'FY' e form == '10-K', una per anno
//   fiscale (ultima depositata), ultimi 5 anni;
// - CHIAVE = data di fine periodo (`end`), NON il campo `fy`: in
//   companyfacts `fy` è l'anno del deposito che contiene la voce (le colonne
//   comparative dei 10-K successivi riportano gli anni precedenti con
//   `fy` dell'anno di deposito) e le voci trimestrali sono taggate fp FY.
//   Per i concetti di flusso (conto economico, cash flow, EPS) si tengono
//   solo le voci annuali (durata start->end >= 300 giorni), altrimenti
//   entrano valori trimestrali (è così che il report di ricerca aveva preso
//   per JNJ FY2023 EPS 1,67 $ e utile 4,05 mld: valori trimestrali, non
//   annuali — i valori annuali veri sono EPS 13,72 $ e utile 35,15 mld,
//   utile record per la plusvalenza Kenvue).
//   L'etichetta fy si ricava da `end`: anno di `end`, meno 1 se `end` cade
//   nei primi 7 giorni di gennaio (anni fiscali 52/53 settimane che si
//   chiudono a ridosso del 31 dic, es. JNJ: FY2022 chiuso il 01-01-2023,
//   FY2023 chiuso il 31-12-2023 — due anni fiscali diversi nello stesso
//   anno solare; la regola gestisce anche il caso Walmart, anno fiscale
//   chiuso il 31 gennaio).
// - FCF = cassa operativa - capex. La cassa operativa è il concetto
//   `NetCashProvidedByUsedInOperatingActivities` ("ByUsedIn": il concetto
//   `NetCashProvidedByOperatingActivities` citato nel report NON esiste
//   nella tassonomia us-gaap), con fallback su
//   `NetCashProvidedByUsedInOperatingActivitiesContinuingOperations`.
// - fallback debito / ricavi / patrimonio con regola dello stesso anno
//   fiscale (stessa data `end`);
// - controllo di sanità: |variazione YoY| > 50% su ricavi o utile netto ->
//   anno segnalato in `suspicious`, MA il valore resta nella serie e resta
//   incluso nei calcoli (flag-only, dal 15 dic 2026). Con l'estrazione
//   annuale corretta l'utile JNJ oscilla davvero oltre il 50% YoY
//   (plusvalenza Kenvue 2023, oneri talco 2024, recupero 2025): la vecchia
//   regola, che azzerava il valore, cancellava anni reali (FY2023 e FY2025).
//   L'anno sospetto resta marcato (asterisco in tabella + nota), mai escluso.
// - anno fiscale di riferimento = fy dell'EPS (ultimo 10-K).
// ROE e margine operativo NON si calcolano qui: chi usa i dati li calcola
// (netIncome/equity, operatingIncome/revenues).
// User-Agent in formato SEC (`Nome contatto@dominio`): il formato con
// parentesi dà 403. Fair access SEC: max 10 richieste/secondo.

export interface EdgarYear {
  fy: number;
  eps: number | null;
  ocf: number | null;
  capex: number | null;
  fcf: number | null;
  debt: number | null;
  netIncome: number | null;
  equity: number | null;
  operatingIncome: number | null;
  revenues: number | null;
  dividendsPaid: number | null;
  suspicious: string[];
}

export interface EdgarFacts {
  ticker: string;
  cik: string;
  name: string;
  years: EdgarYear[];
  latestFy: number;
  conceptNotes: string[];
}

export const EDGAR_USER_AGENT = 'PortafoglioInvestimenti admin@example.com';
export const EDGAR_SOURCE_NAME = 'SEC EDGAR (company facts)';

const TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json';

export function companyFactsUrl(cik: string): string {
  const padded = String(cik).padStart(10, '0');
  return 'https://data.sec.gov/api/xbrl/companyfacts/CIK' + padded + '.json';
}

// ---------------------------------------------------------------------------
// Lookup ticker -> CIK (una chiamata per run, cache in modulo)
// ---------------------------------------------------------------------------

let tickersCache: Promise<Map<string, string>> | null = null;

function loadTickers(): Promise<Map<string, string>> {
  if (!tickersCache) {
    tickersCache = (async () => {
      const res = await fetch(TICKERS_URL, {
        headers: { 'User-Agent': EDGAR_USER_AGENT, Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('company_tickers.json: http ' + res.status);
      const json = await res.json();
      const map = new Map<string, string>();
      for (const entry of Object.values(json) as any[]) {
        if (entry && entry.ticker && entry.cik_str != null) {
          map.set(String(entry.ticker).toUpperCase(), String(entry.cik_str).padStart(10, '0'));
        }
      }
      return map;
    })();
  }
  return tickersCache;
}

// ---------------------------------------------------------------------------
// Estrazione concetti
// ---------------------------------------------------------------------------

interface RawEntry {
  end: string;
  fy: number;
  val: number;
  filed: string;
}

// Anno fiscale dalla data di fine periodo: anno di `end`, meno 1 se `end`
// cade nei primi 7 giorni di gennaio (anni 52/53 settimane chiusi a ridosso
// del 31 dicembre, es. JNJ FY2022 chiuso il 01-01-2023). Vedi nota in testa.
function fyFromEnd(end: string): number {
  const d = new Date(end + 'T00:00:00Z');
  const year = d.getUTCFullYear();
  if (d.getUTCMonth() === 0 && d.getUTCDate() <= 7) return year - 1;
  return year;
}

type ConceptSeries = Map<string, number>; // chiave: data `end` (YYYY-MM-DD)

// Per un concetto: righe FY/10-K annuali, una per data di fine periodo
// (ultima depositata). Le voci di flusso con durata < 300 giorni sono
// trimestri taggati fp FY e vanno scartate; le voci istantanee (stato
// patrimoniale) non hanno `start` e passano sempre.
function conceptSeries(concept: any): ConceptSeries {
  const byEnd = new Map<string, { val: number; filed: string }>();
  if (!concept || typeof concept !== 'object') return byEnd as unknown as ConceptSeries;
  const units = concept.units || {};
  for (const entries of Object.values(units) as any[]) {
    if (!Array.isArray(entries)) continue;
    for (const e of entries) {
      if (!e || e.fp !== 'FY' || e.form !== '10-K') continue;
      if (e.start) {
        const durDays = (new Date(e.end).getTime() - new Date(e.start).getTime()) / 86400000;
        if (!Number.isFinite(durDays) || durDays < 300) continue;
      }
      const end = String(e.end || '');
      const val = Number(e.val);
      if (!end || !Number.isFinite(val)) continue;
      const filed = String(e.filed || '');
      const prev = byEnd.get(end);
      if (!prev || filed >= prev.filed) byEnd.set(end, { val, filed });
    }
  }
  const out: ConceptSeries = new Map();
  for (const [end, v] of byEnd) out.set(end, v.val);
  return out;
}

// Primo concetto (in ordine) che ha un valore per quella stessa data `end`.
function firstAvailable(concepts: ConceptSeries[], end: string): { value: number | null; index: number } {
  for (let i = 0; i < concepts.length; i++) {
    const v = concepts[i].get(end);
    if (v !== undefined && v !== null) return { value: v, index: i };
  }
  return { value: null, index: -1 };
}

// Debito per data di fine periodo, con fallback in ordine (stessa data `end`).
// Ordine che riproduce i valori verificati nel report di ricerca:
// `Debt` (totale diretto, se presente) -> `LongTermDebt` solo ->
// `LongTermDebtNoncurrent` + `LongTermDebtCurrent` ->
// `LongTermDebtAndCapitalLeaseObligations` (+ corrente).
// `LongTermDebt` include GIÀ la quota corrente (verificato: LT = LTNC + LTC
// per KO/MSFT/JNJ), quindi NON si somma `DebtCurrent` (debiti a breve come
// commercial paper): sommarlo darebbe per JNJ FY2025 49,94 mld invece dei
// 41,44 mld verificati. La serie è quindi il debito a lungo termine
// (incl. quota corrente) o, se presente, il `Debt` totale dichiarato.
// La quota corrente di LTDOCL è `LongTermDebtAndCapitalLeaseObligationsCurrent`
// (KO FY2024–25: 42,38 + 0,65 = 43,03; 42,12 + 1,82 = 43,94 mld verificati).
function debtForYear(series: Record<string, ConceptSeries>, end: string): { value: number | null; concept: string | null } {
  const get = (name: string) => series[name]?.get(end);
  const debt = get('Debt');
  if (debt !== undefined) return { value: debt, concept: 'Debt' };
  const lt = get('LongTermDebt');
  if (lt !== undefined) return { value: lt, concept: 'LongTermDebt' };
  const ltnc = get('LongTermDebtNoncurrent');
  const ltc = get('LongTermDebtCurrent');
  if (ltnc !== undefined && ltc !== undefined) {
    return { value: ltnc + ltc, concept: 'LongTermDebtNoncurrent + LongTermDebtCurrent' };
  }
  const ltcl = get('LongTermDebtAndCapitalLeaseObligations');
  if (ltcl !== undefined) {
    const c =
      get('LongTermDebtAndCapitalLeaseObligationsCurrent') !== undefined
        ? get('LongTermDebtAndCapitalLeaseObligationsCurrent')
        : ltc !== undefined
          ? ltc
          : get('DebtCurrent');
    return {
      value: ltcl + (c !== undefined ? c : 0),
      concept: c !== undefined ? 'LongTermDebtAndCapitalLeaseObligations + corrente' : 'LongTermDebtAndCapitalLeaseObligations',
    };
  }
  if (ltnc !== undefined) return { value: ltnc, concept: 'LongTermDebtNoncurrent' };
  return { value: null, concept: null };
}

// ---------------------------------------------------------------------------
// fetchEdgarFacts
// ---------------------------------------------------------------------------

export async function fetchEdgarFacts(ticker: string, yearsCount = 5): Promise<EdgarFacts | null> {
  const symbol = String(ticker || '').toUpperCase().trim();
  if (!symbol) return null;
  try {
    const tickers = await loadTickers();
    const cik = tickers.get(symbol);
    if (!cik) return null;

    const res = await fetch(companyFactsUrl(cik), {
      headers: { 'User-Agent': EDGAR_USER_AGENT, Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json: any = await res.json();
    const gaap = (json && json.facts && json.facts['us-gaap']) || {};
    const name = String((json && json.entityName) || symbol);

    const s = (concept: string) => conceptSeries(gaap[concept]);
    const epsSeries = s('EarningsPerShareDiluted');
    if (epsSeries.size === 0) return null;

    // Anno fiscale di riferimento = fy dell'EPS; ultimi `yearsCount` anni
    // (default 5; il backtest ne chiede 10 perché per PG/MSFT l'ultimo FY
    // è il 2026 e con 5 anni il FY2021 non ci sarebbe).
    // Le date `end` sono le chiavi: gli anni fiscali si ricavano da `end`.
    const epsEnds = [...epsSeries.keys()].sort().slice(-yearsCount);
    const latestFy = fyFromEnd(epsEnds[epsEnds.length - 1]);

    const ocfS = [s('NetCashProvidedByUsedInOperatingActivities'), s('NetCashProvidedByUsedInOperatingActivitiesContinuingOperations')];
    const capexS = s('PaymentsToAcquirePropertyPlantAndEquipment');
    const netIncomeS = s('NetIncomeLoss');
    const equityS = [s('StockholdersEquity'), s('StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest')];
    const opIncS = s('OperatingIncomeLoss');
    const revenuesS = [
      s('Revenues'),
      s('RevenueFromContractWithCustomerExcludingAssessedTax'),
      s('SalesRevenueNet'),
    ];
    const divS = [
      s('DividendsCommonStockCash'),
      s('PaymentsOfDividendsCommonStock'),
      s('CommonStockDividendsPaid'),
    ];
    const debtS: Record<string, ConceptSeries> = {
      Debt: s('Debt'),
      LongTermDebt: s('LongTermDebt'),
      LongTermDebtNoncurrent: s('LongTermDebtNoncurrent'),
      LongTermDebtCurrent: s('LongTermDebtCurrent'),
      LongTermDebtAndCapitalLeaseObligations: s('LongTermDebtAndCapitalLeaseObligations'),
      LongTermDebtAndCapitalLeaseObligationsCurrent: s('LongTermDebtAndCapitalLeaseObligationsCurrent'),
      DebtCurrent: s('DebtCurrent'),
    };

    const ocfNames = ['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'];
    const revenueNames = ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'SalesRevenueNet'];
    const equityNames = ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'];

    const years: EdgarYear[] = [];
    const debtConcepts: Record<number, string | null> = {};
    const revenueConceptUsed = new Set<number>();
    const equityConceptUsed = new Set<number>();
    const ocfConceptUsed = new Set<number>();
    let anyDividends = false;

    for (const end of epsEnds) {
      const fy = fyFromEnd(end);
      const eps = epsSeries.get(end) ?? null;
      const ocf = firstAvailable(ocfS, end);
      if (ocf.index >= 0) ocfConceptUsed.add(ocf.index);
      const capex = capexS.get(end) ?? null;
      const fcf = ocf.value !== null && capex !== null ? ocf.value - capex : null;
      const debt = debtForYear(debtS, end);
      debtConcepts[fy] = debt.concept;
      const rev = firstAvailable(revenuesS, end);
      if (rev.index >= 0) revenueConceptUsed.add(rev.index);
      const eq = firstAvailable(equityS, end);
      if (eq.index >= 0) equityConceptUsed.add(eq.index);
      const div = firstAvailable(divS, end);
      if (div.value !== null) anyDividends = true;
      years.push({
        fy,
        eps,
        ocf: ocf.value,
        capex,
        fcf,
        debt: debt.value,
        netIncome: netIncomeS.get(end) ?? null,
        equity: eq.value,
        operatingIncome: opIncS.get(end) ?? null,
        revenues: rev.value,
        dividendsPaid: div.value,
        suspicious: [],
      });
    }

    // Controllo di sanità: |variazione YoY| > 50% su ricavi o utile netto.
    // Flag-only: il valore sospetto RESTA nella serie e resta incluso nei
    // calcoli (mediane, CAGR, P/E); l'anno è solo marcato in `suspicious`
    // (asterisco in tabella + nota in scheda titolo). Azzerarlo cancellava
    // anni reali — es. utile netto JNJ FY2023 (plusvalenza Kenvue) e FY2025.
    const sanityCheck = (field: 'revenues' | 'netIncome') => {
      let prev: number | null = null;
      for (const y of years) {
        const v = y[field];
        if (v === null || v === undefined) continue;
        if (prev !== null && prev !== 0 && Math.abs(v / prev - 1) > 0.5) {
          y.suspicious.push(field);
        }
        prev = v;
      }
    };
    sanityCheck('revenues');
    sanityCheck('netIncome');

    // Note sui concetti usati.
    const conceptNotes: string[] = [];
    const fys = years.map((y) => y.fy);
    const debtConceptList = fys.map((fy) => debtConcepts[fy]).filter((c): c is string => c !== null);
    const uniqueDebt = [...new Set(debtConceptList)];
    if (uniqueDebt.length > 1) {
      // Raggruppa anni consecutivi per concetto (caso KO: cambio dal FY2024).
      const ranges: { concept: string; from: number; to: number }[] = [];
      for (const fy of fys) {
        const c = debtConcepts[fy];
        if (!c) continue;
        const last = ranges[ranges.length - 1];
        if (last && last.concept === c && last.to === fy - 1) last.to = fy;
        else ranges.push({ concept: c, from: fy, to: fy });
      }
      const desc = ranges
        .map((r) => (r.from === r.to ? `${r.concept} (FY${r.from})` : `${r.concept} (FY${r.from}–${r.to})`))
        .join('; ');
      conceptNotes.push(`Debito: concetto EDGAR cambiato tra anni — ${desc}. Serie comunque confrontabile.`);
    }
    if (ocfConceptUsed.size > 0 && !ocfConceptUsed.has(0)) {
      const used = [...ocfConceptUsed].map((i) => ocfNames[i]).join(', ');
      conceptNotes.push(`Cassa operativa: concetto ${used}.`);
    }
    if (revenueConceptUsed.size > 0 && !revenueConceptUsed.has(0)) {
      const used = [...revenueConceptUsed].map((i) => revenueNames[i]).join(', ');
      conceptNotes.push(`Ricavi: concetto ${used} (Revenues assente o incompleto).`);
    }
    if (revenueConceptUsed.size > 1) {
      conceptNotes.push('Ricavi: concetto EDGAR cambiato tra anni.');
    }
    if (equityConceptUsed.size > 0 && !equityConceptUsed.has(0)) {
      const used = [...equityConceptUsed].map((i) => equityNames[i]).join(', ');
      conceptNotes.push(`Patrimonio netto: concetto ${used} (StockholdersEquity assente).`);
    }
    if (!anyDividends) {
      conceptNotes.push('Dividendi totali pagati assenti in EDGAR per tutti gli anni (n.d.; usare DPS Yahoo × azioni in circolazione oppure n.d.).');
    }

    return { ticker: symbol, cik, name, years, latestFy, conceptNotes };
  } catch {
    return null;
  }
}
