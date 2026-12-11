-- Robô do WhatsApp (coexistência: o cliente segue usando o WhatsApp Business no celular).
-- wa_accounts: número conectado pelo Embedded Signup (token só para a função, sem política).
-- wa_contacts: quem já recebeu a resposta automática (o robô responde UMA vez por pessoa a cada 30 dias)
-- e se o dono já respondeu à mão (aí o robô fica quieto).
create table if not exists public.wa_accounts(
  client_id text primary key references public.clients(id) on delete cascade,
  phone_number_id text not null unique,
  waba_id text not null default '',
  access_token text not null,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.wa_accounts enable row level security;

create table if not exists public.wa_contacts(
  client_id text not null references public.clients(id) on delete cascade,
  wa_id text not null,
  first_text text not null default '',
  condicao boolean not null default false,
  bot_at timestamptz,
  human_at timestamptz,
  last_in timestamptz not null default now(),
  primary key (client_id, wa_id)
);
alter table public.wa_contacts enable row level security;
drop policy if exists "equipe le" on public.wa_contacts;
create policy "equipe le" on public.wa_contacts for select to authenticated using (is_team());

-- textos por cliente (com e sem a condição especial do site)
create table if not exists public.wa_replies(
  client_id text primary key references public.clients(id) on delete cascade,
  com_condicao text not null,
  sem_condicao text not null
);
alter table public.wa_replies enable row level security;
drop policy if exists "equipe le" on public.wa_replies;
create policy "equipe le" on public.wa_replies for select to authenticated using (is_team());
insert into public.wa_replies(client_id, com_condicao, sem_condicao) values ('gabriel',
 'Oi! Aqui é o Gabriel 😊 Vi que você chegou com a condição especial do site, ela está garantida pra você. Me conta: quanto você gasta por mês no cartão, mais ou menos? Já já eu te respondo pessoalmente.',
 'Oi! Aqui é o Gabriel 😊 Que bom te ver por aqui. Pra eu te ajudar do jeito certo, me conta: quanto você gasta por mês no cartão, mais ou menos? Já já eu te respondo pessoalmente.')
on conflict (client_id) do update set com_condicao = excluded.com_condicao, sem_condicao = excluded.sem_condicao;
