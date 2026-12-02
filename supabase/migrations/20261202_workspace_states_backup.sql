-- 2/12: respaldo del espacio de trabajo de Felipe antes de achicarlo (aplicada). Solo servidor: RLS sin politicas.
create table if not exists public.workspace_states_backup_20261202 as
  select *, now() as backed_up_at from public.workspace_states where workspace_key = 'b51e933d-6a54-4b7c-b13d-95f41eae15c1';
alter table public.workspace_states_backup_20261202 enable row level security;
revoke all on public.workspace_states_backup_20261202 from anon, authenticated;
