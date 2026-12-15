// Fiscalità italiana — stime indicative, non consulenza fiscale.
// Aliquote: 26% su dividendi e plusvalenze (imposta sostitutiva);
// 12,5% sui titoli di Stato italiani e dei paesi UE in white list.
// Le minusvalenze realizzate compensano le plusvalenze e si portano
// avanti per 4 anni (cosiddetto "zainetto fiscale").

// Ammissibilità in un PIR stimata dalla borsa di quotazione del titolo:
// il PIR richiede almeno il 70% del piano in imprese italiane o di altri
// Stati membri dell'UE (con stabile organizzazione in Italia) e 5 anni di
// detenzione per l'esenzione. La borsa è un indicatore, non una certezza:
// l'ammissibilità vera dipende dall'emittente e va verificata.
const EU_SUFFIXES = new Set([
  'MI', // Borsa Italiana
  'PA', // Euronext Parigi
  'DE', // Xetra
  'AS', // Euronext Amsterdam
  'BR', // Euronext Bruxelles
  'MC', // Madrid
  'LS', // Lisbona
  'VI', // Vienna
  'HE', // Helsinki
  'ST', // Stoccolma
  'CO', // Copenaghen
  'AT', // Atene
  'DU', // Düsseldorf
  'IR', // Dublino
  'WA', // Varsavia
  'PR', // Praga
  'BE', // Berlino
  'HM', // Amburgo
  'MU', // Monaco
  'SG', // Stoccarda
]);

export function pirEligible(ticker: string): { eligible: boolean; reason: string } {
  const t = ticker.toUpperCase().trim();
  const suffix = t.includes('.') ? (t.split('.').pop() ?? '') : '';
  if (!suffix) {
    return { eligible: false, reason: 'Quotata in USA (NYSE/Nasdaq): non ammissibile in un PIR' };
  }
  if (EU_SUFFIXES.has(suffix)) {
    return { eligible: true, reason: `Quotata su borsa UE (${suffix}): ammissibile` };
  }
  if (suffix === 'L') {
    return { eligible: false, reason: 'Quotata a Londra (Regno Unito, fuori UE): non ammissibile' };
  }
  if (suffix === 'SW' || suffix === 'S') {
    return { eligible: false, reason: 'Quotata in Svizzera (fuori UE): non ammissibile' };
  }
  return { eligible: false, reason: `Borsa ${suffix}: verifica con il commercialista` };
}

// Paese di quotazione stimato dal suffisso di borsa del ticker.
// Serve a IVAFE e quadro RW: un titolo è "estero" ai fini del dossier
// quando è quotato fuori dall'Italia (suffisso diverso da .MI).
// Senza suffisso il titolo è quotato in USA (NYSE/Nasdaq).
// La mappa copre le borse più comuni; per un suffisso sconosciuto il
// paese è 'n.d.' e va verificato, ma il titolo resta estero.
const COUNTRY_BY_SUFFIX: Record<string, string> = {
  MI: 'Italia',
  DE: 'Germania',
  PA: 'Francia',
  AS: 'Paesi Bassi',
  L: 'Regno Unito',
  SW: 'Svizzera',
  S: 'Svizzera',
  BR: 'Belgio',
  MC: 'Spagna',
  LS: 'Portogallo',
  VI: 'Austria',
  HE: 'Finlandia',
  ST: 'Svezia',
  CO: 'Danimarca',
  AT: 'Grecia',
  DU: 'Germania',
  IR: 'Irlanda',
  WA: 'Polonia',
  PR: 'Repubblica Ceca',
  BE: 'Germania',
  HM: 'Germania',
  MU: 'Germania',
  SG: 'Germania',
};

export function listingCountry(ticker: string): { country: string; suffix: string | null; isForeign: boolean } {
  const t = ticker.toUpperCase().trim();
  const suffix = t.includes('.') ? (t.split('.').pop() ?? '') : '';
  if (!suffix) {
    return { country: 'USA', suffix: null, isForeign: true };
  }
  if (suffix === 'MI') {
    return { country: 'Italia', suffix, isForeign: false };
  }
  return { country: COUNTRY_BY_SUFFIX[suffix] ?? 'n.d.', suffix, isForeign: true };
}
