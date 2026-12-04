// A rota que desvia (D4), sem bpmn-js. Os três casos são os do juiz de 2026-12-04.
import assert from 'node:assert/strict';
import { custo, cruza, limpar, melhorRota, quantoJunto } from '../rotas.js';

const cx = (x, y, width = 100, height = 80) => ({ x, y, width, height });
const pool = cx(0, 0, 1400, 600);
const vazio = { obstaculos: [], rotulos: [], setas: [], pool };
let ok = 0;
const t = (nome, fn) => { fn(); ok++; console.log(`  ✔ ${nome}`); };

t('limpar tira ponto repetido e ponto no meio de reta', () => {
  assert.deepEqual(limpar([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 9 }]),
    [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 9 }]);
});

t('rota limpa nao muda: a do bpmn-js fica', () => {
  const origem = cx(100, 100); const destino = cx(300, 100);
  const base = [{ x: 200, y: 140 }, { x: 300, y: 140 }];
  assert.equal(melhorRota(base, { ...vazio, origem, destino }), null);
});

t('a volta de um laco que atravessa a caixa do meio passa por fora', () => {
  // Revisar (500) -> gateway (700) ... e a volta Ajustar (700,300) -> Revisar passando pelo gateway.
  const destino = cx(500, 100); const gateway = cx(700, 115, 50, 50); const origem = cx(900, 100);
  const base = [{ x: 900, y: 140 }, { x: 600, y: 140 }];
  const ctx = { ...vazio, origem, destino, obstaculos: [gateway] };
  const r = melhorRota(base, ctx);
  assert.ok(r, 'nao achou rota melhor');
  assert.ok(!r.slice(1).some((p, i) => cruza(r[i], p, gateway)), JSON.stringify(r));
  assert.ok(custo(r, ctx) < 300);
});

t('duas saidas do mesmo lado nao correm pela mesma linha', () => {
  const gateway = cx(200, 300, 50, 50);
  const a = cx(400, 100); const b = cx(400, 450);
  // A primeira saída já existe: sobe pelo topo do gateway até a altura de A.
  const primeira = [{ x: 225, y: 300 }, { x: 225, y: 140 }, { x: 400, y: 140 }];
  // A segunda, como o bpmn-js faria se B estivesse acima também: pelo mesmo topo.
  const b2 = cx(400, 200);
  const base = [{ x: 225, y: 300 }, { x: 225, y: 240 }, { x: 400, y: 240 }];
  const ctx = { ...vazio, origem: gateway, destino: b2, setas: [primeira], obstaculos: [a, b] };
  assert.ok(custo(base, ctx) >= 300, 'o caso de teste nao tem defeito');
  const r = melhorRota(base, ctx);
  assert.ok(r && custo(r, ctx) < 300, JSON.stringify(r));
});

t('saidas do gateway com topo e esquerda ocupados: dividir o toco da saida, nao 255 px de linha', () => {
  // Corridas 2 e 3 de 04/12: "Mudanca nova?" recebe por cima e pela esquerda; "Abrir" ja sai pela
  // direita. Direita longa, baixo (o proprio nome) e topo (a seta que entra) custavam 300 cada, e
  // o empate ia para a mais curta: as duas saidas juntas ate x=1450.
  const p = cx(150, -5, 4800, 540);
  const gw = cx(1145, 280, 50, 50); const abrir = cx(1400, 80); const retomar = cx(1540, 80);
  const nomeDoGw = cx(1137, 337, 66, 14);
  const entraPorCima = [{ x: 610, y: 280 }, { x: 610, y: 260 }, { x: 1170, y: 260 }, { x: 1170, y: 280 }];
  const entraPelaEsquerda = [{ x: 940, y: 305 }, { x: 1145, y: 305 }];
  const paraAbrir = [{ x: 1195, y: 305 }, { x: 1450, y: 305 }, { x: 1450, y: 160 }];
  const base = [{ x: 1195, y: 305 }, { x: 1590, y: 305 }, { x: 1590, y: 160 }];
  const ctx = { ...vazio, pool: p, origem: gw, destino: retomar, obstaculos: [abrir], rotulos: [nomeDoGw],
    setas: [entraPorCima, entraPelaEsquerda, paraAbrir] };
  const r = melhorRota(base, ctx);
  assert.ok(r, 'ficou a rota que corre junto');
  const juntoDeAbrir = r.slice(1).reduce((t, b2, i) => t + paraAbrir.slice(1).reduce((u, q, j) => u + quantoJunto(r[i], b2, paraAbrir[j], q), 0), 0);
  assert.ok(juntoDeAbrir <= 25, `ainda corre ${juntoDeAbrir} px junto: ${JSON.stringify(r)}`);
  assert.ok(!r.slice(1).some((b2, i) => cruza(r[i], b2, nomeDoGw)), `cruza o nome do gateway: ${JSON.stringify(r)}`);
});

