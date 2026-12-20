-- Custos fixos mensais da fábrica (aluguel, salários, internet, etc.) para calcular o custo-hora de produção.
create table custos_fixos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  nome text not null,
  valor_mensal numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);
create index on custos_fixos(empresa_id);

alter table custos_fixos enable row level security;
create policy custos_fixos_financeiro on custos_fixos for all to authenticated
  using (eh_financeiro(empresa_id)) with check (eh_financeiro(empresa_id));

-- Capacidade produtiva mensal (em horas), usada para dividir os custos fixos e achar o custo-hora.
alter table configuracoes add column horas_produtivas_mes numeric(10,2) not null default 0;

-- Horas estimadas de produção do ambiente, cadastradas pelo vendedor, para compor o custo de mão de obra.
alter table ambientes add column horas_estimadas numeric(10,2);

-- Vincula a peça (material) ao cadastro de produtos, quando a leitura por IA/Promob reconhece o item.
alter table pecas add column produto_id uuid references produtos(id) on delete set null;
