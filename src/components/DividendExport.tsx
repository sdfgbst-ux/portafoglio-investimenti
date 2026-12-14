'use client';
export default function DividendExport({ dividends }: { dividends: { ticker: string; amount: number; currency: string; payment_date: string }[] }) {
  function download() {
    const header = 'Ticker;Importo;Valuta;Data pagamento\n';
    const rows = dividends.map((d) => `${d.ticker};${String(d.amount).replace('.', ',')};${d.currency};${d.payment_date}`).join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'dividendi.csv'; a.click(); URL.revokeObjectURL(url);
  }
  return <button type="button" onClick={download} disabled={dividends.length === 0}>Scarica Excel dividendi (CSV)</button>;
}
