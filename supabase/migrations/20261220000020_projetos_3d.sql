-- Projeto 3D paramétrico de um ambiente: a cena (módulos, medidas, materiais e ferragens padrão) fica em JSON.
-- Quando existe, o custo de fábrica do ambiente passa a ser calculado a partir dela (peças geradas em "pecas").
create table projetos_3d (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  ambiente_id uuid not null unique references ambientes(id) on delete cascade,
  cena jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on projetos_3d(empresa_id);

alter table projetos_3d enable row level security;
create policy projetos_3d_membro on projetos_3d for all to authenticated
  using (eh_membro(empresa_id)) with check (eh_membro(empresa_id));
