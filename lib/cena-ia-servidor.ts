import "server-only";
import { INSTRUCAO_3D, INSTRUCAO_PAGINAS, cenaDaIA, jsonDaResposta, paginasDaResposta } from "./cena-ia";
import type { Cena } from "./modelagem3d";

export type Imagem = { base64: string; mime: string };
export type PaginaIA = { numero: number; imagens: Imagem[]; texto: string };

// Ler um desenho técnico (ligar cada cota ao trecho certo e fechar as somas) pede um modelo com raciocínio.
// Os seguintes ficam de reserva caso a conta não tenha acesso ao primeiro.
const MODELOS = [...new Set([process.env.OPENAI_VISION_MODEL || "gpt-6.2-sol", "gpt-5.5", "gpt-4.1"])];
const comRaciocinio = (modelo: string) => !/^gpt-4/.test(modelo);
const imagem = (i: Imagem, detalhe: "high" | "low") => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.base64}`, detail: detalhe } });

// Uma pergunta à IA com imagens, respondida em JSON. Tenta os modelos em ordem.
async function perguntar(instrucao: string, conteudo: unknown[], esforco: "low" | "high"): Promise<unknown> {
  const chave = process.env.OPENAI_API_KEY;
  if (!chave) throw new Error("A leitura do projeto por IA precisa da OPENAI_API_KEY configurada na Vercel.");
  let ultimoErro = "";
  for (const modelo of MODELOS) {
    let resp: Response;
    try {
      resp = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: modelo, response_format: { type: "json_object" },
          messages: [{ role: "system", content: instrucao }, { role: "user", content: conteudo }],
          // modelo com raciocínio não aceita temperature
          ...(comRaciocinio(modelo) ? { reasoning_effort: esforco } : { temperature: 0 }),
        }),
        signal: AbortSignal.timeout(240_000),
      });
    } catch (erro) {
      ultimoErro = (erro as Error).name === "TimeoutError" ? "a leitura demorou demais" : (erro as Error).message;
      continue;
    }
    const json = await resp.json().catch(() => ({}));
    if (resp.ok) return jsonDaResposta(json.choices?.[0]?.message?.content);
    ultimoErro = json?.error?.message || `HTTP ${resp.status}`;
    if (/credit|billing|quota|insufficient/i.test(ultimoErro)) throw new Error("A conta da OpenAI está sem créditos. Adicione créditos em platform.openai.com e tente de novo.");
    // modelo indisponível nesta conta ou parâmetro recusado: tenta o próximo
    console.warn(`[cena-ia] ${modelo} recusou: ${ultimoErro}`);
  }
  throw new Error(`A IA não conseguiu ler o projeto: ${ultimoErro}`);
}

// Mostra as páginas do ambiente para a IA (cada uma inteira + recortes ampliados + textos com a posição) e recebe os módulos.
export async function montarCenaComIA(e: { ambiente: string; paginas: PaginaIA[] }): Promise<{ cena: Cena; observacoes: string }> {
  if (!e.paginas.some((p) => p.imagens.length)) throw new Error("Envie a página do projeto.");
  const conteudo: unknown[] = [{ type: "text", text: `Ambiente a modelar: "${e.ambiente}". Seguem ${e.paginas.length} página(s) do projeto.` }];
  for (const p of e.paginas) {
    const recortes = p.imagens.length > 1 ? ` e ${p.imagens.length - 1} recortes ampliados dela (nesta ordem: canto superior esquerdo, superior direito, inferior esquerdo, inferior direito)` : "";
    conteudo.push({ type: "text", text: `PÁGINA ${p.numero}: a página inteira${recortes}.` });
    conteudo.push(...p.imagens.map((i) => imagem(i, "high")));
    if (p.texto.trim()) conteudo.push({ type: "text", text: `Textos da página ${p.numero} com a posição do centro de cada um (x = % da largura a partir da esquerda, y = % da altura a partir do topo, sempre da página inteira):\n${p.texto.slice(0, 16_000)}` });
  }
  return cenaDaIA(await perguntar(INSTRUCAO_3D, conteudo, "high"));
}

// Pergunta à IA em quais páginas o ambiente está desenhado, a partir das miniaturas e do começo do texto de cada página.
export async function localizarPaginasComIA(e: { ambiente: string; miniaturas: Imagem[]; textos: string[] }): Promise<number[]> {
  const conteudo: unknown[] = [{ type: "text", text: `Ambiente/móvel procurado: "${e.ambiente}". O arquivo tem ${e.miniaturas.length} página(s).` }];
  e.miniaturas.forEach((m, i) => {
    const texto = (e.textos[i] ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
    conteudo.push({ type: "text", text: `PÁGINA ${i + 1}${texto ? ` (texto: ${texto})` : " (sem texto)"}` });
    conteudo.push(imagem(m, "low"));
  });
  return paginasDaResposta(await perguntar(INSTRUCAO_PAGINAS, conteudo, "low"), e.miniaturas.length);
}
