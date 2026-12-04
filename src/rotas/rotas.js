/**
 * A ROTA DE UMA SETA que não passa por cima de nada (D4 de `draw-the-process-as-it-was-described`).
 *
 * Geometria pura, sem bpmn-js: caixas `{x, y, width, height}` e pontos `{x, y}`. Quem chama é o
 * traçador do modelador (`index.js`), e só quando a rota do bpmn-js tem defeito.
 *
 * ⚠ Medido no juiz de 2026-12-04: 12 de 13 defeitos eram setas — a volta de um laço atravessando
 * o gateway, duas saídas do mesmo gateway subindo pela mesma linha, duas chegadas no mesmo ponto.
 *
 * ponytail: força bruta sobre candidatas em "L/Z" com um canal (~2 mil por seta, poucos ms num
 * processo de aula). Roteador de verdade (A* numa grade) se um diagrama grande ficar lento.
 */

const FOLGA = 20;
const DIRECAO = { r: [1, 0], l: [-1, 0], t: [0, -1], b: [0, 1] };

/**
 * Pesos: defeito domina; entre rotas limpas, menos dobras e menos caminho.
 * ⚠ `px` era 0,01: cruzar UMA seta (40) valia 4.000 px de volta, e "Cadastrar → É uma mudança
 * nova?", com a decisão logo acima, dava a volta no diagrama inteiro (corridas 14 e 17 de 04/12,
 * as "voltas longas" do dono). A 0,05, cruzar uma seta vale 800 px, e uma rota limpa de 2.500 px
 * ainda fica abaixo do limiar de defeito (250).
 */
const PESO = { atravessa: 1000, rotulo: 300, sobrepoe: 300, mesmaPorta: 250, rotuloMovel: 100, rente: 300, foraDoPool: 5000, cruzaSeta: 40, dobra: 10, px: 0.05 };

export const meioDoLado = (c, lado) => ({
  r: { x: c.x + c.width, y: c.y + c.height / 2 },
  l: { x: c.x, y: c.y + c.height / 2 },
  t: { x: c.x + c.width / 2, y: c.y },
  b: { x: c.x + c.width / 2, y: c.y + c.height },
})[lado];

const fora = (p, lado, d = FOLGA) => ({ x: p.x + DIRECAO[lado][0] * d, y: p.y + DIRECAO[lado][1] * d });
const encolher = (c, m) => ({ x: c.x + m, y: c.y + m, width: c.width - 2 * m, height: c.height - 2 * m });

/** Tira pontos repetidos e pontos no meio de uma reta. */
export function limpar(pontos) {
  const out = [];
  for (const p of pontos) {
    const q = { x: Math.round(p.x), y: Math.round(p.y) };
    const a = out.at(-1);
    if (a && a.x === q.x && a.y === q.y) continue;
    const b = out.at(-2);
    if (a && b && ((b.x === a.x && a.x === q.x) || (b.y === a.y && a.y === q.y))) out[out.length - 1] = q;
    else out.push(q);
  }
  return out;
}

/** O segmento a→b entra na caixa? Reto por conta; diagonal por amostra (o bpmn-js quase não faz). */
export function cruza(a, b, c) {
  const dentro = (p) => p.x > c.x && p.x < c.x + c.width && p.y > c.y && p.y < c.y + c.height;
  if (a.y === b.y) {
    return a.y > c.y && a.y < c.y + c.height && Math.max(a.x, b.x) > c.x && Math.min(a.x, b.x) < c.x + c.width;
  }
  if (a.x === b.x) {
    return a.x > c.x && a.x < c.x + c.width && Math.max(a.y, b.y) > c.y && Math.min(a.y, b.y) < c.y + c.height;
  }
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4);
  for (let i = 0; i <= n; i++) if (dentro({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n })) return true;
  return false;
}

