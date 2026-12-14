'use client';

// Scarica il report come PDF: apre la stampa del browser, dove si sceglie
// "Salva come PDF". Nessun servizio a pagamento, niente librerie.
export default function PrintButton() {
  return <button type="button" className="no-print" onClick={() => window.print()}>Scarica PDF</button>;
}
