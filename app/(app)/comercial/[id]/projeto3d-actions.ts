"use server";
import { revalidatePath } from "next/cache";
import { contexto } from "@/lib/contexto";
import { editavel, recalcularSnapshot } from "@/lib/orcamento";
import { gerarPecas, materialDe, normalizarCena, validarCena, type ProdutoRef } from "@/lib/modelagem3d";

type Resp = { ok: true; custo?: number } | { ok: false; erro: string };

// Salva a cena e recalcula no servidor (fonte da verdade): as peças do ambiente passam a ser as geradas pela
// geometria e o custo de fábrica do ambiente vira a soma delas. O que o navegador mandou de preço é ignorado.
export async function salvarCena(orcId: string, ambId: string, entrada: unknown): Promise<Resp> {
  const ctx = await contexto();
  const bloqueio = await editavel(ctx, orcId);
  if (bloqueio) return { ok: false, erro: bloqueio };
  const { data: amb } = await ctx.supabase.from("ambientes").select("id").eq("id", ambId).eq("orcamento_id", orcId).eq("versao", 1).maybeSingle();
  if (!amb) return { ok: false, erro: "Ambiente não encontrado neste orçamento." };

  const cena = normalizarCena(entrada);
  if (!cena.modulos.length) return { ok: false, erro: "Adicione pelo menos um módulo antes de salvar." };
  const erros = validarCena(cena);
  if (erros.length) return { ok: false, erro: erros[0] };

  const ids = [...new Set([cena.padroes.material_id, cena.padroes.puxador_id, cena.padroes.dobradica_id, cena.padroes.corredica_id, ...cena.modulos.map((m) => m.material_id)].filter((x): x is string => !!x))];
  const { data: prods } = ids.length
    ? await ctx.supabase.from("produtos").select("id, nome, valor_final").eq("empresa_id", ctx.empresa.id).is("excluido_em", null).in("id", ids)
    : { data: [] as { id: string; nome: string; valor_final: number | null }[] };
  const produtos = new Map<string, ProdutoRef>((prods ?? []).map((p) => [p.id, { id: p.id, nome: p.nome, custo_unitario: Number(p.valor_final) || 0 }]));
  if (cena.modulos.some((m) => !produtos.has(materialDe(m, cena.padroes) ?? ""))) {
    return { ok: false, erro: "Escolha o material (MDF) do projeto para calcular o custo de fábrica." };
  }

  const { pecas, custo } = gerarPecas(cena, produtos);
  const { error: e1 } = await ctx.supabase.from("projetos_3d").upsert(
    { empresa_id: ctx.empresa.id, ambiente_id: ambId, cena, updated_at: new Date().toISOString() }, { onConflict: "ambiente_id" });
  if (e1) return { ok: false, erro: e1.message };

  const { error: e2 } = await ctx.supabase.from("pecas").delete().eq("ambiente_id", ambId);
  if (e2) return { ok: false, erro: e2.message };
  // ferragem sem produto escolhido não vira peça (custo zero): senão apareceria como "material sem cadastro"
  const linhas = pecas.filter((p) => p.produto_id).map((p) => ({
    empresa_id: ctx.empresa.id, ambiente_id: ambId, descricao: p.descricao, quantidade: p.quantidade, custo_unitario: p.custo_unitario,
    produto_id: p.produto_id, largura_mm: p.largura_mm, altura_mm: p.altura_mm, profundidade_mm: p.profundidade_mm,
  }));
  const { error: e3 } = await ctx.supabase.from("pecas").insert(linhas);
  if (e3) return { ok: false, erro: e3.message };
  const { error: e4 } = await ctx.supabase.from("ambientes").update({ custo_fabrica: custo }).eq("id", ambId);
  if (e4) return { ok: false, erro: e4.message };

  await recalcularSnapshot(ctx, orcId);
  revalidatePath(`/comercial/${orcId}`);
  return { ok: true, custo };
}

// Desvincula o projeto 3D: o custo de fábrica atual fica como está e volta a ser editável à mão.
export async function removerProjeto3d(orcId: string, ambId: string): Promise<Resp> {
  const ctx = await contexto();
  const bloqueio = await editavel(ctx, orcId);
  if (bloqueio) return { ok: false, erro: bloqueio };
  const { data: amb } = await ctx.supabase.from("ambientes").select("id").eq("id", ambId).eq("orcamento_id", orcId).maybeSingle();
  if (!amb) return { ok: false, erro: "Ambiente não encontrado neste orçamento." };
  const { error } = await ctx.supabase.from("projetos_3d").delete().eq("ambiente_id", ambId);
  if (error) return { ok: false, erro: error.message };
  revalidatePath(`/comercial/${orcId}`);
  return { ok: true };
}
