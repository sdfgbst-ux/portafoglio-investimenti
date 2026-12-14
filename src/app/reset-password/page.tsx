'use client';
export const dynamic = 'force-dynamic';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
export default function ResetPasswordPage() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState('Verifica della sessione…');
  const [ready, setReady] = useState(false);
  const getSupabase = () => createClient();
  useEffect(() => {
    let cancelled = false;
    getSupabase().auth.getSession().then(({ data }) => { if (cancelled) return; if (data.session) { setReady(true); setMessage(''); } else { setMessage('Sessione non valida o link scaduto. Richiedi un nuovo link da /login ("Password dimenticata?").'); } });
    const { data: { subscription } } = getSupabase().auth.onAuthStateChange((event) => { if (event === 'PASSWORD_RECOVERY' && !cancelled) { setReady(true); setMessage(''); } });
    return () => { cancelled = true; subscription.unsubscribe(); };
  }, []);
  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) { setMessage('Errore: la password deve avere almeno 8 caratteri.'); return; }
    if (password !== confirm) { setMessage('Errore: le due password non coincidono.'); return; }
    const { error } = await getSupabase().auth.updateUser({ password });
    if (error) { setMessage(`Errore: ${error.message}`); return; }
    setMessage('Password impostata. Reindirizzamento al portafoglio…');
    window.location.href = '/';
  }
  return (
    <div>
      <h1>Imposta la password</h1>
      {!ready ? (<p>{message}</p>) : (
        <form onSubmit={savePassword}>
          <div><label>Nuova password (min. 8 caratteri)<br /><input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></label></div>
          <div><label>Ripeti la nuova password<br /><input type="password" required minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label></div>
          <button type="submit">Salva la password</button>
        </form>
      )}
      {message && ready && <p>{message}</p>}
      <p><a href="/login">Torna al login</a></p>
    </div>
  );
}
