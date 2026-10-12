import Link from "next/link";
import { brl } from "@/lib/formato";
import { somaDias, hojeISO } from "@/lib/tempo";

const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export type DiaCalendario = { dia: string; faturamento: number; custos: number; despesas: number };

export default function CalendarioFinanceiro({ inicio, fim, nomeMes, anterior, proximo, dias }: {
  inicio: string; fim: string; nomeMes: string; anterior: string; proximo: string; dias: DiaCalendario[];
}) {
  const porDia = new Map(dias.map((d) => [d.dia, d]));
  const hoje = hojeISO();
  const primeiroDiaSemana = new Date(inicio + "T12:00:00Z").getUTCDay();
  const celulas: (string | null)[] = Array(primeiroDiaSemana).fill(null);
  for (let d = inicio; d < fim; d = somaDias(d, 1)) celulas.push(d);
  while (celulas.length % 7) celulas.push(null);

  const totalMes = dias.reduce((a, d) => ({ fat: a.fat + d.faturamento, cus: a.cus + d.custos, des: a.des + d.despesas }), { fat: 0, cus: 0, des: 0 });

  return (
    <div className="panel mt">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <div>
          <h2 style={{ marginBottom: 2 }}>Calendário financeiro</h2>
          <p className="note" style={{ margin: 0 }}>Faturamento, custos e despesas por dia, a partir dos lançamentos.</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Link className="btn sm" href={`/dashboard?mes=${anterior}`} aria-label="Mês anterior">‹</Link>
          <b style={{ minWidth: 150, textAlign: "center", textTransform: "capitalize" }}>{nomeMes}</b>
          <Link className="btn sm" href={`/dashboard?mes=${proximo}`} aria-label="Próximo mês">›</Link>
        </div>
      </div>

      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", margin: "10px 0 14px", fontSize: 13 }}>
        <span><span style={{ color: "var(--good)" }}>●</span> Faturamento {brl(totalMes.fat)}</span>
        <span><span style={{ color: "var(--bad)" }}>●</span> Custos {brl(totalMes.cus)}</span>
        <span><span style={{ color: "var(--warn)" }}>●</span> Despesas {brl(totalMes.des)}</span>
      </div>

      <div className="scroll">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(110px, 1fr))", gap: 1, background: "var(--line)", minWidth: 760 }}>
          {DIAS_SEMANA.map((n) => (
            <div key={n} style={{ background: "var(--panel)", padding: "6px 8px", fontSize: 12, fontWeight: 600, color: "var(--muted)" }}>{n}</div>
          ))}
          {celulas.map((iso, i) => {
            if (!iso) return <div key={i} style={{ background: "var(--bg)", minHeight: 76 }} />;
            const d = porDia.get(iso);
            const diaNum = Number(iso.slice(8, 10));
            const temMov = d && (d.faturamento || d.custos || d.despesas);
            return (
              <div key={iso} style={{ background: "var(--panel)", padding: "6px 8px", minHeight: 76, outline: iso === hoje ? "2px solid var(--gold)" : undefined, outlineOffset: -2 }}>
                <div className="note" style={{ fontWeight: iso === hoje ? 700 : 400, color: iso === hoje ? "var(--fg)" : undefined }}>{diaNum}</div>
                {!!d?.faturamento && <div className="num" style={{ fontSize: 12, color: "var(--good)" }}>{brl(d.faturamento)}</div>}
                {!!d?.custos && <div className="num" style={{ fontSize: 12, color: "var(--bad)" }}>{brl(d.custos)}</div>}
                {!!d?.despesas && <div className="num" style={{ fontSize: 12, color: "var(--warn)" }}>{brl(d.despesas)}</div>}
                {!temMov && <div className="note" style={{ fontSize: 11 }}>—</div>}
              </div>
            );
          })}
        </div>
      </div>
      <p className="note" style={{ marginBottom: 0, marginTop: 10 }}>
        Custos = fábrica, frete, montagem, comissões e impostos ligados à venda. Despesas = aluguel, salários, marketing e outras contas administrativas.
        Veja o detalhe de cada lançamento em <Link href="/financeiro">Financeiro</Link>.
      </p>
    </div>
  );
}
