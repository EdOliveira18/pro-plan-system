// node --experimental-strip-types --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularOlhinho, type Config } from "../lib/olhinho.ts";
import { lerPromob } from "../lib/promob.ts";
import { custoHoraDe } from "../lib/formato.ts";
import { casarMaterial } from "../lib/materiais-calculo.ts";
import { gerarPecas, normalizarCena, validarModulo, validarCena, novoModulo, sugerirTipo, TIPOS_MODULO, type Modulo, type Cena, type ProdutoRef } from "../lib/modelagem3d.ts";
import { caixasDe, alturaGaveta, corHex } from "../lib/cena3d.ts";
import { cenaDaIA, paginaDoAmbiente, paginasDoAmbiente, localizarPaginas, paginasDaResposta, jsonDaResposta } from "../lib/cena-ia.ts";

const cfg: Config = {
  pontuacao_minima: 2.6, frete_pct: 15, comissao_loja_pct: 3, montagem_pct: 6, impostos_pct: 4.44, outros_pct: 1.1, boleto_pct: 1.2,
  taxas_cartao: { "1": 2.4, "10": 9.1 },
};
const amb = [{ custo_fabrica: 9543.14, pontuacao: 3 }, { custo_fabrica: 9093.66, pontuacao: 3 }];

test("olhinho à vista sem RT: VPL igual à proposta", () => {
  const r = calcularOlhinho(amb, { desconto_pct: 0, forma_pagamento: "avista", parcelas: 1, rt_pct: 0 }, cfg);
  assert.equal(r.custoFabrica, 18636.8);
  assert.equal(r.valorProposta, 55910.4);
  assert.equal(r.vpl, 55910.4);
  assert.equal(r.travado, false);
  assert.ok(Math.abs(r.lucro - (r.vpl - r.custoTotal)) < 0.01);
});

test("olhinho cartão 10x com RT 10% desconta taxa e parceiro", () => {
  const r = calcularOlhinho(amb, { desconto_pct: 0, forma_pagamento: "cartao", parcelas: 10, rt_pct: 10 }, cfg);
  assert.equal(r.taxaPagamento, Math.round(55910.4 * 0.091 * 100) / 100);
  const esperadoVpl = (55910.4 - 55910.4 * 0.091) * 0.9;
  assert.ok(Math.abs(r.vpl - esperadoVpl) < 0.02);
});

test("trava com desconto que derruba a pontuação abaixo do mínimo", () => {
  const r = calcularOlhinho(amb, { desconto_pct: 20, forma_pagamento: "avista", parcelas: 1, rt_pct: 0 }, cfg);
  assert.ok(Math.abs(r.pontuacaoMedia - 2.4) < 1e-9);
  assert.equal(r.travado, true);
});

test("Promob XML: ambientes com peças e quantidades", () => {
  const xml = `<?xml version="1.0"?><PROJECT><AMBIENTS>
    <AMBIENT DESCRIPTION="Cozinha"><ITEM DESCRIPTION="Balcão 1800" QUANTITY="1" PRICE="2140,50"/><ITEM DESCRIPTION="Aéreo 900" QUANTITY="2" PRICE="612.30"/></AMBIENT>
    <AMBIENT DESCRIPTION="Escritório"><ITEM DESCRIPTION="Bancada" QUANTITY="1" PRICE="1830.40"/></AMBIENT>
  </AMBIENTS></PROJECT>`;
  const r = lerPromob(xml, "projeto.xml");
  assert.equal(r.length, 2);
  assert.equal(r[0].nome, "Cozinha");
  assert.equal(r[0].custo_fabrica, 3365.1);
  assert.equal(r[0].pecas.length, 2);
  assert.equal(r[1].custo_fabrica, 1830.4);
});

