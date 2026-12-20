// Geometria procedural do módulo paramétrico: transforma os parâmetros (medidas, gavetas, portas, prateleiras)
// numa lista de caixas. A mesma lista alimenta o desenho 3D e o cálculo de área/custo, então o que se vê é o que se cobra.
// Medidas em mm, no espaço do módulo: X = largura, Y = altura, Z = profundidade (0 no fundo, cresce para a frente).
import type { Modulo } from "./modelagem3d";

export const ESPESSURA = 18;
export const ESPESSURA_GAVETA = 15;
export const ESPESSURA_FUNDO = 6;
const FOLGA = 2;

export type Papel =
  | "lateral" | "base_tampo" | "fundo" | "prateleira" | "porta" | "frente_gaveta"
  | "lado_gaveta" | "traseira_gaveta" | "fundo_gaveta" | "puxador" | "peca";

// centro (x, y, z) e tamanho (lx, ly, lz) de cada caixa
export type Caixa = { papel: Papel; x: number; y: number; z: number; lx: number; ly: number; lz: number };

// Altura da frente de cada gaveta. Com portas ou prateleiras as gavetas ficam na parte de baixo (até metade do
// módulo); sozinhas ocupam a frente toda, até 300 mm cada (o que sobrar em cima fica como nicho aberto).
export function alturaGaveta(m: Modulo): number {
  if (m.gavetas <= 0) return 0;
  const divide = m.portas > 0 || m.prateleiras > 0;
  return Math.min(divide ? 200 : 300, (divide ? m.altura_mm * 0.5 : m.altura_mm) / m.gavetas);
}

// Vão livre (em Y) onde cabem as prateleiras: acima das gavetas, entre base e tampo
export function vaoPrateleiras(m: Modulo): { de: number; ate: number } {
  return { de: Math.max(ESPESSURA, m.gavetas * alturaGaveta(m)), ate: m.altura_mm - ESPESSURA };
}

export function alturaPorta(m: Modulo): number {
  return m.portas > 0 ? m.altura_mm - m.gavetas * alturaGaveta(m) : 0;
}

// Dobradiças por porta conforme a altura (regra usual de marcenaria)
export function dobradicasPorPorta(alturaMm: number): number {
  return alturaMm <= 900 ? 2 : alturaMm <= 1600 ? 3 : alturaMm <= 2000 ? 4 : 5;
}

