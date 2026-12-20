// Só no navegador: abre o PDF/imagem do projeto e prepara a página para a IA de visão.
// O modelo reduz cada imagem para ~768 px no lado menor, e nessa resolução as cotas de uma prancha A3 somem.
// Por isso a página vai inteira (para a IA entender o conjunto) e também em quatro recortes ampliados (para ler as medidas).

const LADO_PAGINA = 3200;
const LIMITE_ENVIO = 3_300_000; // o servidor recusa acima de 4 MB no total

const jpeg = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((ok, erro) => c.toBlob((b) => (b ? ok(b) : erro(new Error("Falha ao gerar a imagem."))), "image/jpeg", q));

function recorte(origem: HTMLCanvasElement, x: number, y: number, w: number, h: number, ladoMax: number): HTMLCanvasElement {
  const escala = Math.min(1, ladoMax / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * escala);
  c.height = Math.round(h * escala);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(origem, x, y, w, h, 0, 0, c.width, c.height);
  return c;
}

export type PdfAberto = {
  paginas: number;
  texto: (n: number) => Promise<string>;
  textoComPosicao: (n: number) => Promise<string>; // um texto por linha, com o centro em % da página (para a IA ligar cada cota ao desenho)
  desenhar: (n: number, lado?: number) => Promise<HTMLCanvasElement>; // lado = maior lado em pixels (padrão: resolução para leitura)
};

export async function abrirPdf(dados: ArrayBuffer): Promise<PdfAberto> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: dados }).promise;
  return {
    paginas: doc.numPages,
    async texto(n) {
      const tc = await (await doc.getPage(n)).getTextContent();
      return tc.items.map((it: any) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join("");
    },
    async textoComPosicao(n) {
      const pg = await doc.getPage(n);
      const vp = pg.getViewport({ scale: 1 });
      const tc = await pg.getTextContent();
      const itens = tc.items.flatMap((it: any) => {
        const str = "str" in it ? String(it.str).replace(/\s+/g, " ").trim() : "";
        if (!str) return [];
        const [a, b, , , e, f] = it.transform as number[];
        const comprimento = Math.hypot(a, b) || 1;
        // centro do texto: a origem fica no começo da linha de base
        const [x, y] = vp.convertToViewportPoint(e + (a / comprimento) * (it.width / 2), f + (b / comprimento) * (it.width / 2));
        return [{ x: (x / vp.width) * 100, y: (y / vp.height) * 100, vertical: Math.abs(b) > Math.abs(a), str }];
      });
      itens.sort((p, q) => (Math.abs(p.y - q.y) > 0.6 ? p.y - q.y : p.x - q.x));
      return itens.slice(0, 500).map((i) => `x=${i.x.toFixed(1)} y=${i.y.toFixed(1)}${i.vertical ? " [vertical]" : ""}: ${i.str}`).join("\n");
    },
    async desenhar(n, lado = LADO_PAGINA) {
      const pg = await doc.getPage(n);
      const base = pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: lado / Math.max(base.width, base.height) });
      const c = document.createElement("canvas");
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: ctx, viewport: vp }).promise;
      return c;
    },
  };
}

export async function imagemEmCanvas(f: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(f);
  const escala = Math.min(1, LADO_PAGINA / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * escala);
  c.height = Math.round(bmp.height * escala);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

export const previa = (pagina: HTMLCanvasElement) => jpeg(recorte(pagina, 0, 0, pagina.width, pagina.height, 1400), 0.8);

// miniatura para a IA reconhecer de que ambiente é a página
export const miniatura = (pagina: HTMLCanvasElement) => jpeg(recorte(pagina, 0, 0, pagina.width, pagina.height, 640), 0.6);

// Para cada página: [inteira, canto sup. esquerdo, sup. direito, inf. esquerdo, inf. direito]. Os recortes se
// sobrepõem um pouco para nenhuma cota ficar cortada ao meio; imagem pequena (print) vai só inteira.
// Tudo junto tem que caber no envio: baixa a qualidade e, em último caso, manda as páginas extras sem recortes.
export async function imagensParaIA(paginas: HTMLCanvasElement[]): Promise<Blob[][]> {
  const partes = paginas.map((pagina) => {
    const W = pagina.width, H = pagina.height;
    const lista = [recorte(pagina, 0, 0, W, H, 1600)];
    if (Math.min(W, H) >= 1400) {
      const w = Math.round(W * 0.56), h = Math.round(H * 0.56);
      for (const [x, y] of [[0, 0], [W - w, 0], [0, H - h], [W - w, H - h]]) lista.push(recorte(pagina, x, y, w, h, 1900));
    }
    return lista;
  });
  const gerar = (q: number, recortesNasExtras: boolean) =>
    Promise.all(partes.map((lista, i) => Promise.all((recortesNasExtras || i === 0 ? lista : lista.slice(0, 1)).map((c) => jpeg(c, q)))));
  const peso = (grupos: Blob[][]) => grupos.flat().reduce((s, b) => s + b.size, 0);
  let grupos: Blob[][] = [];
  for (const [q, extras] of [[0.82, true], [0.62, true], [0.45, true], [0.6, false], [0.4, false]] as const) {
    grupos = await gerar(q, extras);
    if (peso(grupos) <= LIMITE_ENVIO) break;
  }
  return grupos;
}
