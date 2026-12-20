"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { brl, dec } from "@/lib/formato";
import { caixasDe, corHex, PALETA_MOVEL, PALETA_PUXADOR } from "@/lib/cena3d";
import { gerarPecas, validarModulo, novoModulo, materialDe, sugerirTipo, LIMITES, MAX_MODULOS, MODELOS, TIPOS_MODULO, CHAVE_RENDER_3D, type Cena, type Modulo, type Padroes, type ProdutoRef, type TipoModulo } from "@/lib/modelagem3d";
import { salvarCena, removerProjeto3d } from "../../projeto3d-actions";
import type { Capturar, ModuloVista } from "./Vista3D";
import MontarIA, { type ArquivoProjeto } from "./MontarIA";

const Vista3D = dynamic(() => import("./Vista3D"), {
  ssr: false,
  loading: () => <div className="note" style={{ display: "grid", placeItems: "center", height: "100%" }}>Carregando o 3D…</div>,
});

export type Opcao = { id: string; nome: string; custo_unitario: number; cor: string | null };

function Medida(p: { rotulo: string; valor: number; limites: readonly [number, number]; disabled?: boolean; onMudar: (v: number) => void }) {
  const [min, max] = p.limites;
  const confirmar = (campo: HTMLInputElement) => {
    const n = Number(campo.value.replace(",", "."));
    const v = isFinite(n) && campo.value.trim() !== "" ? Math.max(min, Math.min(max, Math.round(n))) : p.valor;
    campo.value = String(v);
    if (v !== p.valor) p.onMudar(v);
  };
  return (
    <label>{p.rotulo} (mm)
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input type="range" min={min} max={max} step={10} value={p.valor} disabled={p.disabled} onChange={(e) => p.onMudar(Number(e.target.value))} style={{ flex: 1, padding: 0 }} aria-label={`${p.rotulo}, deslizar`} />
        <input key={p.valor} className="num" inputMode="numeric" defaultValue={p.valor} disabled={p.disabled} style={{ width: 78, textAlign: "right" }} aria-label={`${p.rotulo} em milímetros`}
          onBlur={(e) => confirmar(e.target)} onKeyDown={(e) => { if (e.key === "Enter") confirmar(e.currentTarget); }} />
      </div>
    </label>
  );
}

// Escolha de cor: "automática" (herda), as cores da paleta e uma cor livre
function Cores(p: { rotulo: string; valor: string | null; paleta: [string, string][]; herdada: string; rotuloHerdada: string; disabled?: boolean; onMudar: (v: string | null) => void }) {
  const livre = !!p.valor && p.valor.startsWith("#");
  const bolinha = (ativa: boolean, cor: string): React.CSSProperties => ({
    width: 26, height: 26, borderRadius: "50%", padding: 0, background: cor, cursor: p.disabled ? "not-allowed" : "pointer",
    border: ativa ? "2px solid var(--accent)" : "1px solid var(--line)", boxShadow: ativa ? "0 0 0 2px var(--surface) inset" : undefined,
  });
  return (
    <div>
      <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>{p.rotulo} <span className="note" style={{ fontWeight: 400 }}>· {p.valor ? (livre ? "personalizada" : p.paleta.find(([k]) => k === p.valor)?.[1] ?? p.valor) : p.rotuloHerdada}</span></div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }} role="group" aria-label={p.rotulo}>
        <button type="button" className="btn sm" disabled={p.disabled} aria-pressed={!p.valor} onClick={() => p.onMudar(null)}
          style={{ display: "inline-flex", gap: 6, alignItems: "center", borderColor: !p.valor ? "var(--accent)" : undefined }}>
          <span style={{ width: 12, height: 12, borderRadius: "50%", background: p.herdada, border: "1px solid var(--line)" }} />Automática
        </button>
        {p.paleta.map(([chave, nome]) => (
          <button key={chave} type="button" title={nome} aria-label={nome} aria-pressed={p.valor === chave} disabled={p.disabled} style={bolinha(p.valor === chave, corHex(chave))} onClick={() => p.onMudar(chave)} />
        ))}
        <label title="Outra cor" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--muted)", cursor: p.disabled ? "not-allowed" : "pointer" }}>
          <input type="color" value={livre ? p.valor! : corHex(p.valor, p.herdada)} disabled={p.disabled} onChange={(e) => p.onMudar(e.target.value.toLowerCase())} aria-label={`${p.rotulo}: outra cor`}
            style={{ width: 28, height: 28, padding: 0, border: livre ? "2px solid var(--accent)" : "1px solid var(--line)", borderRadius: 6, background: "none" }} />Outra
        </label>
      </div>
    </div>
  );
}

