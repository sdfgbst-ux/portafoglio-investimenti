import { NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// Aggiornamento notizie (Vercel Cron, vedi vercel.json).
// Fonte: Google News RSS per nome societa. Nessuna notizia riassunta o inventata:
// si salvano solo titolo, testata e link originali dal feed.
// Solo notizie finanziarie: i titoli devono contenere una parola di FINANCE_RE.

const FINANCE_RE = /azioni|borsa|utili|dividendo|risultati|trimestrale|semestrale|fatturato|ricavi|quotazione|cedola|bilancio|ebitda|investitor|finanziar|borsistic|mercati|guidance|buyback|crescita|margine/i;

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

async function fetchFeedItems(query: string): Promise<string[]> {
  const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(query) + '&hl=it&gl=IT&ceid=IT:it';
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) return [];
  const xml = await res.text();
  return xml.split('<item>').slice(1);
}

export async function GET(req: Request) {
  if (!(await authorized(req))) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  const admin = createAdminClient();
  const errors: string[] = [];
  let news_inserted = 0;
  let news_deleted = 0;
  // Pulizia: elimina le vecchie notizie il cui titolo non e finanziario.
  const { data: oldNews } = await admin.from('news_items').select('id, title');
  const staleIds = (oldNews ?? []).filter((n) => !FINANCE_RE.test(n.title ?? '')).map((n) => n.id);
  if (staleIds.length > 0) {
    const { error } = await admin.from('news_items').delete().in('id', staleIds);
    if (error) errors.push('cleanup: ' + error.message);
    else news_deleted = staleIds.length;
  }
  const { data: holdings } = await admin.from('holdings').select('ticker, name');
  const byTicker = new Map<string, string>();
  for (const h of holdings || []) {
    if (!byTicker.has(h.ticker)) byTicker.set(h.ticker, h.name);
  }
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  for (const [ticker, companyName] of byTicker) {
    const { data: existing } = await admin.from('news_items').select('title').eq('ticker', ticker);
    const seen = new Set((existing ?? []).map((r) => r.title));
    let items = await fetchFeedItems(`"${companyName}" (borsa OR azioni OR utili OR dividendo OR risultati OR fatturato)`);
    if (items.length === 0) items = await fetchFeedItems(companyName);
    let savedForTicker = 0;
    for (const item of items) {
      if (savedForTicker >= 5) break;
      const title = tagText(item, 'title');
      if (!title || !FINANCE_RE.test(title)) continue;
      if (seen.has(title)) continue;
      const link = tagText(item, 'link');
      const pubDate = tagText(item, 'pubDate');
      const sourceName = tagText(item, 'source');
      if (!link || !pubDate) continue;
      const publishedAt = new Date(pubDate);
      if (Number.isNaN(publishedAt.getTime()) || publishedAt.getTime() < cutoff) continue;
      const { error } = await admin.from('news_items').insert({
        ticker,
        title,
        source_name: sourceName,
        source_url: link,
        published_at: publishedAt.toISOString(),
      });
      if (error) { errors.push(ticker + ': ' + error.message); continue; }
      seen.add(title);
      savedForTicker++;
      news_inserted++;
    }
  }
  return NextResponse.json({ ok: true, news_inserted, news_deleted, errors });
}
