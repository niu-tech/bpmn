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

t('nunca sai do pool', () => {
  const origem = cx(20, 20); const destino = cx(300, 20); const meio = cx(160, 0, 60, 600);
  const ctx = { ...vazio, origem, destino, obstaculos: [meio] };
  const r = melhorRota([{ x: 120, y: 60 }, { x: 300, y: 60 }], ctx);
  // Não há rota limpa sem sair do pool: fica a do bpmn-js (null) ou uma que não sai dele.
  if (r) assert.ok(r.every((p) => p.x > 4 && p.y > 4 && p.x < 1396 && p.y < 596));
});

console.log(`rotas: ${ok} passed, 0 failed`);
