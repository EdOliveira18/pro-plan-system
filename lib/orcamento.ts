import "server-only";
import { configuracaoEmpresa, type Contexto } from "./contexto";
import { calcularOlhinho } from "./olhinho";

// Depois de fechado/perdido/excluído o orçamento vira registro histórico: nenhuma edição pode mais mudar
// os valores que já foram fechados com o cliente. A UI já desabilita os campos, mas como Server Actions são
// endpoints HTTP de verdade, a trava precisa existir no servidor também, não só no client.
export async function editavel(ctx: Contexto, orcId: string): Promise<string | null> {
  const { data } = await ctx.supabase.from("orcamentos").select("status").eq("id", orcId).single();
  if (data && !["rascunho", "apresentado"].includes(data.status)) {
    return "Este orçamento já foi fechado e não pode mais ser alterado.";
  }
  return null;
}

export async function recalcularSnapshot(ctx: Contexto, orcId: string) {
  const [{ data: o }, { data: ambs }, cfg] = await Promise.all([
    ctx.supabase.from("orcamentos").select("desconto_pct, forma_pagamento, parcelas, rt_pct").eq("id", orcId).single(),
    ctx.supabase.from("ambientes").select("custo_fabrica, pontuacao").eq("orcamento_id", orcId).eq("versao", 1),
    configuracaoEmpresa(ctx),
  ]);
  if (!o) return null;
  const r = calcularOlhinho(
    (ambs ?? []).map((a) => ({ custo_fabrica: Number(a.custo_fabrica), pontuacao: Number(a.pontuacao) })),
    { desconto_pct: Number(o.desconto_pct), forma_pagamento: o.forma_pagamento, parcelas: o.parcelas, rt_pct: Number(o.rt_pct) },
    cfg,
  );
  await ctx.supabase.from("orcamentos").update({ calculo: r }).eq("id", orcId);
  return r;
}
