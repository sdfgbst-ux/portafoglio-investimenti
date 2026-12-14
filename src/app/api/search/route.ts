import { NextResponse } from 'next/server';

// Ricerca titoli per nome o simbolo (Yahoo Finance search, gratuita, senza chiave).
// Restituisce i primi 8 risultati tra azioni ed ETF, con simbolo, nome e borsa.
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') ?? '').trim();
  if (q.length < 2) return NextResponse.json({ results: [] });
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&lang=it-IT&region=IT&quotesCount=8&newsCount=0`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' },
      cache: 'no-store',
    });
    if (!res.ok) return NextResponse.json({ results: [] });
    const json = await res.json();
    const quotes = (json?.quotes ?? []).filter((x: any) => x?.symbol && (x.quoteType === 'EQUITY' || x.quoteType === 'ETF'));
    return NextResponse.json({
      results: quotes.slice(0, 8).map((x: any) => ({
        symbol: x.symbol,
        name: x.longname || x.shortname || x.symbol,
        exchange: x.exchDisp || x.exchange || '',
        type: x.quoteType === 'ETF' ? 'ETF' : 'Azione',
      })),
    });
  } catch {
    return NextResponse.json({ results: [] });
  }
}
