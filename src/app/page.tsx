import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { formatMoney, formatPct, currencyMismatch } from '@/lib/format';
import { holdingCost, holdingValue, holdingReturnPct } from '@/lib/calculations';
import HoldingForm from '@/components/HoldingForm';
import ScenarioForm from '@/components/ScenarioForm';
import UploadBilancio from '@/components/UploadBilancio';
import DividendForm from '@/components/DividendForm';
import ClosedHoldingForm from '@/components/ClosedHoldingForm';
import DividendExport from '@/components/DividendExport';
import SignOutButton from '@/components/SignOutButton';

export default async function Dashboard() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single();
  const { data: holdings } = await supabase.from('holdings').select('*').eq('user_id', user.id).order('ticker', { ascending: true });
  const { data: dividends } = await supabase.from('dividends').select('*').eq('user_id', user.id).order('payment_date', { ascending: false });
  const { data: scenarios } = await supabase.from('scenarios').select('*').eq('user_id', user.id);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { data: snapshots } = await supabase.from('snapshots').select('*').eq('user_id', user.id).gte('snapshot_date', ninetyDaysAgo).order('snapshot_date', { ascending: true });
  const { data: documents } = await supabase.from('documents').select('*').eq('user_id', user.id).order('uploaded_at', { ascending: false });
  const { data: closedHoldings } = await supabase.from('closed_holdings').select('*').eq('user_id', user.id).order('sell_date', { ascending: false });

  const holdingsList = holdings ?? [];
  const tickers = holdingsList.map((h: any) => h.ticker);
  let companyData: any[] = [];
  let newsItems: any[] = [];
  if (tickers.length > 0) {
    const { data: cd } = await supabase.from('company_data').select('*').in('ticker', tickers);
    companyData = cd ?? [];
    const { data: news } = await supabase.from('news_items').select('*').in('ticker', tickers).order('published_at', { ascending: false }).limit(10);
    newsItems = news ?? [];
  }
  const rows = holdingsList.map((h: any) => {
    const divs = (dividends ?? []).filter((d: any) => d.holding_id === h.id).reduce((s: number, d: any) => s + Number(d.amount ?? 0), 0);
    const calc = { ticker: h.ticker, quantity: Number(h.quantity), averagePrice: Number(h.average_price), currency: h.currency, currentPrice: h.current_price === null ? null : Number(h.current_price), currentPriceCurrency: h.current_price_currency, dividendsReceived: divs };
    return { ...h, divs, cost: holdingCost(calc), value: holdingValue(calc), ret: holdingReturnPct(calc), mismatch: currencyMismatch(h.currency, h.current_price_currency) };
  });
  const totalCost = rows.reduce((s: number, r: any) => s + r.cost, 0);
  const hasVerifiedPrice = rows.some((r: any) => r.value !== null);
  const totalValue = rows.reduce((s: number, r: any) => s + (r.value ?? 0), 0);
  const totalDivs = rows.reduce((s: number, r: any) => s + r.divs, 0);
  const totalRet = hasVerifiedPrice && totalCost > 0 ? (totalValue + totalDivs - totalCost) / totalCost : null;
  const chartData = (snapshots ?? []).map((s: any) => ({ date: s.snapshot_date, value: Number(s.total_value_eur) }));
  const chartMin = chartData.length ? Math.min(...chartData.map((p: any) => p.value)) : 0;
  const chartMax = chartData.length ? Math.max(...chartData.map((p: any) => p.value)) : 0;
  const chartRange = chartMax - chartMin || 1;
  const chartPoints = chartData.map((p: any, i: number) => { const x = chartData.length > 1 ? (i / (chartData.length - 1)) * 100 : 50; const y = 100 - ((p.value - chartMin) / chartRange) * 90; return `${x.toFixed(1)},${y.toFixed(1)}`; }).join(' ');
  const closedList = closedHoldings ?? [];
  const dividendsByYear = new Map<string, { year: string; currency: string; total: number; count: number }>();
  for (const d of dividends ?? []) {
    const year = String(d.payment_date ?? '').slice(0, 4) || '-';
    const key = `${year}|${d.currency}`;
    const entry = dividendsByYear.get(key) ?? { year, currency: d.currency, total: 0, count: 0 };
    entry.total += Number(d.amount ?? 0);
    entry.count += 1;
    dividendsByYear.set(key, entry);
  }
  const dividendsByYearList = [...dividendsByYear.values()].sort((a, b) => b.year.localeCompare(a.year) || a.currency.localeCompare(b.currency));
  const dividendsTotalByYear = new Map<string, number>();
  for (const d of dividends ?? []) {
    const year = String(d.payment_date ?? '').slice(0, 4);
    if (!year) continue;
    dividendsTotalByYear.set(year, (dividendsTotalByYear.get(year) ?? 0) + Number(d.amount ?? 0));
  }
  const closedWithGain = closedList.map((c: any) => {
    const cost = Number(c.quantity ?? 0) * Number(c.average_price ?? 0);
    const gain = (Number(c.sell_price ?? 0) - Number(c.average_price ?? 0)) * Number(c.quantity ?? 0) + Number(c.dividends_received ?? 0);
    return { ...c, cost, gain, ret: cost > 0 ? gain / cost : null };
  });
  const realizedByYear = new Map<string, { year: string; currency: string; gain: number; count: number }>();
  for (const c of closedWithGain) {
    const year = String(c.sell_date ?? '').slice(0, 4) || '-';
    const key = `${year}|${c.currency}`;
    const entry = realizedByYear.get(key) ?? { year, currency: c.currency, gain: 0, count: 0 };
    entry.gain += c.gain;
    entry.count += 1;
    realizedByYear.set(key, entry);
  }
  const realizedByYearList = [...realizedByYear.values()].sort((a, b) => b.year.localeCompare(a.year) || a.currency.localeCompare(b.currency));
  const snapshotByYear = new Map<string, { first: number; last: number }>();
  for (const s of snapshots ?? []) {
    const year = String(s.snapshot_date ?? '').slice(0, 4);
    if (!year) continue;
    const value = Number(s.total_value_eur ?? 0);
    const entry = snapshotByYear.get(year);
    if (!entry) snapshotByYear.set(year, { first: value, last: value });
    else entry.last = value;
  }
  const yearlyReturn: { year: string; first: number; last: number; dividends: number; ret: number | null }[] = [];
  const snapshotYears = [...snapshotByYear.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  for (const entry of snapshotYears) {
    const year = entry[0];
    const s = entry[1];
    const divs = dividendsTotalByYear.get(year) ?? 0;
    yearlyReturn.push({ year, first: s.first, last: s.last, dividends: divs, ret: s.first > 0 ? (s.last - s.first + divs) / s.first : null });
  }
  return (
    <main>
      <h1>Portafoglio investimenti</h1>
      <p>Benvenuto, {user.email} — Ruolo: {profile?.role ?? 'user'}</p>
      <p>Valore totale: {hasVerifiedPrice ? formatMoney(totalValue, 'EUR') : 'n.d. (nessun prezzo attuale verificato)'}</p>
      <p>Rendimento totale: {totalRet === null ? 'n.d.' : formatPct(totalRet)}</p>
    </main>
  );
}
