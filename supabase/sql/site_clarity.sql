-- Microsoft Clarity no painel (Gestão > Resultados > Site e WhatsApp).
-- clarity_config: projeto e token de exportação de cada cliente. Sem política = só a função (service role) lê o token.
-- site_clarity: uma linha por cliente/dia/tipo com o JSON que o Clarity devolve (últimas 24 h na hora da leitura).
-- A função clarity-sync roda 1x por dia (pg_cron) e gasta 4 das 10 consultas diárias que o Clarity libera.
create table if not exists public.clarity_config(
  client_id text primary key references public.clients(id) on delete cascade,
  project_id text not null,
  token text not null,
  updated_at timestamptz not null default now()
);
alter table public.clarity_config enable row level security;

create table if not exists public.site_clarity(
  client_id text not null references public.clients(id) on delete cascade,
  day date not null,
  kind text not null,
  project_id text not null default '',
  data jsonb not null default '[]'::jsonb,
  at timestamptz not null default now(),
  primary key (client_id, day, kind)
);
alter table public.site_clarity enable row level security;
drop policy if exists "equipe le" on public.site_clarity;
create policy "equipe le" on public.site_clarity for select to authenticated using (is_team());

-- todo dia 09h10 UTC (06h10 em São Paulo)
select cron.unschedule('clarity-diario') where exists (select 1 from cron.job where jobname = 'clarity-diario');
select cron.schedule('clarity-diario', '10 9 * * *', $$
  select net.http_post(
    url := 'https://mkhewgatxdkjowvhqppb.supabase.co/functions/v1/clarity-sync',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-key',(select value from public.dm_config where key='cron_key')),
    body := '{"action":"run"}'::jsonb, timeout_milliseconds := 60000)
$$);