test("Promob TXT com cabeçalho e formato brasileiro", () => {
  const txt = "Ambiente;Descrição;Qtd;Custo\nCozinha;Balcão;1;2.140,50\nCozinha;Aéreo;2;612,30\nSala;Painel TV;1;980,00";
  const r = lerPromob(txt, "lista.txt");
  assert.deepEqual(r.map((a) => [a.nome, a.custo_fabrica]), [["Cozinha", 3365.1], ["Sala", 980]]);
});

import { lerOFX } from "../lib/banco/ofx.ts";
import { conciliar } from "../lib/banco/conciliar.ts";

test("OFX 1.x SGML com saldo e várias transações", () => {
  const ofx = `OFXHEADER:100
DATA:OFXSGML

<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL
<BANKACCTFROM><BANKID>0341<BRANCHID>1234<ACCTID>56789-0<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20261001<DTEND>20261010
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261005120000[-3:BRT]<TRNAMT>5591.04<FITID>A1<MEMO>PIX RECEBIDO CAROLINA</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261006<TRNAMT>-18636,80<FITID>A2<NAME>TED FABRICA SUDATI</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261007<TRNAMT>-12.90<MEMO>TARIFA &amp; PACOTE</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>48210.33<DTASOF>20261010</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  const r = lerOFX(ofx);
  assert.equal(r.banco, "0341");
  assert.equal(r.conta, "56789-0");
  assert.equal(r.saldo, 48210.33);
  assert.equal(r.transacoes.length, 3);
  assert.deepEqual(r.transacoes[0], { fitid: "A1", data: "2026-10-05", valor: 5591.04, descricao: "PIX RECEBIDO CAROLINA" });
  assert.equal(r.transacoes[1].valor, -18636.8);
  assert.equal(r.transacoes[2].descricao, "TARIFA & PACOTE");
  assert.ok(r.transacoes[2].fitid.length > 0);
});

test("OFX 2.x XML", () => {
  const xml = `<?xml version="1.0"?><OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>260</BANKID><ACCTID>111</ACCTID></BANKACCTFROM><BANKTRANLIST>
  <STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261003</DTPOSTED><TRNAMT>100.50</TRNAMT><FITID>X9</FITID><MEMO>Recebimento</MEMO></STMTTRN>
  </BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  const r = lerOFX(xml);
  assert.equal(r.banco, "260");
  assert.deepEqual(r.transacoes, [{ fitid: "X9", data: "2026-10-03", valor: 100.5, descricao: "Recebimento" }]);
});

test("conciliação: valor igual e data próxima; ambíguo fica pendente; sinal diferente não casa", () => {
  const movs = [
    { id: "m1", data: "2026-10-05", valor: 5591.04 },
    { id: "m2", data: "2026-10-06", valor: -18636.8 },
    { id: "m3", data: "2026-10-10", valor: 1000 },
    { id: "m4", data: "2026-10-12", valor: -500 },
  ];
  const prev = [
    { id: "p1", data: "2026-10-04", valor: 5591.04 },
    { id: "p2", data: "2026-10-01", valor: -18636.8 },
    { id: "p3a", data: "2026-10-08", valor: 1000 },
    { id: "p3b", data: "2026-10-12", valor: 1000 },
    { id: "p4", data: "2026-10-12", valor: 500 },
  ];
  const r = conciliar(movs, prev);
  assert.equal(r.get("m1"), "p1");
  assert.equal(r.get("m2"), "p2");
  assert.equal(r.has("m3"), false); // dois candidatos a 2 dias
  assert.equal(r.has("m4"), false); // sinal oposto
});

import forge from "node-forge";
import { cnpjValido, formatarCNPJ } from "../lib/cnpj.ts";
import { lerCertificadoA1 } from "../lib/certificado.ts";

test("CNPJ: valida dígitos e formata", () => {
  assert.equal(cnpjValido("11.222.333/0001-81"), true);
  assert.equal(cnpjValido("11.222.333/0001-82"), false);
  assert.equal(cnpjValido("00000000000000"), false);
  assert.equal(formatarCNPJ("11222333000181"), "11.222.333/0001-81");
});

