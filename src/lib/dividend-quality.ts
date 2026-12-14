// Punteggio di qualità del dividendo (metodo del team, dati reali).
// Quattro componenti, ciascuna da dati verificati; i componenti senza dati
// sono esclusi e il punteggio è rinormalizzato su quelli disponibili
// (come il prezzo obiettivo del team). Punteggio 0-100.
//  1. Crescita del dividendo a 5 anni (30 pt): >=5% 30, 2-5% 20, 0-2% 10, <0 0.
//  2. Anni consecutivi di crescita (25 pt): >=10 anni 25, 5-9 18, 2-4 10, <2 0.
//     Anni verificati dai dividendi reali (max 10 per i dati disponibili).
//  3. Payout su EPS (25 pt): dividendo 12 mesi / EPS; <=60% 25, 60-80% 15,
//     80-100% 5, >100% o EPS <= 0 0. Serve l'EPS in company_data.
//  4. Debito su FCF (20 pt): debito totale / FCF annuo; <=2 20, 2-4 12, >4 0.
//     Servono debito e FCF in company_data (bilancio o inserimento manuale).
// Giudizio: >=80 Eccellente, 60-79 Buono, 40-59 Medio, <40 Debole.
// "n.d." = componente non calcolabile (dati mancanti), non un voto zero.

export interface QualityComponent {
  label: string;
  value: string;
  points: number | null;
  maxPoints: number;
}

export interface DividendQuality {
  score: number | null;
  verdict: 'Eccellente' | 'Buono' | 'Medio' | 'Debole' | 'n.d.';
  components: QualityComponent[];
}

export function computeDividendQuality(input: {
  dividendGrowth5y: number | null;
  dividendStreakYears: number;
  ttmDividend: number;
  eps: number | null;
  totalDebt: number | null;
  fcf: number | null;
}): DividendQuality {
  const components: QualityComponent[] = [];
  if (input.dividendGrowth5y !== null) {
    const g = input.dividendGrowth5y * 100;
    const points = g >= 5 ? 30 : g >= 2 ? 20 : g >= 0 ? 10 : 0;
    components.push({ label: 'Crescita dividendo 5 anni', value: `${g.toFixed(1)}%`, points, maxPoints: 30 });
  } else {
    components.push({ label: 'Crescita dividendo 5 anni', value: 'n.d.', points: null, maxPoints: 30 });
  }
  const streak = input.dividendStreakYears;
  const streakPoints = streak >= 10 ? 25 : streak >= 5 ? 18 : streak >= 2 ? 10 : 0;
  components.push({ label: 'Anni consecutivi di crescita', value: `${streak} anni`, points: streakPoints, maxPoints: 25 });
  if (input.eps !== null && input.eps > 0 && input.ttmDividend > 0) {
    const payout = input.ttmDividend / input.eps;
    const points = payout <= 0.6 ? 25 : payout <= 0.8 ? 15 : payout <= 1 ? 5 : 0;
    components.push({ label: 'Payout su EPS', value: `${(payout * 100).toFixed(0)}%`, points, maxPoints: 25 });
  } else {
    components.push({ label: 'Payout su EPS', value: 'n.d.', points: null, maxPoints: 25 });
  }
  if (input.totalDebt !== null && input.fcf !== null && input.fcf > 0) {
    const ratio = input.totalDebt / input.fcf;
    const points = ratio <= 2 ? 20 : ratio <= 4 ? 12 : 0;
    components.push({ label: 'Debito / FCF', value: `${ratio.toFixed(1)}x`, points, maxPoints: 20 });
  } else {
    components.push({ label: 'Debito / FCF', value: 'n.d.', points: null, maxPoints: 20 });
  }
  const available = components.filter((c) => c.points !== null);
  const score =
    available.length > 0
      ? (available.reduce((s, c) => s + (c.points as number), 0) / available.reduce((s, c) => s + c.maxPoints, 0)) * 100
      : null;
  const verdict: DividendQuality['verdict'] =
    score === null ? 'n.d.' : score >= 80 ? 'Eccellente' : score >= 60 ? 'Buono' : score >= 40 ? 'Medio' : 'Debole';
  return { score, verdict, components };
}
