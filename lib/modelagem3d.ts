// Projeto 3D paramétrico de um ambiente: tipos, validação e cálculo das peças/custo a partir da geometria.
// Função pura, usada no navegador (prévia ao vivo) e no servidor (ao salvar, que é a fonte da verdade).
import { caixasDe, alturaGaveta, alturaPorta, vaoPrateleiras, dobradicasPorPorta, corValida, ESPESSURA, type Papel } from "./cena3d.ts";

export type Modulo = {
  id: string;
  nome: string;
  x_mm: number;          // posição ao longo da parede
  elevacao_mm: number;   // altura do chão (0 = apoiado; aéreo ~1500)
  largura_mm: number;
  altura_mm: number;
  profundidade_mm: number;
  prateleiras: number;
  gavetas: number;
  portas: number;
  forma?: "peca";        // peça solta: uma chapa só (painel, tampo, cabeceira, pé de mesa, ripa). Sem isso é caixa de armário
  z_mm?: number;         // afastamento da parede do fundo (0 = encostado)
  material_id?: string | null; // vazio = usa o material padrão do projeto
  cor?: string | null;         // vazio = usa a cor padrão do projeto (só visual: o preço vem do material)
};
export type Padroes = {
  material_id: string | null; puxador_id: string | null; dobradica_id: string | null; corredica_id: string | null;
  cor: string | null;          // vazio = cor do cadastro do material
  cor_puxador: string | null;  // vazio = cor do cadastro do puxador
};
export type Cena = { padroes: Padroes; modulos: Modulo[] };
export type ProdutoRef = { id: string; nome: string; custo_unitario: number; cor?: string | null };

export const LIMITES = {
  largura_mm: [150, 3600], altura_mm: [150, 3000], profundidade_mm: [150, 900],
  x_mm: [0, 12000], elevacao_mm: [0, 2600], z_mm: [0, 6000],
  peca_mm: [6, 3600], peca_altura_mm: [6, 3000], // peça solta pode ser fina em qualquer direção (um tampo tem 18 mm de altura)
  prateleiras: [0, 12], gavetas: [0, 8], portas: [0, 6],
} as const;
export const MAX_MODULOS = 40;
// onde a tela do 3D deixa a foto do canvas para o Render Pro pegar
export const CHAVE_RENDER_3D = "ppt_render_3d";

export const PADROES_VAZIOS: Padroes = { material_id: null, puxador_id: null, dobradica_id: null, corredica_id: null, cor: null, cor_puxador: null };

// Modelos de partida: o mesmo módulo paramétrico (caixa com portas, gavetas e prateleiras), já nas medidas usuais de cada móvel
export type TipoModulo = "balcao" | "aereo" | "torre" | "guarda_roupa" | "gaveteiro" | "nicho" | "painel";
type Modelo = { nome: string; dica: string } & Pick<Modulo, "largura_mm" | "altura_mm" | "profundidade_mm" | "elevacao_mm" | "portas" | "gavetas" | "prateleiras" | "forma">;
export const MODELOS: Record<TipoModulo, Modelo> = {
  balcao: { nome: "Balcão", dica: "base de cozinha, banheiro ou lavanderia", largura_mm: 800, altura_mm: 870, profundidade_mm: 560, elevacao_mm: 0, portas: 2, gavetas: 0, prateleiras: 1 },
  aereo: { nome: "Aéreo", dica: "armário suspenso na parede", largura_mm: 800, altura_mm: 700, profundidade_mm: 350, elevacao_mm: 1500, portas: 2, gavetas: 0, prateleiras: 1 },
  torre: { nome: "Torre", dica: "paneleiro ou torre de forno", largura_mm: 600, altura_mm: 2200, profundidade_mm: 580, elevacao_mm: 0, portas: 1, gavetas: 0, prateleiras: 4 },
  guarda_roupa: { nome: "Guarda-roupa", dica: "armário alto de quarto ou closet", largura_mm: 900, altura_mm: 2400, profundidade_mm: 600, elevacao_mm: 0, portas: 2, gavetas: 2, prateleiras: 3 },
  gaveteiro: { nome: "Gaveteiro", dica: "só gavetas", largura_mm: 600, altura_mm: 870, profundidade_mm: 560, elevacao_mm: 0, portas: 0, gavetas: 4, prateleiras: 0 },
  nicho: { nome: "Nicho", dica: "estante aberta, sem portas", largura_mm: 800, altura_mm: 1800, profundidade_mm: 350, elevacao_mm: 0, portas: 0, gavetas: 0, prateleiras: 4 },
  painel: { nome: "Painel", dica: "peça solta: painel, cabeceira, tampo, prateleira, pé de mesa", largura_mm: 1200, altura_mm: 1200, profundidade_mm: 18, elevacao_mm: 0, portas: 0, gavetas: 0, prateleiras: 0, forma: "peca" },
};
export const TIPOS_MODULO = Object.keys(MODELOS) as TipoModulo[];