test("Certificado A1: lê titular, CNPJ e validade; recusa senha errada", () => {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date("2026-01-01");
  cert.validity.notAfter = new Date("2027-01-01");
  const attrs = [{ name: "commonName", value: "LOJA TESTE PLANEJADOS LTDA:11222333000181" }];
  cert.setSubject(attrs); cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], "senha123", { algorithm: "3des" });
  const der = forge.asn1.toDer(p12).getBytes();
  const bytes = Uint8Array.from(der, (c) => c.charCodeAt(0));
  const info = lerCertificadoA1(bytes, "senha123");
  assert.equal(info.titular, "LOJA TESTE PLANEJADOS LTDA");
  assert.equal(info.cnpj, "11222333000181");
  assert.equal(info.validoAte.toISOString().slice(0, 10), "2027-01-01");
  assert.throws(() => lerCertificadoA1(bytes, "errada"), /senha/);
});

import { lerNFe } from "../lib/nfe-xml.ts";
test("lê XML de NF-e de compra com dois itens", () => {
  const xml = `<?xml version="1.0"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe35261012345678000199550010000012341000012345" versao="4.00">
  <ide><serie>1</serie><nNF>1234</nNF><dhEmi>2026-10-05T10:00:00-03:00</dhEmi></ide>
  <emit><CNPJ>12345678000199</CNPJ><xNome>DURATEX SA</xNome><xFant>Duratex</xFant></emit><dest><CNPJ>11222333000181</CNPJ></dest>
  <det nItem="1"><prod><cProd>MDF18BR</cProd><xProd>MDF BRANCO 18MM</xProd><NCM>44111310</NCM><CFOP>5101</CFOP><uCom>CH</uCom><qCom>10.0000</qCom><vUnCom>220.00</vUnCom><vProd>2200.00</vProd></prod></det>
  <det nItem="2"><prod><cProd>DOB35</cProd><xProd>DOBRADICA 35MM</xProd><NCM>83021000</NCM><CFOP>5102</CFOP><uCom>un</uCom><qCom>50</qCom><vUnCom>4.5</vUnCom><vProd>225.00</vProd></prod></det>
  <total><ICMSTot><vNF>2425.00</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`;
  const n = lerNFe(xml);
  assert.equal(n.chave, "35261012345678000199550010000012341000012345");
  assert.equal(n.numero, "1234");
  assert.equal(n.emitenteNome, "Duratex");
  assert.equal(n.valor, 2425);
  assert.equal(n.itens.length, 2);
  assert.equal(n.itens[1].unidade, "UN");
  assert.equal(n.itens[0].quantidade, 10);
  assert.equal(n.emissao, "2026-10-05");
});

test("NF-e sem chave no XML ganha chave de emitente, série e número", () => {
  const xml = `<NFe><infNFe><ide><serie>2</serie><nNF>77</nNF></ide><emit><CNPJ>12345678000199</CNPJ><xNome>X</xNome></emit><total><ICMSTot><vNF>10</vNF></ICMSTot></total></infNFe></NFe>`;
  assert.equal(lerNFe(xml).chave, "SEM-CHAVE-12345678000199-2-77");
});

import { hojeISO, somaDias, mesAtual } from "../lib/tempo.ts";
test("datas seguem Brasília: 23h30 de Brasília ainda é o mesmo dia, mesmo já sendo amanhã em UTC", () => {
  assert.equal(hojeISO(new Date("2026-10-11T02:30:00Z")), "2026-10-10");
  assert.equal(hojeISO(new Date("2026-10-11T03:30:00Z")), "2026-10-11");
  assert.equal(somaDias("2026-01-31", 1), "2026-02-01");
  assert.equal(somaDias("2026-03-01", -1), "2026-02-28");
  const m = mesAtual();
  assert.ok(m.de.endsWith("-01") && m.ate >= m.de);
});

