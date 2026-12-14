type DividendYear = { year: number; total: number };

function formatEur(value: number) {
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value);
}

export default function DividendsChart({ data }: { data: DividendYear[] }) {
  if (!data?.length) return null;
  const width = 920;
  const height = 220;
  const padLeft = 72;
  const padRight = 16;
  const padTop = 28;
  const padBottom = 28;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  const max = Math.max(...data.map((d) => d.total), 0);
  if (max <= 0) return null;
  const slot = plotWidth / data.length;
  const barWidth = Math.min(64, slot * 0.6);
  const ticks = [0, max / 2, max];
  return (
    <svg viewBox="0 0 920 220" width="100%" role="img" aria-label="Dividendi per anno" style={{ display: 'block' }}>
      {ticks.map((tick) => {
        const y = padTop + plotHeight - (tick / max) * plotHeight;
        return (
          <g key={tick}>
            <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#eef3f7" strokeWidth={1} />
            <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize={12} fill="#5b6b7a">{formatEur(tick)}</text>
          </g>
        );
      })}
      {data.map((d, i) => {
        const barHeight = (d.total / max) * plotHeight;
        const x = padLeft + i * slot + (slot - barWidth) / 2;
        const y = padTop + plotHeight - barHeight;
        const cx = x + barWidth / 2;
        return (
          <g key={d.year}>
            <rect x={x} y={y} width={barWidth} height={barHeight} fill="#0b2a4a" rx={3} />
            <text x={cx} y={y - 8} textAnchor="middle" fontSize={12} fontWeight={700} fill="#0b2a4a">{formatEur(d.total)}</text>
            <text x={cx} y={height - 8} textAnchor="middle" fontSize={12} fill="#334155">{d.year}</text>
          </g>
        );
      })}
    </svg>
  );
}
