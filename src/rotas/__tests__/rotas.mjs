// A rota que desvia (D4), sem bpmn-js. Os três casos são os do juiz de 2026-12-04.
import assert from 'node:assert/strict';
import { custo, cruza, limpar, melhorRota, naBorda, quantoJunto, trocarPontas } from '../rotas.js';

const cx = (x, y, width = 100, height = 80) => ({ x, y, width, height });
const pool = cx(0, 0, 1400, 600);
const vazio = { obstaculos: [], rotulos: [], setas: [], pool };
let ok = 0;
const tamanho = (w) => w.slice(1).reduce((s, p, i) => s + Math.abs(p.x - w[i].x) + Math.abs(p.y - w[i].y), 0);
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
  assert.ok(r && tamanho(r) < 800, `${r && tamanho(r)} px: ${JSON.stringify(r)}`);
});

t('seta entre dois passos da mesma raia nao passeia pela raia de baixo', () => {
  // Corrida 22 de 04/12: "Retomar -> Implementar", as duas na raia da pessoa (y 5 a 260), descia ate
  // a raia do Claude para nao cruzar as duas setas que sobem de "Acrescentar".
  const p = cx(0, 5, 2600, 520); const raia = cx(30, 5, 2570, 255);
  const retomar = cx(780, 170); const implementar = cx(1085, 92); const abrir = cx(780, 75); const acrescentar = cx(935, 285);
  const setas = [
    [{ x: 880, y: 115 }, { x: 908, y: 115 }, { x: 908, y: 320 }, { x: 935, y: 320 }],
    [{ x: 1035, y: 320 }, { x: 1058, y: 320 }, { x: 1058, y: 132 }, { x: 1085, y: 132 }],
  ];
  const base = [{ x: 880, y: 210 }, { x: 1060, y: 210 }, { x: 1060, y: 132 }, { x: 1085, y: 132 }];
  const ctx = { ...vazio, pool: p, raia, origem: retomar, destino: implementar, obstaculos: [abrir, acrescentar], retas: [retomar, implementar, abrir, acrescentar], setas };
  const r = melhorRota(base, ctx);
  assert.ok(r && r.every((q) => q.y > raia.y && q.y < raia.y + raia.height), JSON.stringify(r));
});

t('a volta de uma decisao toma o topo da irma que nasceu antes, e a irma vai pela direita', () => {
  // Corrida 21 de 04/12, "Todas as tarefas...?": o "Sim" subiu pelo topo ate "Validar" e o "Nao"
  // para "Implementar" saiu pela direita, contornando o desenho por x = 1760.
  const p = cx(0, 0, 2600, 520);
  const gw = cx(1385, 295, 50, 50); const implementar = cx(1085, 97); const validar = cx(1497, 97);
  const registrar = cx(1235, 285); const lancar = cx(1657, 97); const revisar = cx(1815, 410);
  const chegada = [{ x: 1335, y: 320 }, { x: 1385, y: 320 }];
  const lancarRevisar = [{ x: 1757, y: 132 }, { x: 1780, y: 132 }, { x: 1780, y: 450 }, { x: 1815, y: 450 }];
  const sim = [{ x: 1410, y: 295 }, { x: 1410, y: 132 }, { x: 1497, y: 132 }];
  const nao = [{ x: 1435, y: 320 }, { x: 1760, y: 320 }, { x: 1760, y: 80 }, { x: 1135, y: 80 }, { x: 1135, y: 97 }];
  const retas = [implementar, validar, registrar, lancar, revisar];
  const ctxN = { ...vazio, pool: p, origem: gw, destino: implementar, obstaculos: [validar, registrar, lancar, revisar], retas, setas: [sim, chegada, lancarRevisar] };
  const ctxS = { ...vazio, pool: p, origem: gw, destino: validar, obstaculos: [implementar, registrar, lancar, revisar], retas, setas: [nao, chegada, lancarRevisar] };
  const t2 = trocarPontas({ pontos: nao, ctx: ctxN }, { pontos: sim, ctx: ctxS });
  assert.ok(t2, 'ficou a volta contornando o desenho');
  assert.ok(Math.abs(t2.nova[0].y - 295) < 4 && tamanho(t2.nova) < 900, `Nao: ${JSON.stringify(t2.nova)}`);
  assert.ok(Math.abs(t2.irma[0].x - 1435) < 4, `Sim: ${JSON.stringify(t2.irma)}`);
});

t('seta que nao tem forma em comum com outra nao divide nem 10 px com ela', () => {
  // Prova ao vivo de 05/12: o prazo de "Receber a cotacao" chegava em "Cobrar" pelo mesmo trecho
  // em que a saida da tarefa partia para "Aprovar": 10 px juntos, e lia como "Receber -> Cobrar".
  const receber = cx(430, 73); const borda = cx(482, 135, 36, 36); const cobrar = cx(570, 73); const aprovar = cx(590, 271);
  const saida = [{ x: 530, y: 113 }, { x: 560, y: 113 }, { x: 560, y: 311 }, { x: 590, y: 311 }];
  const prazo = [{ x: 500, y: 171 }, { x: 500, y: 170 }, { x: 550, y: 170 }, { x: 550, y: 113 }, { x: 570, y: 113 }];
  const ctx = { ...vazio, origem: borda, destino: cobrar, obstaculos: [receber, aprovar], retas: [receber, cobrar, aprovar], setas: [saida] };
  assert.ok(custo(prazo, ctx) >= 250, `custo ${custo(prazo, ctx)}`);
  // Duas chegadas na MESMA forma podem dividir o fim (a juncao e' ali mesmo).
  const outra = [{ x: 520, y: 40 }, { x: 560, y: 40 }, { x: 560, y: 113 }, { x: 570, y: 113 }];
  assert.ok(custo(prazo, { ...ctx, setas: [outra] }) < 250, `custo ${custo(prazo, { ...ctx, setas: [outra] })}`);
});

