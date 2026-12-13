import { redirect } from 'next/navigation';
import { createClient, createAdminClient } from '@/lib/supabase/server';

// Pannello admin: SOLA LETTURA sui portafogli degli altri utenti.
// Le modifiche ai dati altrui sono bloccate da RLS; qui l'admin vede,
// non modifica. Per disattivare un utente o resettare l'accesso usa
// Supabase Dashboard > Authentication, oppure le API admin con service_role.
export default async function AdminPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single();
  if (profile?.role !== 'admin') {
    return <div><h1>Accesso negato</h1><p>Questa pagina è solo per l'amministratore.</p></div>;
  }

  const admin = createAdminClient();
  const { data: users } = await admin.from('profiles').select('id, email, display_name, role, is_active, created_at').order('email');
  const { data: holdings } = await admin.from('holdings').select('user_id, ticker, name, quantity, average_price, currency, current_price, current_price_currency').order('ticker');

  return (
    <div>
      <h1>Utenti e portafogli (admin, sola lettura)</h1>
      <p>Admin: {profile.email}. Ogni utente vede solo il proprio portafoglio; tu li vedi tutti qui, senza modificarli.</p>
      <table>
        <thead><tr><th>Utente</th><th>Ruolo</th><th>Attivo</th><th>Posizioni</th></tr></thead>
        <tbody>
          {(users ?? []).map((u: any) => (
            <tr key={u.id}>
              <td>{u.email} {u.display_name ? `(${u.display_name})` : ''}</td>
              <td>{u.role}</td>
              <td>{u.is_active ? 'sì' : 'no'}</td>
              <td>{(holdings ?? []).filter((h: any) => h.user_id === u.id).map((h: any) => `${h.ticker} ${h.quantity} × ${h.average_price} ${h.currency}`).join('; ') || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>Per invitare un nuovo utente: Supabase Dashboard &gt; Authentication &gt; Add user, oppure usa l'invite via email (vedi GUIDA-UTENTI.md). Per disattivare: imposta is_active = false in SQL Editor.</p>
    </div>
  );
}
