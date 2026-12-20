"use client";
import { useEffect, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/client";
import { abrirPdf, imagemEmCanvas, imagensParaIA, miniatura, previa, type PdfAberto } from "@/lib/pdf-navegador";
import { localizarPaginas } from "@/lib/cena-ia";
import type { Cena } from "@/lib/modelagem3d";
import { montarCenaIA, localizarPaginasIA } from "../../projeto3d-actions";

export type ArquivoProjeto = { id: string; nome: string; url: string; mime: string };
const MAX_PAGINAS = 60;      // páginas lidas do PDF
const MAX_MINIATURAS = 40;   // páginas mostradas à IA para ela achar o ambiente
const MAX_JUNTAS = 3;        // páginas do mesmo ambiente lidas de uma vez
const ehPdf = (nome: string, mime: string) => mime === "application/pdf" || /\.pdf$/i.test(nome);
const lista = (n: number[]) => (n.length > 1 ? `${n.slice(0, -1).join(", ")} e ${n[n.length - 1]}` : String(n[0] ?? ""));

type Guardada = { arquivo: string; cena: Cena; observacoes: string };

// A IA lê o projeto deste ambiente e devolve os módulos. O arquivo vem do que já está guardado no orçamento ou de
// um envio feito aqui (que fica guardado para os outros ambientes). Com o ambiente ainda sem 3D, tudo acontece
// sozinho: abre o arquivo, acha as páginas do ambiente (pelo texto ou perguntando à IA) e monta.
export default function MontarIA(p: {
  orcamentoId: string; empresaId: string; ambiente: { id: string; nome: string }; arquivos: ArquivoProjeto[];
  temModulos: boolean; onCena: (cena: Cena, observacoes: string, recuperada: boolean) => void; onOcupada: (ocupada: boolean) => void;
}) {
  const [fonte, setFonte] = useState(p.arquivos[0]?.id ?? "");
  const [nomeArquivo, setNomeArquivo] = useState("");
  const [paginas, setPaginas] = useState(0);
  const [sugeridas, setSugeridas] = useState<number[]>([]);
  const [achadaPelaIA, setAchadaPelaIA] = useState(false);
  const [escolha, setEscolha] = useState<number[]>([]);
  const [imagem, setImagem] = useState<string | null>(null);
  const [estado, setEstado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const pdf = useRef<PdfAberto | null>(null);
  const folha = useRef<HTMLCanvasElement | null>(null); // imagem solta (arquivo que não é PDF)
  const chave = useRef("");                             // identifica o arquivo aberto
  const enviado = useRef<File | null>(null);            // arquivo escolhido aqui, ainda não guardado no orçamento
  const vez = useRef(0);
  const guarda = `ppt_cena_ia:${p.ambiente.id}`;

  useEffect(() => { p.onOcupada(!!estado); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [estado]);

  async function mostrar(canvas: HTMLCanvasElement) {
    const url = URL.createObjectURL(await previa(canvas));
    setImagem((antiga) => { if (antiga) URL.revokeObjectURL(antiga); return url; });
  }

  // Abre o arquivo e descobre em quais páginas o ambiente está. "montarEmSeguida" já emenda a leitura pela IA.
  async function abrir(obter: () => Promise<Blob>, nome: string, mime: string, id: string, montarEmSeguida: boolean) {
    const minha = ++vez.current;
    const atual = () => minha === vez.current;
    setErro(null);
    setEstado("Abrindo o projeto…");
    setNomeArquivo(nome);
    pdf.current = null; folha.current = null; chave.current = id;
    setPaginas(0); setSugeridas([]); setEscolha([]); setAchadaPelaIA(false);
    let ler: number[] | null = null;
    try {
      const blob = await obter();
      if (ehPdf(nome, mime)) {
        const doc = await abrirPdf(await blob.arrayBuffer());
        const total = Math.min(doc.paginas, MAX_PAGINAS);
        const textos: string[] = [];
        for (let i = 1; i <= total; i++) textos.push(await doc.texto(i));
        if (!atual()) return;
        let { paginas: achadas, certeza } = localizarPaginas(textos, p.ambiente.nome);
        let pelaIA = false;
        if (!certeza && total > 1) {
          // o nome do ambiente não está escrito assim no arquivo (ou o PDF é escaneado): a IA olha as páginas
          setEstado("A IA está procurando este ambiente nas páginas do projeto…");
          const fd = new FormData();
          for (let i = 1; i <= Math.min(total, MAX_MINIATURAS); i++) fd.append("miniatura", await miniatura(await doc.desenhar(i, 640)), `p${i}.jpg`);
          fd.set("textos", JSON.stringify(textos.slice(0, MAX_MINIATURAS).map((t) => t.slice(0, 500))));
          const res = await localizarPaginasIA(p.orcamentoId, p.ambiente.id, fd).catch((e: Error) => ({ ok: false as const, erro: e.message }));
          if (!atual()) return;
          if (!res.ok) console.warn("A IA não localizou as páginas:", res.erro);
          if (res.ok && res.paginas.length) { achadas = res.paginas; pelaIA = true; certeza = true; }
        }
        pdf.current = doc;
        const primeiras = total === 1 ? [1] : achadas.slice(0, MAX_JUNTAS);
        setPaginas(total); setSugeridas(achadas); setAchadaPelaIA(pelaIA); setEscolha(primeiras.length ? primeiras : [1]);
        await mostrar(await doc.desenhar(primeiras[0] ?? 1, 1400));
        if (certeza || total === 1) ler = primeiras;
      } else if (/^image\/(png|jpeg|webp)$/.test(blob.type || mime)) {
        const canvas = await imagemEmCanvas(blob);
        if (!atual()) return;
        folha.current = canvas;
        await mostrar(canvas);
        ler = [];
      } else {
        throw new Error("Formato não aceito. Envie o projeto em PDF, JPG ou PNG.");
      }
    } catch (e) {
      if (!atual()) return;
      setImagem(null);
      setErro((e as Error).message || "Não consegui abrir esse arquivo.");
    }
    if (!atual()) return;
    setEstado(null);
    if (montarEmSeguida && ler) await montar(ler, true);
  }

  const abrirGuardado = (a: ArquivoProjeto, montarEmSeguida: boolean) => abrir(async () => {
    const r = await fetch(a.url);
    if (!r.ok) throw new Error("Não consegui baixar o arquivo do projeto. Recarregue a página e tente de novo.");
    return r.blob();
  }, a.nome, a.mime, a.id, montarEmSeguida);

  // Ambiente ainda sem 3D: recupera a montagem que a IA já fez neste navegador ou, se não houver, monta agora.
  useEffect(() => {
    if (p.temModulos) return;
    let guardada: Guardada | null = null;
    try { guardada = JSON.parse(localStorage.getItem(guarda) ?? "null"); } catch { /* sem montagem guardada */ }
    if (guardada?.cena?.modulos?.length) p.onCena(guardada.cena, guardada.observacoes ?? "", true);
    if (p.arquivos[0]) abrirGuardado(p.arquivos[0], !guardada?.cena?.modulos?.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function escolherPaginas(n: number[]) {
    if (!pdf.current || !n.length) return;
    const minha = ++vez.current;
    setEscolha(n);
    setEstado("Abrindo a página…");
    try {
      const canvas = await pdf.current.desenhar(n[0], 1400);
      if (minha === vez.current) await mostrar(canvas);
    } catch { if (minha === vez.current) setErro("Não consegui abrir essa página."); }
    if (minha === vez.current) setEstado(null);
  }

  // guarda no orçamento o arquivo enviado aqui, para os outros ambientes não precisarem enviar de novo
  async function guardarArquivo(f: File) {
    if (f.size > 50_000_000) return;
    try {
      const sb = supabaseNavegador();
      const { data: { user } } = await sb.auth.getUser();
      const caminho = `${p.empresaId}/orcamentos/${p.orcamentoId}/ia/v1-${Date.now()}-${f.name.replace(/[^\w.\-]/g, "_")}`;
      const up = await sb.storage.from("arquivos").upload(caminho, f, { contentType: f.type || "application/octet-stream" });
      if (up.error) return;
      await sb.from("arquivos").insert({ empresa_id: p.empresaId, orcamento_id: p.orcamentoId, tipo: "planta", nome: f.name, storage_path: caminho, mime: f.type, tamanho: f.size, created_by: user?.id });
    } catch { /* guardar é um extra: se falhar, a montagem já foi feita */ }
  }

  async function montar(numeros: number[], automatico = false) {
    if (!pdf.current && !folha.current) return setErro("Escolha o arquivo do projeto.");
    if (p.temModulos && !automatico && !confirm("Substituir os módulos atuais pelos que a IA montar a partir do projeto?")) return;
    const minha = ++vez.current;
    setErro(null);
    setEstado("A IA está analisando o projeto e montando o 3D. Pode levar de 1 a 3 minutos…");
    try {
      const fd = new FormData();
      const divisao: { numero: number; imagens: number; texto: string }[] = [];
      if (pdf.current) {
        const telas = [];
        for (const n of numeros) telas.push(await pdf.current.desenhar(n));
        const grupos = await imagensParaIA(telas);
        for (const [i, grupo] of grupos.entries()) {
          grupo.forEach((b, k) => fd.append("imagem", b, `p${numeros[i]}-${k}.jpg`));
          divisao.push({ numero: numeros[i], imagens: grupo.length, texto: await pdf.current.textoComPosicao(numeros[i]).catch(() => "") });
        }
      } else {
        const [grupo] = await imagensParaIA([folha.current!]);
        grupo.forEach((b, k) => fd.append("imagem", b, `img-${k}.jpg`));
        divisao.push({ numero: 1, imagens: grupo.length, texto: "" });
      }
      fd.set("paginas", JSON.stringify(divisao));
      const res = await montarCenaIA(p.orcamentoId, p.ambiente.id, fd);
      if (minha !== vez.current) return;
      if (!res.ok) setErro(res.erro);
      else {
        try { localStorage.setItem(guarda, JSON.stringify({ arquivo: chave.current, cena: res.cena, observacoes: res.observacoes } satisfies Guardada)); } catch { /* sem espaço: só não guarda */ }
        p.onCena(res.cena, res.observacoes, false);
        if (enviado.current) { const f = enviado.current; enviado.current = null; guardarArquivo(f); }
      }
    } catch {
      if (minha === vez.current) setErro("Não consegui falar com a IA agora. Tente de novo.");
    }
    if (minha === vez.current) setEstado(null);
  }

  const juntas = sugeridas.slice(0, MAX_JUNTAS);
  const corpo = (
    <div className="grid" style={{ gap: 12, gridTemplateColumns: imagem ? "minmax(0,1fr) minmax(0,1.2fr)" : "1fr" }}>
      <div className="grid" style={{ gap: 10, alignContent: "start" }}>
        <p className="note" style={{ margin: 0 }}>A IA analisa o projeto de <b>{p.ambiente.nome}</b> (PDF, imagem ou croqui) e monta o 3D com as divisões e medidas do desenho. Nada é gravado até você conferir e salvar.</p>
        {erro && <div className="erro" style={{ marginBottom: 0 }}>{erro}</div>}
        {p.arquivos.length > 0 && (
          <label>Arquivo do projeto
            <select value={fonte} disabled={!!estado} onChange={(e) => { setFonte(e.target.value); enviado.current = null; const a = p.arquivos.find((x) => x.id === e.target.value); if (a) abrirGuardado(a, !p.temModulos); }}>
              {p.arquivos.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
              <option value="">Enviar outro arquivo…</option>
            </select>
          </label>
        )}
        {(!p.arquivos.length || fonte === "") && (
          <label>{p.arquivos.length ? "Outro arquivo" : "Arquivo do projeto"} (PDF, JPG ou PNG)
            <input type="file" accept=".pdf,image/png,image/jpeg,image/webp" disabled={!!estado}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) { enviado.current = f; abrir(async () => f, f.name, f.type, `${f.name}:${f.size}`, !p.temModulos); } }} />
          </label>
        )}
        {paginas > 1 && (
          <label>Páginas que a IA vai ler
            <select value={escolha.join(",")} disabled={!!estado} onChange={(e) => escolherPaginas(e.target.value.split(",").map(Number))}>
              {juntas.length > 1 && <option value={juntas.join(",")}>Páginas {lista(juntas)} juntas ({p.ambiente.nome})</option>}
              {Array.from({ length: paginas }, (_, i) => <option key={i} value={String(i + 1)}>Só a página {i + 1}{sugeridas.includes(i + 1) ? ` (${p.ambiente.nome})` : ""}</option>)}
            </select>
            {!sugeridas.length && <span className="note">Não achei este ambiente no arquivo. Escolha a página onde ele está desenhado.</span>}
            {achadaPelaIA && <span className="note">O nome não está escrito assim no arquivo: a IA reconheceu o ambiente pelo desenho.</span>}
          </label>
        )}
        <div><button type="button" className="btn primary" disabled={!!estado || !imagem} onClick={() => montar(escolha)}>{estado ?? (p.temModulos ? "Remontar 3D com IA" : "Montar 3D com IA")}</button></div>
      </div>
      {imagem && <a href={imagem} target="_blank" rel="noopener" title="Abrir a página em tamanho maior" style={{ display: "block", background: "#fff", borderRadius: 9, border: "1px solid var(--line)", overflow: "hidden" }}>
        <img src={imagem} alt={`Página do projeto${nomeArquivo ? ` (${nomeArquivo})` : ""} que será lida pela IA`} style={{ display: "block", width: "100%", maxHeight: 300, objectFit: "contain" }} /></a>}
    </div>
  );

  return p.temModulos ? (
    <details className="panel" onToggle={(e) => {
      // só baixa o arquivo quando a pessoa abre o painel
      const guardado = p.arquivos.find((x) => x.id === fonte);
      if (e.currentTarget.open && !pdf.current && !folha.current && !estado && guardado) abrirGuardado(guardado, false);
    }}>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>Remontar pelo projeto com IA</summary>
      <div style={{ marginTop: 12 }}>{corpo}</div>
    </details>
  ) : (
    <div className="panel"><h2>3D montado pela IA a partir do projeto</h2>{corpo}</div>
  );
}
