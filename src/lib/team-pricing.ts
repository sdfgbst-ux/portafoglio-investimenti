// Metodo del team per il prezzo obiettivo (pricing).
// Tre "voci" del team, tutte da dati REALI e gratuiti:
//  1. Consenso (peso 50%) — target medio degli analisti in company_data, se presente.
//     È l'ancora del metodo: il report del team usa il consenso prima di tutto.
//  2. Base scenari del team (peso 35%) — il target "base" degli scenari già
//     generati in automatico (consenso se presente, altrimenti centro del range).
//  3. Fondamentale DDM a due stadi (peso 15%) — modello di Gordon in due fasi:
//     il dividendo cresce al tasso di crescita dei dividendi reali degli ultimi
//     anni (CAGR dai dividendi annuali, limitato tra 0% e 6%) per 10 anni, poi
//     al 3% terminale; tasso richiesto 8%. Il voto DDM è limitato dentro il
//     range reale a 52 settimane: un modello non può valere più del mercato
//     ha mai pagato nell'ultimo anno. È un controllo di reddito, non un DCF:
//     il team non si affida ai DCF online (sono in conflitto tra loro).
// Obiettivo del team = media ponderata delle voci disponibili (pesi rinormalizzati).
// Giudizio: upside > +10% Sottovalutato; tra -10% e +10% Equo; < -10% Sopravvalutato.
// Ipotesi e pesi sono scritti qui e mostrati nella pagina: niente scatola nera.
// Non è consulenza finanziaria: è un metodo interno, trasparente e verificabile.

export interface TeamPrice {
  ddm: number | null;
  dividendGrowth: number | null;
  consensus: number | null;
  scenarioBase: number | null;
  composite: number | null;
  upside: number | null;
  verdict: 'Sottovalutato' | 'Equo' | 'Sopravvalutato' | 'n.d.';
  votesUsed: string[];
}

const REQUIRED_RETURN = 0.08;
const TERMINAL_GROWTH = 0.03;
const MAX_GROWTH = 0.06;
const EXPLICIT_YEARS = 10;

function twoStageDdm(ttmDividend: number, growth: number): number {
  let pv = 0;
  for (let t = 1; t <= EXPLICIT_YEARS; t++) {
    pv += (ttmDividend * Math.pow(1 + growth, t)) / Math.pow(1 + REQUIRED_RETURN, t);
  }
  const d10 = ttmDividend * Math.pow(1 + growth, EXPLICIT_YEARS);
  const terminal = (d10 * (1 + TERMINAL_GROWTH)) / (REQUIRED_RETURN - TERMINAL_GROWTH);
  return pv + terminal / Math.pow(1 + REQUIRED_RETURN, EXPLICIT_YEARS);
}

export function computeTeamPrice(input: {
  price: number | null;
  ttmDividend: number | null;
  dividendEvents: { date: string; amount: number }[];
  consensusTarget: number | null;
  scenarioBase: number | null;
  low52: number | null;
  high52: number | null;
}): TeamPrice {
  const { price, ttmDividend, dividendEvents, consensusTarget, scenarioBase, low52, high52 } = input;
  // Crescita dei dividendi: dividendi annuali reali per anno solare.
  // Il DDM usa solo gli ultimi 4 anni di eventi (la finestra di fetch è
  // di 6 anni per la crescita a 5 anni): così il metodo non cambia.
  const fourYearsAgo = new Date(Date.now() - 4 * 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const ddmEvents = dividendEvents.filter((ev) => ev.date >= fourYearsAgo);
  let dividendGrowth: number | null = null;
  const byYear = new Map<string, number>();
  for (const ev of ddmEvents) {
    const y = ev.date.slice(0, 4);
    byYear.set(y, (byYear.get(y) ?? 0) + ev.amount);
  }
  const years = [...byYear.entries()].sort(([a], [b]) => a.localeCompare(b));
  if (years.length >= 2) {
    const first = years[0][1];
    const last = years[years.length - 1][1];
    const span = years.length - 1;
    if (first > 0 && last > 0 && span > 0) {
      const cagr = Math.pow(last / first, 1 / span) - 1;
      dividendGrowth = Math.min(Math.max(cagr, 0), MAX_GROWTH);
    }
  }
  let ddm: number | null = null;
  if (ttmDividend !== null && ttmDividend > 0 && dividendGrowth !== null) {
    const raw = twoStageDdm(ttmDividend, dividendGrowth);
    // Guardrail: il voto DDM resta dentro il range reale a 52 settimane.
    ddm = low52 !== null && high52 !== null && high52 > low52 ? Math.min(Math.max(raw, low52), high52) : raw;
  }
  const consensus = consensusTarget !== null && consensusTarget > 0 ? consensusTarget : null;
  const base = scenarioBase !== null && scenarioBase > 0 ? scenarioBase : null;
  const votes: { label: string; value: number; weight: number }[] = [];
  if (consensus !== null) votes.push({ label: 'Consenso', value: consensus, weight: 0.5 });
  if (base !== null) votes.push({ label: 'Base scenari del team', value: base, weight: 0.35 });
  if (ddm !== null) votes.push({ label: 'Fondamentale (DDM)', value: ddm, weight: 0.15 });
  const totalWeight = votes.reduce((s, v) => s + v.weight, 0);
  const composite = totalWeight > 0 ? votes.reduce((s, v) => s + (v.value * v.weight) / totalWeight, 0) : null;
  const upside = composite !== null && price !== null && price > 0 ? composite / price - 1 : null;
  const verdict: TeamPrice['verdict'] =
    upside === null ? 'n.d.' : upside > 0.1 ? 'Sottovalutato' : upside < -0.1 ? 'Sopravvalutato' : 'Equo';
  return { ddm, dividendGrowth, consensus, scenarioBase: base, composite, upside, verdict, votesUsed: votes.map((v) => v.label) };
}
