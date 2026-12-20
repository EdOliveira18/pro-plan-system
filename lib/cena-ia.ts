// IA que monta o 3D a partir do desenho do projeto: instrução enviada ao modelo e a conversão da resposta
// numa cena válida. Parte pura (sem rede), usada pelo servidor e coberta por teste.
import { MODELOS, TIPOS_MODULO, LIMITES, MAX_MODULOS, normalizarCena, validarModulo, type Cena, type Modulo, type TipoModulo } from "./modelagem3d.ts";
import { alturaGaveta, vaoPrateleiras, PALETA_MOVEL } from "./cena3d.ts";

export const INSTRUCAO_3D = `Você é um projetista de móveis planejados lendo o material de um projeto: pranchas de caderno técnico
(detalhamento de marcenaria), vistas exportadas de software 3D, plantas, croquis à mão ou fotos de desenho.
Recebe uma ou mais páginas. De cada uma: a página inteira, recortes ampliados dela e, quando o arquivo tem texto,
a lista dos textos com a posição de cada um. Analise o que está desenhado e descreva o móvel de UM ambiente,
indicado pelo usuário, como uma lista de MÓDULOS para ser remontado num editor 3D paramétrico.
O resultado tem que reproduzir o projeto: mesmas divisões, mesmas medidas, mesma posição. Não invente nada que
não esteja desenhado e não simplifique (seis portas iguais são seis módulos, não um).

Existem dois tipos de módulo:
1. CAIXA de marcenaria (armário): corpo com laterais, base, tampo e fundo, que pode ter portas, gavetas e
   prateleiras. tipo: "balcao" (base de cozinha/banheiro/lavanderia), "aereo" (suspenso), "torre" (alto, do chão
   até em cima), "guarda_roupa" (armário alto de quarto/closet), "gaveteiro" (só gavetas), "nicho" (aberto).
2. PEÇA SOLTA, tipo "painel": uma chapa única de MDF em qualquer posição. Use para tudo que não é caixa: painel
   de parede, cabeceira, tampo de mesa ou de bancada em MDF, prateleira solta, pé ou lateral de mesa, saia,
   rodapé, banco feito de chapas, ripa. largura_mm, altura_mm e profundidade_mm são as medidas externas da peça
   NA POSIÇÃO EM QUE ELA FICA: um tampo de mesa de 1400 × 600 com 30 de espessura a 720 do chão é
   largura 1400, altura 30, profundidade 600, elevacao_mm 720; um painel de parede de 2000 × 2700 com 18 de
   espessura é largura 2000, altura 2700, profundidade 18. Portas, gavetas e prateleiras sempre 0.
   Mesa, penteadeira, banco, cabeceira e painel são montados com peças soltas (mais caixas, se tiverem gaveteiro).
   Painel ripado: uma peça para o painel de fundo e uma peça por ripa enquanto couber no limite de módulos;
   se forem ripas demais, modele o fundo, as ripas das pontas e informe em "observacoes" quantas faltaram.

Como ler as medidas:
- Trabalhe na VISTA FRONTAL (elevação). Use a perspectiva e a vista superior para tirar dúvidas, para a
  profundidade e para o afastamento da parede. Com mais de uma página, combine as vistas de todas elas: é o
  mesmo móvel, não some módulos repetidos.
- As cotas vêm na lista de textos com x/y em % da página. Textos na mesma linha (y parecido) logo acima ou abaixo de
  uma fileira formam uma CADEIA de cotas: lidas da esquerda para a direita, são as larguras dos trechos daquela
  fileira, na ordem. Textos marcados [vertical] são cotas de altura; uma cadeia vertical, lida de baixo para cima,
  dá rodapé, corpo do balcão, tampo, vão livre, fileiras suspensas. Sem lista de textos (imagem, croqui, PDF
  escaneado), leia as cotas direto no desenho.
- Converta tudo para milímetros (0,50 m = 500; 85 cm = 850).
- Cotas pequenas numa cadeia (0,02 m, 0,03 m) são folgas, acabamentos laterais ou a espessura do tampo: não viram
  módulo, mas ocupam lugar. Some-as ao calcular o x do módulo seguinte.
- Confira antes de responder: em cada fileira, a soma das larguras + folgas deve dar o comprimento total cotado, e
  elevacao_mm + altura_mm da fileira mais alta deve dar a altura total cotada. Se não fechar, releia as cotas.
- A COTA ESCRITA MANDA. Se mesmo relendo a soma não fechar com o total (acontece: o desenho pode ter cotas
  divergentes), mantenha cada medida exatamente como está escrita na cota dela e avise a divergência em
  "observacoes". Nunca estique, encolha ou arredonde uma medida cotada para fechar uma conta.
- Trecho sem cota própria: meça pela proporção com um vizinho cotado da mesma vista e diga em "observacoes" o que foi
  estimado. Desenho sem cota nenhuma: estime tudo pela proporção com algo de tamanho conhecido (porta, bancada,
  eletrodoméstico, pessoa) e avise. Nunca use medida padrão de mercado no lugar de uma cota que está no desenho.

Como decompor e posicionar:
- Cada corpo separado por uma divisão vertical é um módulo. Cada fileira horizontal (balcões no chão, aéreos, uma
  faixa de portas basculantes ou nichos abaixo dos aéreos) é uma sequência própria de módulos, com elevação própria.
- Uma coluna com porta em cima e gavetas embaixo no mesmo corpo (comum em guarda-roupa) é UM módulo só, com
  portas e gavetas, e a altura da coluna inteira: o editor põe as gavetas embaixo e a porta em cima. Só separe
  em dois módulos empilhados quando forem corpos distintos (com vão, tampo ou recuo entre eles).
- x_mm: distância da ponta ESQUERDA do conjunto todo (o zero da cota total, na vista frontal) até o lado esquerdo do
  módulo. Uma fileira não precisa começar no zero: onde há geladeira, fogão de piso ou vão livre não existe módulo e
  o próximo começa depois dele.
- elevacao_mm: do chão até a base do módulo. Módulo de chão tem elevação 0 e a altura inclui o rodapé. Para os
  suspensos, some as cotas verticais que ficam abaixo dele.
- z_mm: afastamento da parede do fundo até a face de trás do módulo. 0 para o que encosta na parede (o normal).
  Use para o que fica à frente: pé dianteiro de mesa, saia frontal, ilha.
- O editor monta tudo ao longo de UMA parede. Móvel em L ou em U: modele o trecho principal e modele TAMBÉM os
  módulos do retorno (eles entram no custo), rebatidos em linha depois do trecho principal: continue o x a partir
  do fim dele com 100 mm de folga, ponha "(retorno)" no nome e avise em "observacoes". Nunca sobreponha módulos.
- portas: folhas de porta do módulo (de abrir ou basculante; o X tracejado no desenho indica uma folha).
  gavetas: frentes de gaveta. prateleiras: só as desenhadas ou descritas; se o interior não aparece, use 1 para
  balcão e aéreo, 0 para gaveteiro e para faixa baixa (até 350 mm de altura).
- Vão de forno ou micro-ondas embutido é uma caixa própria, com a largura do vão, sem portas, gavetas ou prateleiras.
- cor: o acabamento indicado para aquele módulo, escolhido SÓ desta lista: ${PALETA_MOVEL.map(([k]) => k).join(", ")}.
  Deixe "" se o projeto não disser. "cor_predominante" é a cor da maior parte do móvel.
- nome: curto, como um marceneiro chamaria ("Aéreo 1 porta", "Basculante freijó", "Vão do forno", "Tampo da mesa").

O que NÃO vira módulo (cite em "observacoes"): eletrodomésticos, tampo ou frontão de pedra, cuba, torneira, espelho,
vidro, estofado, palhinha, metalon, rodateto de gesso, iluminação e tudo que não é feito de chapa de MDF.
Se o material mostrar mais de um ambiente ou móvel, descreva SÓ o do ambiente pedido. Se não mostrar o móvel desse
ambiente, devolva "modulos": [] e explique em "observacoes".
No máximo ${MAX_MODULOS} módulos. "observacoes": até 300 caracteres, em português: o que foi estimado e o que ficou de fora.
Responda só com JSON, sem texto em volta, no formato
{"modulos":[{"nome":"","tipo":"balcao","x_mm":0,"elevacao_mm":0,"z_mm":0,"largura_mm":0,"altura_mm":0,"profundidade_mm":0,"portas":0,"gavetas":0,"prateleiras":0,"cor":""}],"cor_predominante":"","observacoes":""}`;

