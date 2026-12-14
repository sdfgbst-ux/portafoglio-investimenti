type AllocationItem = { label: string; value: number; target?: number | null };

function formatEur(value: number) {
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(value);
}

export default function AllocationChart({ items }: { items: AllocationItem[] }) {
  const sorted = [...(items ?? [])].filter((item) => item.value > 0).sort((a, b) => b.value - a.value);
  const total = sorted.reduce((sum, item) => sum + item.value, 0);
  if (!sorted.length || total <= 0) return null;
  return (
    <div>
      {sorted.map((item) => {
        const pct = (item.value / total) * 100;
        return (
          <div key={item.label} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
            <strong style={{ width: 140, flexShrink: 0, color: '#0b2a4a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</strong>
            <div style={{ flex: 1, background: '#eef3f7', borderRadius: 6, height: 18, overflow: 'hidden' }}>
              <div style={{ width: `${pct}%`, background: '#0b2a4a', height: '100%', borderRadius: 6 }} />
            </div>
            <span style={{ minWidth: 110, textAlign: 'right' }}>{formatEur(item.value)}</span>
            <span style={{ minWidth: 52, textAlign: 'right', color: '#0b2a4a' }}>{pct.toFixed(1)}%</span>
            <span style={{ minWidth: 90, textAlign: 'right', color: '#6b7684' }}>{item.target != null ? `obiettivo ${Number(item.target).toFixed(0)}%` : ''}</span>
          </div>
        );
      })}
      <p className="note">Totale: {formatEur(total)} · quote sul valore attuale verificato, in euro. L'obiettivo di allocazione si imposta con "Modifica" in Posizioni.</p>
    </div>
  );
}
