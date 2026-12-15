// Check-up portafoglio (Fase 2, punto 1): riepilogo per titolo e di
// portafoglio a partire dai verdetti già calcolati dalla Scheda titolo
// (analyzeStock) e dalla Qualità del dividendo (computeDividendQuality).
// Funzione pura e testabile: nessun fetch, nessun ricalcolo, mai dati
// inventati (ogni metrica mancante è null e in pagina diventa "n.d.").
// Regole del riepilogo, semplici e trasparenti (soglie qui sotto):
//  - Rischi: payout su EPS > 80%, beta 1 anno > 1,2, peso del primo titolo
//    > 25%, dividendo tagliato negli ultimi 10 anni, giudizio sospeso
//    perché i 4 metodi di valutazione non concordano.
//  - Opportunità: titolo Sottovalutato con qualità Buono o Eccellente;
//    crescita dividendo 5 anni > 5% con payout su EPS < 60%.
// Ogni voce cita il titolo e il numero che la motiva.

import { formatPct } from './format';
import type { Valuation } from './stock-analysis';
import type { DividendQuality } from './dividend-quality';

export interface CheckupRowInput {
  holdingId: string;
  ticker: string;
  verdict: Valuation['verdict'];
  qualityScore: number | null;
  qualityVerdict: DividendQuality['verdict'];
  payoutEps: number | null;
  cuts10y: number[];
  growth5y: number | null;
  beta1y: number | null;
  volatility1y: number | null;
  weight: number | null; // peso nel portafoglio (frazione), null se n.d.
}

export interface CheckupSummary {
  rows: CheckupRowInput[];
  qualityCounts: Record<string, number>;
  risks: string[];
  opportunities: string[];
}

export function buildCheckup(
  rows: CheckupRowInput[],
  topHolding: { ticker: string; weight: number | null } | null,
): CheckupSummary {
  const qualityCounts: Record<string, number> = {
    Eccellente: 0,
    Buono: 0,
    Medio: 0,
    Debole: 0,
    'n.d.': 0,
  };
  for (const r of rows) {
    qualityCounts[r.qualityVerdict] = (qualityCounts[r.qualityVerdict] ?? 0) + 1;
  }

  const risks: string[] = [];
  for (const r of rows) {
    if (r.payoutEps != null && r.payoutEps > 0.8) {
      risks.push(`${r.ticker}: payout su EPS ${formatPct(r.payoutEps)} (sopra 80%)`);
    }
    if (r.beta1y != null && r.beta1y > 1.2) {
      risks.push(`${r.ticker}: beta 1 anno ${r.beta1y.toFixed(2)} (sopra 1,2)`);
    }
    if (r.cuts10y.length > 0) {
      risks.push(`${r.ticker}: dividendo tagliato negli ultimi 10 anni (${r.cuts10y.join(', ')})`);
    }
    if (r.verdict === 'Giudizio sospeso — metodi discordi') {
      risks.push(`${r.ticker}: giudizio sospeso, i 4 metodi di valutazione non concordano`);
    }
  }
  if (topHolding?.ticker != null && topHolding.weight != null && topHolding.weight > 0.25) {
    risks.push(`${topHolding.ticker}: peso ${formatPct(topHolding.weight)} del portafoglio (sopra 25%)`);
  }

  const opportunities: string[] = [];
  for (const r of rows) {
    if (r.verdict === 'Sottovalutato' && (r.qualityVerdict === 'Buono' || r.qualityVerdict === 'Eccellente')) {
      opportunities.push(
        `${r.ticker}: sottovalutato con qualità ${r.qualityVerdict.toLowerCase()}${r.qualityScore != null ? ` (${r.qualityScore.toFixed(0)}/100)` : ''}`,
      );
    }
    if (r.growth5y != null && r.growth5y > 0.05 && r.payoutEps != null && r.payoutEps < 0.6) {
      opportunities.push(
        `${r.ticker}: crescita dividendo 5 anni ${formatPct(r.growth5y)} con payout su EPS ${formatPct(r.payoutEps)} (sotto 60%)`,
      );
    }
  }

  return { rows, qualityCounts, risks, opportunities };
}
