'use client';

import { useState } from 'react';
import { formatMoney } from '@/lib/format';

// Una riga della lista ordini: il delta del piano di ribilanciamento tradotto
// in un ordine stimato al prezzo corrente verificato.
// quantity è null quando il prezzo corrente non è verificato (riga 'n.d.'),
// 0 quando il delta è troppo piccolo per un'azione intera (riga saltata).
export type RebalanceOrder = {
  ticker: string;
  name: string | null;
  side: 'Acquista' | 'Vendi';
  deltaEur: number;
  price: number | null;
  priceCurrency: string;
  priceEur: number | null;
  quantity: number | null;
  estimatedEur: number | null;
};

const HEADERS = ['Titolo', 'Lato', 'Quantità', 'Prezzo corrente', 'Valuta prezzo', 'Prezzo corrente (EUR)', 'Controvalore stimato (EUR)'];

function numIt(v: number | null, decimals = 2): string {
  if (v == null) return '';
  return v.toFixed(decimals).replace('.', ',');
}

function escCsv(v: string | number | null): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return s.includes(';') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function OrdersList({ orders, skipped }: { orders: RebalanceOrder[]; skipped: RebalanceOrder[] }) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'ok' | 'fail'>('idle');

  if (orders.length === 0 && skipped.length === 0) {
    return <p className="small">Nessun ordine: nessun titolo è sopra la soglia di ribilanciamento (importo di almeno 100 € e oltre 1 punto percentuale di distanza dall&apos;obiettivo).</p>;
  }

  const totalBuy = orders.reduce((s, o) => s + (o.side === 'Acquista' && o.estimatedEur != null ? o.estimatedEur : 0), 0);
  const totalSell = orders.reduce((s, o) => s + (o.side === 'Vendi' && o.estimatedEur != null ? o.estimatedEur : 0), 0);
  const hasTotals = orders.some((o) => o.estimatedEur != null);

  function csvText(): string {
    const lines: string[] = [HEADERS.join(';')];
    for (const o of orders) {
      lines.push([
        o.ticker,
        o.side,
        o.quantity != null ? String(o.quantity) : 'n.d.',
        o.price != null ? numIt(o.price) : 'n.d.',
        o.priceCurrency,
        o.priceEur != null ? numIt(o.priceEur) : 'n.d.',
        o.estimatedEur != null ? numIt(o.estimatedEur) : '',
      ].map(escCsv).join(';'));
    }
    return lines.join('\n');
  }

  function downloadCsv() {
    const blob = new Blob(['\ufeff' + csvText()], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ordini-ribilanciamento.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  function clipboardText(): string {
    const lines: string[] = [HEADERS.join('\t')];
    for (const o of orders) {
      lines.push([
        o.ticker,
        o.side,
        o.quantity != null ? String(o.quantity) : 'n.d.',
        o.price != null ? numIt(o.price) : 'n.d.',
        o.priceCurrency,
        o.priceEur != null ? numIt(o.priceEur) : 'n.d.',
        o.estimatedEur != null ? numIt(o.estimatedEur) : 'n.d.',
      ].join('\t'));
    }
    return lines.join('\n');
  }

  async function copyOrders() {
    const text = clipboardText();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopyStatus('ok');
        return;
      }
      throw new Error('clipboard non disponibile');
    } catch {
      // Fallback per browser senza Clipboard API (o senza permessi):
      // selezione tramite textarea temporanea.
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        setCopyStatus(ok ? 'ok' : 'fail');
      } catch {
        setCopyStatus('fail');
      }
    }
  }

  return (
    <>
      <p className="small"><strong>Proposta, non ordini eseguiti: l&apos;esecuzione resta tua su Fineco. Le quantità sono stimate al prezzo corrente, che può cambiare.</strong></p>
      {orders.length === 0 ? (
        <p className="small">Nessun ordine eseguibile: tutti i delta sopra soglia sono troppo piccoli per un&apos;azione intera (vedi sotto).</p>
      ) : (
        <>
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Lato</th><th className="num">Quantità</th><th className="num">Prezzo corrente</th><th className="num">Controvalore stimato (EUR)</th></tr></thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.ticker}>
                  <td><strong>{o.ticker}</strong>{o.name ? <><br /><span className="small">{o.name}</span></> : null}</td>
                  <td>{o.side}</td>
                  <td className="num">{o.quantity != null ? o.quantity : 'n.d.'}</td>
                  <td className="num">{o.price != null ? formatMoney(o.price, o.priceCurrency) : 'n.d.'}{o.priceEur != null && o.priceCurrency !== 'EUR' ? ` (${formatMoney(o.priceEur, 'EUR')})` : ''}</td>
                  <td className="num">{o.estimatedEur != null ? formatMoney(o.estimatedEur, 'EUR') : 'n.d.'}</td>
                </tr>
              ))}
            </tbody>
            {hasTotals && (
              <tfoot>
                <tr><td colSpan={4}><strong>Totale acquisti stimati</strong></td><td className="num"><strong>{formatMoney(totalBuy, 'EUR')}</strong></td></tr>
                <tr><td colSpan={4}><strong>Totale vendite stimate</strong></td><td className="num"><strong>{formatMoney(totalSell, 'EUR')}</strong></td></tr>
              </tfoot>
            )}
          </table>
          {!hasTotals && <p className="small">Totale non calcolabile: nessun prezzo corrente verificato per questi titoli.</p>}
          <p>
            <button type="button" onClick={downloadCsv}>Scarica ordini (CSV)</button>{' '}
            <button type="button" onClick={copyOrders}>Copia ordini</button>{' '}
            {copyStatus === 'ok' && <span className="small">Ordini copiati negli appunti.</span>}
            {copyStatus === 'fail' && <span className="small">Copia automatica non disponibile: seleziona la tabella e copia manualmente.</span>}
          </p>
          <p className="small">Le quantità sono arrotondate per difetto a azioni intere al prezzo corrente verificato; i titoli in valuta estera sono convertiti in euro con il cambio Frankfurter (BCE) già usato dal portafoglio. I titoli senza prezzo verificato mostrano &apos;n.d.&apos; e non entrano nei totali.</p>
        </>
      )}
      {skipped.length > 0 && (
        <p className="small">Saltati (delta troppo piccolo per un&apos;azione intera): {skipped.map((o) => `${o.ticker} (${o.side === 'Acquista' ? 'acquisto' : 'vendita'} di ${formatMoney(o.deltaEur, 'EUR')})`).join('; ')}.</p>
      )}
    </>
  );
}