import { lerValor, pontuacaoDe } from "../lib/formato.ts";
test("lerValor aceita o jeito que o vendedor digita", () => {
  assert.equal(lerValor("R$ 20.000,00"), 20000);
  assert.equal(lerValor("20.000"), 20000);
  assert.equal(lerValor("20000,5"), 20000.5);
  assert.equal(lerValor("20000.50"), 20000.5);
  assert.equal(lerValor("1.234.567,89"), 1234567.89);
  assert.equal(lerValor(""), 0);
});

test("pontuacaoDe: custo × pontuação bate no centavo mesmo quando a divisão não é exata", () => {
  // 25500.75 / 20000 cai exatamente em ,5 na 6ª casa — com 6 casas region o Math.round
  // arredondava para cima e a volta (custo × pontuação) dava 25500.76, um centavo a mais.
  const pts = pontuacaoDe(25500.75, 20000);
  assert.equal(Math.round(20000 * pts * 100) / 100, 25500.75);
  // custo "feio" (não múltiplo de 2 ou 5): a divisão nem é uma dízima finita.
  const pts2 = pontuacaoDe(25500.75, 7000);
  assert.equal(Math.round(7000 * pts2 * 100) / 100, 25500.75);
});

test("custoHoraDe: custos fixos ÷ capacidade produtiva; sem capacidade cadastrada fica 0", () => {
  assert.equal(custoHoraDe(10560, 528), 20);
  assert.equal(custoHoraDe(10560, 0), 0);
  assert.equal(custoHoraDe(0, 528), 0);
});

test("casarMaterial: acha o produto com mais palavras em comum; sem palavra em comum fica sem custo", () => {
  const catalogo = [
    { id: "1", busca: ["mdf", "guararapes", "freijo"], custo_unitario: 180 },
    { id: "2", busca: ["mdf", "guararapes", "areia"], custo_unitario: 165 },
    { id: "3", busca: ["puxador", "cava"], custo_unitario: 12 },
  ];
  assert.deepEqual(casarMaterial("MDF Guararapes Freijó", catalogo), { produto_id: "1", custo_unitario: 180 });
  assert.deepEqual(casarMaterial("Puxador cava dourado", catalogo), { produto_id: "3", custo_unitario: 12 });
  assert.equal(casarMaterial("Dobradiça de amortecimento", catalogo), null);
});

const MAT = "11111111-1111-1111-1111-111111111111", MAT2 = "22222222-2222-2222-2222-222222222222";
const PUX = "33333333-3333-3333-3333-333333333333", DOB = "44444444-4444-4444-4444-444444444444", COR = "55555555-5555-5555-5555-555555555555";
const catalogo3d = new Map<string, ProdutoRef>([
  [MAT, { id: MAT, nome: "MDF Branco", custo_unitario: 100 }], [MAT2, { id: MAT2, nome: "MDF Freijó", custo_unitario: 200 }],
  [PUX, { id: PUX, nome: "Puxador", custo_unitario: 10 }], [DOB, { id: DOB, nome: "Dobradiça", custo_unitario: 5 }], [COR, { id: COR, nome: "Corrediça", custo_unitario: 30 }],
]);
const modulo3d = (m: Partial<Modulo>): Modulo => ({ id: "a", nome: "Armário", x_mm: 0, elevacao_mm: 0, largura_mm: 800, altura_mm: 2200, profundidade_mm: 550, prateleiras: 0, gavetas: 0, portas: 2, material_id: null, cor: null, ...m });
const cena3d = (modulos: Modulo[], padroes = {}): Cena => ({ padroes: { material_id: MAT, puxador_id: PUX, dobradica_id: DOB, corredica_id: COR, cor: null, cor_puxador: null, ...padroes }, modulos });

