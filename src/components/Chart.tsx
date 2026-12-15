type ChartPoint = { date: string; value: number };

export default function Chart({ data, benchmark, benchmarkName = 'Euro Stoxx 50' }: { data: ChartPoint[]; benchmark?: ChartPoint[]; benchmarkName?: string }) {
  if (!data || data.length === 0) return null;
  const W = 920;
  const H = 280;
  const padL = 72;
  const padR = 72;
  const padT = 24;
  const padB = 32;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const baseY = H - padB;
  const fmtEuro = (v: number) => v.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const fmtDay = (iso: string) => { const p = iso.slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}` : iso; };
  const fmtPct = (r: number) => `${r >= 0 ? '+' : ''}${r.toFixed(1)}%`;
  const benchMap = new Map((benchmark ?? []).map((b) => [b.date, b.value]));
  const common = data.filter((d) => benchMap.has(d.date));
  const hasBench = (benchmark?.length ?? 0) > 1 && data.length > 1 && common.length > 1;
  if (hasBench) {
    const firstPort = common[0].value;
    const firstBench = benchMap.get(common[0].date) as number;
    const portNorm = common.map((d) => ({ date: d.date, value: (100 * d.value) / firstPort }));
    const benchNorm = common.map((d) => ({ date: d.date, value: (100 * (benchMap.get(d.date) as number)) / firstBench }));
    const all = [...portNorm.map((p) => p.value), ...benchNorm.map((p) => p.value)];
    let min = Math.min(...all);
    let max = Math.max(...all);
    if (min === max) { min = min - 1; max = max + 1; }
    const pad = (max - min) * 0.1;
    min -= pad;
    max += pad;
    const x = (i: number) => padL + (i / (common.length - 1)) * innerW;
    const y = (v: number) => padT + (1 - (v - min) / (max - min)) * innerH;
    const lineFor = (pts: ChartPoint[]) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
    const ticks: number[] = [];
    for (let i = 0; i < 4; i++) ticks.push(min + ((max - min) * i) / 3);
    const lastPort = portNorm[portNorm.length - 1];
    const lastBench = benchNorm[benchNorm.length - 1];
    return (
      <div>
        <div className="chart-legend"><span><span className="swatch" />Portafoglio (base 100)</span><span><span className="swatch bench" />{benchmarkName} (base 100)</span></div>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Andamento del portafoglio e ${benchmarkName}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="#e3e8ee" strokeWidth={1} />
              <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="#6b7684">{Math.round(t)}</text>
            </g>
          ))}
          <path d={lineFor(portNorm)} fill="none" stroke="#0b2a4a" strokeWidth={2} />
          <path d={lineFor(benchNorm)} fill="none" stroke="#8a97a3" strokeWidth={2} strokeDasharray="6 4" />
          {common.map((d, i) => (
            <circle key={d.date + i} cx={x(i)} cy={y(portNorm[i].value)} r={8} fill="transparent">
              <title>{`${fmtDay(d.date)} — Portafoglio ${portNorm[i].value.toFixed(1)} · ${benchmarkName} ${benchNorm[i].value.toFixed(1)}`}</title>
            </circle>
          ))}
          <circle cx={x(common.length - 1)} cy={y(lastPort.value)} r={3} fill="#0b2a4a"><title>{`${fmtDay(common[common.length - 1].date)} — Portafoglio ${lastPort.value.toFixed(1)}`}</title></circle>
          <circle cx={x(common.length - 1)} cy={y(lastBench.value)} r={3} fill="#8a97a3"><title>{`${fmtDay(common[common.length - 1].date)} — ${benchmarkName} ${lastBench.value.toFixed(1)}`}</title></circle>
          <text x={x(common.length - 1)} y={y(lastPort.value) - 10} textAnchor="end" fontSize={13} fontWeight={700} fill="#0b2a4a">Portafoglio {lastPort.value.toFixed(1)}</text>
          <text x={x(common.length - 1)} y={y(lastBench.value) + 18} textAnchor="end" fontSize={13} fontWeight={700} fill="#8a97a3">{benchmarkName} {lastBench.value.toFixed(1)}</text>
          <text x={x(0)} y={baseY + 20} textAnchor="start" fontSize={12} fill="#6b7684">{fmtDay(common[0].date)}</text>
          <text x={x(common.length - 1)} y={baseY + 20} textAnchor="end" fontSize={12} fill="#6b7684">{fmtDay(common[common.length - 1].date)}</text>
        </svg>
        <p className="subtitle">Portafoglio: {fmtPct(lastPort.value - 100)} · {benchmarkName}: {fmtPct(lastBench.value - 100)} · {common.length} giorni</p>
      </div>
    );
  }
  const values = data.map((d) => d.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min = min - 1; max = max + 1; }
  const x = (i: number) => data.length === 1 ? padL + innerW / 2 : padL + (i / (data.length - 1)) * innerW;
  const y = (v: number) => padT + (1 - (v - min) / (max - min)) * innerH;
  if (data.length === 1) {
    const cx = x(0);
    const cy = y(data[0].value);
    return (
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Andamento del portafoglio">
        <circle cx={cx} cy={cy} r={4} fill="#0b2a4a"><title>{`${fmtDay(data[0].date)} — ${fmtEuro(data[0].value)}`}</title></circle>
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
      {data.map((d, i) => (<circle key={d.date + i} cx={x(i)} cy={y(d.value)} r={3} fill="#0b2a4a"><title>{`${fmtDay(d.date)} — ${fmtEuro(d.value)}`}</title></circle>))}
      <text x={x(data.length - 1)} y={y(last.value) - 10} textAnchor="end" fontSize={13} fontWeight={700} fill="#0b2a4a">{fmtEuro(last.value)}</text>
      <text x={x(0)} y={baseY + 20} textAnchor="start" fontSize={12} fill="#6b7684">{fmtDay(data[0].date)}</text>
      <text x={x(data.length - 1)} y={baseY + 20} textAnchor="end" fontSize={12} fill="#6b7684">{fmtDay(last.date)}</text>
    </svg>
  );
}
