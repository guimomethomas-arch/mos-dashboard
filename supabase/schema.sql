-- Synchronisation optionnelle du portefeuille et des réglages entre appareils.
-- À exécuter une fois dans Supabase : SQL Editor → New query → coller → Run.
create table if not exists public.mos_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.mos_state enable row level security;

-- Chaque utilisateur ne voit et ne modifie que sa propre ligne.
drop policy if exists "mos_state_select" on public.mos_state;
drop policy if exists "mos_state_insert" on public.mos_state;
drop policy if exists "mos_state_update" on public.mos_state;
create policy "mos_state_select" on public.mos_state for select using (auth.uid() = user_id);
create policy "mos_state_insert" on public.mos_state for insert with check (auth.uid() = user_id);
create policy "mos_state_update" on public.mos_state for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
