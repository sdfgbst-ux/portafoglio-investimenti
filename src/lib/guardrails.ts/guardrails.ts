// Guardrail di costruzione del portafoglio (metodo del team).
// Soglie predefinite, modificabili dall'utente in home:
// - peso massimo di una singola posizione: 25% del portafoglio
// - peso massimo di un settore: 40%
// - rendimento da dividendo minimo: 2% annuo (solo per i titoli che
//   pagano dividendi: se un titolo non ha mai pagato dividendi, il
//   controllo del rendimento non si applica perché il dato non è verificabile).

export const DEFAULT_GUARDRAILS = {
  maxPositionWeight: 25,
  maxSectorWeight: 40,
  minYield: 2,
};

export interface GuardrailHolding {
  ticker: string;
  weightPct: number;
  sector: string | null;
  yieldPct: number | null;
  paysDividends: boolean;
}

export interface GuardrailBreach {
  kind: 'posizione' | 'settore' | 'rendimento';
  ticker: string;
  message: string;
}

export function checkGuardrails(
  holdings: GuardrailHolding[],
  thresholds: { maxPositionWeight: number; maxSectorWeight: number; minYield: number },
): GuardrailBreach[] {
  const breaches: GuardrailBreach[] = [];
  for (const h of holdings) {
    if (h.weightPct > thresholds.maxPositionWeight) {
      breaches.push({
        kind: 'posizione',
        ticker: h.ticker,
        message: `${h.ticker}: peso ${h.weightPct.toFixed(1)}% oltre il limite del ${thresholds.maxPositionWeight}% per singola posizione`,
      });
    }
    if (h.paysDividends && h.yieldPct !== null && h.yieldPct < thresholds.minYield) {
      breaches.push({
        kind: 'rendimento',
        ticker: h.ticker,
        message: `${h.ticker}: rendimento da dividendo ${h.yieldPct.toFixed(2)}% sotto il minimo del ${thresholds.minYield}%`,
      });
    }
  }
  const bySector = new Map<string, number>();
  for (const h of holdings) {
    if (!h.sector) continue;
    bySector.set(h.sector, (bySector.get(h.sector) ?? 0) + h.weightPct);
  }
  for (const [sector, weight] of bySector) {
    if (weight > thresholds.maxSectorWeight) {
      breaches.push({
        kind: 'settore',
        ticker: sector,
        message: `Settore ${sector}: peso ${weight.toFixed(1)}% oltre il limite del ${thresholds.maxSectorWeight}%`,
      });
    }
  }
  return breaches;
}
