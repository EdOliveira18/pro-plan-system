import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { contexto, exigir } from "@/lib/contexto";
import { brl, dec, custoHoraDe } from "@/lib/formato";

async function salvarCapacidade(fd: FormData) {
  "use server";
  const ctx = await contexto();
  exigir(ctx, ctx.financeiro);
  const horas = Math.max(0, Number(String(fd.get("horas_produtivas_mes") || "0").replace(",", ".")) || 0);
  const { error } = await ctx.supabase.from("configuracoes").update({ horas_produtivas_mes: horas }).eq("empresa_id", ctx.empresa.id);
  revalidatePath("/configuracoes/precificacao");
  redirect("/configuracoes/precificacao?" + (error ? "erro=" + encodeURIComponent("Somente dono, gerente ou financeiro altera isso.") : "msg=" + encodeURIComponent("Capacidade produtiva salva.")));
}

async function adicionarCustoFixo(fd: FormData) {
  "use server";
  const ctx = await contexto();
  exigir(ctx, ctx.financeiro);
  const nome = String(fd.get("nome") || "").trim();
  const valor = Math.max(0, Number(String(fd.get("valor_mensal") || "0").replace(",", ".")) || 0);
  if (!nome) redirect("/configuracoes/precificacao?erro=" + encodeURIComponent("Informe o nome do custo fixo."));
  const { error } = await ctx.supabase.from("custos_fixos").insert({ empresa_id: ctx.empresa.id, nome, valor_mensal: valor });
  revalidatePath("/configuracoes/precificacao");
  redirect("/configuracoes/precificacao?" + (error ? "erro=" + encodeURIComponent(error.message) : "msg=" + encodeURIComponent("Custo fixo adicionado.")));
}

async function removerCustoFixo(fd: FormData) {
  "use server";
  const ctx = await contexto();
  exigir(ctx, ctx.financeiro);
  const id = String(fd.get("id") || "");
  await ctx.supabase.from("custos_fixos").delete().eq("id", id).eq("empresa_id", ctx.empresa.id);
  revalidatePath("/configuracoes/precificacao");
  redirect("/configuracoes/precificacao?msg=" + encodeURIComponent("Custo fixo removido."));
}

export default async function Precificacao({ searchParams }: { searchParams: Promise<{ msg?: string; erro?: string }> }) {
  const sp = await searchParams;
  const ctx = await contexto();
  exigir(ctx, ctx.financeiro);
  const [{ data: custos }, { data: cfg }] = await Promise.all([
    ctx.supabase.from("custos_fixos").select("id, nome, valor_mensal").eq("empresa_id", ctx.empresa.id).order("created_at"),
    ctx.supabase.from("configuracoes").select("horas_produtivas_mes").eq("empresa_id", ctx.empresa.id).single(),
  ]);
  const lista = custos ?? [];
  const custosFixosMensal = lista.reduce((s, c) => s + Number(c.valor_mensal), 0);
  const horasProdutivasMes = Number(cfg?.horas_produtivas_mes) || 0;
  const custoHora = custoHoraDe(custosFixosMensal, horasProdutivasMes);

  return (<>
    <nav className="migalha">Configurações › Precificação</nav>
    <div className="head"><div><h1>Precificação (custo-hora)</h1><p className="sub">Custos fixos da fábrica ÷ capacidade produtiva = custo por hora de produção, usado pra sugerir o custo de mão de obra de cada ambiente no orçamento</p></div>
      <Link className="btn" href="/comercial">Voltar</Link></div>
    {sp.msg && <div className="ok">{sp.msg}</div>}{sp.erro && <div className="erro">{sp.erro}</div>}

    <section className="panel cad">
      <h2 className="cad-h1">Custos fixos mensais</h2>
      <p className="note">Aluguel, funcionários, internet, energia, manutenção de máquina — tudo que você paga todo mês independente do volume de projetos.</p>
      <table className="tbl">
        <thead><tr><th>Custo</th><th className="r">Valor mensal</th><th /></tr></thead>
        <tbody>
          {lista.map((c) => (
            <tr key={c.id}>
              <td>{c.nome}</td>
              <td className="r">{brl(Number(c.valor_mensal))}</td>
              <td className="r"><form action={removerCustoFixo}><input type="hidden" name="id" value={c.id} /><button className="btn sm">Remover</button></form></td>
            </tr>
          ))}
          {!lista.length && <tr><td colSpan={3} className="note">Nenhum custo fixo cadastrado ainda.</td></tr>}
        </tbody>
        <tfoot><tr><td><b>Total mensal</b></td><td className="r"><b>{brl(custosFixosMensal)}</b></td><td /></tr></tfoot>
      </table>
      <form action={adicionarCustoFixo} className="cad-grid" style={{ marginTop: 12 }}>
        <label><span>Nome<i className="obr">*</i></span><input name="nome" placeholder="Aluguel, Funcionários, Internet..." required /></label>
        <label><span>Valor mensal (R$)<i className="obr">*</i></span><input name="valor_mensal" inputMode="decimal" placeholder="0,00" required /></label>
        <div className="cad-acoes"><button className="btn primary">Adicionar</button></div>
      </form>
    </section>

    <section className="panel cad" style={{ marginTop: 16 }}>
      <h2 className="cad-h1">Capacidade produtiva</h2>
      <form action={salvarCapacidade} className="cad-grid">
        <label><span>Horas produtivas por mês<i className="obr">*</i></span><input type="number" step="1" min="0" name="horas_produtivas_mes" defaultValue={horasProdutivasMes || ""} placeholder="ex.: 3 marceneiros x 8h x 22 dias = 528" required /></label>
        <div className="cad-acoes"><button className="btn primary">Salvar</button></div>
      </form>
      <div style={{ marginTop: 14 }}>
        <div className="note">Custo por hora de produção</div>
        <div style={{ fontSize: 22, fontWeight: 700 }}>{custoHora > 0 ? `${brl(custoHora)}/h` : "—"}</div>
        <div className="note">{brl(custosFixosMensal)} de custo fixo ÷ {dec(horasProdutivasMes)}h produtivas no mês</div>
      </div>
    </section>
  </>);
}