test("3D: custo do armário sai da área real dos painéis + contagem de ferragens", () => {
  const r = gerarPecas(cena3d([modulo3d({})]), catalogo3d);
  // laterais 2×2200×550 = 2,42 · base/tampo 2×764×550 = 0,84 · fundo 764×2164 = 1,653 · portas 2×396×2196 = 1,739
  assert.equal(r.areaM2, 6.652);
  // 665,20 de MDF + 2 puxadores (20) + 10 dobradiças (porta de 2,2 m leva 5 cada = 50)
  assert.equal(r.custo, 735.2);
  assert.deepEqual(r.faltando, []);
  // a soma das linhas que vão pro banco bate com o custo do ambiente
  assert.equal(Math.round(r.pecas.reduce((s, p) => s + p.quantidade * p.custo_unitario, 0) * 100) / 100, r.custo);
});

test("3D: gaveteiro conta corrediças e puxadores; sem ferragem escolhida avisa e não cobra", () => {
  const gaveteiro = modulo3d({ largura_mm: 600, altura_mm: 800, profundidade_mm: 500, gavetas: 4, portas: 0 });
  assert.equal(alturaGaveta(gaveteiro), 200);
  const r = gerarPecas(cena3d([gaveteiro]), catalogo3d);
  const linha = (inicio: string) => r.pecas.find((p) => p.descricao.startsWith(inicio));
  assert.equal(linha("Corrediça")?.quantidade, 4);
  assert.equal(linha("Puxador")?.quantidade, 4);
  assert.equal(linha("Dobradiça"), undefined);
  const sem = gerarPecas(cena3d([gaveteiro], { corredica_id: null }), catalogo3d);
  assert.deepEqual(sem.faltando, ["corrediça"]);
  assert.equal(sem.custo, Math.round((r.custo - 120) * 100) / 100);
});

test("3D: material do módulo vale mais que o padrão do projeto; trocar o padrão muda todos os outros", () => {
  const dois = [modulo3d({ id: "a" }), modulo3d({ id: "b", x_mm: 800, material_id: MAT2 })];
  const base = gerarPecas(cena3d([dois[0]]), catalogo3d).custo;        // 735,20, sendo 665,20 de MDF a R$ 100
  assert.equal(gerarPecas(cena3d(dois), catalogo3d).custo, Math.round((base * 2 + 665.2) * 100) / 100); // o 2º paga o dobro no MDF
  assert.equal(gerarPecas(cena3d(dois, { material_id: MAT2 }), catalogo3d).custo, Math.round((base * 2 + 665.2 * 2) * 100) / 100);
});

test("3D: validação barra montagem impossível", () => {
  assert.equal(validarModulo(modulo3d({})).length, 0);
  assert.match(validarModulo(modulo3d({ altura_mm: 400, gavetas: 8, portas: 0 }))[0], /gavetas/);
  assert.match(validarModulo(modulo3d({ largura_mm: 1600, portas: 1 }))[0], /porta/);
  assert.match(validarModulo(modulo3d({ altura_mm: 600, prateleiras: 10 }))[0], /prateleira/);
});

test("3D: normalizarCena prende números nos limites e descarta ids inválidos", () => {
  const c = normalizarCena({ padroes: { material_id: "'; drop table", puxador_id: PUX }, modulos: [{ largura_mm: -5, altura_mm: "abc", gavetas: 99, portas: 2.7, material_id: 12 }, null, "x"] });
  assert.equal(c.padroes.material_id, null);
  assert.equal(c.padroes.puxador_id, PUX);
  assert.equal(c.modulos.length, 1);
  assert.deepEqual([c.modulos[0].largura_mm, c.modulos[0].altura_mm, c.modulos[0].gavetas, c.modulos[0].portas, c.modulos[0].material_id], [150, 150, 8, 3, null]);
  assert.equal(normalizarCena({ modulos: Array.from({ length: 100 }, () => ({})) }).modulos.length, 40);
  assert.deepEqual(normalizarCena(null), { padroes: { material_id: null, puxador_id: null, dobradica_id: null, corredica_id: null, cor: null, cor_puxador: null }, modulos: [] });
});

