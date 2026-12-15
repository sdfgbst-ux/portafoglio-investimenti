'use client';
import { useState } from 'react';

// Notizie finanziarie filtrabili per ticker (select con i ticker presenti).
// Filtro solo lato client: i dati arrivano dal server invariati.

export type NewsItem = {
  id: string;
  ticker: string;
  title: string;
  source_url: string;
  source_name: string | null;
  published_at: string;
};

export default function NewsList({ items }: { items: NewsItem[] }) {
  const [ticker, setTicker] = useState('');
  const tickers = [...new Set(items.map((n) => n.ticker))].sort();
  const shown = (ticker ? items.filter((n) => n.ticker === ticker) : items).slice(0, 10);
  return (
    <div>
      <p>
        <label>
          Filtra per titolo:{' '}
          <select value={ticker} onChange={(e) => setTicker(e.target.value)} aria-label="Filtra notizie per titolo">
            <option value="">Tutti i titoli</option>
            {tickers.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>
        {ticker ? <span className="small"> · {shown.length} {shown.length === 1 ? 'notizia' : 'notizie'} per {ticker}</span> : null}
      </p>
      {shown.length === 0 ? (
        <p className="small">Nessuna notizia per {ticker}.</p>
      ) : (
        shown.map((n) => (
          <article key={n.id} className="news-item">
            <span className="news-tag">{n.ticker}</span>
            <h3><a href={n.source_url} target="_blank" rel="noreferrer">{n.title}</a></h3>
            <p className="news-meta">{n.source_name} · {new Date(n.published_at).toLocaleDateString('it-IT')}</p>
          </article>
        ))
      )}
    </div>
  );
}
