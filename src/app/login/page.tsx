'use client';
export const dynamic = 'force-dynamic';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const getSupabase = () => createClient();
  async function signIn(e: React.FormEvent) { e.preventDefault(); const { error } = await getSupabase().auth.signInWithPassword({ email, password }); setMessage(error ? `Errore: ${error.message}` : 'Accesso effettuato. Reindirizzamento…'); if (!error) window.location.href = '/'; }
  async function forgotPassword() { if (!email) { setMessage('Inserisci prima la tua email qui sopra, poi premi "Password dimenticata?".'); return; } const { error } = await getSupabase().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/callback?next=/reset-password` }); setMessage(error ? `Errore: ${error.message}` : 'Email di recupero inviata. Apri il link e imposta la nuova password.'); }
  async function signOut() { await getSupabase().auth.signOut(); setMessage('Sei uscito. Effettua di nuovo il login.'); }
  return (
    <div className="auth-card">
      <h1>Accedi</h1>
      <form onSubmit={signIn}>
        <div><label>Email<br /><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label></div>
        <div><label>Password<br /><input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label></div>
        <button type="submit">Accedi</button>
        <button type="button" onClick={signOut}>Esci</button>
      </form>
      {message && <p>{message}</p>}
      <p><button type="button" onClick={forgotPassword}>Password dimenticata?</button></p>
      <p>Non hai un account? <a href="/register">Registrati</a> con email e password: al primo accesso imposti la tua password personale. Luca (admin) ti promuove poi ad amministratore se sei tu.</p>
      <p>Hai ricevuto un invito? Apri il link dell'email: ti porta a impostare la password, poi accedi da qui.</p>
    </div>
  );
}