t('as respostas de uma decisao saem por pontas diferentes do losango', () => {
  // Corrida 3 de 04/12, "Todas as tarefas foram concluidas?": o "Sim" ja sobe pelo topo ate
  // Validar; a volta "Nao" para Implementar pedia o mesmo topo e os dois rotulos se amontoavam.
  const gw = cx(700, 387, 65, 65); const validar = cx(1000, 185); const implementar = cx(400, 189);
  const registrar = cx(500, 380); const topo = { x: 733, y: 387 };
  const sim = [topo, { x: 733, y: 225 }, { x: 1000, y: 225 }];
  const chegada = [{ x: 600, y: 420 }, { x: 700, y: 420 }];
  const base = [topo, { x: 733, y: 375 }, { x: 450, y: 375 }, { x: 450, y: 269 }];
  const ctx = { ...vazio, origem: gw, destino: implementar, obstaculos: [validar, registrar], setas: [sim, chegada] };
  const r = melhorRota(base, ctx);
  assert.ok(r, 'ficou saindo do mesmo ponto que o Sim');
  assert.ok(![topo, chegada[1]].some((p) => Math.abs(p.x - r[0].x) < 4 && Math.abs(p.y - r[0].y) < 4), JSON.stringify(r));
});

t('o nome da propria decisao nao segura a resposta na ponta ja usada', () => {
  // Corrida 6 de 04/12, "Mudanca nova?": entra pela esquerda e por cima, o "Sim" ja sai pela
  // direita e a ponta de baixo tem a pergunta. O nome sai da frente depois; a resposta, nao.
  const gw = cx(700, 377, 65, 65); const retomar = cx(1100, 185); const abrir = cx(950, 185);
  const direita = { x: 765, y: 410 }; const nome = cx(700, 447, 66, 14);
  const sim = [direita, { x: 1000, y: 410 }, { x: 1000, y: 265 }];
  const entradas = [[{ x: 500, y: 410 }, { x: 700, y: 410 }], [{ x: 200, y: 365 }, { x: 733, y: 365 }, { x: 733, y: 377 }]];
  const base = [direita, { x: 790, y: 410 }, { x: 790, y: 470 }, { x: 1150, y: 470 }, { x: 1150, y: 265 }];
  const ctx = { ...vazio, origem: gw, destino: retomar, obstaculos: [abrir], rotulosMoveis: [nome], setas: [sim, ...entradas] };
  const r = melhorRota(base, ctx);
  assert.ok(r && Math.abs(r[0].y - 442) < 4, `nao saiu pela ponta de baixo: ${JSON.stringify(r)}`);
});

t('a volta nao corre rente ao topo das caixas', () => {
  // Corrida 6 de 04/12: "Todas concluidas? Nao -> Implementar" pela linha do topo das caixas
  // (y = 90), chegando no meio do topo de lado; "Retomar -> Implementar" igual, do outro lado.
  const implementar = cx(302, 90); const registrar = cx(612, 285); const gw = cx(927, 105, 50, 50);
  const base = [{ x: 952, y: 105 }, { x: 952, y: 90 }, { x: 352, y: 90 }];
  const ctx = { ...vazio, origem: gw, destino: implementar, obstaculos: [registrar], retas: [implementar, registrar] };
  assert.ok(custo(base, ctx) >= 300, 'o caso de teste nao tem defeito');
  const r = melhorRota(base, ctx);
  assert.ok(r && custo(r, ctx) < 300, JSON.stringify(r));
});

t('cruzar uma seta perto ganha de dar a volta no diagrama inteiro', () => {
  // Corridas 14 e 17 de 04/12: "Cadastrar" logo abaixo de "E uma mudanca nova?", com as pontas de
  // baixo, esquerda e direita do losango tomadas; a seta dava 2.400 px de volta por x = 150.
  const gw = cx(845, 95, 50, 50); const cadastrar = cx(840, 305); const receber = cx(260, 80);
  const setas = [
    [{ x: 600, y: 320 }, { x: 600, y: 120 }, { x: 845, y: 120 }], // Sim que chega pela esquerda
    [{ x: 895, y: 120 }, { x: 1110, y: 120 }], // Sim que sai pela direita
    [{ x: 870, y: 145 }, { x: 870, y: 230 }, { x: 1300, y: 230 }], // Nao que sai por baixo
  ];
  const base = [{ x: 890, y: 385 }, { x: 890, y: 410 }, { x: 150, y: 410 }, { x: 150, y: 80 }, { x: 870, y: 80 }, { x: 870, y: 95 }];
  const ctx = { ...vazio, origem: cadastrar, destino: gw, obstaculos: [receber], retas: [receber, cadastrar], setas };
  const r = melhorRota(base, ctx);
  const tamanho = (w) => w.slice(1).reduce((s, p, i) => s + Math.abs(p.x - w[i].x) + Math.abs(p.y - w[i].y), 0);
  assert.ok(r && tamanho(r) < 800, `${r && tamanho(r)} px: ${JSON.stringify(r)}`);
});

t('nunca sai do pool', () => {
  const origem = cx(20, 20); const destino = cx(300, 20); const meio = cx(160, 0, 60, 600);
  const ctx = { ...vazio, origem, destino, obstaculos: [meio] };
  const r = melhorRota([{ x: 120, y: 60 }, { x: 300, y: 60 }], ctx);
  // Não há rota limpa sem sair do pool: fica a do bpmn-js (null) ou uma que não sai dele.
  if (r) assert.ok(r.every((p) => p.x > 4 && p.y > 4 && p.x < 1396 && p.y < 596));
});

console.log(`rotas: ${ok} passed, 0 failed`);