test("3D: nenhuma peça da caixa sai fora das medidas do módulo", () => {
  const m = modulo3d({ prateleiras: 4, gavetas: 3 });
  for (const c of caixasDe(m, true)) {
    assert.ok(c.x - c.lx / 2 >= -0.01 && c.x + c.lx / 2 <= m.largura_mm + 0.01, `${c.papel} fora na largura`);
    assert.ok(c.y - c.ly / 2 >= -0.01 && c.y + c.ly / 2 <= m.altura_mm + 0.01, `${c.papel} fora na altura`);
    assert.ok(c.z - c.lz / 2 >= -0.01, `${c.papel} atravessa o fundo`);
    assert.ok(c.lx > 0 && c.ly > 0 && c.lz > 0, `${c.papel} com medida zerada`);
  }
});

test("3D: cor é só visual: aceita paleta ou hexadecimal, descarta o resto e não muda o custo", () => {
  const c = normalizarCena({ padroes: { cor: "Freijó", cor_puxador: "#C0FFEE" }, modulos: [{ cor: "grafite" }, { cor: "red; drop" }, { cor: 7 }] });
  assert.deepEqual([c.padroes.cor, c.padroes.cor_puxador, c.modulos[0].cor, c.modulos[1].cor, c.modulos[2].cor], ["freijó", "#c0ffee", "grafite", null, null]);
  assert.equal(corHex("Grafite"), "#4A4D52");
  assert.equal(corHex("#123abc"), "#123abc");
  assert.equal(corHex("cor que não existe"), "#D9D2C3");
  const semCor = gerarPecas(cena3d([modulo3d({})]), catalogo3d).custo;
  assert.equal(gerarPecas(cena3d([modulo3d({ cor: "preto" })], { cor: "nogueira" }), catalogo3d).custo, semCor);
});

test("3D: o modelo inicial segue o ambiente (cozinha não começa com guarda-roupa) e todo modelo é fabricável", () => {
  assert.equal(sugerirTipo("Cozinha - Bancada"), "balcao");
  assert.equal(sugerirTipo("Cozinha - Ilha"), "balcao");
  assert.equal(sugerirTipo("Área Gourmet"), "balcao");
  assert.equal(sugerirTipo("WC Suíte Máster"), "balcao");
  assert.equal(sugerirTipo("Cozinha - Aéreo"), "aereo");
  assert.equal(sugerirTipo("Dormitório 01 - Armário"), "guarda_roupa");
  assert.equal(sugerirTipo("Closet"), "guarda_roupa");
  assert.equal(sugerirTipo("Escritório - Armário"), "guarda_roupa");
  assert.equal(sugerirTipo("Brinquedoteca"), "nicho");
  assert.equal(sugerirTipo("Oratório"), null);
  for (const t of TIPOS_MODULO) {
    const m = novoModulo("x", [], t);
    assert.deepEqual(validarModulo(m), [], `modelo ${t} inválido`);
    assert.deepEqual(normalizarCena({ modulos: [m] }).modulos[0], m, `modelo ${t} fora dos limites`);
  }
  const base = novoModulo("a", [], "balcao");
  const aereo = novoModulo("b", [base], "aereo");
  assert.deepEqual([aereo.x_mm, aereo.elevacao_mm, aereo.nome], [0, 1500, "Aéreo 2"]); // sobre o balcão, não ao lado
  assert.equal(novoModulo("c", [base, aereo], "torre").x_mm, 800);                        // no chão, depois do balcão
});