function Contador(p: { rotulo: string; valor: number; limites: readonly [number, number]; disabled?: boolean; onMudar: (v: number) => void }) {
  const [min, max] = p.limites;
  return (
    <div>
      <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>{p.rotulo}</div>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <button type="button" className="btn sm" disabled={p.disabled || p.valor <= min} onClick={() => p.onMudar(p.valor - 1)} aria-label={`Tirar ${p.rotulo.toLowerCase()}`}>−</button>
        <b className="num" style={{ minWidth: 22, textAlign: "center" }}>{p.valor}</b>
        <button type="button" className="btn sm" disabled={p.disabled || p.valor >= max} onClick={() => p.onMudar(p.valor + 1)} aria-label={`Adicionar ${p.rotulo.toLowerCase()}`}>+</button>
      </div>
    </div>
  );
}

export default function Editor3D(p: {
  orcamentoId: string; ambiente: { id: string; nome: string; custo_fabrica: number }; cenaInicial: Cena; temProjeto: boolean;
  bloqueado: boolean; materiais: Opcao[]; ferragens: Opcao[]; empresaId: string; arquivosProjeto: ArquivoProjeto[];
}) {
  const router = useRouter();
  const [cena, setCena] = useState<Cena>(p.cenaInicial);
  const [sel, setSel] = useState<string | null>(p.cenaInicial.modulos[0]?.id ?? null);
  const [sujo, setSujo] = useState(false);
  const [temProjeto, setTemProjeto] = useState(p.temProjeto);
  const [msg, setMsg] = useState<{ t: "erro" | "ok"; m: string } | null>(null);
  const [pend, start] = useTransition();
  const [abrindo, setAbrindo] = useState(false);
  const [iaOcupada, setIaOcupada] = useState(false);
  const capturar = useRef<Capturar | null>(null);
  const registrarCaptura = useCallback((f: Capturar | null) => { capturar.current = f; }, []);
  const travado = p.bloqueado;

  useEffect(() => {
    if (!sujo) return;
    const avisar = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [sujo]);

  const produtos = useMemo(() => new Map<string, ProdutoRef>([...p.materiais, ...p.ferragens].map((o) => [o.id, o])), [p.materiais, p.ferragens]);
  const resultado = useMemo(() => gerarPecas(cena, produtos), [cena, produtos]);
  const errosPorModulo = useMemo(() => new Map(cena.modulos.map((m) => [m.id, validarModulo(m)])), [cena.modulos]);
  const temErro = [...errosPorModulo.values()].some((e) => e.length > 0);
  const comAjusteProprio = cena.modulos.filter((m) => (m.material_id && m.material_id !== cena.padroes.material_id) || m.cor).length;
  // cor de cada coisa: a escolhida aqui, senão a do cadastro do produto
  const corMaterial = (id: string | null | undefined) => corHex(produtos.get(id ?? "")?.cor);
  const corPadrao = corHex(cena.padroes.cor, corMaterial(cena.padroes.material_id));
  const corDoModulo = (m: Modulo) => corHex(m.cor ?? cena.padroes.cor, corMaterial(materialDe(m, cena.padroes)));
  const corPuxadorCadastro = corHex(produtos.get(cena.padroes.puxador_id ?? "")?.cor, "#3A3A3C");
  const corPuxador = corHex(cena.padroes.cor_puxador, corPuxadorCadastro);
  const atual = cena.modulos.find((m) => m.id === sel) ?? null;

  const vista: ModuloVista[] = useMemo(() => cena.modulos.map((m) => ({
    id: m.id,
    x: m.x_mm, y: m.elevacao_mm, z: m.z_mm ?? 0, largura: m.largura_mm, altura: m.altura_mm,
    cor: corDoModulo(m), caixas: caixasDe(m, !!cena.padroes.puxador_id),
  })), [cena, produtos]);

  const alterar = (nova: Cena) => { setCena(nova); setSujo(true); setMsg(null); };
  const mudarModulo = (id: string, campos: Partial<Modulo>) => alterar({ ...cena, modulos: cena.modulos.map((m) => (m.id === id ? { ...m, ...campos } : m)) });
  const mudarPadrao = (campos: Partial<Padroes>) => alterar({ ...cena, padroes: { ...cena.padroes, ...campos } });
  const novoId = () => crypto.randomUUID();
  const sugerido = useMemo(() => sugerirTipo(p.ambiente.nome), [p.ambiente.nome]);
  const tipos = useMemo(() => (sugerido ? [sugerido, ...TIPOS_MODULO.filter((t) => t !== sugerido)] : TIPOS_MODULO), [sugerido]);
  function adicionar(tipo: TipoModulo) {
    const m = novoModulo(novoId(), cena.modulos, tipo);
    alterar({ ...cena, modulos: [...cena.modulos, m] });
    setSel(m.id);
  }
  // A IA devolve só a geometria e as cores: material e ferragens escolhidos aqui continuam valendo
  function receberCenaIA(nova: Cena, observacoes: string, recuperada: boolean) {
    const modulos = nova.modulos.map((m) => ({ ...m, id: novoId() }));
    alterar({ padroes: { ...cena.padroes, cor: nova.padroes.cor ?? cena.padroes.cor }, modulos });
    setSel(modulos[0]?.id ?? null);
    const inicio = recuperada
      ? `Recuperei o 3D que a IA montou para este ambiente (${modulos.length} módulo(s)), ainda não salvo.`
      : `A IA montou ${modulos.length} módulo(s) a partir do projeto.`;
    setMsg({ t: "ok", m: `${inicio} Confira as medidas com o desenho antes de salvar.${observacoes ? " Observações da IA: " + observacoes : ""}` });
  }
  function duplicar(m: Modulo) {
    const copia = { ...m, id: novoId(), nome: `${m.nome} (cópia)`.slice(0, 60), x_mm: Math.min(LIMITES.x_mm[1], cena.modulos.reduce((x, o) => Math.max(x, o.x_mm + o.largura_mm), 0)) };
    alterar({ ...cena, modulos: [...cena.modulos, copia] });
    setSel(copia.id);
  }
  function remover(id: string) {
    const resto = cena.modulos.filter((m) => m.id !== id);
    alterar({ ...cena, modulos: resto });
    setSel(resto[0]?.id ?? null);
  }

  function salvar() {
    start(async () => {
      const res = await salvarCena(p.orcamentoId, p.ambiente.id, cena);
      if (!res.ok) return setMsg({ t: "erro", m: res.erro });
      setSujo(false);
      setTemProjeto(true);
      setMsg({ t: "ok", m: `Projeto salvo. O custo de fábrica de ${p.ambiente.nome} agora é ${brl(res.custo ?? 0)}.` });
      router.refresh();
    });
  }
  function desvincular() {
    if (!confirm("Desvincular o projeto 3D deste ambiente? O desenho é apagado; o custo de fábrica atual fica e volta a ser editável à mão.")) return;
    start(async () => {
      const res = await removerProjeto3d(p.orcamentoId, p.ambiente.id);
      if (!res.ok) return setMsg({ t: "erro", m: res.erro });
      setSujo(false);
      router.push(`/comercial/${p.orcamentoId}`);
    });
  }
  async function gerarRender() {
    if (sujo) return setMsg({ t: "erro", m: "Salve o projeto antes de gerar o render, para não perder as alterações." });
    setAbrindo(true);
    setSel(null); // sem o contorno verde de seleção na foto
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const blob = await capturar.current?.();
    if (!blob) { setAbrindo(false); return setMsg({ t: "erro", m: "Não consegui capturar a imagem do 3D. Recarregue a página e tente de novo." }); }
    const dataUrl = await new Promise<string>((ok) => { const l = new FileReader(); l.onload = () => ok(String(l.result)); l.readAsDataURL(blob); });
    try {
      sessionStorage.setItem(CHAVE_RENDER_3D, JSON.stringify({ dataUrl, ambiente: p.ambiente.nome }));
    } catch {
      setAbrindo(false);
      return setMsg({ t: "erro", m: "A imagem ficou grande demais para enviar ao Render Pro. Diminua a janela e tente de novo." });
    }
    router.push("/render?origem=3d");
  }

  const opcoes = (lista: Opcao[], sufixo: string) => lista.map((o) => <option key={o.id} value={o.id}>{o.nome} · {brl(o.custo_unitario)}{sufixo}</option>);
  const ferragem = (rotulo: string, chave: "puxador_id" | "dobradica_id" | "corredica_id") => (
    <label>{rotulo}
      <select value={cena.padroes[chave] ?? ""} disabled={travado} onChange={(e) => mudarPadrao({ [chave]: e.target.value || null })}>
        <option value="">Sem (não entra no custo)</option>{opcoes(p.ferragens, "")}
      </select>
    </label>
  );
  const qtdFerragem = (inicio: string) => resultado.pecas.find((x) => x.unidade === "un" && x.descricao.startsWith(inicio))?.quantidade ?? 0;

  return (
    <div className="wiz">
      <div className="grid" style={{ gap: 16 }}>
        {msg && <div className={msg.t} style={{ marginBottom: 0 }}>{msg.m}</div>}
        {travado && <div className="ok" style={{ marginBottom: 0 }}>Este orçamento já virou contrato. O projeto 3D fica só para consulta.</div>}

        {!travado && <MontarIA orcamentoId={p.orcamentoId} empresaId={p.empresaId} ambiente={p.ambiente} arquivos={p.arquivosProjeto} temModulos={cena.modulos.length > 0} onCena={receberCenaIA} onOcupada={setIaOcupada} />}

        <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ height: 460, background: "#F4F2ED", position: "relative" }}>
            {cena.modulos.length === 0 && (
              <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", zIndex: 6, padding: 16, background: "rgba(244,242,237,.86)", color: "#1E2321" }}>
                {travado ? <span style={{ fontSize: 13, color: "#67706B" }}>Este ambiente não tem projeto 3D.</span> : iaOcupada ? (
                  <div style={{ textAlign: "center", maxWidth: 460 }}>
                    <div style={{ fontWeight: 600, fontSize: 15 }}>A IA está montando o 3D de {p.ambiente.nome}</div>
                    <div style={{ fontSize: 12.5, color: "#67706B", marginTop: 4 }}>Ela lê as vistas e as cotas do projeto e reproduz cada módulo. Leva de 1 a 3 minutos; pode deixar esta tela aberta.</div>
                  </div>
                ) : (
                  <div style={{ textAlign: "center", maxWidth: 560 }}>
                    <div style={{ fontWeight: 600, fontSize: 15 }}>Envie o projeto acima para a IA montar o 3D de {p.ambiente.nome}</div>
                    <div style={{ fontSize: 12.5, color: "#67706B", margin: "4px 0 14px" }}>Serve PDF, imagem ou foto de croqui. Sem projeto em mãos, dá para começar à mão por um destes:</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
                      {tipos.map((t) => (
                        <button key={t} type="button" onClick={() => adicionar(t)}
                          style={{ cursor: "pointer", textAlign: "left", padding: "9px 11px", borderRadius: 9, background: "#fff", color: "#1E2321", border: t === sugerido ? "2px solid #1F5E57" : "1px solid #DDD9CF" }}>
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{MODELOS[t].nome}{t === sugerido && <span style={{ fontWeight: 600, fontSize: 10.5, color: "#1F5E57", marginLeft: 6 }}>SUGERIDO</span>}</div>
                          <div style={{ fontSize: 11.5, color: "#67706B" }}>{MODELOS[t].dica}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            <Vista3D modulos={vista} corPuxador={corPuxador} selecionado={sel} onSelecionar={setSel} registrarCaptura={registrarCaptura} />
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", padding: "10px 14px", borderTop: "1px solid var(--line)" }}>
            {cena.modulos.map((m) => (
              <button key={m.id} type="button" className={"btn sm" + (m.id === sel ? " primary" : "")} onClick={() => setSel(m.id)}
                style={errosPorModulo.get(m.id)?.length ? { borderColor: "var(--bad)" } : undefined}>{m.nome}</button>
            ))}
            {!travado && cena.modulos.length > 0 && (
              <select value="" disabled={cena.modulos.length >= MAX_MODULOS} aria-label="Adicionar módulo" style={{ padding: "5px 8px", fontSize: 12, fontWeight: 600 }}
                onChange={(e) => { if (e.target.value) adicionar(e.target.value as TipoModulo); }}>
                <option value="">+ Adicionar módulo…</option>
                {tipos.map((t) => <option key={t} value={t}>{MODELOS[t].nome} ({MODELOS[t].dica})</option>)}
              </select>
            )}
            <span className="note" style={{ marginLeft: "auto" }}>Arraste para girar · role para aproximar · clique num módulo para editar</span>
          </div>
        </div>

        {atual && (
          <div className="panel">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>{atual.nome} <span className="note num" style={{ fontWeight: 400 }}>{atual.largura_mm} × {atual.altura_mm} × {atual.profundidade_mm} mm</span></h2>
              {!travado && <div style={{ display: "flex", gap: 6 }}>
                <button type="button" className="btn sm" disabled={cena.modulos.length >= MAX_MODULOS} onClick={() => duplicar(atual)}>Duplicar</button>
                <button type="button" className="btn sm" onClick={() => remover(atual.id)}>Remover</button>
              </div>}
            </div>
            {errosPorModulo.get(atual.id)?.map((e) => <div key={e} className="erro">{e}</div>)}
            <div className="form">
              <label>Nome<input key={atual.id} defaultValue={atual.nome} maxLength={60} disabled={travado} onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== atual.nome) mudarModulo(atual.id, { nome: n }); }} /></label>
              <label>Material deste módulo
                <select value={atual.material_id ?? ""} disabled={travado} onChange={(e) => mudarModulo(atual.id, { material_id: e.target.value || null })}>
                  <option value="">Padrão do projeto{cena.padroes.material_id ? ` (${produtos.get(cena.padroes.material_id)?.nome ?? ""})` : ""}</option>{opcoes(p.materiais, "/m²")}
                </select>
              </label>
              <div style={{ gridColumn: "1 / -1" }}>
                <Cores rotulo="Cor deste módulo" valor={atual.cor ?? null} paleta={PALETA_MOVEL} herdada={corPadrao} rotuloHerdada="a do projeto" disabled={travado} onMudar={(v) => mudarModulo(atual.id, { cor: v })} />
              </div>
              {atual.forma === "peca" && <p className="note" style={{ gridColumn: "1 / -1", margin: 0 }}>Peça solta: uma chapa só, nas medidas abaixo (um tampo tem a espessura na altura; um painel de parede, na profundidade).</p>}
              <Medida rotulo="Largura" valor={atual.largura_mm} limites={atual.forma === "peca" ? LIMITES.peca_mm : LIMITES.largura_mm} disabled={travado} onMudar={(v) => mudarModulo(atual.id, { largura_mm: v })} />
              <Medida rotulo="Altura" valor={atual.altura_mm} limites={atual.forma === "peca" ? LIMITES.peca_altura_mm : LIMITES.altura_mm} disabled={travado} onMudar={(v) => mudarModulo(atual.id, { altura_mm: v })} />
              <Medida rotulo="Profundidade" valor={atual.profundidade_mm} limites={atual.forma === "peca" ? LIMITES.peca_mm : LIMITES.profundidade_mm} disabled={travado} onMudar={(v) => mudarModulo(atual.id, { profundidade_mm: v })} />
              <Medida rotulo="Posição na parede" valor={atual.x_mm} limites={LIMITES.x_mm} disabled={travado} onMudar={(v) => mudarModulo(atual.id, { x_mm: v })} />
              <Medida rotulo="Altura do chão" valor={atual.elevacao_mm} limites={LIMITES.elevacao_mm} disabled={travado} onMudar={(v) => mudarModulo(atual.id, { elevacao_mm: v })} />
              <Medida rotulo="Afastamento da parede" valor={atual.z_mm ?? 0} limites={LIMITES.z_mm} disabled={travado} onMudar={(v) => mudarModulo(atual.id, { z_mm: v })} />
              {atual.forma !== "peca" && <div style={{ display: "flex", gap: 22, flexWrap: "wrap", alignItems: "end" }}>
                <Contador rotulo="Portas" valor={atual.portas} limites={LIMITES.portas} disabled={travado} onMudar={(v) => mudarModulo(atual.id, { portas: v })} />
                <Contador rotulo="Gavetas" valor={atual.gavetas} limites={LIMITES.gavetas} disabled={travado} onMudar={(v) => mudarModulo(atual.id, { gavetas: v })} />
                <Contador rotulo="Prateleiras" valor={atual.prateleiras} limites={LIMITES.prateleiras} disabled={travado} onMudar={(v) => mudarModulo(atual.id, { prateleiras: v })} />
              </div>}
            </div>
          </div>
        )}
      </div>

      <div className="panel eye">
        <h2>Materiais e ferragens do projeto</h2>
        <p className="note" style={{ marginTop: 0 }}>Valem para todos os módulos: trocar aqui muda o projeto inteiro de uma vez. A cor é só visual (vai para o render); o preço vem do material.</p>
        <div className="grid" style={{ gap: 10 }}>
          <label>Material (MDF)
            <select value={cena.padroes.material_id ?? ""} disabled={travado} onChange={(e) => mudarPadrao({ material_id: e.target.value || null })}>
              <option value="">Escolha o material</option>{opcoes(p.materiais, "/m²")}
            </select>
          </label>
          {p.materiais.length === 0 && <p className="note" style={{ margin: 0, color: "var(--bad)" }}>Nenhum material vendido por m² no catálogo. Cadastre em <Link href="/cadastros/produtos/novo">Cadastros › Produtos</Link> com unidade de produção “M2”.</p>}
          <Cores rotulo="Cor dos móveis" valor={cena.padroes.cor} paleta={PALETA_MOVEL} herdada={corMaterial(cena.padroes.material_id)} rotuloHerdada="a do cadastro do material" disabled={travado} onMudar={(v) => mudarPadrao({ cor: v })} />
          {!travado && comAjusteProprio > 0 && (
            <button type="button" className="btn sm" onClick={() => alterar({ ...cena, modulos: cena.modulos.map((m) => ({ ...m, material_id: null, cor: null })) })}>
              Usar material e cor padrão em todos ({comAjusteProprio} com ajuste próprio)
            </button>
          )}
          {p.ferragens.length === 0 && <p className="note" style={{ margin: 0 }}>Nenhuma ferragem no catálogo ainda. Cadastre puxadores, dobradiças e corrediças em <Link href="/cadastros/produtos/novo">Cadastros › Produtos</Link> (tipo “Ferragem”) para elas entrarem no custo.</p>}
          {ferragem("Puxador", "puxador_id")}
          {cena.padroes.puxador_id && <Cores rotulo="Cor dos puxadores" valor={cena.padroes.cor_puxador} paleta={PALETA_PUXADOR} herdada={corPuxadorCadastro} rotuloHerdada="a do cadastro do puxador" disabled={travado} onMudar={(v) => mudarPadrao({ cor_puxador: v })} />}
          {ferragem("Dobradiça", "dobradica_id")}
          {ferragem("Corrediça (par)", "corredica_id")}
        </div>

        <div className="mt">
          <div className="row"><span>Módulos</span><span className="num">{cena.modulos.length}</span></div>
          <div className="row"><span>Painéis</span><span className="num">{dec(resultado.areaM2, 2)} m²</span></div>
          <div className="row"><span>Puxadores · dobradiças · corrediças</span><span className="num">{qtdFerragem("Puxador")} · {qtdFerragem("Dobradiça")} · {qtdFerragem("Corrediça")}</span></div>
          <div className="row big"><span>Custo de fábrica</span><span className="num">{brl(resultado.custo)}</span></div>
        </div>
        {cena.modulos.length > 0 && resultado.faltando.length > 0 && (
          <div className="lock p-warn">Sem preço: {resultado.faltando.join(", ")}. {resultado.faltando.includes("material") ? "Escolha o material para calcular o custo." : "Escolha a ferragem acima para ela entrar no custo."}</div>
        )}
        {!travado && !temProjeto && p.ambiente.custo_fabrica > 0 && (
          <p className="note">Ao salvar, o custo de fábrica deste ambiente (hoje {brl(p.ambiente.custo_fabrica)}) passa a ser o calculado aqui.</p>
        )}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
          {!travado && <button type="button" className="btn primary" disabled={pend || !sujo || temErro || !cena.modulos.length} onClick={salvar}>{pend ? "Salvando…" : sujo ? "Salvar projeto" : "Salvo"}</button>}
          <button type="button" className="btn" disabled={!cena.modulos.length || abrindo} onClick={gerarRender}>{abrindo ? "Abrindo o Render Pro…" : "Gerar render"}</button>
          <Link className="btn" href={`/comercial/${p.orcamentoId}`} onClick={(e) => { if (sujo && !confirm("Há alterações não salvas no projeto 3D. Sair mesmo assim?")) e.preventDefault(); }}>Voltar ao orçamento</Link>
        </div>
        {sujo && <p className="note" style={{ color: "var(--warn)" }}>Há alterações não salvas.</p>}

        {resultado.pecas.length > 0 && (
          <details className="mt">
            <summary style={{ cursor: "pointer", color: "var(--accent)", fontWeight: 600, fontSize: 13 }}>Ver peças ({resultado.pecas.length})</summary>
            <div className="scroll"><table>
              <thead><tr><th>Peça</th><th className="r">Qtd.</th><th className="r">Custo</th></tr></thead>
              <tbody>{resultado.pecas.map((x, i) => (
                <tr key={i}><td style={{ fontSize: 12 }}>{x.descricao}</td><td className="r num">{x.unidade === "m2" ? `${dec(x.quantidade, 3)} m²` : x.quantidade}</td><td className="r num">{brl(x.quantidade * x.custo_unitario)}</td></tr>
              ))}</tbody>
            </table></div>
          </details>
        )}
        {!travado && temProjeto && <p style={{ marginBottom: 0 }}><button type="button" className="btn sm" disabled={pend} onClick={desvincular}>Desvincular projeto 3D</button></p>}
      </div>
    </div>
  );
}
