import Link from "next/link";
import { notFound } from "next/navigation";
import { contexto, configuracaoEmpresa } from "@/lib/contexto";
import { custoHoraEmpresa } from "@/lib/precificacao";
import Editor from "./Editor";

export default async function Orcamento({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contexto();
  const [{ data: o }, { data: ambs }, cfg, { data: contrato }, { custoHora }] = await Promise.all([
    ctx.supabase.from("orcamentos").select("*, cliente:clientes(nome, endereco), parceiro:parceiros(nome)").eq("id", id).single(),
    ctx.supabase.from("ambientes").select("id, nome, descricao, prazo_dias, custo_fabrica, pontuacao, origem, horas_estimadas").eq("orcamento_id", id).eq("versao", 1).order("ordem"),
    configuracaoEmpresa(ctx),
    ctx.supabase.from("contratos").select("id, codigo").eq("orcamento_id", id).maybeSingle(),
    custoHoraEmpresa(ctx),
  ]);
  if (!o) notFound();
  const ambIds = (ambs ?? []).map((a) => a.id);
  const nomeDoAmbiente = new Map((ambs ?? []).map((a) => [a.id, a.nome]));
  const { data: projetos3d } = ambIds.length
    ? await ctx.supabase.from("projetos_3d").select("ambiente_id").in("ambiente_id", ambIds)
    : { data: [] as { ambiente_id: string }[] };
  const com3d = new Set((projetos3d ?? []).map((x) => x.ambiente_id));
  const { data: pecasPendentes } = ambIds.length
    ? await ctx.supabase.from("pecas").select("descricao, quantidade, ambiente_id").in("ambiente_id", ambIds).is("produto_id", null)
    : { data: [] as { descricao: string; quantidade: number; ambiente_id: string }[] };
  const grupos = new Map<string, { descricao: string; quantidade: number; ambientes: Set<string> }>();
  for (const p of pecasPendentes ?? []) {
    const g = grupos.get(p.descricao) ?? { descricao: p.descricao, quantidade: 0, ambientes: new Set<string>() };
    g.quantidade += Number(p.quantidade);
    g.ambientes.add(nomeDoAmbiente.get(p.ambiente_id) ?? "");
    grupos.set(p.descricao, g);
  }
  const materiaisPendentes = [...grupos.values()].map((g) => ({ descricao: g.descricao, quantidade: g.quantidade, ambientes: [...g.ambientes] }));
  return (
    <>
      <div className="note" style={{ marginBottom: 6 }}><Link href="/comercial">Comercial</Link> / Orçamento</div>
      <div className="head">
        <div><h1>{o.nome_projeto}</h1><p className="sub">{(o as any).cliente?.nome}{(o as any).parceiro ? ` · Parceiro ${(o as any).parceiro.nome}` : ""}</p></div>
        {contrato && <Link className="btn primary" href={`/contratos/${contrato.id}`}>Abrir contrato #{contrato.codigo}</Link>}
      </div>
      <Editor
        orcamentoId={id}
        empresaId={ctx.empresa.id}
        fechado={o.status === "fechado"}
        gestor={["dono", "gerente"].includes(ctx.papel)}
        enderecoPadrao={(o as any).cliente?.endereco ?? ""}
        nomeParceiro={(o as any).parceiro?.nome ?? null}
        cfg={cfg}
        custoHora={custoHora}
        materiaisPendentes={materiaisPendentes}
        inicialAmbientes={(ambs ?? []).map((a) => ({ ...a, custo_fabrica: Number(a.custo_fabrica), pontuacao: Number(a.pontuacao), horas_estimadas: a.horas_estimadas == null ? null : Number(a.horas_estimadas), tem3d: com3d.has(a.id) }))}
        inicialCond={{ desconto_pct: Number(o.desconto_pct), forma_pagamento: o.forma_pagamento, parcelas: o.parcelas, rt_pct: Number(o.rt_pct) }}
      />
    </>
  );
}
