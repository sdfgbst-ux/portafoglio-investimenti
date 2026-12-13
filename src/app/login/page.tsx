'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

// Login con email + password (Supabase Auth).
// La registrazione di nuovi utenti è disattivata di default in Supabase:
// Luca crea gli account da Dashboard Supabase o da /admin con invite,
// poi l'utente imposta la propria password al primo accesso (vedi GUIDA-UTENTI.md).
export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const supabase = createClient();

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setMessage(error ? `Errore: ${error.message}` : 'Accesso effettuato. Reindirizzamento…');
    if (!error) window.location.href = '/';
  }

  async function signOut() {
    await supabase.auth.signOut();
    setMessage('Sei uscito. Effettua di nuovo il login.');
  }

  return (
    <div>
      <h1>Accedi</h1>
      <form onSubmit={signIn}>
        <div><label>Email<br /><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label></div>
        <div><label>Password<br /><input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label></div>
        <button type="submit">Accedi</button>
        <button type="button" onClick={signOut}>Esci</button>
      </form>
      {message && <p>{message}</p>}
      <p>Non hai un account? Chiedi a Luca (admin) il codice di invito: al primo accesso imposti la tua password personale, che l'admin non conosce.</p>
    </div>
  );
}
