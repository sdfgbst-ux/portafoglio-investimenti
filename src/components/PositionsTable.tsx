'use client';
import { useState } from 'react';
import { formatMoney, formatPct } from '@/lib/format';
import HoldingActions from '@/components/HoldingActions';
import Sparkline from '@/components/Sparkline';

// Tabella Posizioni ordinabile lato client (valore e rendimento) con sparkline
// a 30 giorni per ogni titolo. I dati arrivano dal server invariati: qui si
// ordina solo la vista. Nessuna libreria, solo useState.

export type PositionRow = {
  id: string;
  ticker: string;
  name: string | null;
  quantity: number;
  average_price: number;
  currency: string;
  current_price: number | null;
  current_price_currency: string | null;
  value: number | null;
  ret: number | null;
  currencyMismatch: boolean;
  closes30: { date: string; close: number }[];
};

type SortKey = 'value' | 'ret';
type SortState = { key: SortKey; dir: 'asc' | 'desc' } | null;

export default function PositionsTable({ rows }: { rows: PositionRow[] }) {
  const [sort, setSort] = useState<SortState>(null);

  function toggle(key: SortKey) {
    setSort((s) => (s && s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' }));
  }

  const sorted = [...rows];
  if (sort) {
    const { key, dir } = sort;
    sorted.sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return dir === 'asc' ? av - bv : bv - av;
    });
  }

  const arrow = (key: SortKey) => (sort?.key === key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '');

  return (
    <table className="mbb cards-mobile">
      <thead>
        <tr>
          <th>Titolo</th>
          <th className="num">Qtà</th>
          <th className="num">Prezzo medio</th>
          <th className="num">Attuale</th>
          <th className="num">
            <button type="button" className="sort-btn" onClick={() => toggle('value')} aria-sort={sort?.key === 'value' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
              Valore{arrow('value')}
            </button>
          </th>
          <th className="num">
            <button type="button" className="sort-btn" onClick={() => toggle('ret')} aria-sort={sort?.key === 'ret' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
              Rend.{arrow('ret')}
            </button>
          </th>
          <th>Andamento 30 gg</th>
          <th>Azioni</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((r) => (
          <tr key={r.id}>
            <td data-label="Titolo"><strong>{r.ticker}</strong><br /><span className="small">{r.name}</span>{r.currencyMismatch ? <><br /><span className="small">Valuta del prezzo diversa dalla valuta della posizione.</span></> : null}</td>
            <td className="num" data-label="Qtà">{r.quantity}</td>
            <td className="num" data-label="Prezzo medio">{formatMoney(r.average_price, r.currency)}</td>
            <td className="num" data-label="Attuale">{r.value != null ? formatMoney(r.current_price, r.current_price_currency ?? r.currency) : '—'}</td>
            <td className="num" data-label="Valore">{r.value != null ? formatMoney(r.value, r.currency) : '—'}</td>
            <td className={r.ret != null && r.ret >= 0 ? 'num pos' : 'num neg'} data-label="Rend.">{r.ret != null ? formatPct(r.ret) : '—'}</td>
            <td data-label="Andamento 30 gg"><Sparkline data={r.closes30} currency={r.current_price_currency ?? r.currency} /></td>
            <td data-label="Azioni"><HoldingActions holding={r} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
