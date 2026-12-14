'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

// Segna tutti gli avvisi dell'utente come letti.
export default function MarkAlertsRead() {
  const [done, setDone] = useState(false);
  const supabase = createClient();

  async function mark() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from('alerts').update({ is_read: true }).eq('user_id', user.id).eq('is_read', false);
    setDone(true);
    window.location.reload();
  }

  if (done) return null;
  return <button type="button" className="ghost" onClick={mark}>Segna tutti come letti</button>;
}