// Quando o nome do ambiente não aparece no texto do arquivo (PDF escaneado, nomes diferentes), a IA olha as
// miniaturas das páginas e diz em quais o ambiente está desenhado.
export const INSTRUCAO_PAGINAS = `Você recebe as páginas de um projeto de móveis planejados em miniatura, na ordem, cada uma antecedida do seu
número e do começo do texto que ela contém (quando há). O usuário informa o nome de um ambiente ou móvel do orçamento.
Diga em quais páginas esse ambiente/móvel está DESENHADO em detalhe (vistas, cotas, perspectiva). O nome no
orçamento pode estar escrito de outro jeito que no projeto: decida pelo que está desenhado e escrito, não por
coincidência exata de nome. Capa, planta geral e páginas de outros ambientes não contam.
Liste no máximo 3 páginas, a mais útil primeiro (a que tem a vista frontal cotada). Se nenhuma servir, devolva lista vazia.
Responda só com JSON: {"paginas":[numeros],"motivo":"até 120 caracteres, em português"}`;

export function paginasDaResposta(dados: unknown, total: number): number[] {
  const lista = Array.isArray((dados as { paginas?: unknown })?.paginas) ? ((dados as { paginas: unknown[] }).paginas) : [];
  return [...new Set(lista.map((n) => Math.round(Number(n))).filter((n) => n >= 1 && n <= total))].slice(0, 3);
}

