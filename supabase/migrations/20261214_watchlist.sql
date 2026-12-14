-- Watchlist personale: titoli da seguire senza possederli.

create table if not exists public.watchlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  ticker text not null,
  name text,
  added_at timestamptz default now(),
  unique (user_id, ticker)
);

alter table public.watchlist enable row level security;

create policy watchlist_select_own_or_admin on public.watchlist for select using (user_id = auth.uid() or public.is_admin());
create policy watchlist_insert_own on public.watchlist for insert with check (user_id = auth.uid());
create policy watchlist_update_own on public.watchlist for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy watchlist_delete_own on public.watchlist for delete using (user_id = auth.uid());

grant select, insert, update, delete on public.watchlist to authenticated, service_role;

create index if not exists idx_watchlist_user on public.watchlist (user_id);