test("IA 3D: a resposta da IA vira uma cena válida, mesmo com montagem impossível ou campos faltando", () => {
  const { cena, observacoes } = cenaDaIA({
    cor_predominante: "Branco", observacoes: "Profundidade do aéreo estimada.",
    modulos: [
      { nome: "Balcão pia", tipo: "balcao", x_mm: 0, largura_mm: 1200, altura_mm: 870, profundidade_mm: 560, portas: 1, gavetas: 0, prateleiras: 1, cor: "branco" },
      { nome: "Gaveteiro", tipo: "gaveteiro", x_mm: 1200, largura_mm: 600, altura_mm: 870, profundidade_mm: 560, portas: 0, gavetas: 12, prateleiras: 0, cor: "freijó" },
      { tipo: "aereo", largura_mm: 1800, altura_mm: 700, portas: 3, cor: "roxo" },
      "lixo", null,
    ],
  });
  assert.equal(observacoes, "Profundidade do aéreo estimada.");
  assert.equal(cena.modulos.length, 3);
  assert.equal(cena.padroes.cor, "branco");
  assert.deepEqual(validarCena(cena), []);                       // nada que impeça salvar
  assert.equal(cena.modulos[0].portas, 2);                        // 1 porta de 1,20 m não existe: vira 2
  assert.equal(cena.modulos[0].cor, null);                        // igual à do projeto: herda
  assert.ok(cena.modulos[1].gavetas >= 1 && cena.modulos[1].gavetas <= 8);
  assert.equal(cena.modulos[1].cor, "freijó");
  assert.deepEqual([cena.modulos[2].elevacao_mm, cena.modulos[2].profundidade_mm, cena.modulos[2].cor, cena.modulos[2].nome], [1500, 350, null, "Aéreo 3"]); // faltou: usa o padrão do tipo
  assert.deepEqual(cenaDaIA("resposta quebrada").cena.modulos, []);
  // sem posição nenhuma, enfileira da esquerda para a direita
  const fila = cenaDaIA({ modulos: [{ tipo: "balcao", largura_mm: 800 }, { tipo: "balcao", largura_mm: 600 }, { tipo: "torre", largura_mm: 600 }] }).cena.modulos;
  assert.deepEqual(fila.map((m) => m.x_mm), [0, 800, 1400]);
});

test("IA 3D: acha a página do ambiente pelo nome, ignorando acento e caixa", () => {
  const paginas = ["CAPA DETALHAMENTO DE MOVELARIA", "PLANTA BAIXA COZINHA LAVANDERIA", "COZINHA - ILHA vista frontal 1200", "Cozinha — bancada\nVISTA FRONTAL 3200 870 bancada", "SUÍTE MÁSTER: CABECEIRA"];
  assert.equal(paginaDoAmbiente(paginas, "Cozinha - Bancada"), 4);
  assert.equal(paginaDoAmbiente(paginas, "Cozinha - Ilha"), 3);
  assert.equal(paginaDoAmbiente(paginas, "Suíte Máster: Cabeceira"), 5);
  assert.equal(paginaDoAmbiente(paginas, "Oratório"), 0);
  assert.equal(paginaDoAmbiente([], "Cozinha"), 0);
  // "01"/"02" aparecem em toda prancha como número de vista: vale o nome em sequência, e o ambiente pode ter várias páginas
  const dorm = ["MOVELARIA | DORMITÓRIO 01 - ARMÁRIO vista 01 vista 02 vista 03", "MOVELARIA | DORMITÓRIO 02 - ARMÁRIO vista 01", "MOVELARIA | DORMITÓRIO 02 - ARMÁRIO vista 01 vista 02"];
  assert.deepEqual(paginasDoAmbiente(dorm, "Dormitório 02 - Armário"), [2, 3]);
  assert.deepEqual(paginasDoAmbiente(dorm, "Dormitório 01 - Armário"), [1]);
});

test("IA 3D: aproveita o JSON mesmo quando a resposta vem embrulhada em texto", () => {
  assert.deepEqual(jsonDaResposta('{"modulos":[]}'), { modulos: [] });
  assert.deepEqual(jsonDaResposta('Aqui está:\n```json\n{"modulos":[{"nome":"A"}]}\n```'), { modulos: [{ nome: "A" }] });
  assert.deepEqual(jsonDaResposta("não consegui"), {});
  assert.deepEqual(jsonDaResposta(undefined), {});
});

