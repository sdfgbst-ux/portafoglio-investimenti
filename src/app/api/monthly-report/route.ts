import { NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// Report mensile automatico (stile JPM): il giorno 1 di ogni mese alle
// 06:50 UTC (Vercel Cron, vedi vercel.json; dopo refresh 06:25 e news 06:43)
// salva in `reports` uno snapshot del portafoglio per ogni utente con
// almeno una posizione: posizioni con prezzo corrente verificato e valore
// in EUR, KPI (valore totale, costo, rendimento, dividendi 12 mesi,
// numero posizioni). Upsert su (user_id, month) per il mese corrente.
// L'avviso "report pronto" va in `alerts` (tipo 'report'): lo mostra il
// cron avvisi esistente delle 07:45, senza nuovi canali di notifica.
// Prezzi e cambi: quelli gia' aggiornati dal refresh delle 07:25
// (Yahoo Finance, Frankfurter/BCE). Mai inventare un prezzo: una posizione
// senza prezzo verificato resta con valore nullo nello snapshot.

async function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const authHeader = req.headers.get('authorization') || '';
    if (authHeader === `Bearer ${secret}`) return true;
    const url = new URL(req.url);
    if (url.searchParams.get('secret') === secret) return true;
  }
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return !!data.user;
}

type ReportPosition = {
  ticker: string;
  name: string | null;
  quantity: number;
  average_price: number;
  currency: string;
  current_price: number | null;
  current_price_currency: string | null;
  value_eur: number | null;
  cost_eur: number;
  return_pct: number | null;
  dividends_12m_eur: number;
};

type ReportSnapshot = {
  month: string;
  generated_at: string;
  positions: ReportPosition[];
  kpis: {
    total_value_eur: number;
    total_cost_eur: number;
    return_pct: number | null;
    dividends_12m_eur: number;
    positions_count: number;
  };
  fx_source: string;
  price_source: string;
};

export async function GET(req: Request) {
  if (!(await authorized(req))) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  const admin = createAdminClient();
  const month = new Date().toISOString().slice(0, 7); // YYYY-MM, mese corrente
  const errors: string[] = [];
  let users = 0;
  let reports_saved = 0;

  const { data: fxRows } = await admin.from('fx_rates').select('base_currency, rate, as_of').order('as_of', { ascending: false });
  const fxMap: Record<string, number> = { EUR: 1 };
  for (const row of fxRows || []) {
    if (!(row.base_currency in fxMap)) fxMap[row.base_currency] = Number(row.rate);
  }
  const toEur = (amount: number, currency: string): number | null => {
    const rate = fxMap[currency];
    return rate == null ? null : amount * rate;
  };

  const twelveMonthsAgo = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { data: holdings } = await admin
    .from('holdings')
    .select('id, user_id, ticker, name, quantity, average_price, currency, current_price, current_price_currency')
    .order('ticker');
  const { data: dividends } = await admin
    .from('dividends')
    .select('user_id, holding_id, amount, currency, payment_date')
    .gte('payment_date', twelveMonthsAgo);

  const byUser: Record<string, any[]> = {};
  for (const h of holdings || []) {
    if (!byUser[h.user_id]) byUser[h.user_id] = [];
    byUser[h.user_id].push(h);
  }
  const divsByHolding: Record<string, number> = {};
  const divsByUser: Record<string, number> = {};
  for (const d of dividends || []) {
    const eur = toEur(Number(d.amount ?? 0), d.currency);
    if (eur === null) continue;
    if (d.holding_id) divsByHolding[d.holding_id] = (divsByHolding[d.holding_id] ?? 0) + eur;
    divsByUser[d.user_id] = (divsByUser[d.user_id] ?? 0) + eur;
  }

  for (const userId of Object.keys(byUser)) {
    const userHoldings = byUser[userId];
    if (userHoldings.length === 0) continue;
    users++;
    try {
      const positions: ReportPosition[] = [];
      let totalValue = 0;
      let totalCost = 0;
      let hasPrice = false;
      for (const h of userHoldings) {
        const quantity = Number(h.quantity ?? 0);
        const avgPrice = Number(h.average_price ?? 0);
        const currentPrice = h.current_price != null ? Number(h.current_price) : null;
        const costEur = toEur(quantity * avgPrice, h.currency) ?? 0;
        const valueEur =
          currentPrice !== null ? toEur(quantity * currentPrice, h.current_price_currency || h.currency) : null;
        if (valueEur !== null) {
          totalValue += valueEur;
          hasPrice = true;
        }
        totalCost += costEur;
        const divsEur = divsByHolding[h.id] ?? 0;
        positions.push({
          ticker: h.ticker,
          name: h.name ?? null,
          quantity,
          average_price: avgPrice,
          currency: h.currency,
          current_price: currentPrice,
          current_price_currency: h.current_price_currency ?? null,
          value_eur: valueEur,
          cost_eur: costEur,
          return_pct: valueEur !== null && costEur > 0 ? (valueEur + divsEur - costEur) / costEur : null,
          dividends_12m_eur: divsEur,
        });
      }
      const dividends12m = divsByUser[userId] ?? 0;
      const snapshot: ReportSnapshot = {
        month,
        generated_at: new Date().toISOString(),
        positions,
        kpis: {
          total_value_eur: totalValue,
          total_cost_eur: totalCost,
          return_pct: hasPrice && totalCost > 0 ? (totalValue + dividends12m - totalCost) / totalCost : null,
          dividends_12m_eur: dividends12m,
          positions_count: userHoldings.length,
        },
        fx_source: 'Frankfurter (BCE)',
        price_source: 'Yahoo Finance',
      };
      const { error } = await admin
        .from('reports')
        .upsert({ user_id: userId, month, snapshot }, { onConflict: 'user_id,month' });
      if (error) {
        errors.push(userId + ': ' + error.message);
        continue;
      }
      reports_saved++;

      // Avviso "report pronto": lo mostra il cron avvisi esistente (07:45).
      // Deduplica sullo stesso messaggio, cosi' un secondo run nello stesso
      // mese non crea doppioni.
      const alertMessage = `Report mensile ${month} pronto: ${positions.length} posizioni, valore ${totalValue.toFixed(2)} EUR. Lo trovi in Report PDF.`;
      const { data: existingAlert } = await admin
        .from('alerts')
        .select('id')
        .eq('user_id', userId)
        .eq('type', 'report')
        .eq('message', alertMessage)
        .maybeSingle();
      if (!existingAlert) {
        const { error: alertError } = await admin.from('alerts').insert({
          user_id: userId,
          ticker: 'REPORT',
          type: 'report',
          message: alertMessage,
        });
        if (alertError) errors.push(userId + ' (avviso): ' + alertError.message);
      }
    } catch (e) {
      errors.push(userId + ': ' + String(e));
    }
  }

  return NextResponse.json({ ok: true, month, users, reports_saved, errors });
}
