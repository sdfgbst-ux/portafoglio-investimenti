type ChartPoint = { date: string; value: number };

export default function Chart({ data }: { data: ChartPoint[] }) {
  if (!data || data.length === 0) return null;
  const W = 920;
  const H = 240;
  const padL = 72;
  const padR = 72;
  const padT = 24;
  const padB = 32;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const baseY = H - padB;
  const values = data.map((d) => d.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min = min - 1; max = max + 1; }
  const x = (i: number) => data.length === 1 ? padL + innerW / 2 : padL + (i / (data.length - 1)) * innerW;
  const y = (v: number) => padT + (1 - (v - min) / (max - min)) * innerH;
  const fmtEuro = (v: number) => v.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const fmtDay = (iso: string) => { const p = iso.slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}` : iso; };
  if (data.length === 1) {
    const cx = x(0);
    const cy = y(data[0].value);
    return (
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Andamento del portafoglio">
        <circle cx={cx} cy={cy} r={4} fill="#0b2a4a" />
        <text x={cx} y={cy - 12} textAnchor="middle" fontSize={13} fontWeight={700} fill="#0b2a4a">{fmtEuro(data[0].value)}</text>
        <text x={cx} y={baseY + 20} textAnchor="middle" fontSize={12} fill="#6b7684">{fmtDay(data[0].date)}</text>
      </svg>
    );
  }
  const line = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
  const area = `${line} L${x(data.length - 1).toFixed(1)},${baseY} L${x(0).toFixed(1)},${baseY} Z`;
  const ticks = [min, (min + max) / 2, max];
  const last = data[data.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Andamento del portafoglio">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="#e3e8ee" strokeWidth={1} />
          <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="#6b7684">{fmtEuro(t)}</text>
        </g>
      ))}
      <path d={area} fill="#0b2a4a" opacity={0.06} />
      <path d={line} fill="none" stroke="#0b2a4a" strokeWidth={2} />
      {data.map((d, i) => (<circle key={d.date + i} cx={x(i)} cy={y(d.value)} r={3} fill="#0b2a4a" />))}
      <text x={x(data.length - 1)} y={y(last.value) - 10} textAnchor="end" fontSize={13} fontWeight={700} fill="#0b2a4a">{fmtEuro(last.value)}</text>
      <text x={x(0)} y={baseY + 20} textAnchor="start" fontSize={12} fill="#6b7684">{fmtDay(data[0].date)}</text>
      <text x={x(data.length - 1)} y={baseY + 20} textAnchor="end" fontSize={12} fill="#6b7684">{fmtDay(last.date)}</text>
    </svg>
  );
}
