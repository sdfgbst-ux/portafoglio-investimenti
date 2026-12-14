'use client';
export const dynamic = 'force-dynamic';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
export default function RegisterPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const getSupabase = () => createClient();
  async function signUp(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) { setMessage('Errore: la password deve avere almeno 8 caratteri.'); return; }
    const { error } = await getSupabase().auth.signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=/` } });
    setMessage(error ? `Errore: ${error.message}` : 'Account creato. Controlla la tua email per confermare, poi accedi. Se la conferma email è disattivata in Supabase, puoi accedere subito.');
  }
  return (
    <div className="auth-card">
      <h1>Crea un account</h1>
      <form onSubmit={signUp}>
        <div><label>Email<br /><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label></div>
        <div><label>Password (min. 8 caratteri)<br /><input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></label></div>
        <button type="submit">Registrati</button>
      </form>
      {message && <p>{message}</p>}
      <p>Hai già un account? <a href="/login">Accedi</a></p>
      <p>Nota: il primo account (Luca) va promosso ad amministratore in Supabase, SQL Editor, con l'UPDATE indicato nella guida.</p>
    </div>
  );
}