/**
 * O segmento a→b corre pela BORDA da caixa (até 2 px dela, mais de 10 px junto): a seta vira
 * contorno. Corrida 6 de 04/12: as duas voltas para "Implementar" pelo topo das caixas.
 */
export function rente(a, b, c) {
  const junto = (p, q, ini, fim) => Math.min(Math.max(p, q), fim) - Math.max(Math.min(p, q), ini) > 10;
  if (a.y === b.y) return (Math.abs(a.y - c.y) <= 2 || Math.abs(a.y - c.y - c.height) <= 2) && junto(a.x, b.x, c.x, c.x + c.width);
  if (a.x === b.x) return (Math.abs(a.x - c.x) <= 2 || Math.abs(a.x - c.x - c.width) <= 2) && junto(a.y, b.y, c.y, c.y + c.height);
  return false;
}

/** Quantos px dois segmentos correm na mesma reta, um por cima do outro (0 se não correm). */
export function quantoJunto(a, b, c, d) {
  const sobra = (p1, p2, q1, q2) => Math.min(Math.max(p1, p2), Math.max(q1, q2)) - Math.max(Math.min(p1, p2), Math.min(q1, q2));
  if (a.y === b.y && c.y === d.y && Math.abs(a.y - c.y) < 4) return Math.max(0, sobra(a.x, b.x, c.x, d.x));
  if (a.x === b.x && c.x === d.x && Math.abs(a.x - c.x) < 4) return Math.max(0, sobra(a.y, b.y, c.y, d.y));
  return 0;
}

const trechos = (pts) => pts.slice(1).map((p, i) => [pts[i], p]);
const perto = (p, q) => p && q && Math.abs(p.x - q.x) < 4 && Math.abs(p.y - q.y) < 4;

/** Um trecho de pé e outro deitado se cruzam no meio dos dois (ponta com ponta não conta). */
function cruzam([a, b], [c, d]) {
  const [v, h] = a.x === b.x && c.y === d.y ? [[a, b], [c, d]] : c.x === d.x && a.y === b.y ? [[c, d], [a, b]] : [];
  if (!v) return false;
  const x = v[0].x; const y = h[0].y;
  return x > Math.min(h[0].x, h[1].x) + 1 && x < Math.max(h[0].x, h[1].x) - 1
    && y > Math.min(v[0].y, v[1].y) + 1 && y < Math.max(v[0].y, v[1].y) - 1;
}

/**
 * O custo de uma rota no desenho. `ctx`: `obstaculos` (caixas de quem não é ponta), `rotulos`,
 * `rotulosMoveis` (o nome das pontas), `retas` (as caixas de lado reto, pontas incluídas), `setas` (os pontos das outras setas), `pool` (caixa ou null), `origem` e `destino`.
 */
