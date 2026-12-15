// Linguaggio di colore coerente per gli stati (classi in globals.css:
// .stat-good verde, .stat-warn ambra, .stat-bad rosso). "n.d." resta senza
// colore. Il colore segna solo uno stato (rendimento, verdetto, guardrail,
// passo fatto): mai titoli, link, sfondi o bordi.

// Segno di un rendimento o di una variazione: positivo verde, negativo rosso.
export function signClass(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return '';
  return v >= 0 ? 'stat-good' : 'stat-bad';
}

// Verdetto di qualità del dividendo: Eccellente/Buono verde, Medio ambra,
// Debole rosso, "n.d." senza colore.
export function qualityVerdictClass(v: string | null | undefined): string {
  if (v === 'Eccellente' || v === 'Buono') return 'stat-good';
  if (v === 'Medio') return 'stat-warn';
  if (v === 'Debole') return 'stat-bad';
  return '';
}

// Verdetto di valutazione (prezzo team, scheda titolo, check-up):
// Sottovalutato verde, Equo o giudizio sospeso ambra, Sopravvalutato rosso.
export function valuationVerdictClass(v: string | null | undefined): string {
  if (v === 'Sottovalutato') return 'stat-good';
  if (v === 'Equo' || v === 'Giudizio sospeso — metodi discordi') return 'stat-warn';
  if (v === 'Sopravvalutato') return 'stat-bad';
  return '';
}
