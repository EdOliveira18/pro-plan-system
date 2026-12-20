"use server";
import { revalidatePath } from "next/cache";
import { contexto, configuracaoEmpresa, type Contexto } from "@/lib/contexto";
import { calcularOlhinho } from "@/lib/olhinho";
import { pontuacaoDe } from "@/lib/formato";
import { importarArquivoPromob, gravarAmbientesImportados } from "@/lib/importacao";
import { extrairAmbientesIA } from "@/lib/importacao-ia";
import { lerPromob } from "@/lib/promob";

type Resp = { ok: true; id?: string } | { ok: false; erro: string };

// Depois de fechado/perdido/excluído o orçamento vira registro histórico: nenhuma edição pode mais mudar
// os valores que já foram fechados com o cliente. A UI já desabilita os campos, mas como Server Actions são
// endpoints HTTP de verdade, a trava precisa existir aqui também, não só no client.
async function editavel(ctx: Contexto, orcId: string): Promise<string | null> {
  const { data } = await ctx.supabase.from("orcamentos").select("status").eq("id", orcId).single();
  if (data && !["rascunho", "apresentado"].includes(data.status)) {
    return "Este orçamento já foi fechado e não pode mais ser alterado.";
  }
  return null;
}

async function recalcularSnapshot(ctx: Contexto, orcId: string) {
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

export async function salvarCondicoes(orcId: string, c: { desconto_pct: number; forma_pagamento: string; parcelas: number; rt_pct: number }): Promise<Resp> {
  const ctx = await contexto();
  const bloqueio = await editavel(ctx, orcId);
  if (bloqueio) return { ok: false, erro: bloqueio };
  // acima de 100% o fator de desconto/RT vira negativo e o VPL "inverte" (olhinho.ts) sem gerar erro nenhum
  const desconto_pct = Math.max(0, Math.min(100, Number(c.desconto_pct) || 0));
  const rt_pct = Math.max(0, Math.min(100, Number(c.rt_pct) || 0));
  const { error } = await ctx.supabase.from("orcamentos").update({
    desconto_pct, forma_pagamento: c.forma_pagamento, parcelas: Math.max(1, Math.min(24, c.parcelas)), rt_pct,
  }).eq("id", orcId);
  if (error) return { ok: false, erro: error.message };
  await recalcularSnapshot(ctx, orcId);
  return { ok: true };
}

export async function salvarAmbiente(orcId: string, ambId: string, campos: { pontuacao?: number; nome?: string; custo_fabrica?: number; prazo_dias?: number; horas_estimadas?: number | null }): Promise<Resp> {
  const ctx = await contexto();
  const bloqueio = await editavel(ctx, orcId);
  if (bloqueio) return { ok: false, erro: bloqueio };
  if (campos.custo_fabrica != null && campos.custo_fabrica < 0) return { ok: false, erro: "Custo de fábrica não pode ser negativo." };
  if (campos.pontuacao != null && !(campos.pontuacao > 0)) return { ok: false, erro: "Pontuação precisa ser maior que zero." };
  const { error } = await ctx.supabase.from("ambientes").update(campos).eq("id", ambId);
  if (error) return { ok: false, erro: error.message };
  await recalcularSnapshot(ctx, orcId);
  return { ok: true };
}

export async function adicionarAmbiente(orcId: string, a: { nome: string; custo_fabrica: number; prazo_dias: number; valor_venda?: number }): Promise<Resp> {
  const ctx = await contexto();
  const bloqueio = await editavel(ctx, orcId);
  if (bloqueio) return { ok: false, erro: bloqueio };
  if (a.custo_fabrica < 0) return { ok: false, erro: "Custo de fábrica não pode ser negativo." };
  const pontuacao = a.valor_venda && a.valor_venda > 0 && a.custo_fabrica > 0 ? pontuacaoDe(a.valor_venda, a.custo_fabrica) : 3;
  const { data, error } = await ctx.supabase.from("ambientes").insert({
    empresa_id: ctx.empresa.id, orcamento_id: orcId, nome: a.nome, custo_fabrica: a.custo_fabrica, prazo_dias: a.prazo_dias, pontuacao, origem: "manual",
  }).select("id").single();
  if (error) return { ok: false, erro: error.message };
  await recalcularSnapshot(ctx, orcId);
  revalidatePath(`/comercial/${orcId}`);
  return { ok: true, id: data.id };
}

// Cadastra na hora um material que a IA identificou mas não achou no catálogo: cria o produto,
// vincula a todas as peças pendentes com a mesma descrição neste orçamento e soma o custo nos ambientes.
export async function cadastrarMaterialPendente(orcId: string, descricao: string, valorUnitario: number, unidade: string): Promise<Resp> {
  const ctx = await contexto();
  const bloqueio = await editavel(ctx, orcId);
  if (bloqueio) return { ok: false, erro: bloqueio };
  if (!descricao.trim()) return { ok: false, erro: "Descrição inválida." };
  if (!(valorUnitario > 0)) return { ok: false, erro: "Informe um valor maior que zero." };
  const nome = descricao.slice(0, 200);
  // evita duplicar o produto se o usuário clicar duas vezes ou já tiver cadastrado esse mesmo material antes
  const { data: existente } = await ctx.supabase.from("produtos").select("id").eq("empresa_id", ctx.empresa.id).eq("nome", nome).maybeSingle();
  let produtoId = existente?.id as string | undefined;
  if (!produtoId) {
    const codigo = String(Math.floor(10000000 + Math.random() * 89999999));
    const { data: produto, error: errProd } = await ctx.supabase.from("produtos").insert({
      empresa_id: ctx.empresa.id, codigo, nome, tipo: "Matéria-prima",
      unid_compra: unidade, unid_producao: unidade, valor_compra: valorUnitario,
    }).select("id").single();
    if (errProd) return { ok: false, erro: errProd.message };
    produtoId = produto.id;
  }

  const { data: ambs } = await ctx.supabase.from("ambientes").select("id, custo_fabrica").eq("orcamento_id", orcId).eq("versao", 1);
  const ambIds = (ambs ?? []).map((a) => a.id);
  if (!ambIds.length) return { ok: true };
  const { data: pecas } = await ctx.supabase.from("pecas").select("id, ambiente_id, quantidade").in("ambiente_id", ambIds).is("produto_id", null).eq("descricao", descricao);
  if (!pecas?.length) return { ok: true };

  const { error: errPecas } = await ctx.supabase.from("pecas").update({ produto_id: produtoId, custo_unitario: valorUnitario }).in("id", pecas.map((p) => p.id));
  if (errPecas) return { ok: false, erro: errPecas.message };

  const custoAtual = new Map(ambs!.map((a) => [a.id, Number(a.custo_fabrica)]));
  const deltaPorAmbiente = new Map<string, number>();
  for (const p of pecas) deltaPorAmbiente.set(p.ambiente_id, (deltaPorAmbiente.get(p.ambiente_id) ?? 0) + Number(p.quantidade) * valorUnitario);
  for (const [ambId, delta] of deltaPorAmbiente) {
    await ctx.supabase.from("ambientes").update({ custo_fabrica: (custoAtual.get(ambId) ?? 0) + delta }).eq("id", ambId);
  }
  await recalcularSnapshot(ctx, orcId);
  revalidatePath(`/comercial/${orcId}`);
  return { ok: true };
}

export async function removerAmbiente(orcId: string, ambId: string): Promise<Resp> {
  const ctx = await contexto();
  const bloqueio = await editavel(ctx, orcId);
  if (bloqueio) return { ok: false, erro: bloqueio };
  const { error } = await ctx.supabase.from("ambientes").delete().eq("id", ambId);
  if (error) return { ok: false, erro: error.message };
  await recalcularSnapshot(ctx, orcId);
  revalidatePath(`/comercial/${orcId}`);
  return { ok: true };
}

export async function importarPromob(orcId: string, fd: FormData): Promise<Resp & { qtd?: number }> {
  const ctx = await contexto();
  const bloqueio = await editavel(ctx, orcId);
  if (bloqueio) return { ok: false, erro: bloqueio };
  const arquivo = fd.get("arquivo");
  if (!(arquivo instanceof File) || !arquivo.size) return { ok: false, erro: "Escolha um arquivo XML ou TXT do Promob." };
  try {
    const qtd = await importarArquivoPromob(ctx, orcId, arquivo, 1);
    await recalcularSnapshot(ctx, orcId);
    revalidatePath(`/comercial/${orcId}`);
    return { ok: true, qtd };
  } catch (e) {
    return { ok: false, erro: (e as Error).message };
  }
}

// Valor vendido do projeto inteiro: ajusta a pontuação de todos os ambientes (mesmo markup em cada um)
// para que o valor da proposta, já com o desconto, feche exatamente no valor digitado.
export async function aplicarValorVendido(orcId: string, valor: number): Promise<Resp> {
  if (!(valor > 0)) return { ok: false, erro: "Informe o valor vendido do projeto." };
  const ctx = await contexto();
  const bloqueio = await editavel(ctx, orcId);
  if (bloqueio) return { ok: false, erro: bloqueio };
  const [{ data: o }, { data: ambs }] = await Promise.all([
    ctx.supabase.from("orcamentos").select("desconto_pct").eq("id", orcId).single(),
    ctx.supabase.from("ambientes").select("id, custo_fabrica").eq("orcamento_id", orcId).eq("versao", 1),
  ]);
  const custo = (ambs ?? []).reduce((s, a) => s + Number(a.custo_fabrica), 0);
  if (!(custo > 0)) return { ok: false, erro: "Informe o custo de fábrica dos ambientes antes do valor vendido." };
  const fator = 1 - Number(o?.desconto_pct ?? 0) / 100;
  if (!(fator > 0)) return { ok: false, erro: "Desconto inválido." };
  const pontuacao = pontuacaoDe(valor / fator, custo);
  const { error } = await ctx.supabase.from("ambientes").update({ pontuacao }).eq("orcamento_id", orcId).eq("versao", 1).gt("custo_fabrica", 0);
  if (error) return { ok: false, erro: error.message };
  await recalcularSnapshot(ctx, orcId);
  revalidatePath(`/comercial/${orcId}`);
  return { ok: true };
}

// Importação de qualquer arquivo: XML/TXT do Promob pelo leitor próprio; PDF, imagem, CSV e o que o leitor
// do Promob não entender vão para a IA. "texto" e "imagem" chegam preparados pelo navegador.
export async function importarArquivoProjeto(orcId: string, fd: FormData): Promise<Resp & { qtd?: number; aviso?: string }> {
  const ctx = await contexto();
  const bloqueio = await editavel(ctx, orcId);
  if (bloqueio) return { ok: false, erro: bloqueio };
  const arquivo = fd.get("arquivo");
  const texto = String(fd.get("texto") ?? "");
  const imagem = fd.get("imagem");
  // acima de ~3,5MB o navegador manda "arquivo" vazio (só pra guardar o nome) e já veio com texto/imagem extraídos
  if (!(arquivo instanceof File) || (!arquivo.size && !texto && !(imagem instanceof Blob && imagem.size))) {
    return { ok: false, erro: "Escolha um arquivo." };
  }
  const nome = arquivo.name.toLowerCase();
  try {
    let lidos: Awaited<ReturnType<typeof extrairAmbientesIA>>["ambientes"] = [];
    let valorTotal = 0;
    let origem: "promob" | "ia" = "ia";
    if (/\.(xml|txt)$/.test(nome)) {
      lidos = lerPromob(await arquivo.text(), arquivo.name);
      if (lidos.length) origem = "promob";
    }
    if (!lidos.length) {
      let img: { base64: string; mime: string } | undefined;
      if (imagem instanceof Blob && imagem.size) img = { base64: Buffer.from(await imagem.arrayBuffer()).toString("base64"), mime: imagem.type || "image/jpeg" };
      const txt = texto || (/\.(xml|txt|csv|tsv)$/.test(nome) ? await arquivo.text() : "");
      const r = await extrairAmbientesIA({ texto: txt || undefined, imagem: img });
      lidos = r.ambientes;
      valorTotal = r.valorTotal;
    }
    if (!lidos.length) return { ok: false, erro: "Não encontrei ambientes nesse arquivo. Confira se é o orçamento ou o projeto, ou adicione os ambientes manualmente." };
    const qtd = await gravarAmbientesImportados(ctx, orcId, arquivo, lidos, 1, origem);
    // documento com só o total vendido (sem valor por ambiente): distribui pelo custo
    if (valorTotal > 0 && !lidos.some((a) => a.valor_venda)) await aplicarValorVendido(orcId, valorTotal);
    await recalcularSnapshot(ctx, orcId);
    revalidatePath(`/comercial/${orcId}`);
    const semCusto = lidos.filter((a) => !(a.custo_fabrica > 0)).length;
    return { ok: true, qtd, aviso: semCusto ? `${semCusto} ambiente(s) vieram sem custo de fábrica. Preencha na tabela.` : undefined };
  } catch (e) {
    return { ok: false, erro: (e as Error).message };
  }
}

// Fechamento: recalcula no servidor (fonte da verdade) e chama a função do banco, que revalida a trava
export async function fecharContrato(orcId: string, endereco: string, liberar: boolean): Promise<Resp> {
  const ctx = await contexto();
  const r = await recalcularSnapshot(ctx, orcId);
  if (!r) return { ok: false, erro: "Orçamento não encontrado." };
  const fabrica = r.custos.find((c) => c.chave === "fabrica")?.valor ?? 0;
  const { data, error } = await ctx.supabase.rpc("fechar_orcamento", {
    p_orcamento_id: orcId, p_valor_total: r.valorProposta, p_vpl: r.vpl, p_custo_previsto: r.custoTotal, p_lucro_previsto: r.lucro,
    p_custo_fabrica: fabrica, p_valor_rt: r.valorRT, p_endereco_obra: endereco || null, p_liberar_abaixo_minimo: liberar,
  });
  if (error) {
    const msg = error.message.startsWith("TRAVA_PONTUACAO")
      ? "Venda travada: a pontuação média está abaixo do mínimo da loja. Reduza o desconto ou peça liberação a um gerente."
      : error.message;
    return { ok: false, erro: msg };
  }
  revalidatePath("/comercial");
  return { ok: true, id: String(data) };
}