export function custo(pontos, ctx) {
  const ts = trechos(pontos);
  let c = 0;
  for (const o of ctx.obstaculos) if (ts.some(([a, b]) => cruza(a, b, encolher(o, 3)))) c += PESO.atravessa;
  // A rota que dá a volta POR DENTRO da própria ponta: só os trechos do meio contam.
  for (const ponta of [ctx.origem, ctx.destino]) {
    if (ponta && ts.slice(1, -1).some(([a, b]) => cruza(a, b, encolher(ponta, 3)))) c += PESO.atravessa;
  }
  for (const r of ctx.rotulos) if (ts.some(([a, b]) => cruza(a, b, r))) c += PESO.rotulo;
  // Só caixa de lado reto (tarefa): a borda do losango e do círculo não passa por ali.
  for (const r of ctx.retas ?? []) if (ts.some(([a, b]) => rente(a, b, r))) c += PESO.rente;
  // O nome das PONTAS (a pergunta embaixo do losango) sai da frente depois (`NomeForaDaSeta`): passar
  // por ele custa menos que duas respostas no mesmo ponto. Era o que segurava "Mudança nova?" (04/12).
  for (const r of ctx.rotulosMoveis ?? []) if (ts.some(([a, b]) => cruza(a, b, r))) c += PESO.rotuloMovel;
  /**
   * Correr junto custa pelo COMPRIMENTO: 255 px lado a lado é pior que passar pelo nome do gateway
   * (corridas 2 e 3 de 04/12, todas as saídas empatavam em 300 e ganhava a mais curta). E duas
   * saídas do MESMO ponto dividem o toco da saída sem custo: é o desenho normal de uma decisão.
   */
  for (const s of ctx.setas) {
    const outros = trechos(s);
    /**
     * Duas setas no MESMO ponto da forma: as respostas "Sim" e "Não" saindo juntas do vértice do
     * losango, com os rótulos amontoados ("os sim e não confusos", dono, 04/12; o juiz achou em
     * todas as corridas). Saída em cima de uma chegada confunde do mesmo jeito.
     */
    if (perto(s[0], pontos[0]) || perto(s.at(-1), pontos[0])) c += PESO.mesmaPorta;
    for (const t of ts) for (const o of outros) if (cruzam(t, o)) c += PESO.cruzaSeta;
    const junto = ts.reduce((t, [a, b]) => t + outros.reduce((u, [p, q]) => u + quantoJunto(a, b, p, q), 0), 0);
    const mesmaSaida = s[0] && pontos[0] && s[0].x === pontos[0].x && s[0].y === pontos[0].y;
    if (junto > (mesmaSaida ? FOLGA + 2 : 12)) c += PESO.sobrepoe + junto;
  }
  if (ctx.pool && pontos.some((p) => !(p.x > ctx.pool.x + 4 && p.x < ctx.pool.x + ctx.pool.width - 4
    && p.y > ctx.pool.y + 4 && p.y < ctx.pool.y + ctx.pool.height - 4))) c += PESO.foraDoPool;
  c += Math.max(0, pontos.length - 2) * PESO.dobra;
  for (const [a, b] of ts) c += (Math.abs(b.x - a.x) + Math.abs(b.y - a.y)) * PESO.px;
  return c;
}

/** Rotas em "L/Z": sai por um lado, anda num canal (uma linha ou coluna livre) e entra por outro. */
export function candidatas(ctx) {
  const { origem, destino } = ctx;
  const caixas = [origem, destino, ...ctx.obstaculos];
  const ys = caixas.flatMap((c) => [c.y - FOLGA, c.y + c.height + FOLGA]);
  const xs = caixas.flatMap((c) => [c.x - FOLGA, c.x + c.width + FOLGA]);
  const out = [];
  for (const so of ['r', 't', 'b', 'l']) {
    for (const sd of ['l', 't', 'b', 'r']) {
      const p0 = meioDoLado(origem, so);
      const p1 = fora(p0, so);
      const q0 = meioDoLado(destino, sd);
      const q1 = fora(q0, sd);
      for (const y of [p1.y, q1.y, ...ys]) out.push([p0, p1, { x: p1.x, y }, { x: q1.x, y }, q1, q0]);
      for (const x of [p1.x, q1.x, ...xs]) out.push([p0, p1, { x, y: p1.y }, { x, y: q1.y }, q1, q0]);
    }
  }
  return out.map(limpar);
}

/**
 * A rota a usar no lugar da do bpmn-js, ou `null` para ficar com ela. Só troca quando a do
 * bpmn-js tem defeito E a nova é melhor: a rota que já está limpa não muda de cara.
 */
/** A rota tem defeito (o mesmo limiar em que `melhorRota` aceita procurar outra). */
export const temDefeito = (pontos, ctx) => custo(pontos, ctx) >= PESO.mesmaPorta;

export function melhorRota(base, ctx) {
  const atual = custo(base, ctx);
  if (atual < PESO.mesmaPorta) return null;
  let melhor = null;
  let menor = atual;
  for (const r of candidatas(ctx)) {
    const v = custo(r, ctx);
    if (v < menor) { menor = v; melhor = r; }
  }
  return melhor;
}
