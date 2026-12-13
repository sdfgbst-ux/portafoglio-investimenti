import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';

// Aggiornamento giornaliero notizie (Vercel Cron).
// Le notizie vanno prese solo da feed / RSS ufficiali o da fonti citate
// (comunicati IR, Borsa Italiana, SEC) e salvate con titolo, fonte, data e URL.
// Non generare mai titoli o riassunti inventati: se una notizia non è
// verificabile, non va inserita in news_items.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const secret = req.headers.get('authorization')?.replace('Bearer ', '') ?? url.searchParams.get('secret');
  if (secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
  }
  const supabase = createAdminClient();
  const { count } = await supabase.from('news_items').select('*', { count: 'exact', head: true });
  return NextResponse.json({ ok: true, news_items: count ?? 0, note: 'Job eseguito. Inserire qui il fetch dai feed ufficiali con fonte e URL; nessun contenuto inventato.' });
}