// Palpite do modelo pelo nome do ambiente ("Cozinha - Bancada" → balcão). Primeiro o móvel citado, depois o cômodo.
export function sugerirTipo(nomeAmbiente: string): TipoModulo | null {
  const n = nomeAmbiente.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/painel|ripad|cabeceira/.test(n)) return "painel";
  if (/gaveteir|comoda/.test(n)) return "gaveteiro";
  if (/aereo/.test(n)) return "aereo";
  if (/torre|paneleir|despens/.test(n)) return "torre";
  if (/nicho|estante|livreir/.test(n)) return "nicho";
  if (/guarda.?roupa|roupeiro|closet/.test(n)) return "guarda_roupa";
  if (/cozinha|gourmet|lavanderia|servico|bancada|balcao|ilha|banheiro|\bwc\b|lavabo|churrasq|buffet|aparador|\brack\b|\bbar\b/.test(n)) return "balcao";
  if (/dormitorio|quarto|suite|armario/.test(n)) return "guarda_roupa";
  if (/escritorio|office|sala|brinquedoteca/.test(n)) return "nicho";
  return null;
}

export function novoModulo(id: string, existentes: Modulo[], tipo: TipoModulo): Modulo {
  const { nome, dica: _dica, ...medidas } = MODELOS[tipo];
  // entra ao lado do último da mesma fileira: os suspensos (aéreos) se alinham sobre os de chão, a partir do começo da parede
  const suspenso = medidas.elevacao_mm > 0;
  const x = Math.min(LIMITES.x_mm[1], existentes.filter((o) => o.elevacao_mm > 0 === suspenso).reduce((m, o) => Math.max(m, o.x_mm + o.largura_mm), 0));
  return { id, nome: `${nome} ${existentes.length + 1}`, x_mm: x, ...medidas, material_id: null, cor: null };
}

const numero = (v: unknown, [min, max]: readonly [number, number], inteiro = false): number => {
  let x = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  if (!isFinite(x)) x = min;
  x = Math.max(min, Math.min(max, x));
  return inteiro ? Math.round(x) : Math.round(x * 10) / 10;
};
const idOuNulo = (v: unknown): string | null => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

// Tudo que vem do navegador (ou do banco) passa por aqui: números dentro dos limites, textos curtos, ids válidos.
export function normalizarCena(entrada: unknown): Cena {
  const e = (entrada && typeof entrada === "object" ? entrada : {}) as Record<string, unknown>;
  const p = (e.padroes && typeof e.padroes === "object" ? e.padroes : {}) as Record<string, unknown>;
  const lista = Array.isArray(e.modulos) ? e.modulos.slice(0, MAX_MODULOS) : [];
  const usados = new Set<string>();
  const modulos: Modulo[] = lista.filter((m) => m && typeof m === "object").map((bruto, i) => {
    const m = bruto as Record<string, unknown>;
    let id = typeof m.id === "string" && m.id.trim() ? m.id.trim().slice(0, 40) : `m${i + 1}`;
    while (usados.has(id)) id += "_";
    usados.add(id);
    const peca = m.forma === "peca";
    const comum = {
      id,
      nome: (typeof m.nome === "string" && m.nome.trim() ? m.nome.trim() : `Módulo ${i + 1}`).slice(0, 60),
      x_mm: numero(m.x_mm, LIMITES.x_mm), elevacao_mm: numero(m.elevacao_mm, LIMITES.elevacao_mm),
      ...(numero(m.z_mm, LIMITES.z_mm) > 0 ? { z_mm: numero(m.z_mm, LIMITES.z_mm) } : {}),
      material_id: idOuNulo(m.material_id), cor: corValida(m.cor),
    };
    if (peca) return {
      ...comum, forma: "peca" as const,
      largura_mm: numero(m.largura_mm, LIMITES.peca_mm), altura_mm: numero(m.altura_mm, LIMITES.peca_altura_mm), profundidade_mm: numero(m.profundidade_mm, LIMITES.peca_mm),
      prateleiras: 0, gavetas: 0, portas: 0,
    };
    return {
      ...comum,
      largura_mm: numero(m.largura_mm, LIMITES.largura_mm), altura_mm: numero(m.altura_mm, LIMITES.altura_mm), profundidade_mm: numero(m.profundidade_mm, LIMITES.profundidade_mm),
      prateleiras: numero(m.prateleiras, LIMITES.prateleiras, true), gavetas: numero(m.gavetas, LIMITES.gavetas, true), portas: numero(m.portas, LIMITES.portas, true),
    };
  });
  return {
    padroes: { material_id: idOuNulo(p.material_id), puxador_id: idOuNulo(p.puxador_id), dobradica_id: idOuNulo(p.dobradica_id), corredica_id: idOuNulo(p.corredica_id), cor: corValida(p.cor), cor_puxador: corValida(p.cor_puxador) },
    modulos,
  };
}