t('passar 4 px acima de uma caixa tambem e rente: le como a borda dela', () => {
  // Corrida 23 de 05/12: o "Sim" de "Projeto ja esta na base?" corria 4 px acima de "Cadastrar".
  const cadastrar = cx(538, 242); const g1 = cx(434, 252, 50, 50); const g2 = cx(680, 252, 50, 50);
  const sim = [{ x: 459, y: 252 }, { x: 459, y: 238 }, { x: 705, y: 238 }, { x: 705, y: 252 }];
  assert.ok(custo(sim, { ...vazio, origem: g1, destino: g2, retas: [cadastrar] }) >= 250);
});

t('nunca sai do pool', () => {
  const origem = cx(20, 20); const destino = cx(300, 20); const meio = cx(160, 0, 60, 600);
  const ctx = { ...vazio, origem, destino, obstaculos: [meio] };
  const r = melhorRota([{ x: 120, y: 60 }, { x: 300, y: 60 }], ctx);
  // Não há rota limpa sem sair do pool: fica a do bpmn-js (null) ou uma que não sai dele.
  if (r) assert.ok(r.every((p) => p.x > 4 && p.y > 4 && p.x < 1396 && p.y < 596));
});

t('ponta 10 px dentro da caixa nao esta na borda (corrida 25: por cima de "Conferir estado")', () => {
  const conferir = cx(420, 305);
  assert.ok(naBorda({ x: 520, y: 345 }, conferir));
  assert.ok(!naBorda({ x: 510, y: 345 }, conferir), 'dentro da tarefa');
  assert.ok(!naBorda({ x: 530, y: 345 }, conferir), 'solta, fora dela');
  assert.ok(naBorda({ x: 510, y: 345 }, conferir, false), 'losango e circulo: a borda corta a caixa por dentro');
});

t('as duas saidas da mesma decisao nao se cruzam (chamado 2 de 05/12: o "Nao" voltava por cima do "Sim")', () => {
  const g = cx(585, 280, 50, 50); const montar = cx(840, 265); const mandar = cx(700, 265);
  const sim = [{ x: 635, y: 305 }, { x: 700, y: 305 }];
  const nao = [{ x: 610, y: 280 }, { x: 610, y: 260 }, { x: 680, y: 260 }, { x: 680, y: 370 }, { x: 890, y: 370 }, { x: 890, y: 345 }];
  const ctx = { ...vazio, origem: g, destino: montar, obstaculos: [mandar], setas: [sim] };
  assert.ok(custo(nao, ctx) >= 250, 'cruzar a irma e defeito');
  const r = melhorRota(nao, ctx);
  assert.ok(r, 'acha outra rota');
  const corta = (a, b) => a.x === b.x ? sim.slice(1).some((q, i) => a.x > Math.min(sim[i].x, q.x) && a.x < Math.max(sim[i].x, q.x) && 305 > Math.min(a.y, b.y) && 305 < Math.max(a.y, b.y)) : false;
  assert.ok(!r.slice(1).some((p, i) => corta(r[i], p)), `a nova nao cruza o Sim: ${JSON.stringify(r)}`);
  // Seta de OUTRA forma cruzando continua barata: cruzar nao e' proibido, so' entre irmas.
  assert.ok(custo(nao, { ...ctx, origem: cx(300, 280, 50, 50) }) < 250);
});

t('a rota que atravessa o DESTINO e volta pela borda de tras e refeita (corrida 33)', () => {
  const retomar = cx(1230, 190); const implementar = cx(1410, 190);
  const base = [{ x: 1330, y: 230 }, { x: 1580, y: 230 }, { x: 1410, y: 230 }];
  const ctx = { ...vazio, pool: cx(0, 0, 2000, 600), origem: retomar, destino: implementar, retas: [retomar, implementar] };
  const r = melhorRota(base, ctx);
  assert.ok(r, 'ficou com a rota que passa por dentro de Implementar');
  assert.ok(!r.slice(1, -1).some((p, i) => cruza(r[i], p, implementar)) && tamanho(r) <= 100, JSON.stringify(r));
});

t('a saida que contorna o losango cortando a CHEGADA dele e refeita (chamado 9)', () => {
  const triagem = cx(420, 265); const gw = cx(585, 280, 50, 50); const perguntas = cx(700, 265); const montar = cx(840, 265);
  const chega = [{ x: 520, y: 305 }, { x: 585, y: 305 }];
  const base = [{ x: 610, y: 280 }, { x: 610, y: 260 }, { x: 570, y: 260 }, { x: 570, y: 370 }, { x: 890, y: 370 }, { x: 890, y: 345 }];
  const ctx = { ...vazio, origem: gw, destino: montar, obstaculos: [triagem, perguntas], retas: [triagem, perguntas, montar],
    rotulosMoveis: [cx(577, 337, 67, 27)], setas: [chega, [{ x: 635, y: 305 }, { x: 700, y: 305 }]] };
  const r = melhorRota(base, ctx);
  assert.ok(r, 'ficou com a volta por tras do losango');
  assert.ok(r.every((p) => p.x >= gw.x), JSON.stringify(r));
});

console.log(`rotas: ${ok} passed, 0 failed`);
