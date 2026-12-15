// Parser per l'export transazioni Fineco ("Ordini e contabili" / Lista Titoli).
// Formato VERIFICATO dal report di ricerca 2026-12-14 (sezione 1):
// - righe meta sopra l'intestazione (Dossier:, Intestatario:, Titoli e operazioni)
// - intestazione = prima riga con prima cella "Operazione"
// - colonne per posizione: 0 Operazione (GG/MM/AAAA) · 1 Data valuta · 2 Descrizione
//   · 3 Titolo · 4 Isin · 5 Segno (A/V) · 6 Quantita · 7 Divisa · 8 Prezzo
//   · 9 Cambio (ignorata) · 10 Controvalore · 11-14 commissioni (somma, in EUR)
// - numeri in formato italiano ("," decimale, "." migliaia) se contengono ","
// - le righe sono identificate da ISIN, non da ticker
// Funzioni pure, senza dipendenze: testabili con node e riusabili dal componente.

export interface FinecoPosition {
  isin: string;
  name: string;
  quantity: number;
  averagePrice: number;
  currency: string;
  firstPurchaseDate: string | null;
}

export interface FinecoDividend {
  isin: string;
  name: string;
  amount: number;
  currency: string;
  paymentDate: string;
}

export interface FinecoParseResult {
  /** true se il file è stato riconosciuto come export Fineco */
  detected: boolean;
  /** indice (0-based) della riga di intestazione, -1 se non trovata */
  headerIndex: number;
  positions: FinecoPosition[];
  dividends: FinecoDividend[];
  skipped: string[];
}

function clean(s: string): string {
  return s.trim().replace(/^"|"$/g, '').trim();
}

/** Divide una riga CSV rispettando i campi tra doppi apici. */
export function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === sep && !inQuotes) {
      out.push(clean(cur));
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(clean(cur));
  return out;
}

/**
 * Numero in formato italiano: se contiene "," la virgola è il decimale e il
 * punto è il separatore delle migliaia; altrimenti il punto è il decimale.
 * Restituisce null se il valore è vuoto o non numerico.
 */
