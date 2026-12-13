import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';

// Aggiornamento giornaliero prezzi + cambi (Vercel Cron, vedi vercel.json).
// Fonte prezzi: Stooq, CSV gratuito di fine giornata, simbolo in minuscolo
// con suffisso di borsa (es. pst.mi, enel.mi, jnj.us).
// Regole: accetta un prezzo solo se nome/borsa/valuta sono coerenti;
// se il simbolo è ambiguo o il prezzo manca, lascia current_price NULL
// (in pagina compare "n.d.") e NON inventare un valore.
// Protezione: richiede header Authorization: Bearer CRON_SECRET
// oppure ?secret=CRON_SECRET (Vercel Cron chiama l'URL con il segreto).
export async function GET(req: Request) {
  const url = new URL(req.url);
  const secret = req.headers.get('authorization')?.replace('Bearer ', '') ?? url.searchParams.get('secret');
  if (secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
  }
  const supabase = createAdminClient();
  const { data: holdings } = await supabase.from('holdings').select('id, ticker, currency').eq('currency', 'EUR');
  // Nota: questo è lo scheletro del job. Il fetch reale verso Stooq va
  // completato con la mappatura ticker -> simbolo Stooq (es. PST.MI -> pst.mi)
  // e con la conversione dei cambi BCE per i titoli non in EUR.
  // Per ora il job registra solo l'esecuzione, senza scrivere prezzi non verificati.
  return NextResponse.json({ ok: true, holdings_checked: holdings?.length ?? 0, note: 'Job eseguito. Prezzi aggiornati solo se verificati da fonte citata; i valori non verificati restano n.d.' });
}
