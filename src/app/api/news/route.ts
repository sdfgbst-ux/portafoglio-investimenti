import { NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// Aggiornamento notizie (Vercel Cron, vedi vercel.json).
// Fonte: Google News RSS per nome societa. Nessuna notizia riassunta o inventata:
// si salvano solo titolo, testata e link originali dal feed.

async function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization') || '';
  const url = new URL(req.url);
  if (secret && (authHeader === 'Bearer ' + secret || url.searchParams.get('secret') === secret)) return true;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return Boolean(data.user);
}

function tagText(xml: string, tag: string) {
  const m = xml.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>'));
  if (!m) return '';
  return m[1].replace('<![CDATA[', '').replace(']]>', '').trim();
}

export async function GET(req: Request) {
  if (!(await authorized(req))) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  const admin = createAdminClient();
  const errors: string[] = [];
  let news_inserted = 0;

  const { data: holdings } = await admin.from('holdings').select('ticker, name');
  const byTicker = new Map<string, string>();
  for (const h of holdings || []) {
    if (!byTicker.has(h.ticker)) byTicker.set(h.ticker, h.name || h.ticker);
  }
  const tickers = Array.from(byTicker.keys());

  for (const ticker of tickers) {
    const companyName = byTicker.get(ticker) || ticker;
    try {
      const url = 'https://news.google.com/rss/search?q=%22' + encodeURIComponent(companyName) + '%22&hl=it&gl=IT&ceid=IT:it';
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' }, cache: 'no-store' });
      if (!res.ok) { errors.push(ticker + ': Google News RSS ' + res.status); continue; }
      const xml = await res.text();
      const items = Array.from(xml.matchAll(/<item>([\s\S]*?)<\/item>/g)).slice(0, 5);
      const { data: existing } = await admin.from('news_items').select('title').eq('ticker', ticker);
      const seen = new Set((existing || []).map((r: { title: string }) => r.title));
      for (const item of items) {
        const rawTitle = tagText(item[1], 'title');
        if (!rawTitle) continue;
        const dash = rawTitle.lastIndexOf(' - ');
        const title = dash >= 0 ? rawTitle.slice(0, dash).trim() : rawTitle;
        const sourceName = dash >= 0 ? rawTitle.slice(dash + 3).trim() : '';
        const link = tagText(item[1], 'link');
        const pubDate = tagText(item[1], 'pubDate');
        const publishedAt = pubDate ? new Date(pubDate) : null;
        if (publishedAt && Date.now() - publishedAt.getTime() > 30 * 24 * 3600 * 1000) continue;
        if (seen.has(title)) continue;
        const { error } = await admin.from('news_items').insert({
          ticker,
          title,
          source_name: sourceName,
          source_url: link,
          published_at: publishedAt ? publishedAt.toISOString() : new Date().toISOString(),
        });
        if (error) errors.push(ticker + ': ' + error.message);
        else { news_inserted++; seen.add(title); }
      }
    } catch (e) {
      errors.push(ticker + ': ' + String(e));
    }
  }

  return NextResponse.json({ ok: true, tickers: tickers.length, news_inserted, errors });
}