// A resposta deveria ser JSON puro, mas alguns modelos embrulham em texto ou em bloco de código
export function jsonDaResposta(conteudo: unknown): unknown {
  const t = typeof conteudo === "string" ? conteudo : "";
  try { return JSON.parse(t); } catch { /* tenta achar o objeto dentro do texto */ }
  const de = t.indexOf("{"), ate = t.lastIndexOf("}");
  if (de >= 0 && ate > de) { try { return JSON.parse(t.slice(de, ate + 1)); } catch { /* inválido */ } }
  return {};
}

const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const positivo = (v: unknown, padrao: number) => { const x = Number(v); return isFinite(x) && x > 0 ? x : padrao; };
const contagem = (v: unknown, padrao: number) => { const x = Number(v); return isFinite(x) && x >= 0 ? Math.round(x) : padrao; };

// A IA pode devolver uma montagem impossível (10 gavetas em 40 cm, porta de 1,5 m de largura). Em vez de travar
// o salvamento, ajusta para o mais próximo que dá para fabricar.
function ajustar(m: Modulo): Modulo {
  const r = { ...m };
  if (r.elevacao_mm + r.altura_mm > 3000) r.elevacao_mm = Math.max(0, 3000 - r.altura_mm);
  if (r.forma === "peca") return r;
  if (r.portas > 0) r.portas = Math.min(LIMITES.portas[1], Math.max(1, Math.floor(r.largura_mm / 150)), Math.max(r.portas, Math.ceil(r.largura_mm / 750)));
  while (r.gavetas > 0 && alturaGaveta(r) < 100) r.gavetas--;
  const apertado = () => { const v = vaoPrateleiras(r); return (v.ate - v.de) / (r.prateleiras + 1) < 100; };
  while (r.prateleiras > 0 && apertado()) r.prateleiras--;
  if (validarModulo(r).length) r.portas = 0;
  return r;
}

