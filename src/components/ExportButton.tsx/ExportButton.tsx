'use client';

// Esporta tutto il portafoglio in un unico CSV (si apre in Excel):
// posizioni, scenari, dividendi, rendimento per anno, watchlist.
// Separatore ";" e intestazioni in italiano, come l'export dividendi.
export default function ExportButton({ filename, sections }: { filename: string; sections: { title: string; headers: string[]; rows: (string | number | null)[][] }[] }) {
  function download() {
    const esc = (v: string | number | null): string => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return s.includes(';') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines: string[] = [];
    for (const sec of sections) {
      lines.push(sec.title);
      lines.push(sec.headers.map(esc).join(';'));
      for (const row of sec.rows) lines.push(row.map(esc).join(';'));
      lines.push('');
    }
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
  return <button type="button" onClick={download}>Esporta tutto (Excel/CSV)</button>;
}
