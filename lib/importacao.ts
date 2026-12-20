import "server-only";
import type { Contexto } from "./contexto";
import { lerPromob, type AmbienteImportado } from "./promob";
import { pontuacaoDe } from "./formato";
import { carregarCatalogo, casarMaterial } from "./materiais";

// Guarda o arquivo original e cria ambientes + peças (versão informada)
export async function gravarAmbientesImportados(
  ctx: Contexto, orcId: string, arquivo: File, lidos: AmbienteImportado[], versao: number,
  origem: "promob" | "ia", contratoId?: string,
) {
  const caminho = `${ctx.empresa.id}/orcamentos/${orcId}/${origem}/v${versao}-${Date.now()}-${arquivo.name.replace(/[^\w.\-]/g, "_")}`;
  // arquivo grande chega vazio (só o nome): quem guarda o original nesse caso é o navegador, direto no storage
  const up = arquivo.size > 0
    ? await ctx.supabase.storage.from("arquivos").upload(caminho, arquivo, { contentType: arquivo.type || "application/octet-stream" })
    : { error: new Error("vazio") };
  if (!up.error) {
    await ctx.supabase.from("arquivos").insert({
      empresa_id: ctx.empresa.id, orcamento_id: orcId, contrato_id: contratoId ?? null, tipo: origem === "promob" ? "promob" : "planta",
      nome: arquivo.name, storage_path: caminho, mime: arquivo.type, tamanho: arquivo.size, created_by: ctx.userId,
    });
  }
  // quando o arquivo não traz custo pronto (ex.: caderno técnico de marcenaria), a IA só identifica os
  // materiais — aqui a gente cruza cada um com o preço que a loja já cadastrou em Produtos
  const catalogo = origem === "ia" ? await carregarCatalogo(ctx) : [];
  const { count } = await ctx.supabase.from("ambientes").select("*", { count: "exact", head: true }).eq("orcamento_id", orcId).eq("versao", versao);
  for (const [i, a] of lidos.entries()) {
    const pecasComCusto = a.pecas.map((p) => {
      if (p.custo_unitario > 0) return { ...p, produto_id: undefined as string | undefined };
      const achado = casarMaterial(p.descricao, catalogo);
      return achado ? { ...p, custo_unitario: achado.custo_unitario, produto_id: achado.produto_id } : { ...p, produto_id: undefined as string | undefined };
    });
    const custoMateriais = pecasComCusto.reduce((s, p) => s + p.quantidade * p.custo_unitario, 0);
    const custo = a.custo_fabrica > 0 ? a.custo_fabrica : custoMateriais;
    // se o arquivo trouxe o valor vendido, a pontuação já nasce coerente com ele
    const pontuacao = a.valor_venda && custo > 0 ? pontuacaoDe(a.valor_venda, custo) : 3;
    const semCustoCadastrado = pecasComCusto.filter((p) => p.custo_unitario === 0).length;
    const { data: amb, error } = await ctx.supabase.from("ambientes").insert({
      empresa_id: ctx.empresa.id, orcamento_id: orcId, versao, nome: a.nome,
      descricao: a.descricao ?? (a.pecas.length
        ? `${a.pecas.length} materiais identificados${semCustoCadastrado ? ` (${semCustoCadastrado} sem custo cadastrado)` : ""}`
        : null),
      custo_fabrica: custo, pontuacao, prazo_dias: a.prazo_dias ?? null, origem, ordem: (count ?? 0) + i,
    }).select("id").single();
    if (error) throw new Error(error.message);
    if (pecasComCusto.length) {
      await ctx.supabase.from("pecas").insert(pecasComCusto.map((p) => ({
        empresa_id: ctx.empresa.id, ambiente_id: amb.id, codigo: p.codigo ?? null, descricao: p.descricao,
        quantidade: p.quantidade, custo_unitario: p.custo_unitario, produto_id: p.produto_id ?? null,
      })));
    }
  }
  return lidos.length;
}

// Importa XML/TXT do Promob
export async function importarArquivoPromob(ctx: Contexto, orcId: string, arquivo: File, versao: number, contratoId?: string) {
  const lidos = lerPromob(await arquivo.text(), arquivo.name);
  if (!lidos.length) throw new Error("Não encontrei ambientes com custo nesse arquivo. Confira se é a exportação de orçamento do Promob (XML ou TXT).");
  return gravarAmbientesImportados(ctx, orcId, arquivo, lidos, versao, "promob", contratoId);
}
