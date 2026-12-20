"use server";
import { revalidatePath } from "next/cache";
import { contexto } from "@/lib/contexto";
import { editavel, recalcularSnapshot } from "@/lib/orcamento";
import { gerarPecas, materialDe, normalizarCena, validarCena, type Cena, type ProdutoRef } from "@/lib/modelagem3d";
import { montarCenaComIA, localizarPaginasComIA } from "@/lib/cena-ia-servidor";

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

const EH_IMAGEM = /^image\/(jpeg|png|webp)$/;
const LIMITE_ENVIO = 4_200_000; // a Vercel recusa corpo acima de ~4,5 MB

async function emBase64(arquivos: File[]) {
  return Promise.all(arquivos.map(async (a) => ({ base64: Buffer.from(await a.arrayBuffer()).toString("base64"), mime: a.type })));
}
async function ambienteEditavel(orcId: string, ambId: string): Promise<{ nome: string } | { erro: string }> {
  const ctx = await contexto();
  const bloqueio = await editavel(ctx, orcId);
  if (bloqueio) return { erro: bloqueio };
  const { data: amb } = await ctx.supabase.from("ambientes").select("id, nome").eq("id", ambId).eq("orcamento_id", orcId).eq("versao", 1).maybeSingle();
  return amb ? { nome: amb.nome } : { erro: "Ambiente não encontrado neste orçamento." };
}

// A IA olha as páginas do projeto e devolve os módulos do ambiente. Nada é gravado aqui: a cena volta para a tela,
// a pessoa confere as medidas e só então salva (aí sim o custo do ambiente muda).
// "paginas" descreve como as imagens enviadas se dividem: [{ numero, imagens: quantas, texto }].
export async function montarCenaIA(orcId: string, ambId: string, fd: FormData): Promise<{ ok: true; cena: Cena; observacoes: string } | { ok: false; erro: string }> {
  const amb = await ambienteEditavel(orcId, ambId);
  if ("erro" in amb) return { ok: false, erro: amb.erro };

  const arquivos = fd.getAll("imagem").filter((x): x is File => x instanceof Blob && x.size > 0).slice(0, 15);
  if (!arquivos.length) return { ok: false, erro: "Escolha a página do projeto." };
  if (arquivos.some((a) => !EH_IMAGEM.test(a.type)) || arquivos.reduce((s, a) => s + a.size, 0) > LIMITE_ENVIO) {
    return { ok: false, erro: "As páginas ficaram grandes demais para enviar. Escolha uma página só ou uma imagem menor." };
  }
  let divisao: { numero: number; imagens: number; texto: string }[] = [];
  try {
    const bruto = JSON.parse(String(fd.get("paginas") ?? "[]"));
    if (Array.isArray(bruto)) divisao = bruto.slice(0, 3).map((b) => ({ numero: Math.max(1, Math.round(Number(b?.numero) || 1)), imagens: Math.max(0, Math.round(Number(b?.imagens) || 0)), texto: String(b?.texto ?? "") }));
  } catch { /* sem divisão: trata tudo como uma página */ }
  if (divisao.reduce((s, d) => s + d.imagens, 0) !== arquivos.length) divisao = [{ numero: 1, imagens: arquivos.length, texto: "" }];
  try {
    const imagens = await emBase64(arquivos);
    let de = 0;
    const paginas = divisao.map((d) => ({ numero: d.numero, texto: d.texto, imagens: imagens.slice(de, (de += d.imagens)) }));
    const r = await montarCenaComIA({ ambiente: amb.nome, paginas });
    if (!r.cena.modulos.length) return { ok: false, erro: `A IA não encontrou o móvel de ${amb.nome} nesse material.${r.observacoes ? " " + r.observacoes : ""}` };
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, erro: (e as Error).message };
  }
}

// Quando o nome do ambiente não aparece no texto do arquivo, a IA olha as miniaturas e aponta as páginas dele.
export async function localizarPaginasIA(orcId: string, ambId: string, fd: FormData): Promise<{ ok: true; paginas: number[] } | { ok: false; erro: string }> {
  const amb = await ambienteEditavel(orcId, ambId);
  if ("erro" in amb) return { ok: false, erro: amb.erro };
  const arquivos = fd.getAll("miniatura").filter((x): x is File => x instanceof Blob && x.size > 0).slice(0, 60);
  if (!arquivos.length || arquivos.some((a) => !EH_IMAGEM.test(a.type)) || arquivos.reduce((s, a) => s + a.size, 0) > LIMITE_ENVIO) return { ok: false, erro: "Não consegui enviar as páginas para a IA." };
  let textos: string[] = [];
  try { const t = JSON.parse(String(fd.get("textos") ?? "[]")); if (Array.isArray(t)) textos = t.map((x) => String(x ?? "")); } catch { /* sem texto */ }
  try {
    return { ok: true, paginas: await localizarPaginasComIA({ ambiente: amb.nome, miniaturas: await emBase64(arquivos), textos }) };
  } catch (e) {
    return { ok: false, erro: (e as Error).message };
  }
}