export function cenaDaIA(dados: unknown): { cena: Cena; observacoes: string } {
  const d = objeto(dados);
  const brutos = (Array.isArray(d.modulos) ? d.modulos : []).map(objeto).filter((b) => Object.keys(b).length).slice(0, MAX_MODULOS);
  const preparados = brutos.map((b, i) => {
    const tipo = (TIPOS_MODULO as string[]).includes(String(b.tipo)) ? (b.tipo as TipoModulo) : "balcao";
    const base = MODELOS[tipo];
    return {
      id: `ia-${i + 1}`, nome: String(b.nome ?? "").trim() || `${base.nome} ${i + 1}`,
      x_mm: contagem(b.x_mm, 0), elevacao_mm: contagem(b.elevacao_mm, base.elevacao_mm),
      largura_mm: positivo(b.largura_mm, base.largura_mm), altura_mm: positivo(b.altura_mm, base.altura_mm), profundidade_mm: positivo(b.profundidade_mm, base.profundidade_mm),
      portas: contagem(b.portas, base.portas), gavetas: contagem(b.gavetas, base.gavetas), prateleiras: contagem(b.prateleiras, base.prateleiras),
      z_mm: contagem(b.z_mm, 0), forma: base.forma, cor: b.cor,
    };
  });
  // sem posição (tudo em 0): enfileira cada fileira (chão / suspensos) da esquerda para a direita
  for (const suspenso of [false, true]) {
    const fileira = preparados.filter((m) => !m.forma && m.elevacao_mm > 0 === suspenso);
    if (fileira.length > 1 && fileira.every((m) => m.x_mm === 0)) {
      let x = 0;
      for (const m of fileira) { m.x_mm = x; x += m.largura_mm; }
    }
  }
  const cena = normalizarCena({ padroes: { cor: d.cor_predominante }, modulos: preparados });
  // a cor do projeto é a predominante; sem ela, a mais usada entre os módulos
  if (!cena.padroes.cor) {
    const usadas = new Map<string, number>();
    for (const m of cena.modulos) if (m.cor) usadas.set(m.cor, (usadas.get(m.cor) ?? 0) + 1);
    cena.padroes.cor = [...usadas.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }
  cena.modulos = cena.modulos.map(ajustar).map((m) => (m.cor === cena.padroes.cor ? { ...m, cor: null } : m));
  return { cena, observacoes: String(d.observacoes ?? "").trim().slice(0, 400) };
}

const simples = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const VAZIAS = new Set(["de", "da", "do", "das", "dos", "e", "com", "para", "the"]);

// Em quais páginas do caderno está o ambiente, da mais provável para a menos (1 = primeira página).
// O nome inteiro em sequência (como no carimbo da prancha) vale muito mais que palavras soltas: os números das
// vistas ("01", "02") aparecem em toda página e confundiriam "Dormitório 01" com "Dormitório 02".
export function localizarPaginas(textosDasPaginas: string[], nomeAmbiente: string): { paginas: number[]; certeza: boolean } {
  const palavras = [...new Set(simples(nomeAmbiente).split(/[^a-z0-9]+/).filter((p) => p.length >= 2 && !VAZIAS.has(p)))];
  if (!palavras.length) return { paginas: [], certeza: false };
  const frase = ` ${palavras.join(" ")} `;
  const pontuadas: { pagina: number; pontos: number }[] = [];
  textosDasPaginas.forEach((texto, i) => {
    const t = ` ${simples(texto).replace(/[^a-z0-9]+/g, " ").split(" ").filter((p) => p && !VAZIAS.has(p)).join(" ")} `;
    const achadas = palavras.filter((p) => t.includes(` ${p} `));
    if (!achadas.length) return;
    const pontos = (t.includes(frase) ? 100 : 0) + (achadas.length === palavras.length ? 25 : 0) + achadas.length * 10;
    pontuadas.push({ pagina: i + 1, pontos });
  });
  const melhor = Math.max(0, ...pontuadas.map((p) => p.pontos));
  // só as páginas do mesmo nível da melhor: nome completo em sequência > todas as palavras > algumas
  const nivel = melhor >= 100 ? 100 : melhor >= 25 + palavras.length * 10 ? 25 + palavras.length * 10 : 1;
  const paginas = pontuadas.filter((p) => p.pontos >= nivel).sort((a, b) => b.pontos - a.pontos || a.pagina - b.pagina).map((p) => p.pagina);
  // certeza = alguma página cita todas as palavras do nome; abaixo disso é palpite e vale perguntar à IA
  return { paginas, certeza: nivel > 1 };
}
export const paginasDoAmbiente = (textosDasPaginas: string[], nomeAmbiente: string): number[] => localizarPaginas(textosDasPaginas, nomeAmbiente).paginas;

export const paginaDoAmbiente = (textosDasPaginas: string[], nomeAmbiente: string): number => paginasDoAmbiente(textosDasPaginas, nomeAmbiente)[0] ?? 0;