test("3D: peça solta (painel, tampo, pé) é uma chapa só, cobrada pela maior face, e pode ficar afastada da parede", () => {
  const cena = normalizarCena({ padroes: { material_id: "11111111-1111-1111-1111-111111111111" }, modulos: [
    { id: "t", nome: "Tampo da mesa", forma: "peca", largura_mm: 1400, altura_mm: 30, profundidade_mm: 600, elevacao_mm: 720, portas: 3, gavetas: 2, prateleiras: 5 },
    { id: "p", nome: "Pé", forma: "peca", largura_mm: 30, altura_mm: 720, profundidade_mm: 600, z_mm: 100 },
    { id: "c", nome: "Caixa", largura_mm: 10, altura_mm: 10, profundidade_mm: 10 },
  ] });
  const [tampo, pe, caixa] = cena.modulos;
  assert.deepEqual([tampo.forma, tampo.altura_mm, tampo.portas, tampo.gavetas, tampo.prateleiras], ["peca", 30, 0, 0, 0]); // fina, sem portas
  assert.equal(pe.z_mm, 100);
  assert.deepEqual([caixa.forma, caixa.largura_mm, caixa.z_mm], [undefined, 150, undefined]);                              // caixa continua com o mínimo de armário
  assert.equal(caixasDe(tampo).length, 1);
  assert.deepEqual(validarCena(cena), []);
  const mat = new Map([["11111111-1111-1111-1111-111111111111", { id: "11111111-1111-1111-1111-111111111111", nome: "MDF", custo_unitario: 100 }]]);
  const so = gerarPecas({ ...cena, modulos: [tampo, pe] }, mat);
  assert.equal(so.areaM2, 1.272);              // 1,4×0,6 + 0,72×0,6
  assert.equal(so.custo, 127.2);
  assert.equal(so.pecas.length, 2);            // sem ferragens
});

test("IA 3D: mesa e painel vêm como peças soltas; página pela IA só aceita número válido", () => {
  const { cena } = cenaDaIA({ modulos: [
    { nome: "Tampo", tipo: "painel", x_mm: 0, elevacao_mm: 720, z_mm: 0, largura_mm: 1400, altura_mm: 30, profundidade_mm: 600, portas: 2 },
    { nome: "Pé frontal", tipo: "painel", x_mm: 0, elevacao_mm: 0, z_mm: 570, largura_mm: 30, altura_mm: 720, profundidade_mm: 30 },
    { nome: "Gaveteiro", tipo: "gaveteiro", x_mm: 900, largura_mm: 450, altura_mm: 720, profundidade_mm: 550, gavetas: 3 },
  ] });
  assert.deepEqual(cena.modulos.map((m) => m.forma), ["peca", "peca", undefined]);
  assert.deepEqual([cena.modulos[0].portas, cena.modulos[1].z_mm, cena.modulos[1].x_mm, cena.modulos[2].gavetas], [0, 570, 0, 3]);
  assert.deepEqual(validarCena(cena), []);
  assert.deepEqual(paginasDaResposta({ paginas: [12, "11", 0, 99, 12, 5, 6] }, 29), [12, 11, 5]);
  assert.deepEqual(paginasDaResposta("nada", 29), []);
  // nome escrito de outro jeito no arquivo: não há certeza, então a tela pergunta à IA
  const paginas = ["MOVELARIA | LAVANDERIA vista frontal", "MOVELARIA | COZINHA"];
  assert.deepEqual(localizarPaginas(paginas, "Lavanderia"), { paginas: [1], certeza: true });
  assert.deepEqual(localizarPaginas(paginas, "Área de serviço"), { paginas: [], certeza: false });
  assert.equal(localizarPaginas(paginas, "Lavanderia do fundo").certeza, false);
});
