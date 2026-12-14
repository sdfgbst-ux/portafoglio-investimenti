'use client';
import { useEffect, useRef, useState } from 'react';

// Ricerca di un titolo per nome ("Poste" -> PST.MI) o simbolo.
// Chiama /api/search (Yahoo Finance, gratis). Alla scelta compila ticker e nome
// del modulo che lo contiene, così non serve conoscere il simbolo esatto.
export interface SearchPick { symbol: string; name: string; exchange: string; type: string }

export default function TickerSearch({ onSelect }: { onSelect: (pick: SearchPick) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchPick[]>([]);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (query.trim().length < 2) { setResults([]); setOpen(false); return; }
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query.trim())}`);
        const json = await res.json();
        setResults(json.results ?? []);
        setOpen(true);
      } catch {
        setResults([]);
      }
    }, 300);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [query]);

  return (
    <div style={{ position: 'relative' }}>
      <input
        placeholder="Cerca per nome o simbolo (es. Poste, Enel, Coca-Cola)"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => { if (results.length > 0) setOpen(true); }}
        autoComplete="off"
      />
      {open && results.length > 0 && (
        <div style={{ position: 'absolute', zIndex: 10, left: 0, right: 0, background: '#fff', border: '1px solid #c9d2dc', borderRadius: 2 }}>
          {results.map((r) => (
            <button
              key={r.symbol}
              type="button"
              style={{ display: 'block', width: '100%', textAlign: 'left', background: '#fff', color: '#1f2a37', border: 'none', borderBottom: '1px solid #e3e8ee', padding: '8px 10px', margin: 0, cursor: 'pointer' }}
              onClick={() => { onSelect(r); setQuery(`${r.symbol} — ${r.name}`); setOpen(false); }}
            >
              <strong>{r.symbol}</strong> — {r.name} <span style={{ color: '#6b7684' }}>({r.exchange} · {r.type})</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
