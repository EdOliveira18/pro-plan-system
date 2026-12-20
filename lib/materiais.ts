import "server-only";
import type { Contexto } from "./contexto";
import { termos, type ProdutoCatalogo } from "./materiais-calculo";

export { casarMaterial, type ProdutoCatalogo } from "./materiais-calculo";

// Carrega o cadastro de materiais (produtos) da empresa, já indexado pra casar com o texto lido do projeto.
export async function carregarCatalogo(ctx: Contexto): Promise<ProdutoCatalogo[]> {
  const { data } = await ctx.supabase
    .from("produtos")
    .select("id, nome, marca, acabamento, cor, referencia, valor_final")
    .eq("empresa_id", ctx.empresa.id)
    .is("excluido_em", null);
  return (data ?? []).map((p: any) => ({
    id: p.id,
    busca: termos([p.nome, p.marca, p.acabamento, p.cor, p.referencia].filter(Boolean).join(" ")),
    custo_unitario: Number(p.valor_final) || 0,
  }));
}
