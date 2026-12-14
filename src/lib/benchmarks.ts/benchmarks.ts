// Benchmark di confronto per il grafico Andamento. L'utente ne sceglie uno
// dalla home; la scelta è salvata in profiles.benchmark. Simboli Yahoo Finance.
export const BENCHMARKS: Record<string, string> = {
  '^STOXX50E': 'Euro Stoxx 50',
  '^GSPC': 'S&P 500',
  '^FTSE.MI': 'FTSE MIB',
};

export const DEFAULT_BENCHMARK = '^STOXX50E';

export function benchmarkName(symbol: string): string {
  return BENCHMARKS[symbol] ?? symbol;
}