// Erros de montagem que impedem salvar (a geometria ficaria impossível de fabricar)
export function validarModulo(m: Modulo): string[] {
  const erros: string[] = [];
  if (m.gavetas > 0 && alturaGaveta(m) < 100) erros.push(`${m.nome}: as gavetas ficariam com menos de 10 cm de altura. Reduza a quantidade de gavetas ou aumente a altura.`);
  if (m.prateleiras > 0) {
    const vao = vaoPrateleiras(m);
    if ((vao.ate - vao.de) / (m.prateleiras + 1) < 100) erros.push(`${m.nome}: não há espaço para ${m.prateleiras} prateleira(s) (menos de 10 cm entre elas). Reduza as prateleiras ou as gavetas.`);
  }
  if (m.portas > 0) {
    const lp = m.largura_mm / m.portas;
    if (lp < 150) erros.push(`${m.nome}: cada porta ficaria com menos de 15 cm de largura. Reduza o número de portas.`);
    if (lp > 750) erros.push(`${m.nome}: cada porta ficaria com mais de 75 cm de largura. Aumente o número de portas ou reduza a largura.`);
    if (alturaPorta(m) < 150) erros.push(`${m.nome}: a porta ficaria com menos de 15 cm de altura.`);
  }
  if (m.elevacao_mm + m.altura_mm > 3000) erros.push(`${m.nome}: passa de 3 m de altura somando a elevação.`);
  return erros;
}
export function validarCena(c: Cena): string[] {
  return c.modulos.flatMap(validarModulo);
}

export type PecaCalculada = {
  descricao: string;
  quantidade: number;      // m² para painéis, unidades para ferragens
  unidade: "m2" | "un";
  custo_unitario: number;
  produto_id: string | null;
  largura_mm: number | null;
  altura_mm: number | null;
  profundidade_mm: number | null;
};

const NOME_PAPEL: Partial<Record<Papel, string>> = {
  lateral: "Lateral", base_tampo: "Base/tampo", fundo: "Fundo", prateleira: "Prateleira", porta: "Porta",
  frente_gaveta: "Frente de gaveta", lado_gaveta: "Lado de gaveta", traseira_gaveta: "Traseira de gaveta", fundo_gaveta: "Fundo de gaveta",
  peca: "Peça",
};
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function materialDe(m: Modulo, padroes: Padroes): string | null {
  return m.material_id || padroes.material_id;
}

export type ResultadoPecas = { pecas: PecaCalculada[]; custo: number; areaM2: number; faltando: string[] };

// Gera as peças de todos os módulos: painéis (área real × preço por m² do material) e ferragens (contagem × preço unitário).
// O que estiver sem produto escolhido sai com custo 0 e entra em "faltando", pra tela avisar.
export function gerarPecas(cena: Cena, produtos: Map<string, ProdutoRef>): ResultadoPecas {
  const pecas: PecaCalculada[] = [];
  const faltando = new Set<string>();
  let puxadores = 0, dobradicas = 0, corredicas = 0, areaM2 = 0;

  for (const m of cena.modulos) {
    const mat = produtos.get(materialDe(m, cena.padroes) ?? "");
    if (!mat) faltando.add("material");
    // agrupa caixas iguais (mesmo papel e mesmas medidas) numa linha só
    const grupos = new Map<string, { papel: Papel; dims: number[]; qtd: number }>();
    for (const c of caixasDe(m)) {
      const dims = [c.lx, c.ly, c.lz].sort((a, b) => b - a).map((d) => Math.round(d));
      const chave = `${c.papel}|${dims.join("x")}`;
      const g = grupos.get(chave) ?? { papel: c.papel, dims, qtd: 0 };
      g.qtd++;
      grupos.set(chave, g);
    }
    for (const g of grupos.values()) {
      const area = r3((g.dims[0] * g.dims[1] * g.qtd) / 1e6);
      areaM2 += area;
      pecas.push({
        descricao: `${m.nome} · ${NOME_PAPEL[g.papel] ?? g.papel} (${g.qtd}× ${g.dims[0]}×${g.dims[1]} mm)`,
        quantidade: area, unidade: "m2", custo_unitario: mat?.custo_unitario ?? 0, produto_id: mat?.id ?? null,
        largura_mm: g.dims[0], altura_mm: g.dims[1], profundidade_mm: g.dims[2],
      });
    }
    puxadores += m.gavetas + m.portas;
    corredicas += m.gavetas;
    if (m.portas > 0) dobradicas += m.portas * dobradicasPorPorta(alturaPorta(m));
  }

  const ferragem = (qtd: number, id: string | null, rotulo: string, chave: string) => {
    if (qtd <= 0) return;
    const prod = produtos.get(id ?? "");
    if (!prod) faltando.add(chave);
    pecas.push({ descricao: `${rotulo}${prod ? ` · ${prod.nome}` : ""}`, quantidade: qtd, unidade: "un", custo_unitario: prod?.custo_unitario ?? 0, produto_id: prod?.id ?? null, largura_mm: null, altura_mm: null, profundidade_mm: null });
  };
  ferragem(puxadores, cena.padroes.puxador_id, "Puxador", "puxador");
  ferragem(dobradicas, cena.padroes.dobradica_id, "Dobradiça", "dobradiça");
  ferragem(corredicas, cena.padroes.corredica_id, "Corrediça (par)", "corrediça");

  const custo = r2(pecas.reduce((s, p) => s + p.quantidade * p.custo_unitario, 0));
  return { pecas, custo, areaM2: r3(areaM2), faltando: [...faltando] };
}

export { ESPESSURA };
