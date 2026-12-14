// Obiettivi di risparmio: quanto versare ogni mese per raggiungere
// un valore del portafoglio o un dividendo annuo entro una data.
// Ipotesi mostrate in pagina, niente scatola nera:
// - obiettivo di valore: rendimento annuo atteso 6% (composto mensile)
// - obiettivo di dividendo: i dividendi crescono del 5% l'anno e il
//   capitale aggiuntivo rende il rendimento medio attuale del portafoglio.

export interface GoalInput {
  type: 'valore' | 'dividendo';
  targetValue: number;
  targetDate: string | null;
  currentValue: number;
  currentAnnualDividends: number;
  weightedYield: number | null;
}

export interface GoalCalc {
  monthsLeft: number | null;
  monthly: number | null;
  progress: number | null;
  onTrack: boolean;
  note: string;
}

const ASSUMED_RETURN = 0.06;
const ASSUMED_DIV_GROWTH = 0.05;

function monthsBetween(from: Date, to: Date): number {
  const months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  return months + (to.getDate() >= from.getDate() ? 0 : -1);
}

export function computeGoal(input: GoalInput): GoalCalc {
  const { type, targetValue, targetDate, currentValue, currentAnnualDividends, weightedYield } = input;
  const now = new Date();
  const monthsLeft = targetDate ? monthsBetween(now, new Date(targetDate + 'T00:00:00')) : null;
  if (targetValue <= 0) return { monthsLeft, monthly: null, progress: null, onTrack: false, note: 'Obiettivo non valido.' };
  if (type === 'valore') {
    const progress = targetValue > 0 ? currentValue / targetValue : null;
    if (monthsLeft === null) return { monthsLeft, monthly: null, progress, onTrack: false, note: 'Serve una data di scadenza per calcolare il versamento mensile.' };
    if (monthsLeft <= 0) return { monthsLeft, monthly: null, progress, onTrack: currentValue >= targetValue, note: 'Scadenza già raggiunta.' };
    const years = monthsLeft / 12;
    const futureCurrent = currentValue * Math.pow(1 + ASSUMED_RETURN, years);
    if (futureCurrent >= targetValue) {
      return { monthsLeft, monthly: 0, progress, onTrack: true, note: 'Sei già in linea: con un rendimento del 6% annuo raggiungi l’obiettivo senza versamenti.' };
    }
    const rM = Math.pow(1 + ASSUMED_RETURN, 1 / 12) - 1;
    const monthly = ((targetValue - futureCurrent) * rM) / (Math.pow(1 + rM, monthsLeft) - 1);
    return { monthsLeft, monthly, progress, onTrack: false, note: `Ipotesi: rendimento annuo ${Math.round(ASSUMED_RETURN * 100)}%.` };
  }
  const progress = targetValue > 0 ? currentAnnualDividends / targetValue : null;
  if (monthsLeft === null) return { monthsLeft, monthly: null, progress, onTrack: false, note: 'Serve una data di scadenza per calcolare il versamento mensile.' };
  if (monthsLeft <= 0) return { monthsLeft, monthly: null, progress, onTrack: currentAnnualDividends >= targetValue, note: 'Scadenza già raggiunta.' };
  const years = monthsLeft / 12;
  const futureDiv = currentAnnualDividends * Math.pow(1 + ASSUMED_DIV_GROWTH, years);
  if (futureDiv >= targetValue) {
    return { monthsLeft, monthly: 0, progress, onTrack: true, note: 'Sei già in linea: con una crescita dei dividendi del 5% annuo raggiungi l’obiettivo senza versamenti.' };
  }
  if (weightedYield === null || weightedYield <= 0) {
    return { monthsLeft, monthly: null, progress, onTrack: false, note: 'Serve un rendimento da dividendo del portafoglio per calcolare il capitale necessario.' };
  }
  const extraDiv = targetValue - futureDiv;
  const capitalNeeded = extraDiv / weightedYield;
  const monthly = capitalNeeded / monthsLeft;
  return { monthsLeft, monthly, progress, onTrack: false, note: `Ipotesi: dividendi +${Math.round(ASSUMED_DIV_GROWTH * 100)}% l’anno, rendimento attuale ${(weightedYield * 100).toFixed(2)}%.` };
}
