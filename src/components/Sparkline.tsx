// Mini-grafico SVG (sparkline) delle ultime 30 chiusure giornaliere reali.
// Puro HTML/SVG, nessuna libreria. Se non ci sono dati, non si disegna nulla
// (mai inventata). Il <title> mostra data e valore ai due estremi al passaggio
// del mouse; i punti hanno ciascuno il proprio <title> con data e chiusura.

export default function Sparkline({ data, currency }: { data: { date: string; close: number }[]; currency: string }) {
  if (!data || data.length < 2) return null;
  const W = 110;
  const H = 32;
  const pad = 2;
  const values = data.map((d) => d.close);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min = min - 1; max = max + 1; }
  const x = (i: number) => pad + (i / (data.length - 1)) * (W - pad * 2);
  const y = (v: number) => pad + (1 - (v - min) / (max - min)) * (H - pad * 2);
  const fmt = (v: number) => v.toLocaleString('it-IT', { style: 'currency', currency, maximumFractionDigits: 2 });
  const fmtDate = (iso: string) => { const p = iso.split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso; };
  const line = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d.close).toFixed(1)}`).join(' ');
  const first = data[0];
  const last = data[data.length - 1];
  const up = last.close >= first.close;
  const color = up ? '#0e7a4d' : '#b3261e';
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`Andamento 30 giorni: da ${fmt(first.close)} a ${fmt(last.close)}`}>
      <title>{`${fmtDate(first.date)}: ${fmt(first.close)} — ${fmtDate(last.date)}: ${fmt(last.close)}`}</title>
      <path d={line} fill="none" stroke={color} strokeWidth={1.5} />
      {data.map((d, i) => (
        <circle key={d.date + i} cx={x(i)} cy={y(d.close)} r={5} fill="transparent">
          <title>{`${fmtDate(d.date)}: ${fmt(d.close)}`}</title>
        </circle>
      ))}
      <circle cx={x(data.length - 1)} cy={y(last.close)} r={2.5} fill={color} />
    </svg>
  );
}
