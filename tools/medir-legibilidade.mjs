import { readFileSync } from 'node:fs';
const c = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const F = c.formas, S = c.setas.filter((s) => s.tipo === 'SequenceFlow');
const by = Object.fromEntries(F.map((f) => [f.id, f]));
const cen = (f) => ({ x: f.caixa.x + f.caixa.w / 2, y: f.caixa.y + f.caixa.h / 2 });
const lanes = F.filter((f) => f.tipo === 'Lane').sort((a, b) => a.caixa.y - b.caixa.y);
const laneOf = (f) => { const p = cen(f); return lanes.findIndex((l) => p.y >= l.caixa.y && p.y <= l.caixa.y + l.caixa.h); };
let contra = 0, saltos = 0, quase = 0, handoff = {};
for (const s of S) {
  const a = by[s.de], b = by[s.para]; if (!a?.caixa || !b?.caixa) continue;
  if (cen(b).x < cen(a).x - 5) contra++;
  const la = laneOf(a), lb = laneOf(b);
  if (Math.abs(la - lb) > 1) saltos++;
  if (la !== lb) { const k = [lanes[la]?.nome, lanes[lb]?.nome].sort().join(' <-> '); handoff[k] = (handoff[k] ?? 0) + 1; }
  if (la === lb) { const dy = Math.abs(cen(a).y - cen(b).y); if (dy > 1 && dy < 15) quase++; }
}
// cruzamentos entre segmentos de setas (polilinhas amostradas)
const segs = (p) => p.slice(1).map((q, i) => [p[i], q]);
const cruza = ([p1, p2], [p3, p4]) => { const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); return d(p1, p2, p3) * d(p1, p2, p4) < 0 && d(p3, p4, p1) * d(p3, p4, p2) < 0; };
let cruz = 0;
for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
  if ([S[i].de, S[i].para].some((x) => [S[j].de, S[j].para].includes(x))) continue;
  if (segs(S[i].pontos).some((a) => segs(S[j].pontos).some((b) => cruza(a, b)))) cruz++;
}
const grau = F.filter((f) => /Gateway|Task|Event/.test(f.tipo)).map((f) => [f.nome, S.filter((s) => s.de === f.id || s.para === f.id).length]).filter(([, g]) => g > 3);
const juncoes = F.filter((f) => /Task/.test(f.tipo) && S.filter((s) => s.para === f.id).length >= 2).map((f) => f.nome);
const ys = lanes.map((l) => [l.nome, [...new Set(F.filter((f) => /Task|Event|Gateway/.test(f.tipo) && laneOf(f) === lanes.indexOf(l)).map((f) => Math.round(cen(f).y)))].length]);
const xs = F.filter((f) => f.caixa && !/Lane|Participant|Collab/.test(f.tipo)); const larg = Math.max(...xs.map((f) => f.caixa.x + f.caixa.w)) - Math.min(...xs.map((f) => f.caixa.x));
console.log({ setas: S.length, contraMao: contra, saltosDeRaia: saltos, quaseAlinhados: quase, cruzamentos: cruz, handoff, grauAlto: grau, juncoesImplicitas: juncoes, alturasDistintasPorRaia: ys, larguraPx: larg, inicioSemNome: F.filter((f) => f.tipo === 'StartEvent' && !f.nome).length });