export function parseItalianNumber(s: string): number | null {
  const t = clean(s).replace(/\s/g, '');
  if (!t) return null;
  const normalized = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/** Data GG/MM/AAAA (o ISO) -> ISO YYYY-MM-DD; null se non riconoscibile. */
export function parseFinecoDate(s: string): string | null {
  const t = clean(s);
  if (!t) return null;
  const ddmmyyyy = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyyyy) {
    return `${ddmmyyyy[3]}-${ddmmyyyy[2].padStart(2, '0')}-${ddmmyyyy[1].padStart(2, '0')}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  return null;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Rileva un export Fineco: entro le prime 15 righe devono comparire i marker
 * operazione, data valuta, isin, controvalore + il marker meta dossier.
 * Restituisce l'indice della riga di intestazione (prima cella "Operazione")
 * oppure -1 se il file non è un export Fineco.
 */
export function detectFinecoHeader(lines: string[]): number {
  const head = lines.slice(0, 15);
  const joined = head.join('\n').toLowerCase();
  const markers = ['operazione', 'data valuta', 'isin', 'controvalore', 'dossier'];
  if (!markers.every((m) => joined.includes(m))) return -1;
  for (let i = 0; i < head.length; i++) {
    const line = head[i];
    if (!line.trim()) continue;
    const sep = (line.match(/;/g) || []).length >= (line.match(/,/g) || []).length ? ';' : ',';
    const first = splitCsvLine(line, sep)[0]?.toLowerCase() ?? '';
    if (first === 'operazione') return i;
  }
  return -1;
}

interface Accumulator {
  isin: string;
  name: string;
  quantity: number;
  cost: number;
  currency: string;
  firstPurchaseDate: string | null;
}

export function parseFinecoCsv(text: string, todayIso?: string): FinecoParseResult {
  const empty: FinecoParseResult = { detected: false, headerIndex: -1, positions: [], dividends: [], skipped: [] };
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return empty;
  const headerIndex = detectFinecoHeader(lines);
  if (headerIndex < 0) return empty;
  const headerLine = lines[headerIndex];
  const sep = (headerLine.match(/;/g) || []).length >= (headerLine.match(/,/g) || []).length ? ';' : ',';
  const headerCells = splitCsvLine(headerLine, sep);
  const hasFees = headerCells.length > 11;
  const today = todayIso ?? new Date().toISOString().slice(0, 10);

  const acc = new Map<string, Accumulator>();
  const dividends: FinecoDividend[] = [];
  const skipped: string[] = [];

  for (let r = headerIndex + 1; r < lines.length; r++) {
    const cells = splitCsvLine(lines[r], sep);
    const rowLabel = `Riga ${r + 1}`;
    if (cells.length < 11) { skipped.push(`${rowLabel}: troppe poche colonne (${cells.length}).`); continue; }
    const opDate = parseFinecoDate(cells[0]);
    const valutaDate = parseFinecoDate(cells[1]);
    const desc = (cells[2] ?? '').toLowerCase();
    const name = cells[3] ?? '';
    const isin = (cells[4] ?? '').toUpperCase();
    const segno = (cells[5] ?? '').toUpperCase();
    const qty = parseItalianNumber(cells[6] ?? '');
    const currency = (cells[7] ?? '').toUpperCase() || 'EUR';
    const controvalore = parseItalianNumber(cells[10] ?? '');
    let fees = 0;
    if (hasFees) {
      for (let c = 11; c <= 14 && c < cells.length; c++) {
        fees += parseItalianNumber(cells[c] ?? '') ?? 0;
      }
    }
    // Data dell'operazione, fallback Data valuta. Solo righe regolate.
    const date = opDate ?? valutaDate;
    const settledDate = valutaDate ?? opDate;
    if (!isin) { skipped.push(`${rowLabel}: ISIN mancante.`); continue; }
    if (!date) { skipped.push(`${rowLabel} (${isin}): data operazione non riconosciuta.`); continue; }
    if (settledDate && settledDate > today) {
      skipped.push(`${rowLabel} (${isin}): non ancora regolata (data valuta ${settledDate}).`);
      continue;
    }
    if (!acc.has(isin)) {
      acc.set(isin, { isin, name: name || isin, quantity: 0, cost: 0, currency, firstPurchaseDate: null });
    }
    const a = acc.get(isin)!;
    if (name) a.name = name;

    if (desc.includes('compravendita')) {
      if (segno === 'A') {
        if (qty === null || qty <= 0 || controvalore === null) {
          skipped.push(`${rowLabel} (${isin}): acquisto con quantità o controvalore non validi.`);
          continue;
        }
        // Il controvalore di un acquisto include già la commissione.
        const net = controvalore - fees;
        a.quantity = round4(a.quantity + qty);
        a.cost = round4(a.cost + net);
        if (!a.firstPurchaseDate || date < a.firstPurchaseDate) a.firstPurchaseDate = date;
      } else if (segno === 'V') {
        if (qty === null || qty <= 0) {
          skipped.push(`${rowLabel} (${isin}): vendita con quantità non valida.`);
          continue;
        }
        // Il controvalore di una vendita è già al netto della commissione:
        // la cassa non incide sul prezzo medio, si scala il costo in proporzione.
        const avg = a.quantity > 0 ? a.cost / a.quantity : 0;
        a.quantity = round4(a.quantity - qty);
        a.cost = round4(a.quantity > 0 ? a.cost - qty * avg : 0);
      } else {
        skipped.push(`${rowLabel} (${isin}): compravendita con segno "${segno}" non riconosciuto.`);
      }
    } else if (desc.includes('dividendo')) {
      if (controvalore === null || controvalore <= 0) {
        skipped.push(`${rowLabel} (${isin}): dividendo con importo non valido.`);
        continue;
      }
      dividends.push({ isin, name: a.name, amount: round4(controvalore), currency, paymentDate: date });
    } else if (desc.includes('cedol')) {
      // Cedola (interesse): l'app non ha una sezione interessi, non si importa.
      skipped.push(`${rowLabel} (${isin}): cedola non importata (l'app non ha una sezione interessi).`);
    } else if (desc.includes('rimborso')) {
      if (qty === null || qty <= 0) {
        skipped.push(`${rowLabel} (${isin}): rimborso con quantità non valida.`);
        continue;
      }
      const avg = a.quantity > 0 ? a.cost / a.quantity : 0;
      a.quantity = round4(a.quantity - qty);
      a.cost = round4(a.quantity > 0 ? a.cost - qty * avg : 0);
    } else if (desc.includes('aumento capitale')) {
      // Rettifica quantità senza cassa: il costo resta invariato.
      if (qty === null || qty <= 0) {
        skipped.push(`${rowLabel} (${isin}): aumento di capitale con quantità non valida.`);
        continue;
      }
      a.quantity = round4(a.quantity + qty);
    } else {
      skipped.push(`${rowLabel} (${isin}): tipo operazione non riconosciuto ("${cells[2] ?? ''}").`);
    }
  }

  const positions: FinecoPosition[] = [];
  for (const a of acc.values()) {
    if (a.quantity <= 0) {
      skipped.push(`${a.isin} (${a.name}): quantità netta ${a.quantity}, posizione non importata.`);
      continue;
    }
    positions.push({
      isin: a.isin,
      name: a.name,
      quantity: a.quantity,
      averagePrice: round4(a.cost / a.quantity),
      currency: a.currency,
      firstPurchaseDate: a.firstPurchaseDate,
    });
  }
  // I dividendi restano in elenco anche se la posizione netta è ≤ 0 o il titolo
  // è già in portafoglio: il componente li collega alla holding esistente
  // quando c'è, altrimenti li segnala come non importabili.
  return { detected: true, headerIndex, positions, dividends, skipped };
}
