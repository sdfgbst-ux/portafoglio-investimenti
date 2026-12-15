// Metriche di rischio pure e testabili, da chiusure giornaliere reali (Yahoo).
// Nessun fetch qui: le serie arrivano da fundamentals.ts (closes3y) e dalla
// fetch del benchmark in home. Tutte le funzioni restituiscono null quando
// i dati non bastano: mai inventare un rischio.
// - Beta: regressione OLS dei rendimenti giornalieri del titolo su quelli del
//   benchmark (covarianza / varianza del benchmark), su date comuni.
// - Volatilità annualizzata: deviazione standard campionaria dei rendimenti
//   giornalieri × √252.
// - Max drawdown: peggior calo picco-minimo sulle chiusure.
// - Medie mobili MM50/MM200: medie delle ultime 50/200 chiusure.
// - Correlazione: Pearson sui rendimenti giornalieri allineati per data;
//   solo con >= 200 giorni comuni, altrimenti null (specifica §D/E).

export interface DatedClose {
  date: string; // ISO YYYY-MM-DD
  close: number;
}

/** Rendimenti giornalieri semplici da una serie di chiusure ordinate per data. */
export function dailyReturns(closes: DatedClose[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const prev = closes[i - 1].close;
    const cur = closes[i].close;
    if (prev > 0 && cur > 0) out.push(cur / prev - 1);
  }
  return out;
}

/**
 * Allinea due serie per data: restituisce i rendimenti giornalieri delle sole
 * date comuni (il rendimento del giorno d è incluso solo se entrambe le serie
 * hanno la chiusura di d e del giorno di borsa precedente). Le serie in input
 * devono essere ordinate per data crescente.
 */
export function alignReturns(
  a: DatedClose[],
  b: DatedClose[],
): { a: number[]; b: number[]; commonDays: number } {
  const bByDate = new Map(b.map((p) => [p.date, p.close]));
  const aByDate = new Map(a.map((p) => [p.date, p.close]));
  const common = [...aByDate.keys()].filter((d) => bByDate.has(d)).sort();
  const ra: number[] = [];
  const rb: number[] = [];
  for (let i = 1; i < common.length; i++) {
    const prevDate = common[i - 1];
    const date = common[i];
    const aPrev = aByDate.get(prevDate)!;
    const aCur = aByDate.get(date)!;
    const bPrev = bByDate.get(prevDate)!;
    const bCur = bByDate.get(date)!;
    if (aPrev > 0 && aCur > 0 && bPrev > 0 && bCur > 0) {
      ra.push(aCur / aPrev - 1);
      rb.push(bCur / bPrev - 1);
    }
  }
  return { a: ra, b: rb, commonDays: ra.length };
}

function mean(xs: number[]): number {
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

/** Beta OLS: cov(rendimenti titolo, rendimenti benchmark) / var(benchmark). */
export function beta(returns: number[], benchReturns: number[]): number | null {
  if (returns.length < 20 || returns.length !== benchReturns.length) return null;
  const ma = mean(returns);
  const mb = mean(benchReturns);
  let cov = 0;
  let varB = 0;
  for (let i = 0; i < returns.length; i++) {
    cov += (returns[i] - ma) * (benchReturns[i] - mb);
    varB += (benchReturns[i] - mb) * (benchReturns[i] - mb);
  }
  if (varB === 0) return null;
  return cov / varB;
}

/** Correlazione di Pearson; null con < 200 giorni comuni (specifica §E). */
export function correlation(returns: number[], benchReturns: number[]): number | null {
  if (returns.length < 200 || returns.length !== benchReturns.length) return null;
  const ma = mean(returns);
  const mb = mean(benchReturns);
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < returns.length; i++) {
    cov += (returns[i] - ma) * (benchReturns[i] - mb);
    varA += (returns[i] - ma) * (returns[i] - ma);
    varB += (benchReturns[i] - mb) * (benchReturns[i] - mb);
  }
  if (varA === 0 || varB === 0) return null;
  return cov / Math.sqrt(varA * varB);
}

/** Volatilità annualizzata: dev. std. campionaria dei rendimenti × √252. */
export function annualizedVolatility(returns: number[]): number | null {
  if (returns.length < 20) return null;
  const m = mean(returns);
  const variance = returns.reduce((s, x) => s + (x - m) * (x - m), 0) / (returns.length - 1);
  return Math.sqrt(variance) * Math.sqrt(252);
}

/** Max drawdown (numero negativo, es. -0,18 = -18%): peggior calo picco-minimo. */
export function maxDrawdown(closes: DatedClose[]): number | null {
  if (closes.length < 2) return null;
  let peak = closes[0].close;
  let worst = 0;
  for (const p of closes) {
    if (p.close > peak) peak = p.close;
    const dd = p.close / peak - 1;
    if (dd < worst) worst = dd;
  }
  return worst;
}

export interface MovingAverages {
  ma50: number | null;
  ma200: number | null;
}

/** MM50 e MM200 sulle ultime chiusure; null se la storia è troppo corta. */
export function movingAverages(closes: DatedClose[]): MovingAverages {
  const avg = (n: number): number | null => {
    if (closes.length < n) return null;
    const slice = closes.slice(-n);
    return slice.reduce((s, p) => s + p.close, 0) / n;
  };
  return { ma50: avg(50), ma200: avg(200) };
}

export interface CrossSignal {
  type: 'golden' | 'death';
  date: string; // data del crossover (ultimo cambio di segno MM50-MM200)
}

/**
 * Rileva l'ultimo incrocio tra MM50 e MM200 (golden cross se la MM50 passa
 * sopra la MM200, death cross se passa sotto). Restituisce null se non c'è
 * mai stato un incrocio nella storia disponibile o se la storia è < 200 giorni.
 */
export function detectCross(closes: DatedClose[]): CrossSignal | null {
  if (closes.length < 201) return null;
  let prevDiff: number | null = null;
  let last: CrossSignal | null = null;
  for (let i = 200; i < closes.length; i++) {
    const ma50 =
      closes.slice(i - 49, i + 1).reduce((s, p) => s + p.close, 0) / 50;
    const ma200 =
      closes.slice(i - 199, i + 1).reduce((s, p) => s + p.close, 0) / 200;
    const diff = ma50 - ma200;
    if (prevDiff !== null && prevDiff !== 0 && diff !== 0 && Math.sign(diff) !== Math.sign(prevDiff)) {
      last = { type: diff > 0 ? 'golden' : 'death', date: closes[i].date };
    }
    prevDiff = diff;
  }
  return last;
}

/** Mediana di una serie numerica; null se vuota. */
export function median(xs: number[]): number | null {
  const s = [...xs].sort((a, b) => a - b);
  if (s.length === 0) return null;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
