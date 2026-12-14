'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

// Upload del bilancio (PDF / testo / CSV) in Supabase Storage, bucket privato "bilanci".
// I valori estratti (FCF, EPS, debito) vanno inseriti a mano dopo la lettura
// del documento, con priorità sui dati web nel modello: non estrarre mai
// numeri con un parser non verificato senza controllo umano.
export default function UploadBilancio({ holdingId, ticker }: { holdingId?: string; ticker?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [fcf, setFcf] = useState('');
  const [eps, setEps] = useState('');
  const [debt, setDebt] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [message, setMessage] = useState('');
  const [uploading, setUploading] = useState(false);
  const supabase = createClient();

  async function upload() {
    if (uploading) return;
    if (!file) { setMessage('Scegli un file.'); return; }
    setUploading(true);
    setMessage('Caricamento in corso…');
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setMessage('Effettua il login.'); return; }
      const path = `${user.id}/${Date.now()}-${file.name}`;
      const { error } = await supabase.storage.from('bilanci').upload(path, file);
      if (error) { setMessage(`Errore upload: ${error.message}. Verifica che il bucket "bilanci" esista ed è privato.`); return; }
      const { error: docError } = await supabase.from('documents').insert({
        user_id: user.id, holding_id: holdingId ?? null, ticker: ticker ?? null,
        file_name: file.name, storage_path: path, mime_type: file.type,
        extracted_fcf: fcf ? Number(fcf) : null, extracted_eps: eps ? Number(eps) : null, extracted_debt: debt ? Number(debt) : null,
        extracted_notes: 'Valori letti dal bilancio caricato dall\'utente; hanno priorità sui dati web nel modello.',
      });
      if (docError) { setMessage(`File caricato, ma il salvataggio del record è fallito: ${docError.message}`); return; }
      if (ticker && (fcf || eps || debt)) {
        const { error: delError } = await supabase.from('company_data').delete().eq('ticker', ticker);
        if (delError) { setMessage(`Bilancio caricato, ma i vecchi dati compagnia non si sono cancellati: ${delError.message}`); return; }
        const { error: cdError } = await supabase.from('company_data').insert({
          ticker, name: ticker,
          fcf: fcf ? Number(fcf) : null, fcf_currency: currency,
          eps: eps ? Number(eps) : null, eps_currency: currency,
          total_debt: debt ? Number(debt) : null, debt_currency: currency,
          source_name: "Bilancio caricato dall'utente (" + file.name + ")", source_url: null,
          verified_at: new Date().toISOString(),
        });
        if (cdError) { setMessage(`Bilancio caricato, ma i valori non sono entrati nei dati compagnia: ${cdError.message}`); return; }
      } else if (fcf || eps || debt) {
        setMessage('Bilancio caricato, ma senza ticker i valori non alimentano i dati compagnia: ricarica dal modulo della posizione.');
        return;
      }
      setMessage('Bilancio caricato e valori salvati.');
      window.location.reload();
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="card">
      <h2>Carica bilancio (PDF / testo / CSV)</h2>
      <input type="file" accept=".pdf,.txt,.csv,.md" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <input placeholder="FCF dal bilancio" type="number" step="any" value={fcf} onChange={(e) => setFcf(e.target.value)} />
      <input placeholder="EPS dal bilancio" type="number" step="any" value={eps} onChange={(e) => setEps(e.target.value)} />
      <input placeholder="Debito totale dal bilancio" type="number" step="any" value={debt} onChange={(e) => setDebt(e.target.value)} />
      <input placeholder="Valuta" value={currency} onChange={(e) => setCurrency(e.target.value)} />
      <button onClick={upload} disabled={uploading}>{uploading ? 'Caricamento…' : 'Carica'}</button>
      {message && <p>{message}</p>}
    </div>
  );
}
