const PARAR = new Set(["de", "da", "do", "das", "dos", "e", "em", "com", "para", "sem", "a", "o", "as", "os", "un", "unid", "mdf"]);

function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
export function termos(s: string): string[] {
  return normalizar(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !PARAR.has(t));
}

export type ProdutoCatalogo = { id: string; busca: string[]; custo_unitario: number };

// Casa a descrição de um material lido do projeto (ex: "MDF Guararapes Freijó") com o item do
// cadastro que tem mais palavras em comum. Exige pelo menos 1 palavra relevante em comum; sem isso
// fica sem custo (0) em vez de chutar um valor, pro vendedor revisar/cadastrar o material que falta.
export function casarMaterial(descricao: string, catalogo: ProdutoCatalogo[]): { produto_id: string; custo_unitario: number } | null {
  const alvo = termos(descricao);
  if (!alvo.length || !catalogo.length) return null;
  let melhor: ProdutoCatalogo | null = null;
  let melhorPontos = 0;
  for (const p of catalogo) {
    const pontos = alvo.filter((t) => p.busca.includes(t)).length;
    if (pontos > melhorPontos) { melhorPontos = pontos; melhor = p; }
  }
  if (!melhor || melhorPontos < 1) return null;
  return { produto_id: melhor.id, custo_unitario: melhor.custo_unitario };
}
