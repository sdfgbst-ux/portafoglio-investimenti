export type HoldingCalc = {
  ticker: string;
  quantity: number;
  averagePrice: number;
  currency: string;
  currentPrice: number | null;
  dividendsReceived: number; // nella valuta della posizione, o convertiti in EUR a monte
};

export function holdingCost(h: HoldingCalc): number {
  return h.quantity * h.averagePrice;
}

export function holdingValue(h: HoldingCalc): number | null {
  if (h.currentPrice === null) return null; // prezzo non verificato: non inventarlo
  return h.quantity * h.currentPrice;
}

export function holdingReturnPct(h: HoldingCalc): number | null {
  const value = holdingValue(h);
  const cost = holdingCost(h);
  if (value === null || cost === 0) return null;
  return (value + h.dividendsReceived - cost) / cost;
}

// Rendimento sui dividendi rispetto al costo (yield on cost)
export function dividendYieldOnCost(h: HoldingCalc): number | null {
  const cost = holdingCost(h);
  if (cost === 0) return null;
  return h.dividendsReceived / cost;
}

export type ScenarioInput = { scenario: 'bear' | 'base' | 'bull'; targetPrice: number; probability: number };

export function expectedTarget(scenarios: ScenarioInput[]): number | null {
  if (!scenarios.length) return null;
  const totalProb = scenarios.reduce((s, x) => s + x.probability, 0);
  if (totalProb <= 0) return null;
  return scenarios.reduce((s, x) => s + x.targetPrice * x.probability, 0) / totalProb;
}

export function upsideDownside(currentPrice: number | null, targetPrice: number | null): number | null {
  if (currentPrice === null || targetPrice === null || currentPrice === 0) return null;
  return (targetPrice - currentPrice) / currentPrice;
}
