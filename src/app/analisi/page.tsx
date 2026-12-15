import Link from 'next/link';
import { formatMoney, formatPct } from '@/lib/format';
import { signClass, qualityVerdictClass, valuationVerdictClass } from '@/lib/state-color';
import AppNav from '@/components/AppNav';
import UploadBilancio from '@/components/UploadBilancio';
import CompanyDataForm from '@/components/CompanyDataForm';
import {
  loadAuth,
  loadCore,
  loadFundamentalsData,
  loadBenchmark,
  loadAnalysis,
  loadCheckup,
  fmtMld,
  fmtX,
  voteLabel,
} from '@/lib/portfolio';

export default async function Analisi() {
  const { supabase, user, isAdmin, benchmarkSymbol, benchmarkLabel } = await loadAuth();
  const core = await loadCore(supabase, user.id);
  const {
    holdingsList,
    companyDataList,
    scenariosList,
    documentsList,
    companyDataByHolding,
    chartData,
    totalValue,
    hasVerifiedPrice,
    valueEurByHoldingId: valueEurByHoldingIdRaw,
    toEur,
  } = core;
  // loadCore inferisce la mappa come Map<unknown, unknown>: il tipo reale è Map<string, number>.
  const valueEurByHoldingId = valueEurByHoldingIdRaw as Map<string, number>;
  const { fundamentalsList, weightedYield, ttmDivEur, teamPricingList, qualityList } = await loadFundamentalsData(
    holdingsList,
    companyDataList,
    scenariosList,
    valueEurByHoldingId,
    totalValue,
    hasVerifiedPrice,
    toEur,
  );
  const { benchCloses3y, portRet90, benchRet } = await loadBenchmark(chartData, benchmarkSymbol);
  const { analysisList, portfolioAnalysis } = await loadAnalysis(
    fundamentalsList,
    teamPricingList,
    valueEurByHoldingId,
    benchCloses3y,
    benchmarkLabel,
    toEur,
  );
  const checkup = loadCheckup(analysisList, qualityList, valueEurByHoldingId, portfolioAnalysis);

  return (
    <main className="container">
      <h1>Analisi</h1>
      <AppNav email={user.email ?? ''} isAdmin={isAdmin} />
      <nav className="section-nav" aria-label="Sezioni della pagina">
        <a href="#fondamentali">Fondamentali</a>
        <a href="#qualita">Qualità</a>
        <a href="#prezzo-team">Prezzo team</a>
        <a href="#scheda-titolo">Scheda titolo</a>
        <a href="#analisi-portafoglio">Analisi portafoglio</a>
        <a href="#check-up">Check-up</a>
        <a href="#dati-compagnia">Dati compagnia</a>
      </nav>
      <section id="fondamentali">
        <h2 className="section-title">Fondamentali del portafoglio</h2>
        {fundamentalsList.length === 0 ? (
          <p>I fondamentali appaiono aggiungendo la prima posizione (es. PST.MI). I dati di prova con storico e fondamentali sono sull&apos;account andycosta6019@gmail.com.</p>
        ) : (
          <>
            <div className="kpi-grid">
              <div className="kpi"><div className="label">Rendimento dividendi</div><div className="value">{weightedYield != null ? formatPct(weightedYield) : 'n.d.'}</div></div>
              <div className="kpi"><div className="label">Dividendi 12 mesi</div><div className="value">{formatMoney(ttmDivEur, 'EUR')}</div></div>
              <div className="kpi"><div className="label">Rendimento 90 giorni</div><div className="value">{portRet90 != null ? formatPct(portRet90) : 'n.d.'}</div></div>
              <div className="kpi"><div className="label">{benchmarkLabel} (90 gg)</div><div className="value">{benchRet != null ? formatPct(benchRet) : 'n.d.'}</div></div>
            </div>
            <table className="mbb cards-mobile">
              <thead><tr><th>Titolo</th><th>Prezzo</th><th>1 mese</th><th>3 mesi</th><th>Min 52s</th><th>Max 52s</th><th>Div. 12m</th><th>Rendimento</th><th>Cresc. div. 5a</th><th>FCF</th><th>EPS</th><th>Debito</th><th>Target consenso</th></tr></thead>
              <tbody>
                {fundamentalsList.map((x) => (
                  <tr key={x.holding.id}>
                    <td data-label="Titolo"><strong>{x.holding.ticker}</strong><br /><span className="small">{x.f?.name ?? x.holding.ticker}</span></td>
                    <td data-label="Prezzo">{x.f ? formatMoney(x.f.price, x.f.currency || 'EUR') : 'n.d.'}</td>
                    <td data-label="1 mese"><span className={signClass(x.f?.change1m)}>{x.f?.change1m != null ? formatPct(x.f.change1m) : 'n.d.'}</span></td>
                    <td data-label="3 mesi"><span className={signClass(x.f?.change3m)}>{x.f?.change3m != null ? formatPct(x.f.change3m) : 'n.d.'}</span></td>
                    <td data-label="Min 52s">{x.f?.low52 != null ? formatMoney(x.f.low52, x.f.currency || 'EUR') : 'n.d.'}</td>
                    <td data-label="Max 52s">{x.f?.high52 != null ? formatMoney(x.f.high52, x.f.currency || 'EUR') : 'n.d.'}</td>
                    <td data-label="Div. 12m">{x.f ? formatMoney(x.f.ttmDividend, x.f.currency || 'EUR') : 'n.d.'}</td>
                    <td data-label="Rendimento">{x.f?.dividendYield != null ? formatPct(x.f.dividendYield) : 'n.d.'}</td>
                    <td data-label="Cresc. div. 5a">{x.f?.dividendGrowth5y != null ? formatPct(x.f.dividendGrowth5y) : 'n.d.'}</td>
                    <td data-label="FCF">{x.cd?.fcf != null ? formatMoney(Number(x.cd.fcf), 'EUR') : 'n.d.'}</td>
                    <td data-label="EPS">{x.cd?.eps ?? 'n.d.'}</td>
                    <td data-label="Debito">{x.cd?.total_debt != null ? formatMoney(Number(x.cd.total_debt), 'EUR') : 'n.d.'}</td>
                    <td data-label="Target consenso">{x.cd?.consensus_target != null ? formatMoney(Number(x.cd.consensus_target), x.holding.currency) : 'n.d.'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">Fonti: prezzi, variazioni, min/max 52 settimane e dividendi da Yahoo Finance (live a ogni apertura); FCF, EPS, debito e target consenso vengono da bilancio o inserimento manuale (company_data).</p>
          </>
        )}
      </section>
      <section id="qualita">
        <h2 className="section-title">Qualità del dividendo</h2>
        {qualityList.length === 0 ? (
          <p className="small">Il punteggio di qualità appare con la prima posizione: crescita del dividendo a 5 anni, anni consecutivi di crescita, payout su EPS e debito su FCF, da dati reali.</p>
        ) : (
          <>
            <p className="small">Legenda: <span className="stat-good">verde = positivo</span>, <span className="stat-warn">ambra = da tenere d&apos;occhio</span>, <span className="stat-bad">rosso = negativo</span>.</p>
            <table className="mbb">
              <thead><tr><th>Titolo</th><th className="num">Punteggio</th><th>Giudizio</th><th>Cresc. div. 5a</th><th>Anni consecutivi</th><th>Payout EPS</th><th>Debito / FCF</th></tr></thead>
              <tbody>
                {qualityList.map((x) => (
                  <tr key={x.holding.id}>
                    <td><strong>{x.holding.ticker}</strong></td>
                    <td className="num">{x.q.score != null ? `${x.q.score.toFixed(0)} / 100` : 'n.d.'}</td>
                    <td className={qualityVerdictClass(x.q.verdict)}>{x.q.verdict}</td>
                    <td>{x.q.components[0].value}</td>
                    <td>{x.q.components[1].value}</td>
                    <td>{x.q.components[2].value}</td>
                    <td>{x.q.components[3].value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">Punteggio 0-100: crescita 5 anni (30 pt), anni consecutivi di crescita verificati (25 pt), payout su EPS (25 pt), debito su FCF (20 pt). I componenti senza dati (EPS, FCF o debito non inseriti) sono esclusi e il punteggio è rinormalizzato su quelli disponibili; &quot;n.d.&quot; non è un voto zero. Payout ed EPS arrivano dai dati compagnia (bilancio o inserimento manuale).</p>
          </>
        )}
      </section>
      <section id="prezzo-team">
        <h2 className="section-title">Prezzo obiettivo del team</h2>
        {teamPricingList.length === 0 ? (
          <p className="small">Il prezzo obiettivo del team appare con la prima posizione.</p>
        ) : (
          <>
            <table className="mbb">
              <thead><tr><th>Titolo</th><th className="num">Prezzo</th><th className="num">Consenso</th><th className="num">Base scenari</th><th className="num">DDM</th><th className="num">Obiettivo team</th><th className="num">Upside</th><th>Giudizio</th></tr></thead>
              <tbody>
                {teamPricingList.map((x) => (
                  <tr key={x.holding.id}>
                    <td><strong>{x.holding.ticker}</strong></td>
                    <td className="num">{x.tp.composite != null || x.holding.current_price != null ? formatMoney(Number(x.holding.current_price ?? 0), x.holding.currency) : 'n.d.'}</td>
                    <td className="num">{x.tp.consensus != null ? formatMoney(x.tp.consensus, x.holding.currency) : 'n.d.'}</td>
                    <td className="num">{x.tp.scenarioBase != null ? formatMoney(x.tp.scenarioBase, x.holding.currency) : 'n.d.'}</td>
                    <td className="num">{x.tp.ddm != null ? formatMoney(x.tp.ddm, x.holding.currency) : 'n.d.'}</td>
                    <td className="num"><strong>{x.tp.composite != null ? formatMoney(x.tp.composite, x.holding.currency) : 'n.d.'}</strong></td>
                    <td className={`num ${signClass(x.tp.upside)}`}>{x.tp.upside != null ? formatPct(x.tp.upside) : 'n.d.'}</td>
                    <td className={valuationVerdictClass(x.tp.verdict)}>{x.tp.verdict}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">Metodo del team — media ponderata delle voci disponibili: Consenso 50%, Base scenari del team 35%, Fondamentale DDM a due stadi 15%. Il DDM usa i dividendi reali degli ultimi 4 anni (crescita CAGR limitata 0–6%, 10 anni di crescita esplicita, poi 3% terminale, tasso richiesto 8%) e resta dentro il range reale a 52 settimane. Voci usate: {teamPricingList.map((x) => `${x.holding.ticker}: ${x.tp.votesUsed.join(', ') || 'nessuna'}`).join(' · ')}. Non è consulenza finanziaria.</p>
          </>
        )}
      </section>
      <section id="scheda-titolo">
        <h2 className="section-title">Scheda titolo — analisi approfondita</h2>
        {analysisList.length === 0 ? (
          <p className="small">La scheda titolo appare con la prima posizione: valutazione multi-metodo (P/E, rendimento dividendo, DDM, obiettivo team), qualità a 5 anni, sicurezza del dividendo e rischio (beta, volatilità, drawdown, medie mobili). Solo dati verificabili: dove mancano, &quot;n.d.&quot;.</p>
        ) : (
          analysisList.map((x) => {
            const a = x.a;
            const cur = x.f?.currency || x.holding.currency || 'EUR';
            return (
              <article key={x.holding.id}>
                <h3>{x.holding.ticker} — {x.f?.name ?? x.holding.name ?? x.holding.ticker}</h3>
                <p><strong>Verdetto: <span className={valuationVerdictClass(a.valuation.verdict)}>{a.valuation.verdict}</span></strong></p>
                <h4>A. Valutazione multi-metodo</h4>
                <table className="mbb">
                  <thead><tr><th>Metodo</th><th>Valore</th><th>Voto</th><th>Dettaglio</th></tr></thead>
                  <tbody>
                    {a.valuation.methods.map((m) => (
                      <tr key={m.label}>
                        <td><strong>{m.label}</strong></td>
                        <td>{m.value}</td>
                        <td>{voteLabel(m.vote)}</td>
                        <td className="small">{m.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="small">Verdetto solo se almeno 3 metodi su 4 concordano (soglie: upside oltre +10% sottovalutato, tra −10% e +10% equo, sotto −10% sopravvalutato per DDM e team; P/E e rendimento votano a sconto / in linea / a premio con ±10% da mediana/media). Fonte: {a.valuation.source}. Non è consulenza finanziaria.</p>
                <h4>B. Qualità — 5 anni</h4>
                {a.quality.years.length === 0 ? (
                  a.quality.manualLatest ? (
                    <>
                      <table className="mbb">
                        <thead><tr><th>Anno</th><th className="num">EPS</th><th className="num">FCF</th><th className="num">Debito</th><th>Fonte</th></tr></thead>
                        <tbody>
                          <tr>
                            <td>Ultimo anno</td>
                            <td className="num">{a.quality.manualLatest.eps != null ? a.quality.manualLatest.eps.toFixed(2) : 'n.d.'}</td>
                            <td className="num">{fmtMld(a.quality.manualLatest.fcf, cur)}</td>
                            <td className="num">{fmtMld(a.quality.manualLatest.totalDebt, cur)}</td>
                            <td className="small">{a.quality.manualLatest.sourceName ?? 'Dati compagnia'}{a.quality.manualLatest.verifiedAt ? ` · verificato il ${new Date(a.quality.manualLatest.verifiedAt).toLocaleDateString('it-IT')}` : ''}</td>
                          </tr>
                        </tbody>
                      </table>
                      <p className="small">Serie 5 anni n.d.: ROE, margine operativo, ricavi e trend servono i dati EDGAR (titoli USA) o un bilancio caricato con più anni.</p>
                    </>
                  ) : (
                    <p className="small">n.d. — servono i dati EDGAR (titoli USA) o un bilancio caricato (titoli UE) con EPS, FCF e debito.</p>
                  )
                ) : (
                  <>
                    <table className="mbb">
                      <thead><tr><th>Anno</th><th className="num">ROE</th><th className="num">Marg. operativo</th><th className="num">Ricavi</th><th className="num">EPS</th><th className="num">OCF</th><th className="num">Capex</th><th className="num">FCF</th><th className="num">Debito</th><th className="num">Debito / FCF</th></tr></thead>
                      <tbody>
                        {a.quality.years.map((y) => (
                          <tr key={y.fy}>
                            <td><strong>{y.fy}</strong>{y.suspicious.length > 0 ? ' *' : ''}</td>
                            <td className="num">{y.roe != null ? formatPct(y.roe) : 'n.d.'}</td>
                            <td className="num">{y.opMargin != null ? formatPct(y.opMargin) : 'n.d.'}</td>
                            <td className="num">{fmtMld(y.revenues, cur)}</td>
                            <td className="num">{y.eps != null ? y.eps.toFixed(2) : 'n.d.'}</td>
                            <td className="num">{fmtMld(y.ocf, cur)}</td>
                            <td className="num">{fmtMld(y.capex, cur)}</td>
                            <td className="num">{fmtMld(y.fcf, cur)}</td>
                            <td className="num">{fmtMld(y.debt, cur)}</td>
                            <td className="num">{fmtX(y.debtFcf)}</td>
                          </tr>
                        ))}
                        <tr>
                          <td><strong>Mediana 5a</strong></td>
                          <td className="num">{a.quality.roeMedian != null ? formatPct(a.quality.roeMedian) : 'n.d.'}</td>
                          <td className="num">{a.quality.opMarginMedian != null ? formatPct(a.quality.opMarginMedian) : 'n.d.'}</td>
                          <td className="num" colSpan={7}>CAGR ricavi 5a: {a.quality.revenueCagr != null ? formatPct(a.quality.revenueCagr) : 'n.d.'} · CAGR EPS 5a: {a.quality.epsCagr != null ? formatPct(a.quality.epsCagr) : 'n.d.'}</td>
                        </tr>
                      </tbody>
                    </table>
                    <p className="small">Fonte: {a.quality.source} (anni fiscali 10-K). * Anno sospetto (|variazione YoY| &gt; 50% su ricavi o utile): segnalato, non escluso dai calcoli. Mediane, non medie, sulle serie 5 anni.</p>
                  </>
                )}
                <h4>C. Sicurezza del dividendo</h4>
                <table className="mbb">
                  <tbody>
                    <tr><td><strong>Payout su EPS</strong></td><td className="num">{a.dividendSafety.payoutEps != null ? formatPct(a.dividendSafety.payoutEps) : 'n.d.'}</td><td className="small">Dividendo 12 mesi / EPS ultimo anno</td></tr>
                    <tr><td><strong>Payout su FCF</strong></td><td className="num">{a.dividendSafety.payoutFcf != null ? formatPct(a.dividendSafety.payoutFcf) : 'n.d.'}</td><td className="small">Dividendi totali pagati / FCF ultimo anno (EDGAR; n.d. se il concetto dividendi manca, es. KO)</td></tr>
                    <tr><td><strong>Copertura FCF / dividendi</strong></td><td className="num">{a.dividendSafety.coverageFcf != null ? `${a.dividendSafety.coverageFcf.toFixed(2)}x` : 'n.d.'}</td><td className="small">FCF / dividendi totali (inverso del payout su FCF)</td></tr>
                    <tr><td><strong>Tagli negli ultimi 10 anni</strong></td><td className="num">{a.dividendSafety.cuts10y.length > 0 ? a.dividendSafety.cuts10y.join(', ') : 'Nessuno'}</td><td className="small">Anni con dividendo totale inferiore all&apos;anno precedente (somme annuali reali Yahoo)</td></tr>
                    <tr><td><strong>Anni consecutivi di crescita</strong></td><td className="num">{a.dividendSafety.streakYears} anni</td><td className="small">Aumenti annuali consecutivi verificati (max 10)</td></tr>
                    <tr><td><strong>Crescita dividendo 5 anni</strong></td><td className="num">{a.dividendSafety.growth5y != null ? formatPct(a.dividendSafety.growth5y) : 'n.d.'}</td><td className="small">CAGR dei dividendi tra i 5 anni solari completi più recenti</td></tr>
                  </tbody>
                </table>
                <p className="small">Fonte: {a.dividendSafety.source}.</p>
                <h4>D. Rischio</h4>
                <table className="mbb">
                  <tbody>
                    <tr><td><strong>Beta 1 anno vs {benchmarkLabel}</strong></td><td className="num">{a.risk.beta1y != null ? a.risk.beta1y.toFixed(2) : 'n.d.'}</td><td className="small">Regressione rendimenti giornalieri (ultimi 365 giorni, date comuni)</td></tr>
                    <tr><td><strong>Beta 3 anni vs {benchmarkLabel}</strong></td><td className="num">{a.risk.beta3y != null ? a.risk.beta3y.toFixed(2) : 'n.d.'}</td><td className="small">Regressione rendimenti giornalieri (ultimi 3 anni, date comuni)</td></tr>
                    <tr><td><strong>Volatilità annualizzata (1 anno)</strong></td><td className="num">{a.risk.volatility1y != null ? formatPct(a.risk.volatility1y) : 'n.d.'}</td><td className="small">Dev. std. rendimenti giornalieri × √252</td></tr>
                    <tr><td><strong>Max drawdown (1 anno)</strong></td><td className="num">{a.risk.maxDrawdown1y != null ? formatPct(a.risk.maxDrawdown1y) : 'n.d.'}</td><td className="small">Peggior calo picco-minimo sulle chiusure</td></tr>
                    <tr><td><strong>MM50</strong></td><td className="num">{a.risk.ma50 != null ? formatMoney(a.risk.ma50, cur) : 'n.d.'}</td><td className="small">Prezzo {a.risk.priceVsMa50} la MM50</td></tr>
                    <tr><td><strong>MM200</strong></td><td className="num">{a.risk.ma200 != null ? formatMoney(a.risk.ma200, cur) : 'n.d.'}</td><td className="small">Prezzo {a.risk.priceVsMa200} la MM200{a.risk.cross ? ` · ultimo incrocio: ${a.risk.cross.type === 'golden' ? 'golden cross' : 'death cross'} il ${new Date(a.risk.cross.date).toLocaleDateString('it-IT')}` : ''}</td></tr>
                  </tbody>
                </table>
                <p className="small">Fonte: {a.risk.source}.</p>
                {a.notes.length > 0 && <p className="small"><strong>Note sui dati:</strong> {a.notes.join(' ')}</p>}
              </article>
            );
          })
        )}
      </section>
      <section id="analisi-portafoglio">
        <h2 className="section-title">Analisi di portafoglio</h2>
        {portfolioAnalysis == null ? (
          <p className="small">L&apos;analisi di portafoglio appare con la prima posizione: beta ponderato, correlazioni tra titoli, concentrazione e stress test.</p>
        ) : (
          <>
            <div className="kpi-grid">
              <div className="kpi"><div className="label">Beta di portafoglio</div><div className="value">{portfolioAnalysis.weightedBeta != null ? portfolioAnalysis.weightedBeta.toFixed(2) : 'n.d.'}</div><div className="small">Media ponderata per valore EUR dei beta 1 anno</div></div>
              <div className="kpi"><div className="label">Primo titolo</div><div className="value">{portfolioAnalysis.topTicker ?? 'n.d.'}</div><div className="small">{portfolioAnalysis.topWeight != null ? `${formatPct(portfolioAnalysis.topWeight)} del valore` : ''}</div></div>
              <div className="kpi"><div className="label">HHI concentrazione</div><div className="value">{portfolioAnalysis.hhi != null ? portfolioAnalysis.hhi.toFixed(0) : 'n.d.'}</div><div className="small">Somma dei quadrati dei pesi % (0–10000)</div></div>
              <div className="kpi"><div className="label">Quota dividendi</div><div className="value">{portfolioAnalysis.dividendShare != null ? formatPct(portfolioAnalysis.dividendShare) : 'n.d.'}</div><div className="small">{formatMoney(portfolioAnalysis.dividendValueEur, 'EUR')} in titoli con yield &gt; 0</div></div>
            </div>
            <h3>Correlazione tra titoli (1 anno)</h3>
            {portfolioAnalysis.correlation.length === 0 ? (
              <p className="small">Serve più di un titolo per la matrice di correlazione.</p>
            ) : (
              <>
                <table className="mbb">
                  <thead><tr><th>Titolo A</th><th>Titolo B</th><th className="num">Correlazione</th></tr></thead>
                  <tbody>
                    {portfolioAnalysis.correlation.map((c) => (
                      <tr key={`${c.a}-${c.b}`}>
                        <td><strong>{c.a}</strong></td>
                        <td><strong>{c.b}</strong></td>
                        <td className="num">{c.value != null ? c.value.toFixed(2) : 'n.d.'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="small">Rendimenti giornalieri 1 anno allineati per data; solo coppie con almeno 200 giorni comuni, altrimenti n.d. Fonte: Yahoo Finance.</p>
              </>
            )}
            <h3>Stress test −20% mercato (stima)</h3>
            <table className="mbb">
              <thead><tr><th>Titolo</th><th className="num">Beta 1 anno</th><th className="num">Impatto stimato</th><th className="num">Valore stimato post-stress</th></tr></thead>
              <tbody>
                {portfolioAnalysis.stress.perHolding.map((s) => (
                  <tr key={s.ticker}>
                    <td><strong>{s.ticker}</strong></td>
                    <td className="num">{s.beta != null ? s.beta.toFixed(2) : 'n.d.'}</td>
                    <td className="num">{s.impactPct != null ? formatPct(s.impactPct) : 'n.d.'}</td>
                    <td className="num">{s.valueAfterEur != null ? formatMoney(s.valueAfterEur, 'EUR') : 'n.d.'}</td>
                  </tr>
                ))}
                <tr>
                  <td><strong>Totale</strong></td>
                  <td className="num">{portfolioAnalysis.weightedBeta != null ? portfolioAnalysis.weightedBeta.toFixed(2) : 'n.d.'}</td>
                  <td className="num">{portfolioAnalysis.stress.totalImpactPct != null ? formatPct(portfolioAnalysis.stress.totalImpactPct) : 'n.d.'}</td>
                  <td className="num">{portfolioAnalysis.stress.valueAfterEur != null ? formatMoney(portfolioAnalysis.stress.valueAfterEur, 'EUR') : 'n.d.'}</td>
                </tr>
              </tbody>
            </table>
            <p className="small">Stima, non previsione: impatto per titolo = beta × −20%; valore stimato post-stress {portfolioAnalysis.stress.valueAfterEur != null ? formatMoney(portfolioAnalysis.stress.valueAfterEur, 'EUR') : 'n.d.'} su {formatMoney(portfolioAnalysis.totalValueEur, 'EUR')}. Dividendi attesi invariati: {formatMoney(portfolioAnalysis.stress.dividendsEur, 'EUR')} l&apos;anno. Quota growth (titoli con yield 0 o n.d.): {formatMoney(portfolioAnalysis.growthValueEur, 'EUR')}.</p>
          </>
        )}
      </section>
      <section id="check-up">
        <h2 className="section-title">Check-up portafoglio</h2>
        {checkup.rows.length === 0 ? (
          <p className="small">Il check-up appare con la prima posizione: per ogni titolo, valutazione, qualità e sicurezza del dividendo e rischio, con i rischi e le opportunità principali del portafoglio. Diventa reale quando importi le tue posizioni (es. da Fineco).</p>
        ) : (
          <>
            <div className="kpi-grid">
              <div className="kpi"><div className="label">Qualità Eccellente</div><div className="value stat-good">{checkup.qualityCounts.Eccellente}</div><div className="small">titoli</div></div>
              <div className="kpi"><div className="label">Qualità Buono</div><div className="value stat-good">{checkup.qualityCounts.Buono}</div><div className="small">titoli</div></div>
              <div className="kpi"><div className="label">Qualità Medio</div><div className="value stat-warn">{checkup.qualityCounts.Medio}</div><div className="small">titoli</div></div>
              <div className="kpi"><div className="label">Qualità Debole</div><div className="value stat-bad">{checkup.qualityCounts.Debole}</div><div className="small">titoli{checkup.qualityCounts['n.d.'] > 0 ? ` · ${checkup.qualityCounts['n.d.']} n.d.` : ''}</div></div>
            </div>
            <h3>Rischi principali</h3>
            {checkup.risks.length === 0 ? (
              <p className="small">Nessun rischio principale rilevato.</p>
            ) : (
              <ul>
                {checkup.risks.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
            <h3>Opportunità principali</h3>
            {checkup.opportunities.length === 0 ? (
              <p className="small">Nessuna opportunità principale rilevata.</p>
            ) : (
              <ul>
                {checkup.opportunities.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            )}
            <h3>Dettaglio per titolo</h3>
            <table className="mbb cards-mobile">
              <thead><tr><th>Titolo</th><th>Valutazione</th><th>Qualità dividendo</th><th>Payout su EPS</th><th>Tagli dividendo (10 anni)</th><th>Beta 1 anno</th><th>Volatilità 1 anno</th></tr></thead>
              <tbody>
                {checkup.rows.map((r) => (
                  <tr key={r.holdingId}>
                    <td data-label="Titolo"><strong>{r.ticker}</strong></td>
                    <td data-label="Valutazione" className={valuationVerdictClass(r.verdict)}>{r.verdict}</td>
                    <td data-label="Qualità dividendo" className={qualityVerdictClass(r.qualityVerdict)}>{r.qualityScore != null ? `${r.qualityScore.toFixed(0)} / 100 — ${r.qualityVerdict}` : `n.d. — ${r.qualityVerdict}`}</td>
                    <td data-label="Payout su EPS" className="num">{r.payoutEps != null ? formatPct(r.payoutEps) : 'n.d.'}</td>
                    <td data-label="Tagli dividendo (10 anni)" className={r.cuts10y.length > 0 ? 'stat-bad' : 'stat-good'}>{r.cuts10y.length > 0 ? `Sì (${r.cuts10y.join(', ')})` : 'No'}</td>
                    <td data-label="Beta 1 anno" className="num">{r.beta1y != null ? r.beta1y.toFixed(2) : 'n.d.'}</td>
                    <td data-label="Volatilità 1 anno" className="num">{r.volatility1y != null ? formatPct(r.volatility1y) : 'n.d.'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">Verdetti riusati dalla Scheda titolo e dalla Qualità del dividendo sopra: valutazione dai 4 metodi (P/E, rendimento dividendo, DDM, obiettivo team — verdetto solo se almeno 3 su 4 concordano), qualità 0–100 da crescita 5 anni, anni consecutivi, payout su EPS e debito su FCF. Rischi: payout su EPS sopra 80%, beta 1 anno sopra 1,2, primo titolo sopra 25% del portafoglio, dividendo tagliato negli ultimi 10 anni, giudizio sospeso per metodi discordi. Opportunità: titolo Sottovalutato con qualità Buono o Eccellente; crescita dividendo 5 anni sopra 5% con payout su EPS sotto 60%. Dove mancano i dati, &quot;n.d.&quot;. Non è consulenza finanziaria.</p>
          </>
        )}
      </section>
      <section id="dati-compagnia">
        <h2 className="section-title">Dati compagnia e bilanci</h2>
        <h3>Documenti</h3>
        <table className="mbb">
          <thead><tr><th>Nome file</th><th>Ticker</th><th>Tipo documento</th><th>Caricato il</th><th></th></tr></thead>
          <tbody>
            {documentsList.map((d: any) => (
              <tr key={d.id}>
                <td>{d.file_name}</td>
                <td>{d.ticker}</td>
                <td>{d.document_type}</td>
                <td>{new Date(d.uploaded_at).toLocaleDateString('it-IT')}</td>
                <td><a href={d.file_url} target="_blank" rel="noreferrer">Apri</a></td>
              </tr>
            ))}
          </tbody>
        </table>
        {holdingsList.map((h: any) => (
          <details key={h.id}>
            <summary>Carica bilancio — {h.ticker}</summary>
            <UploadBilancio holdingId={h.id} ticker={h.ticker} />
          </details>
        ))}
        <h3>Dati compagnia</h3>
        {holdingsList.map((h: any) => {
          const dataForHolding = companyDataByHolding[h.ticker] ?? [];
          return (
            <div key={h.id}>
              <h4>{h.ticker}</h4>
              {dataForHolding.length === 0 ? <p className="small">Nessun dato compagnia.</p> : (
                <table className="mbb">
                  <thead><tr><th className="num">FCF</th><th className="num">EPS</th><th className="num">Debito</th><th className="num">Target consenso</th><th className="num">Analisti</th><th>Fonte</th><th>Verificato il</th></tr></thead>
                  <tbody>
                    {dataForHolding.map((c: any) => (
                      <tr key={c.id}>
                        <td className="num">{c.fcf != null ? formatMoney(Number(c.fcf), h.currency) : '—'}</td>
                        <td className="num">{c.eps != null ? Number(c.eps) : '—'}</td>
                        <td className="num">{c.total_debt != null ? formatMoney(Number(c.total_debt), h.currency) : '—'}</td>
                        <td className="num">{c.consensus_target != null ? formatMoney(Number(c.consensus_target), h.currency) : '—'}</td>
                        <td className="num">{c.consensus_analysts ?? '—'}</td>
                        <td>{c.source_name ?? '—'}</td>
                        <td>{c.verified_at ? new Date(c.verified_at).toLocaleDateString('it-IT') : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <CompanyDataForm ticker={h.ticker} currency={h.currency} />
            </div>
          );
        })}
      </section>
      <p className="small"><Link href="/backtest">Track record del metodo</Link> — come il metodo a 3 voti si è comportato sui 5 anni passati.</p>
      <p className="small">Prezzi: Yahoo Finance. Cambi: Frankfurter (BCE). Restano manuali: le posizioni, i bilanci caricati e i dati compagnia (FCF, EPS, debito, target consenso) non disponibili gratis online. Nessun servizio a pagamento.</p>
    </main>
  );
}
