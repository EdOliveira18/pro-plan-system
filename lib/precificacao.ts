import "server-only";
import type { Contexto } from "./contexto";
import { custoHoraDe } from "./formato";

export async function custoHoraEmpresa(ctx: Contexto): Promise<{ custoHora: number; custosFixosMensal: number; horasProdutivasMes: number }> {
  const [{ data: custos }, { data: cfg }] = await Promise.all([
    ctx.supabase.from("custos_fixos").select("valor_mensal").eq("empresa_id", ctx.empresa.id),
    ctx.supabase.from("configuracoes").select("horas_produtivas_mes").eq("empresa_id", ctx.empresa.id).single(),
  ]);
  const custosFixosMensal = (custos ?? []).reduce((s, c) => s + Number(c.valor_mensal), 0);
  const horasProdutivasMes = Number(cfg?.horas_produtivas_mes) || 0;
  return { custoHora: custoHoraDe(custosFixosMensal, horasProdutivasMes), custosFixosMensal, horasProdutivasMes };
}