export function caixasDe(m: Modulo, comPuxador = false): Caixa[] {
  const L = m.largura_mm, A = m.altura_mm, P = m.profundidade_mm, e = ESPESSURA;
  // peça solta (painel, tampo, pé, ripa): uma chapa só, do tamanho informado
  if (m.forma === "peca") return [{ papel: "peca", x: L / 2, y: A / 2, z: P / 2, lx: L, ly: A, lz: P }];
  const li = L - 2 * e;
  const cx = L / 2;
  const s: Caixa[] = [
    { papel: "lateral", x: e / 2, y: A / 2, z: P / 2, lx: e, ly: A, lz: P },
    { papel: "lateral", x: L - e / 2, y: A / 2, z: P / 2, lx: e, ly: A, lz: P },
    { papel: "base_tampo", x: cx, y: e / 2, z: P / 2, lx: li, ly: e, lz: P },
    { papel: "base_tampo", x: cx, y: A - e / 2, z: P / 2, lx: li, ly: e, lz: P },
    { papel: "fundo", x: cx, y: A / 2, z: ESPESSURA_FUNDO / 2, lx: li, ly: A - 2 * e, lz: ESPESSURA_FUNDO },
  ];

  const hg = alturaGaveta(m);
  const eg = ESPESSURA_GAVETA;
  for (let i = 0; i < m.gavetas; i++) {
    const y0 = i * hg;
    s.push({ papel: "frente_gaveta", x: cx, y: y0 + hg / 2, z: P + e / 2, lx: L - 2 * FOLGA, ly: hg - 2 * FOLGA, lz: e });
    const larg = li - 26, prof = P - 50, alt = Math.max(hg - 60, 40), yc = y0 + 30 + alt / 2;
    s.push({ papel: "lado_gaveta", x: e + 13 + eg / 2, y: yc, z: 50 + prof / 2, lx: eg, ly: alt, lz: prof });
    s.push({ papel: "lado_gaveta", x: L - e - 13 - eg / 2, y: yc, z: 50 + prof / 2, lx: eg, ly: alt, lz: prof });
    s.push({ papel: "traseira_gaveta", x: cx, y: yc, z: 50 + eg / 2, lx: larg - 2 * eg, ly: alt, lz: eg });
    s.push({ papel: "fundo_gaveta", x: cx, y: y0 + 30 + ESPESSURA_FUNDO / 2, z: 50 + prof / 2, lx: larg, ly: ESPESSURA_FUNDO, lz: prof });
    if (comPuxador) s.push({ papel: "puxador", x: cx, y: y0 + hg / 2, z: P + e + 10, lx: Math.min(160, L * 0.4), ly: 12, lz: 20 });
  }

  const hp = alturaPorta(m);
  if (m.portas > 0) {
    const y0 = A - hp, lp = L / m.portas;
    // puxador perto de 1 m do chão, dentro da porta
    const yPux = Math.min(Math.max(1000 - m.elevacao_mm, y0 + 100), A - 100);
    for (let j = 0; j < m.portas; j++) {
      s.push({ papel: "porta", x: lp * j + lp / 2, y: y0 + hp / 2, z: P + e / 2, lx: lp - 2 * FOLGA, ly: hp - 2 * FOLGA, lz: e });
      if (comPuxador) {
        const xPux = j % 2 === 0 ? lp * (j + 1) - 40 : lp * j + 40;
        s.push({ papel: "puxador", x: xPux, y: yPux, z: P + e + 10, lx: 12, ly: Math.min(160, hp * 0.4), lz: 20 });
      }
    }
  }

  const vao = vaoPrateleiras(m);
  for (let k = 0; k < m.prateleiras; k++) {
    const y = vao.de + ((k + 1) * (vao.ate - vao.de)) / (m.prateleiras + 1);
    s.push({ papel: "prateleira", x: cx, y, z: ESPESSURA_FUNDO + (P - 26) / 2, lx: li, ly: e, lz: P - 26 });
  }
  return s;
}

const CORES: Record<string, string> = {
  branco: "#F2F1EC", preto: "#2A2A2C", cinza: "#9A9C9E", grafite: "#4A4D52", amadeirado: "#B08A5B", "off-white": "#E9E4D8",
  areia: "#D8C7A8", fendi: "#B8A690", verde: "#6E8B6A", azul: "#5B7896", inox: "#B9BCC0", dourado: "#C9A24B",
  champanhe: "#D9C8A0", bronze: "#8A6A44", transparente: "#DDE7EA",
  carvalho: "#C9A77A", "freijó": "#A97B4F", nogueira: "#6B4A33",
};
// Cores oferecidas no editor 3D (a chave é o que fica salvo na cena)
export const PALETA_MOVEL: [string, string][] = [
  ["branco", "Branco"], ["off-white", "Off-white"], ["areia", "Areia"], ["fendi", "Fendi"], ["cinza", "Cinza"], ["grafite", "Grafite"], ["preto", "Preto"],
  ["carvalho", "Carvalho"], ["freijó", "Freijó"], ["nogueira", "Nogueira"], ["verde", "Verde"], ["azul", "Azul"],
];
export const PALETA_PUXADOR: [string, string][] = [
  ["preto", "Preto"], ["grafite", "Grafite"], ["inox", "Inox"], ["branco", "Branco"], ["dourado", "Dourado"], ["champanhe", "Champanhe"], ["bronze", "Bronze"],
];
const HEX = /^#[0-9a-f]{6}$/i;
// Aceita uma cor da paleta (pelo nome) ou uma cor livre em hexadecimal; qualquer outra coisa vira "sem cor escolhida"
export function corValida(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const c = v.trim().toLowerCase();
  return HEX.test(c) || c in CORES ? c : null;
}
// Nome de cor (do cadastro de produtos ou da paleta) ou hexadecimal → cor do desenho. Sem cor usa um tom neutro de MDF.
export function corHex(cor: string | null | undefined, padrao = "#D9D2C3"): string {
  const c = (cor ?? "").trim().toLowerCase();
  return HEX.test(c) ? c : CORES[c] ?? padrao;
}
