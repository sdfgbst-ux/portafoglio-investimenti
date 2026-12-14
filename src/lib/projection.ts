// Proiezione del portafoglio con dividendi reinvestiti (DRIP).
// Modello trasparente, ipotesi mostrate in pagina:
// - ogni anno il valore cresce del rendimento di capitale dello scenario
//   e i dividendi dell'anno vengono reinvestiti;
// - i dividendi crescono ogni anno del tasso di crescita dei dividendi
//   del portafoglio (media ponderata, o 5% se non verificabile).
// Scenari: bear +2%, base +6%, bull +10% di rendimento annuo di capitale.
// Non è una previsione: è una proiezione con ipotesi esplicite.

export interface ProjectionRow {
  years: number;
  bearValue: number;
  baseValue: number;
  bullValue: number;
  bearDividend: number;
  baseDividend: number;
  bullDividend: number;
}

export function computeProjection(input: {
  currentValue: number;
  annualDividends: number;
  dividendGrowth: number | null;
}): ProjectionRow[] {
  const g = input.dividendGrowth !== null && input.dividendGrowth > -0.05 && input.dividendGrowth < 0.2 ? input.dividendGrowth : 0.05;
  const scenarios = { bear: 0.02, base: 0.06, bull: 0.1 };
  const project = (years: number, r: number): { value: number; dividend: number } => {
    let value = input.currentValue;
    let div = input.annualDividends;
    for (let t = 0; t < years; t++) {
      value = value * (1 + r) + div;
      div = div * (1 + g);
    }
    return { value, dividend: div };
  };
  return [10, 20].map((years) => {
    const bear = project(years, scenarios.bear);
    const base = project(years, scenarios.base);
    const bull = project(years, scenarios.bull);
    return {
      years,
      bearValue: bear.value,
      baseValue: base.value,
      bullValue: bull.value,
      bearDividend: bear.dividend,
      baseDividend: base.dividend,
      bullDividend: bull.dividend,
    };
  });
}
