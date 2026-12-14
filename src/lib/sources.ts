// Fonti pubbliche affidabili da citare per ogni dato di compagnia.
// Regola: un dato senza fonte citata e data di verifica resta "n.d.".
// Non usare aggregatori anonimi come unica fonte per FCF, EPS o debito:
// verificare sempre sul comunicato IR / filing ufficiale quando possibile.
export const RELIABLE_SOURCES = [
  { name: 'SEC EDGAR (filing ufficiali USA)', url: 'https://www.sec.gov/edgar/search/', note: 'Bilanci 10-K / 10-Q delle società USA.' },
  { name: 'Investor Relations della società', url: '', note: 'Comunicati e presentazioni sul sito IR di ogni emittente (es. Allianz, Generali, Enel, J&J, Coca-Cola, Novartis, Unilever).' },
  { name: 'Borsa Italiana', url: 'https://www.borsaitaliana.it/', note: 'Quotazioni e schede dei titoli italiani (PST.MI, ENEL.MI, G.MI).' },
  { name: 'Deutsche Börse', url: 'https://www.deutsche-boerse.com/', note: 'Titoli tedeschi (es. Allianz).' },
  { name: 'SIX Swiss Exchange', url: 'https://www.six-group.com/', note: 'Titoli svizzeri (es. Novartis).' },
  { name: 'London Stock Exchange', url: 'https://www.londonstockexchange.com/', note: 'Titoli UK (es. Unilever).' },
  { name: 'Yahoo Finance (prezzi di chiusura, senza chiave)', url: 'https://finance.yahoo.com/', note: 'Prezzi di chiusura usati dal job di aggiornamento; fonte non ufficiale da verificare.' },
  { name: 'Frankfurter / BCE (cambi EUR)', url: 'https://www.frankfurter.app/', note: 'Cambi EUR di riferimento BCE, usati dal job di aggiornamento per convertire i valori in EUR.' },
  { name: 'Google News RSS (notizie)', url: 'https://news.google.com/', note: 'Notizie con link alla testata originale; nessuna notizia riassunta o inventata.' },
  { name: 'Stooq', url: 'https://stooq.com/', note: 'NON più usabile da script: dal 2026 richiede API key via captcha e blocca i client non-browser.' },
  { name: 'BCE — tassi di cambio di riferimento', url: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html', note: 'Cambi EUR di riferimento per le conversioni.' },
  { name: 'JPMorgan — lettera annuale agli azionisti', url: 'https://www.jpmorganchase.com/investor-relations', note: 'Lente macro: usare solo il testo originale, non riassunti secondari.' },
] as const;

// Simboli che in passato hanno creato ambiguità: verificare sempre
// nome, borsa e valuta prima di accettare un prezzo.
export const AMBIGUOUS_TICKERS: Record<string, string> = {
  PST: 'PST da solo è ambiguo: Poste Italiane è PST.MI (Borsa Italiana, EUR), non un ETF USA in USD.',
  KO: 'KO va verificato come Coca-Cola (NYSE, USD); esistono simboli simili su altre borse.',
  JPM: 'JPM è JPMorgan Chase (NYSE, USD); non confonderlo con ETF obbligazionari con simboli simili.',
  ENEL: 'Enel è ENEL.MI (Borsa Italiana, EUR).',
  'ENEL.MI': 'Enel, Borsa Italiana, EUR.',
  'PST.MI': 'Poste Italiane, Borsa Italiana, EUR.',
};
