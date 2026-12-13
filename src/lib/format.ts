// Formattazione valuta: il codice ISO è quello della borsa di quotazione.
// Un titolo in euro riporta EUR, uno in dollari USD, uno in sterline GBP, ecc.
// Mai convertire il simbolo in $ per abitudine: la valuta è un dato, non un'etichetta.
export function formatMoney(amount: number | null | undefined, currency: string, locale = 'it-IT'): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return 'n.d.';
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return 'n.d.';
  return `${(value * 100).toFixed(2)} %`;
}

// Controllo di coerenza valuta: se il prezzo è in una valuta diversa da quella
// della posizione, il dato è sospetto e va segnalato, non nascosto.
export function currencyMismatch(positionCurrency: string, priceCurrency?: string | null): boolean {
  if (!priceCurrency) return false;
  return positionCurrency.toUpperCase() !== priceCurrency.toUpperCase();
}
