import Link from "next/link";
import { notFound } from "next/navigation";
import { contexto } from "@/lib/contexto";
import { normalizarCena } from "@/lib/modelagem3d";
import Editor3D, { type Opcao } from "./Editor3D";

export default async function Projeto3D({ params }: { params: Promise<{ id: string; ambienteId: string }> }) {
  const { id, ambienteId } = await params;
  const ctx = await contexto();
  const [{ data: o }, { data: amb }, { data: proj }, { data: prods }] = await Promise.all([
    ctx.supabase.from("orcamentos").select("id, nome_projeto, status").eq("id", id).maybeSingle(),
    ctx.supabase.from("ambientes").select("id, nome, custo_fabrica").eq("id", ambienteId).eq("orcamento_id", id).eq("versao", 1).maybeSingle(),
    ctx.supabase.from("projetos_3d").select("cena").eq("ambiente_id", ambienteId).maybeSingle(),
    ctx.supabase.from("produtos").select("id, nome, tipo, cor, unid_producao, valor_final").eq("empresa_id", ctx.empresa.id).is("excluido_em", null).order("nome"),
  ]);
  if (!o || !amb) notFound();

  const opcao = (p: { id: string; nome: string; cor: string | null; valor_final: number | null }): Opcao => ({ id: p.id, nome: p.nome, cor: p.cor, custo_unitario: Number(p.valor_final) || 0 });
  // painel só entra se o preço do cadastro for por m²: assim área × preço nunca mistura unidade (chapa, peça…)
  const materiais = (prods ?? []).filter((p) => p.unid_producao === "M2").map(opcao);
  const ferragens = (prods ?? []).filter((p) => p.unid_producao !== "M2" && ["Ferragem", "Acessório"].includes(p.tipo)).map(opcao);

  return (
    <>
      <div className="note" style={{ marginBottom: 6 }}><Link href="/comercial">Comercial</Link> / <Link href={`/comercial/${id}`}>{o.nome_projeto}</Link> / Projeto 3D</div>
      <div className="head"><div><h1>Projeto 3D · {amb.nome}</h1><p className="sub">Monte os módulos, ajuste as medidas e o custo de fábrica sai da geometria</p></div></div>
      <Editor3D
        orcamentoId={id}
        ambiente={{ id: amb.id, nome: amb.nome, custo_fabrica: Number(amb.custo_fabrica) }}
        cenaInicial={normalizarCena(proj?.cena)}
        temProjeto={!!proj}
        bloqueado={!["rascunho", "apresentado"].includes(o.status)}
        materiais={materiais}
        ferragens={ferragens}
      />
    </>
  );
}
