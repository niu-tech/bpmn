/**
 * Fase F7 — as quatro ferramentas que ESCREVEM no diagrama.
 *
 * O que cada bloco protege, em uma frase:
 *  - **toda escrita passa pelo `modeling`** (tarefa 3.5): é ele que registra no `commandStack`, e
 *    é o commandStack que faz o `Ctrl+Z` do aluno desfazer o que o agente fez. Um dublê de
 *    modelador registra as chamadas e o teste afirma que nenhuma tocou XML ou `businessObject`;
 *  - **confirmação é LIDA de volta**: se o registro não mudou, a ferramenta falha com
 *    `nada_mudou` em vez de devolver sucesso. Chamada que não estoura e não muda nada é o jeito
 *    mais fácil de o instrumento mentir;
 *  - **remover pede confirmação na interface** e recusa do aluno é FATO que volta ao modelo —
 *    sem isso ele narra a remoção como feita;
 *  - **`diagrama_mudou` (H14)**: se o desenho mudou entre o pedido e o clique, não apaga. O `id`
 *    de então pode ser outro elemento agora;
 *  - **página que só lê recusa as quatro**, mesmo que a declaração tenha vazado;
 *  - o tipo da ligação **não é escolhido por nós**: entre pools o bpmn-js faz `MessageFlow`, e o
 *    retorno diz qual nasceu;
 *  - **a VAGA também não é escolhida por nós**: o elemento ancorado nasce onde o `autoPlace` do
 *    bpmn-js disser, que é o mesmo serviço do botão de append do aluno. Omitir a posição cai no
 *    `AppendBehavior`, que usa um ponto fixo e nasce POR CIMA do vizinho num diagrama cheio
 *    (print do portão F7, 2026-11-14).
 *
 * Run: node src/assistant/__tests__/escrita.mjs
 */
import assert from 'node:assert/strict';

import {
  ERROS_ESCRITA, TETO_DE_CAMINHOS, TETO_DE_PASSOS, TIPOS_CRIAVEIS, comoPergunta, criarExecutoresDeEscrita,
} from '../tools/escrita.js';
import { criarAcessoBpmn } from '../tools/bpmn-api.js';
import { permitida } from '../agent/policy.js';
import { ACOES_COM_PORTAO, FERRAMENTAS } from '../agent/catalog.js';
import { report, test, testAsync } from '../../../tools/test-harness.mjs';
// O dublê do modelador mora em `tools/`: a avaliação do acervo dourado usa o MESMO.
import { criarModeladorFalso } from '../../../tools/modelador-falso.mjs';


/** Viewer: o `.get('modeling')` estoura, como no `NavigatedViewer` de verdade. */
function criarViewerFalso() {
  const raiz = { id: 'Process_1', type: 'bpmn:Process', businessObject: {} };
  const tarefa = { id: 'Task_1', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'Montar' } };
  const mapa = new Map([[raiz.id, raiz], [tarefa.id, tarefa]]);
  return {
    get(nome) {
      if (nome === 'elementRegistry') {
        return { getAll: () => [...mapa.values()], get: (id) => mapa.get(id) ?? null };
      }
      if (nome === 'selection') return { get: () => [] };
      if (nome === 'eventBus') return { on() {}, off() {} };
      throw new Error(`sem ${nome}`);
    },
  };
}

function montar({ confirmar = async () => true, semVaga = false, updateLabelMudo = false, semNomeNaCriacao = false, regras } = {}) {
  const falso = criarModeladorFalso({ semVaga, updateLabelMudo, semNomeNaCriacao, regras });
  const acesso = criarAcessoBpmn(falso.modelador);
  const pedidos = [];
  const exec = criarExecutoresDeEscrita({
    acesso,
    pedirConfirmacao: async (pedido) => { pedidos.push(pedido); return confirmar(pedido); },
    // ⚠ Os nomes dos portoes vem do CATALOGO, como no produto: a ferramenta nao cita o
    // proprio nome (guardrail), entao quem monta os executores precisa passar o mapa.
    portoes: ACOES_COM_PORTAO,
  });
  return { ...falso, acesso, exec, pedidos };
}

/* ---------------------------------------------------------------- a camada fina */

test('a pergunta da decisao vira pergunta: "Verificar se X" -> "X?", e a que ja e fica', () => {
  assert.equal(comoPergunta('Verificar se é uma mudança nova'), 'É uma mudança nova?');
  assert.equal(comoPergunta('Projeto já está na base'), 'Projeto já está na base?');
  assert.equal(comoPergunta('Foi aceita?'), 'Foi aceita?');
});

test('o modelador é editável e o viewer não — a flag vem de PEDIR `modeling`, não de parâmetro', () => {
  assert.equal(criarAcessoBpmn(criarModeladorFalso().modelador).editavel, true);
  assert.equal(criarAcessoBpmn(criarViewerFalso()).editavel, false);
  assert.equal(criarAcessoBpmn(null).editavel, false);
});

test('acesso inerte não é no-op silencioso: escrever nele estoura com nome', () => {
  const inerte = criarAcessoBpmn(null);
  // No-op silencioso faria o agente narrar uma criação que não houve.
  assert.throws(() => inerte.criarSolto({ tipo: 'bpmn:Task' }), /pagina_somente_leitura/);
  assert.throws(() => inerte.remover({ el: {} }), /pagina_somente_leitura/);
});

/* ---------------------------------------------------------------- criar */

testAsync('criar com âncora devolve o elemento E a ligação que nasceu junto', async () => {
  const { exec, mapa, raiz, guardar } = montar();
  const inicio = guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: raiz, businessObject: {}, incoming: [], outgoing: [] });

  const r = await exec.criar_elemento({ tipo: 'Task', nome: 'Receber pedido', depoisDe: 'StartEvent_1' });

  assert.equal(r.criado.tipo, 'Task');
  assert.equal(r.criado.nome, 'Receber pedido');
  assert.equal(r.ligadoA.id, 'StartEvent_1');
  // Dizer que a ligação já existe é o que impede o agente de ligar de novo e duplicar o fluxo.
  assert.equal(r.ligacao.tipo, 'SequenceFlow');
  assert.ok(mapa.has(r.criado.id));
});

testAsync('a VAGA do elemento ancorado vem do bpmn-js, não de um cálculo nosso', async () => {
  // ⚠ Este teste nasceu de um PRINT: no diagrama de 48 elementos da pizzaria, a tarefa criada
  // apareceu por cima da vizinha. A causa não era a vaga errada — era vaga NENHUMA: posição
  // ausente faz o `AppendBehavior` do bpmn-js usar `source.x + width + 80` sem olhar o que já
  // está desenhado. A vaga sai do evento `autoPlace`, o mesmo do botão de append do aluno.
  const { exec, chamadas, raiz, guardar } = montar();
  guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: raiz, businessObject: {}, x: 100, y: 200, width: 36, height: 36, incoming: [], outgoing: [] });

  await exec.criar_elemento({ tipo: 'Task', nome: 'Receber pedido', depoisDe: 'StartEvent_1' });

  const nomes = chamadas.map((c) => c.fn);
  assert.ok(nomes.includes('consulta.vaga'), nomes.join(','));
  const append = chamadas.find((c) => c.fn === 'appendShape');
  // O essencial: NUNCA mais `null`. Posição ausente é o defeito, não um detalhe.
  // Vaga livre ⇒ é a do bpmn-js, intacta: o empurrão só existe quando ela está ocupada.
  assert.deepEqual(append.posicao, { x: 280, y: 200 });
  assert.ok(nomes.indexOf('consulta.vaga') < nomes.indexOf('appendShape'));
});

testAsync('vaga ocupada por vizinho NÃO ligado: empurra para a direita até caber', async () => {
  // ⚠ O teto do bpmn-js, medido ao vivo (2026-11-14): a busca de vaga dele só desvia do que está
  // LIGADO à âncora. Um vizinho solto parado na vaga é ignorado, e a tarefa nasce por cima dele
  // (`_6-650`, no portão F7). Direita, não para baixo: mantém a raia e a ordem de leitura.
  const { exec, chamadas, raiz, guardar } = montar();
  guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: raiz, businessObject: {}, x: 100, y: 200, width: 36, height: 36, incoming: [], outgoing: [] });
  // A vaga do bpmn-js seria o centro (280,200) ⇒ caixa 230..330 × 160..240. Este vizinho ocupa.
  guardar({ id: 'Task_parado', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'Parado' }, x: 250, y: 160, width: 100, height: 80 });

  await exec.criar_elemento({ tipo: 'Task', nome: 'Receber pedido', depoisDe: 'StartEvent_1' });

  // Um passo de largura + folga: 280 + 100 + 40.
  assert.deepEqual(chamadas.find((c) => c.fn === 'appendShape').posicao, { x: 420, y: 200 });
});

testAsync('vaga INTEIRA dentro de uma tarefa tambem e ocupada: o losango pequeno nao some na caixa', async () => {
  // Corrida 16 de 04/12: "E uma mudanca nova?" (50 px) nasceu inteira dentro de "Cadastrar".
  const { exec, chamadas, raiz, guardar } = montar();
  guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: raiz, businessObject: {}, x: 100, y: 200, width: 36, height: 36, incoming: [], outgoing: [] });
  guardar({ id: 'Task_grande', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'Cadastrar' }, x: 220, y: 150, width: 140, height: 100 });
  await exec.criar_elemento({ tipo: 'ExclusiveGateway', nome: 'Nova?', depoisDe: 'StartEvent_1' });
  assert.notDeepEqual(chamadas.find((c) => c.fn === 'appendShape').posicao, { x: 280, y: 200 });
});

testAsync('raia NÃO é obstáculo: o elemento não foge da vaga por estar dentro de um pool', async () => {
  // ⚠ Medido ao vivo em 2026-11-14: o botão de append do PRÓPRIO bpmn-js põe a tarefa no mesmo
  // ponto que nós e ela encosta 3 px na borda da raia de cima — raias dividem borda. Enquanto a
  // raia contava como vaga ocupada, o empurrão corria os seis passos e desistia em TODO diagrama
  // com pools, que é o formato do diagrama da aula.
  const { exec, chamadas, raiz, guardar } = montar();
  const inicio = guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: raiz, businessObject: {}, x: 100, y: 200, width: 36, height: 36, incoming: [], outgoing: [] });
  // A raia cobre a vaga inteira e TEM FILHOS — é o fundo onde o elemento mora, não um vizinho.
  guardar({ id: 'Lane_1', type: 'bpmn:Lane', parent: raiz, businessObject: { name: 'clerk' }, x: 60, y: 150, width: 800, height: 124, children: [inicio] });

  await exec.criar_elemento({ tipo: 'Task', nome: 'Receber pedido', depoisDe: 'StartEvent_1' });

  // A vaga do bpmn-js, intacta: nada de empurrão.
  assert.deepEqual(chamadas.find((c) => c.fn === 'appendShape').posicao, { x: 280, y: 200 });
});

testAsync('modelador montado SEM o módulo de vaga ainda cria — degrada, não quebra', async () => {
  const { exec, chamadas, raiz, guardar } = montar({ semVaga: true });
  guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: raiz, businessObject: {}, incoming: [], outgoing: [] });

  const r = await exec.criar_elemento({ tipo: 'Task', nome: 'Receber pedido', depoisDe: 'StartEvent_1' });

  assert.equal(r.criado.tipo, 'Task');
  // Sem o serviço cai no append cru: cria e liga, no ponto fixo. Pior colocação, mesma garantia.
  const append = chamadas.find((c) => c.fn === 'appendShape');
  assert.ok(append);
  assert.equal(append.posicao, null);
});

testAsync('criar sem âncora cai EMBAIXO do que já está desenhado — e o retorno não finge que ligou algo', async () => {
  const { exec, chamadas, raiz, guardar } = montar();
  // Sem âncora não há de onde o bpmn-js pendurar, então a posição é nossa: ela só precisa não
  // nascer por cima. `220,200` fixo colocava o elemento solto sobre o diagrama do aluno.
  guardar({ id: 'Task_fundo', type: 'bpmn:Task', parent: raiz, businessObject: {}, x: 300, y: 400, width: 100, height: 80 });

  const r = await exec.criar_elemento({ tipo: 'StartEvent', nome: 'Início' });

  assert.equal(r.ligadoA, null);
  assert.equal(r.ligacao, null);
  const criar = chamadas.find((c) => c.fn === 'createShape');
  assert.ok(criar.posicao.y > 480, JSON.stringify(criar.posicao));
});

testAsync('diagrama vazio começa em cima, onde o aluno está olhando', async () => {
  const { exec, chamadas } = montar();
  await exec.criar_elemento({ tipo: 'StartEvent', nome: 'Início' });
  assert.deepEqual(chamadas.find((c) => c.fn === 'createShape').posicao, { x: 220, y: 200 });
});

/* ---------------------------------------------------------------- o nome CHEGA no desenho */

testAsync('o nome nasce no `businessObject` da FORMA — um comando, sem `updateLabel` de reserva', async () => {
  // ⚠ Print do portão F7 (2026-11-14): a tarefa nasceu ANÔNIMA na tela e o agente narrou o nome.
  // `createShape({ type, name })` deixa o `name` na forma e nunca no `businessObject`, que é o
  // que o desenho lê. A correção de 2026-11-15 (dívida T12) não foi voltar a mandar `name` por
  // atributo: foi escrever no businessObject DA FORMA, antes de ela entrar. Assim o nome chega
  // ao desenho e ao XML, o rótulo externo de evento/gateway sai do `LabelBehavior` no mesmo
  // comando, e o aluno desfaz a criação com UM `Ctrl+Z`.
  const { exec, chamadas, raiz, guardar } = montar();
  guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: raiz, businessObject: {}, incoming: [], outgoing: [] });

  const r = await exec.criar_elemento({ tipo: 'Task', nome: 'Receber pedido', depoisDe: 'StartEvent_1' });

  // Nenhuma chamada de criação carrega `name` COMO ATRIBUTO: aquele caminho continua morto.
  for (const c of chamadas.filter((x) => x.fn === 'appendShape' || x.fn === 'createShape')) {
    assert.equal(c.nome, undefined, c.fn);
  }
  // E nenhum comando de rótulo: um comando a mais aqui é um `Ctrl+Z` a mais para o aluno.
  assert.equal(chamadas.filter((c) => c.fn === 'updateLabel').length, 0);
  assert.equal(r.criado.nome, 'Receber pedido');
});

testAsync('nome que não pegou no desenho é `nada_mudou` — a criação não assina o que não vê', async () => {
  // O modelador aceita a chamada e não muda nada: o jeito mais fácil de o instrumento mentir.
  //
  // ⚠ Os DOIS caminhos mudos de propósito: a criação não guarda o nome da forma
  // (`semNomeNaCriacao`) E a reserva `updateLabel` também não põe. Com um só deles a tela do
  // aluno ainda fica certa — e é por isso que a reserva existe.
  const { exec, raiz, guardar } = montar({ updateLabelMudo: true, semNomeNaCriacao: true });
  guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: raiz, businessObject: {}, incoming: [], outgoing: [] });

  await assert.rejects(
    () => exec.criar_elemento({ tipo: 'Task', nome: 'Receber pedido', depoisDe: 'StartEvent_1' }),
    (e) => e.nome === ERROS_ESCRITA.NAO_MUDOU && /Receber pedido/.test(e.message),
  );
});

testAsync('tipo fora da lista é erro NOMEADO e a lista aceita vem na mensagem', async () => {
  const { exec } = montar();
  await assert.rejects(
    () => exec.criar_elemento({ tipo: 'bpmn:Definitions' }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /Task/.test(e.message),
  );
});

testAsync('tipo aceita `task`, `Task` e `bpmn:Task` — o aluno fala, o modelo repassa', async () => {
  for (const tipo of ['task', 'Task', 'bpmn:Task']) {
    const { exec } = montar();
    const r = await exec.criar_elemento({ tipo });
    assert.equal(r.criado.tipo, 'Task');
  }
});

testAsync('âncora que não existe não cria nada: `elemento_nao_encontrado` antes de escrever', async () => {
  const { exec, chamadas } = montar();
  await assert.rejects(
    () => exec.criar_elemento({ tipo: 'Task', depoisDe: 'Task_999' }),
    (e) => e.nome === ERROS_ESCRITA.NAO_ENCONTRADO && /depoisDe=Task_999/.test(e.message),
  );
  assert.equal(chamadas.length, 0);
});

/* ---------------------------------------------------------------- conectar */

testAsync('dentro do mesmo processo nasce fluxo de SEQUÊNCIA, e o retorno diz isso', async () => {
  const { exec, raiz, guardar } = montar();
  guardar({ id: 'A', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'Montar' } });
  guardar({ id: 'B', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'Assar' } });

  const r = await exec.conectar({ de: 'A', para: 'B' });
  assert.equal(r.tipoDaLigacao, 'SequenceFlow');
  assert.equal(r.ligou.de.nome, 'Montar');
});

testAsync('entre POOLS diferentes nasce fluxo de MENSAGEM — a regra é do bpmn-js, não nossa', async () => {
  const { exec, raiz, guardar } = montar();
  const cliente = guardar({ id: 'Pool_cliente', type: 'bpmn:Participant', parent: raiz, businessObject: { name: 'Cliente' } });
  const loja = guardar({ id: 'Pool_loja', type: 'bpmn:Participant', parent: raiz, businessObject: { name: 'Pizzaria' } });
  guardar({ id: 'A', type: 'bpmn:Task', parent: cliente, businessObject: { name: 'Pedir' } });
  guardar({ id: 'B', type: 'bpmn:Task', parent: loja, businessObject: { name: 'Receber' } });

  const r = await exec.conectar({ de: 'A', para: 'B' });
  // É deste fato que sai a explicação certa ao aluno (gate 4.4) — não de um `if` com palavra-chave.
  assert.equal(r.tipoDaLigacao, 'MessageFlow');
});

testAsync('recusa SILENCIOSA do bpmn-js vira `conexao_invalida`, nunca `{ok:true}`', async () => {
  const { exec, raiz, guardar } = montar();
  guardar({ id: 'Fim', type: 'bpmn:EndEvent', parent: raiz, businessObject: {} });
  guardar({ id: 'B', type: 'bpmn:Task', parent: raiz, businessObject: {} });
  // Silêncio virando sucesso faria o agente afirmar uma ligação que não está no desenho.
  await assert.rejects(
    () => exec.conectar({ de: 'Fim', para: 'B' }),
    (e) => e.nome === ERROS_ESCRITA.CONEXAO_INVALIDA,
  );
});

/* ---------------------------------------------------------------- renomear */

testAsync('renomear devolve o nome de antes e o de agora, lido de volta do registro', async () => {
  const { exec, raiz, guardar } = montar();
  guardar({ id: 'T', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'Tarefa' } });
  const r = await exec.renomear({ id: 'T', nome: 'Assar a pizza' });
  assert.deepEqual({ id: r.id, de: r.de, para: r.para }, { id: 'T', de: 'Tarefa', para: 'Assar a pizza' });
  assert.match(r.tela, /Assar a pizza/, 'a leitura da tela acompanha toda escrita');
});

testAsync('nome vazio não vira rótulo em branco: erro nomeado', async () => {
  const { exec, raiz, guardar } = montar();
  guardar({ id: 'T', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'Tarefa' } });
  await assert.rejects(() => exec.renomear({ id: 'T', nome: '   ' }), (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO);
});

/* ---------------------------------------------------------------- remover */

testAsync('remover PERGUNTA antes, e a pergunta carrega o alvo e a versão do diagrama', async () => {
  const { exec, raiz, guardar, pedidos } = montar();
  guardar({ id: 'T', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'Assar' } });

  const r = await exec.remover({ id: 'T' });
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].acao, 'remover');
  assert.equal(pedidos[0].alvo.nome, 'Assar');
  assert.ok(pedidos[0].versao.includes('T'));
  assert.equal(r.removido, true);
});

testAsync('aluno recusando é FATO que volta ao modelo — e o elemento continua lá (gate 4.3)', async () => {
  const { exec, mapa, raiz, guardar, chamadas } = montar({ confirmar: async () => false });
  guardar({ id: 'T', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'Assar' } });

  const r = await exec.remover({ id: 'T' });
  assert.equal(r.removido, false);
  assert.equal(r.recusadoPeloAluno, true);
  assert.ok(mapa.has('T'));
  // Nem o `modeling` foi tocado: a recusa acontece ANTES de qualquer comando.
  assert.equal(chamadas.filter((c) => c.fn === 'removeElements').length, 0);
});

testAsync('diagrama mudou entre o pedido e o clique: recusa com `diagrama_mudou` (H14)', async () => {
  const falso = criarModeladorFalso();
  const acesso = criarAcessoBpmn(falso.modelador);
  falso.guardar({ id: 'T', type: 'bpmn:Task', parent: falso.raiz, businessObject: { name: 'Assar' } });

  const exec = criarExecutoresDeEscrita({
    acesso,
    // O aluno demora a clicar, e nesse meio-tempo o diagrama muda. O `id` de então pode ser
    // outro elemento agora — apagar o errado por meio segundo de diferença é o pior defeito aqui.
    pedirConfirmacao: async () => {
      falso.guardar({ id: 'Outra', type: 'bpmn:Task', parent: falso.raiz, businessObject: {} });
      return true;
    },
  });

  await assert.rejects(() => exec.remover({ id: 'T' }), (e) => e.nome === ERROS_ESCRITA.DIAGRAMA_MUDOU);
  assert.ok(falso.mapa.has('T'));
});

testAsync('sem quem perguntar, não remove: fail-closed vale especialmente para o destrutivo', async () => {
  const falso = criarModeladorFalso();
  falso.guardar({ id: 'T', type: 'bpmn:Task', parent: falso.raiz, businessObject: {} });
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador) });
  await assert.rejects(() => exec.remover({ id: 'T' }), (e) => e.nome === ERROS_ESCRITA.NAO_EDITAVEL);
  assert.ok(falso.mapa.has('T'));
});

/* ---------------------------------------------------------------- página que só lê */

testAsync('as quatro recusam num viewer, mesmo com a declaração vazada de outra sessão', async () => {
  const acesso = criarAcessoBpmn(criarViewerFalso());
  const exec = criarExecutoresDeEscrita({ acesso, pedirConfirmacao: async () => true });

  for (const [nome, args] of [
    ['criar_elemento', { tipo: 'Task' }],
    ['conectar', { de: 'Task_1', para: 'Task_1' }],
    ['renomear', { id: 'Task_1', nome: 'x' }],
    ['remover', { id: 'Task_1' }],
  ]) {
    await assert.rejects(() => exec[nome](args), (e) => e.nome === ERROS_ESCRITA.NAO_EDITAVEL, nome);
  }
});

test('a política esconde TODA ferramenta de escrita de uma página que só lê', () => {
  // ⚠ A lista cresce junto com o catálogo: `mover`, `alinhar` e `trocar_tipo` nasceram depois e
  // precisam do mesmo portão. Ferramenta de escrita nova que não entre aqui passa despercebida
  // no viewer — e o viewer é a página que o aluno abre para LER o processo de alguém.
  const nomes = ['criar_elemento', 'conectar', 'renomear', 'remover', 'mover', 'alinhar', 'trocar_tipo', 'criar_pool', 'ordenar_raias', 'criar_raia', 'desfazer', 'destacar'];
  for (const n of nomes) {
    assert.equal(permitida(n, { pagina: 'viewer' }), false, n);
    assert.equal(permitida(n, { pagina: 'modelador' }), true, n);
    // Default-deny também para o esquecimento: contexto ausente é o caso mais restrito.
    assert.equal(permitida(n, undefined), false, n);
  }
});

/* ---------------------------------------------------------------- toda escrita por `modeling` */

testAsync('nenhuma das quatro toca XML ou `businessObject` direto (tarefa 3.5)', async () => {
  const { exec, raiz, guardar, chamadas } = montar();
  guardar({ id: 'A', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'A' }, incoming: [], outgoing: [] });
  guardar({ id: 'B', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'B' }, incoming: [], outgoing: [] });

  await exec.criar_elemento({ tipo: 'Task', nome: 'C', depoisDe: 'A' });
  await exec.conectar({ de: 'A', para: 'B' });
  await exec.renomear({ id: 'B', nome: 'B2' });
  await exec.remover({ id: 'B' });

  // Só verbos do `modeling` — é o que garante que o `Ctrl+Z` do aluno desfaça tudo isso.
  //
  // `consulta.vaga` e `elementFactory.createShape` entram na lista porque NÃO escrevem: a
  // primeira só pergunta ao bpmn-js onde cabe, a segunda só monta o objeto. O que
  // a lista proíbe continua sendo o mesmo — XML na mão, `businessObject` direto, qualquer
  // caminho que o `commandStack` não veja.
  const permitidos = new Set([
    'appendShape', 'createShape', 'connect', 'updateLabel', 'removeElements',
    'consulta.vaga', 'elementFactory.createShape',
  ]);
  assert.deepEqual(chamadas.filter((c) => !permitidos.has(c.fn)), []);
  // 4 comandos para 4 operações: criar com nome é UM (o nome nasce no businessObject da forma,
  // divida T12), e ligar, renomear e remover são um cada. A vaga não conta — ela não escreve.
  assert.equal(chamadas.filter((c) => c.fn !== 'consulta.vaga' && c.fn !== 'elementFactory.createShape').length, 4);
});

testAsync('desfazer devolve o diagrama ao que era: o que o agente criou sai do registro (gate 4.1)', async () => {
  // O `commandStack` de verdade é do bpmn-js; o que PRECISA ser provado aqui é que toda escrita
  // nossa virou comando dele — porque é isso que faz o desfazer alcançar o trabalho do agente.
  const { exec, mapa, raiz, guardar, chamadas } = montar();
  guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: raiz, businessObject: {}, incoming: [], outgoing: [] });
  const antes = new Set(mapa.keys());

  const r = await exec.criar_elemento({ tipo: 'Task', nome: 'Receber pedido', depoisDe: 'StartEvent_1' });
  assert.ok(!antes.has(r.criado.id));

  // Desfaz na mão o que os comandos registraram — o espelho do que o commandStack faria.
  // A vaga vem antes do append e não é comando. Criar COM nome é UM comando: o nome viaja no
  // businessObject da forma, então não há `updateLabel` de reserva nenhum para desfazer depois.
  const comandos = chamadas.filter((c) => c.fn === 'appendShape' || c.fn === 'updateLabel').map((c) => c.fn);
  assert.deepEqual(comandos, ['appendShape']);
  for (const id of [...mapa.keys()]) if (!antes.has(id)) mapa.delete(id);
  assert.deepEqual([...mapa.keys()].sort(), [...antes].sort());
});

/* ---------------------------------------------------------------- onde o solto pode nascer */

/**
 * Um diagrama de COLABORAÇÃO: a raiz não recebe fluxo, os dois pools recebem.
 *
 * ⚠ Isto dubla a regra que o bpmn-js aplica de verdade, e que custou um crash ao vivo (portão
 * 4.5, 2026-11-14): `BpmnUpdater` guarda todo `bpmn:FlowElement` em `flowElements`, e uma
 * `bpmn:Collaboration` não tem essa coleção. Criar lá desenhava a forma na tela e quebrava o XML.
 */
function colaboracaoFalsa() {
  const falso = criarModeladorFalso({
    /**
     * A regra do bpmn-js, nos dois casos que importam: uma colaboração NÃO guarda fluxo (não tem
     * `flowElements`), mas RECEBE participante — é assim que o aluno acrescenta um pool a um
     * diagrama que já tem dois. Dublar só a primeira metade fazia o pool novo ser recusado.
     */
    regras: (forma, alvo) => (String(forma?.type) === 'bpmn:Participant'
      ? ['bpmn:Process', 'bpmn:Collaboration'].includes(String(alvo?.type))
      : alvo.type !== 'bpmn:Collaboration'),
  });
  falso.raiz.type = 'bpmn:Collaboration';
  const pool = (id, nome, y) => falso.guardar({
    id, type: 'bpmn:Participant', parent: falso.raiz, businessObject: { name: nome },
    x: 100, y, width: 600, height: 200, children: [],
  });
  falso.raiz.children = [pool('Pool_cliente', 'Pizza Customer', 100), pool('Pool_loja', 'Pizza vendor', 320)];
  return falso;
}

testAsync('colaboração com dois pools: a ferramenta PERGUNTA em qual, e não desenha nada', async () => {
  // Adivinhar o pool é pior que perguntar: o processo do aluno nasceria no lugar errado, e mover
  // depois é trabalho que ele não pediu. O erro carrega os NOMES para o agente poder perguntar.
  const falso = colaboracaoFalsa();
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  await assert.rejects(
    () => exec.criar_elemento({ tipo: 'StartEvent', nome: 'Pedido por telefone' }),
    (e) => e.nome === ERROS_ESCRITA.SEM_LUGAR && /Pizza Customer/.test(e.message) && /Pizza vendor/.test(e.message),
  );
  // E NADA foi desenhado: recusa com nome é melhor que fantasma na tela.
  assert.deepEqual(falso.chamadas.filter((c) => c.fn === 'createShape'), []);
});

testAsync('a leitura descreve o REGISTRO, não os argumentos da chamada', async () => {
  // Tarefa 1.3 da change `close-the-loop-with-the-canvas`. O ponto inteiro da leitura é não ser
  // uma paráfrase do pedido: a operação é aceita, o registro fica num estado que a chamada não
  // descreve, e é o registro que o modelo recebe.
  const falso = criarModeladorFalso();
  // Alguém já tinha deixado uma tarefa SOLTA no diagrama — o defeito mais comum de aluno, e algo
  // que nenhum argumento de `criar_elemento` menciona.
  falso.guardar({
    id: 'Task_orfa', type: 'bpmn:Task', parent: falso.raiz,
    businessObject: { name: 'Conferir estoque' }, incoming: [], outgoing: [],
  });
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  const r = await exec.criar_elemento({ tipo: 'Task', nome: 'Assar a pizza' });

  assert.match(r.tela, /Sem nenhuma ligação:/, 'a ponta solta do registro chegou ao modelo');
  assert.match(r.tela, /Conferir estoque/, 'inclusive o elemento que a chamada nunca citou');
  // E a contagem é a do registro, não "criei um": duas formas, a órfã e a nova.
  assert.match(r.tela, /com 2 formas/);
});

testAsync('a leitura cabe no turno: medida, não estimada', async () => {
  // Tarefa 2.4 — toda escrita passou a carregar um parágrafo a mais, e isso é pago pela cota do
  // aluno. O teto está em `MAX_TELA` (760); o que este teste fixa é o tamanho TÍPICO, que é o
  // que entra na conta de contexto por turno da change `sustain-a-class-session`.
  const falso = criarModeladorFalso();
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  const inicio = await exec.criar_elemento({ tipo: 'StartEvent', nome: 'Pedido recebido' });
  const tarefa = await exec.criar_elemento({ tipo: 'Task', nome: 'Assar a pizza', depoisDe: inicio.criado.id });

  console.log(`      (leitura: ${inicio.tela.length} e ${tarefa.tela.length} caracteres)`);
  assert.ok(tarefa.tela.length <= 760, 'o teto declarado vale');
  assert.ok(tarefa.tela.length < 400, `a leitura típica ficou em ${tarefa.tela.length} caracteres`);
  // A linha de regra está sempre lá: é ela que o modelo lê antes de decidir mexer em algo.
  assert.match(tarefa.tela, /Você não apaga, não move e não troca o tipo/);
});

testAsync('a recusa por ambiguidade carrega os candidatos EM FORMA, e não só no texto', async () => {
  // Tarefa 4 da change `close-the-loop-with-the-canvas`. Os nomes já iam no texto e o modelo lia
  // bem; quem não lê prosa é a TELA. Sem isto, o aluno ouvia "em qual pool?" e tinha de digitar
  // a resposta — de mãos livres, olhando o desenho.
  const falso = colaboracaoFalsa();
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  const erro = await exec.criar_elemento({ tipo: 'StartEvent', nome: 'Pedido' }).then(() => null, (e) => e);

  assert.ok(Array.isArray(erro.candidatos), 'a recusa traz a lista');
  assert.deepEqual(erro.candidatos.map((c) => c.id), ['Pool_cliente', 'Pool_loja']);
  assert.deepEqual(erro.candidatos.map((c) => c.nome), ['Pizza Customer', 'Pizza vendor']);
  assert.equal(erro.candidatos[0].tipo, 'Participant');
});

testAsync('duas raias possíveis: a recusa também traz os pools clicáveis', async () => {
  const falso = colaboracaoFalsa();
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  const erro = await exec.criar_raia({ nome: 'Atendimento' }).then(() => null, (e) => e);

  assert.equal(erro.nome, ERROS_ESCRITA.SEM_LUGAR);
  assert.deepEqual(erro.candidatos.map((c) => c.id), ['Pool_cliente', 'Pool_loja']);
});

testAsync('com `dentroDe`, o elemento nasce DENTRO do pool escolhido', async () => {
  const falso = colaboracaoFalsa();
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  const r = await exec.criar_elemento({ tipo: 'StartEvent', nome: 'Pedido', dentroDe: 'Pool_loja' });

  const criar = falso.chamadas.find((c) => c.fn === 'createShape');
  assert.equal(criar.pai.id, 'Pool_loja');
  // À direita do que já está no pool (vazio ⇒ a partir da borda) e no meio da faixa.
  assert.deepEqual(criar.posicao, { x: 210, y: 420 });
  assert.equal(r.criado.nome, 'Pedido');
});

testAsync('`dentroDe` que as regras recusam é `sem_lugar`, não um elemento quebrado', async () => {
  const falso = colaboracaoFalsa();
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  await assert.rejects(
    () => exec.criar_elemento({ tipo: 'StartEvent', dentroDe: falso.raiz.id }),
    (e) => e.nome === ERROS_ESCRITA.SEM_LUGAR,
  );
  assert.deepEqual(falso.chamadas.filter((c) => c.fn === 'createShape'), []);
});

testAsync('na raia, a vaga olha quem está DESENHADO dentro dela — não a lista de filhos', async () => {
  // ⚠ Print do portão 4.5 (2026-11-14): o início novo nasceu em cima do "Order received". Numa
  // colaboração o nó pertence ao POOL e a raia é uma faixa por cima, então `children` da raia vem
  // vazio e a vaga saía na borda esquerda, sobre quem já estava lá.
  const falso = colaboracaoFalsa();
  // Desenhado DENTRO do pool, mas pendurado na raiz: é esse o caso que a lista de filhos perde.
  falso.guardar({
    id: 'Event_ja_estava', type: 'bpmn:StartEvent', parent: falso.raiz, businessObject: { name: 'Order received' },
    x: 140, y: 400, width: 36, height: 36,
  });
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  await exec.criar_elemento({ tipo: 'StartEvent', nome: 'Pedido', dentroDe: 'Pool_loja' });

  // À direita de quem já estava (borda em 140+36), mais a folga de 60 e meia largura da forma
  // (o dublê da fábrica devolve 100x80 para qualquer tipo), e no meio vertical da faixa.
  assert.deepEqual(falso.chamadas.find((c) => c.fn === 'createShape').posicao, { x: 286, y: 420 });
});

testAsync('âncora cujo pai não recebe o tipo é `sem_lugar` — e nada é desenhado', async () => {
  // "uma tarefa depois do pool X" é um pedido que o modelo faz. O pai da âncora é a colaboração,
  // que não guarda fluxo: sem este portão, o bpmn-js desenha a forma e estoura ao salvar.
  const falso = colaboracaoFalsa();
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  await assert.rejects(
    () => exec.criar_elemento({ tipo: 'Task', nome: 'Depois do pool', depoisDe: 'Pool_loja' }),
    (e) => e.nome === ERROS_ESCRITA.SEM_LUGAR && /Pool_loja/.test(e.message),
  );
  assert.deepEqual(falso.chamadas.filter((c) => c.fn === 'appendShape' || c.fn === 'createShape'), []);
});

testAsync('processo simples: a raiz aceita, e o solto nasce nela sem perguntar nada', async () => {
  const falso = criarModeladorFalso({ regras: () => true });
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  const r = await exec.criar_elemento({ tipo: 'StartEvent', nome: 'Início' });

  assert.equal(r.criado.tipo, 'StartEvent');
  assert.equal(falso.chamadas.find((c) => c.fn === 'createShape').pai.id, 'Process_1');
});

/* ---------------------------------------------------------------- mover, alinhar, trocar tipo
 *
 * Os três verbos que faltavam na trilha de 2026-11-14 (T14/T15). O aluno pediu, textualmente,
 * "tira o outro anterior ali e põe para a linha de cima" e disse do que nasceu: "não tá na mesma
 * linha e parece que são duas coisas diferentes; era para ser contínuo". O agente só tinha a
 * metade destrutiva do pedido — removia e não movia.
 *
 * O que estes blocos protegem: moveu de verdade (leitura de volta da geometria), alinhou de
 * verdade (o `trigger` do bpmn-js é SILENCIOSO quando a regra recusa), e trocar o tipo NÃO
 * desmonta o que o aluno ligou. */

/**
 * Um processo com geometria e DUAS RAIAS — é o diagrama em que "põe na linha de cima" tem
 * sentido. Os nós saem em escadinha de propósito: é o desenho de que o aluno reclamou.
 */
function processoComGeometria() {
  const falso = criarModeladorFalso({ regras: () => true });
  const raia = (id, nome, y) => falso.guardar({
    id, type: 'bpmn:Lane', parent: falso.raiz, businessObject: { name: nome },
    x: 100, y, width: 800, height: 200, children: [],
  });
  const deCima = raia('Lane_cima', 'Atendimento', 100);
  const deBaixo = raia('Lane_baixo', 'Cozinha', 300);
  falso.raiz.children = [deCima, deBaixo];

  const no = (id, type, nome, x, y, width = 100, height = 80) => falso.guardar({
    id, type, parent: falso.raiz, businessObject: { name: nome },
    x, y, width, height, incoming: [], outgoing: [],
  });
  const inicio = no('StartEvent_1', 'bpmn:StartEvent', 'Pedido', 140, 350, 36, 36);
  const primeira = no('Task_1', 'bpmn:Task', 'Registrar pedido', 260, 330);
  const segunda = no('Task_2', 'bpmn:Task', 'Despachar', 420, 390);

  const modeling = falso.modelador.get('modeling');
  modeling.connect(inicio, primeira);
  modeling.connect(primeira, segunda);
  falso.chamadas.length = 0; // o cenário não conta como chamada do agente
  return { ...falso, inicio, primeira, segunda, deCima, deBaixo };
}

function montarGeometria(falso = processoComGeometria()) {
  const acesso = criarAcessoBpmn(falso.modelador);
  return {
    ...falso,
    acesso,
    exec: criarExecutoresDeEscrita({ acesso, pedirConfirmacao: async () => true }),
  };
}

testAsync('mover para outra raia: o elemento vai para o MEIO da faixa e o pai passa a ser ela', async () => {
  const g = montarGeometria();

  const r = await g.exec.mover({ id: 'Task_2', dentroDe: 'Lane_cima' });

  // A faixa de cima vai de 100 a 300: o centro dela é 200, e o elemento tem 80 de altura.
  const depois = g.acesso.caixaDe('Task_2');
  assert.equal(depois.y + depois.h / 2, 200);
  assert.equal(depois.x, 420, 'a coluna do processo não muda sem motivo');
  assert.equal(r.andou.y, -230);
  assert.equal(r.dentroDe.nome, 'Atendimento');
  // UM comando no commandStack: o `Ctrl+Z` do aluno desfaz o movimento inteiro.
  const movimentos = g.chamadas.filter((c) => c.fn === 'moveElements');
  assert.equal(movimentos.length, 1);
  assert.equal(movimentos[0].alvo, 'Lane_cima');
});

testAsync('mover para uma raia COM passos: vai para a linha deles, e não para o meio da faixa (chamado 7 de 05/12)', async () => {
  const falso = processoComGeometria();
  falso.guardar({
    id: 'Task_cima', type: 'bpmn:Task', parent: falso.raiz, businessObject: { name: 'Atender' },
    x: 120, y: 140, width: 100, height: 80, incoming: [], outgoing: [],
  });
  const g = montarGeometria(falso);

  await g.exec.mover({ id: 'Task_2', dentroDe: 'Lane_cima' });

  const depois = g.acesso.caixaDe('Task_2');
  assert.equal(depois.y + depois.h / 2, 180, 'na linha de "Atender", e não no meio da faixa (200)');
});

testAsync('conectar uma SEGUNDA saída de tarefa avisa que vira paralelo (chamado 8 de 05/12)', async () => {
  const falso = processoComGeometria();
  falso.guardar({
    id: 'Task_3', type: 'bpmn:Task', parent: falso.raiz, businessObject: { name: 'Revisar' },
    x: 600, y: 330, width: 100, height: 80, incoming: [], outgoing: [],
  });
  const g = montarGeometria(falso);

  const r = await g.exec.conectar({ de: 'Task_1', para: 'Task_3' });

  assert.match(r.paralelo ?? '', /"Registrar pedido" já saía para "Despachar"/);
  assert.match(r.paralelo, /decisão/);
  // E de onde a seta sai, com o id: o fim da fila que já saía (corrida 43 de 05/12).
  assert.match(r.paralelo, /conectar\(de: "Task_2", para: "Task_3"\)/);
  // A primeira saída não é paralelo de nada.
  const primeira = await g.exec.conectar({ de: 'Task_3', para: 'Task_2' });
  assert.equal(primeira.paralelo, undefined);
});

testAsync('mover relativo anda passos de 80 px — a mesma grade do autoPlace do bpmn-js', async () => {
  const g = montarGeometria();

  const r = await g.exec.mover({ id: 'Task_2', direcao: 'direita', passos: 2 });

  assert.deepEqual(r.andou, { x: 160, y: 0 });
  assert.equal(g.acesso.caixaDe('Task_2').x, 580);
});

testAsync('mover sem dizer para onde é `tipo_invalido` — e nada se mexe', async () => {
  const g = montarGeometria();

  await assert.rejects(
    () => g.exec.mover({ id: 'Task_2' }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /direita/.test(e.message) && /dentroDe/.test(e.message),
  );
  await assert.rejects(
    () => g.exec.mover({ id: 'Task_2', direcao: 'nordeste' }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /nordeste/.test(e.message),
  );
  assert.deepEqual(g.chamadas.filter((c) => c.fn === 'moveElements'), []);
});

testAsync('mover que NÃO move devolve `nada_mudou` — comando aceito não é desenho mudado', async () => {
  // O caso real: o bpmn-js aceita a chamada e a regra de dentro recusa o destino. Sem a leitura
  // de volta, o agente narraria "pronto, movi" sobre um desenho intacto.
  const falso = processoComGeometria();
  falso.modelador.get('modeling').moveElements = () => {};
  const g = montarGeometria(falso);

  await assert.rejects(
    () => g.exec.mover({ id: 'Task_2', direcao: 'cima' }),
    (e) => e.nome === ERROS_ESCRITA.NAO_MUDOU && /Task_2/.test(e.message),
  );
});

testAsync('alinhar na linha põe os centros na MESMA altura, e diz em qual', async () => {
  const g = montarGeometria();

  const r = await g.exec.alinhar({ ids: ['Task_1', 'Task_2'], eixo: 'linha' });

  const a = g.acesso.caixaDe('Task_1');
  const b = g.acesso.caixaDe('Task_2');
  assert.equal(a.y + a.h / 2, b.y + b.h / 2);
  assert.equal(r.em, a.y + a.h / 2);
  assert.equal(r.eixo, 'linha');
  assert.equal(r.alinhados.length, 2);
});

testAsync('alinhar o que JÁ está alinhado não é erro — portão que reprova a resposta certa ensina a ignorar portão', async () => {
  const g = montarGeometria();
  await g.exec.alinhar({ ids: ['Task_1', 'Task_2'], eixo: 'linha' });

  const r = await g.exec.alinhar({ ids: ['Task_1', 'Task_2'], eixo: 'linha' });

  assert.equal(r.alinhados.length, 2);
});

testAsync('alinhador SILENCIOSO devolve `nada_mudou` em vez de sucesso', async () => {
  // `AlignElements.trigger` não faz nada e não avisa quando a regra `elements.align` recusa.
  const falso = processoComGeometria();
  falso.modelador.get('alignElements').trigger = () => {};
  const g = montarGeometria(falso);

  await assert.rejects(
    () => g.exec.alinhar({ ids: ['Task_1', 'Task_2'], eixo: 'linha' }),
    (e) => e.nome === ERROS_ESCRITA.NAO_MUDOU && /fora de linha/.test(e.message),
  );
});

testAsync('alinhar pede dois ids e um eixo conhecido', async () => {
  const g = montarGeometria();

  await assert.rejects(
    () => g.exec.alinhar({ ids: ['Task_1'], eixo: 'linha' }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /dois ids/.test(e.message),
  );
  await assert.rejects(
    () => g.exec.alinhar({ ids: ['Task_1', 'Task_2'], eixo: 'diagonal' }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /linha/.test(e.message),
  );
});

testAsync('página sem o alinhamento do bpmn-js recusa com nome, não estoura', async () => {
  const falso = criarModeladorFalso({ regras: () => true, semAlinhador: true });
  falso.guardar({ id: 'A', type: 'bpmn:Task', parent: falso.raiz, businessObject: {}, x: 0, y: 0, width: 100, height: 80 });
  falso.guardar({ id: 'B', type: 'bpmn:Task', parent: falso.raiz, businessObject: {}, x: 200, y: 40, width: 100, height: 80 });
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  await assert.rejects(
    () => exec.alinhar({ ids: ['A', 'B'], eixo: 'linha' }),
    (e) => e.nome === ERROS_ESCRITA.NAO_EDITAVEL,
  );
});

testAsync('trocar o tipo preserva o nome e as LIGAÇÕES — e devolve o id novo', async () => {
  // O caminho ingênuo (remover e criar) levaria embora as duas setas que o aluno desenhou. É por
  // isso que o verbo existe: ele pediu para mudar um símbolo, não para desmontar o processo.
  const g = montarGeometria();

  const r = await g.exec.trocar_tipo({ id: 'Task_1', tipo: 'ExclusiveGateway' });

  assert.equal(r.de.tipo, 'Task');
  assert.equal(r.para.tipo, 'ExclusiveGateway');
  assert.equal(r.para.nome, 'Registrar pedido');
  assert.notEqual(r.idNovo, 'Task_1');
  assert.equal(r.ligacoesPreservadas, 2, 'uma entrada e uma saída seguem no lugar');
  // O id antigo não existe mais: é esse fato que o modelo precisa receber.
  assert.equal(g.acesso.porId('Task_1'), null);
  const { entradas, saidas } = g.acesso.entradasESaidas(r.idNovo);
  assert.equal(entradas[0].source.id, 'StartEvent_1');
  assert.equal(saidas[0].target.id, 'Task_2');
});

testAsync('trocar para o tipo que o elemento JÁ tem é `nada_mudou`, sem tocar no desenho', async () => {
  const g = montarGeometria();

  await assert.rejects(
    () => g.exec.trocar_tipo({ id: 'Task_1', tipo: 'Task' }),
    (e) => e.nome === ERROS_ESCRITA.NAO_MUDOU && /já é/.test(e.message),
  );
  assert.deepEqual(g.chamadas.filter((c) => c.fn === 'bpmnReplace.replaceElement'), []);
});

/* ---------------------------------------------------------------- inserir no meio */

testAsync('inserir no meio: A -> B vira A -> novo -> B, num comando só', async () => {
  // O pedido da trilha: "esqueci de verificar o pagamento". Com `depoisDe` nasceria um RAMO.
  const g = montarGeometria();

  const r = await g.exec.criar_elemento({
    tipo: 'Task', nome: 'Verificar pagamento', entre: ['Task_1', 'Task_2'],
  });

  assert.equal(r.inseridoEntre.de.id, 'Task_1');
  assert.equal(r.inseridoEntre.para.id, 'Task_2');
  assert.equal(r.criado.nome, 'Verificar pagamento');
  // O caminho passa pelo novo: é isso que separa "inseriu" de "desenhou ao lado".
  assert.equal(g.primeira.outgoing[0].target.id, r.criado.id);
  assert.equal(g.segunda.incoming[0].source.id, r.criado.id);
  assert.deepEqual(r.religado, { entradas: 1, saidas: 1 });
  // UM `createShape`: o religamento é do bpmn-js, dentro do mesmo comando (um `Ctrl+Z`).
  assert.equal(g.chamadas.filter((c) => c.fn === 'createShape').length, 1);
});

testAsync('`entre` sem fluxo entre os dois é `sem_lugar` com os dois ids — e nada é desenhado', async () => {
  const g = montarGeometria();

  await assert.rejects(
    () => g.exec.criar_elemento({ tipo: 'Task', entre: ['StartEvent_1', 'Task_2'] }),
    (e) => e.nome === ERROS_ESCRITA.SEM_LUGAR && /StartEvent_1/.test(e.message) && /Task_2/.test(e.message),
  );
  assert.deepEqual(g.chamadas.filter((c) => c.fn === 'createShape'), []);
});

testAsync('`depoisDe` uma SETA é recusado com as duas pontas dela, e nada é desenhado (pobre 4 de 05/12)', async () => {
  // O modelo pediu o fim "depois de Flow_1872ssg": o bpmn-js criou a forma sem posição, estourou
  // no SVG e deixou um fim solto no desenho, com o tutor dizendo que não deu.
  const g = montarGeometria();
  const seta = g.primeira.outgoing[0];
  await assert.rejects(
    () => g.exec.criar_elemento({ tipo: 'EndEvent', nome: 'Entregue', depoisDe: seta.id }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /Task_1/.test(e.message) && /Task_2/.test(e.message),
  );
  assert.deepEqual(g.chamadas.filter((c) => c.fn === 'createShape' || c.fn === 'appendShape'), []);
});

testAsync('`entre` com um id só é `tipo_invalido`', async () => {
  const g = montarGeometria();

  await assert.rejects(
    () => g.exec.criar_elemento({ tipo: 'Task', entre: ['Task_1'] }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /dois ids/.test(e.message),
  );
});

testAsync('o GEMEO vira recusa: criar duas vezes o mesmo no mesmo lugar', async () => {
  // ⚠ Dois gemeos entregues ao dono em 2026-11-15: "conferir estoque" duas vezes e "Notify
  // delay" duas vezes. Nos dois o modelo criou, conferiu o desenho, nao reconheceu o proprio
  // trabalho e criou de novo — e o aluno ficou com um elemento a mais no processo dele.
  const g = montarGeometria();

  const primeiro = await g.exec.criar_elemento({ tipo: 'Task', nome: 'Notify delay', depoisDe: 'Task_1' });
  assert.ok(primeiro.criado?.id, 'o primeiro nasce normalmente');

  const segundo = await g.exec.criar_elemento({ tipo: 'Task', nome: 'Notify delay', depoisDe: 'Task_1' })
    .then(() => null, (err) => err);
  assert.ok(segundo, 'o segundo vira recusa');
  assert.equal(segundo.nome, 'ja_existe', 'com o nome do erro, que e o que o modelo le');
  assert.match(segundo.message, /Notify delay/, 'e o id/nome do que ja existe, para ele seguir dali');

  // E um nome DIFERENTE no mesmo lugar continua passando: a guarda e contra o gemeo, nao contra criar.
  const outro = await g.exec.criar_elemento({ tipo: 'Task', nome: 'Avisar o cliente', depoisDe: 'Task_1' });
  assert.ok(outro.criado?.id);
});

testAsync('criar depois de quem JÁ tem saída ENCADEIA; ramo só quando pedido', async () => {
  // ⚠ Era o contrário, e custou a confiança do dono numa sessão ao vivo (2026-11-15): ele pediu
  // "cria uma tarefa conferir estoque depois do início", a âncora já tinha saída, e a tarefa
  // nasceu como RAMO PARALELO pendurado embaixo. Para quem fala, "depois do início" é a próxima
  // etapa do caminho. A decisão é do DESENHO (tem uma saída de sequência?), nunca da frase.
  const g = montarGeometria();

  const meio = await g.exec.criar_elemento({ tipo: 'Task', nome: 'Avisar cliente', depoisDe: 'Task_1' });
  assert.ok(meio.inseridoEntre, 'entrou no meio do caminho que já existia');
  assert.equal(meio.inseridoEntre.de.id, 'Task_1');
  assert.ok(!/caminho paralelo/.test(meio.tela ?? ''), 'encadear não é ramificar');

  const ramo = await g.exec.criar_elemento({ tipo: 'Task', nome: 'Avisar de novo', depoisDe: 'Task_1', comoRamo: true });
  assert.equal(ramo.inseridoEntre, null, 'com comoRamo o aluno pediu o segundo caminho');
  assert.match(ramo.tela, /caminho paralelo/);

  const emLinha = await g.exec.criar_elemento({ tipo: 'EndEvent', nome: 'Fim', depoisDe: 'Task_2' });
  assert.ok(!/caminho paralelo/.test(emLinha.tela), 'continuação da linha não é ramo');
});

/* ---------------------------------------------------------------- raia por passo (D2)
 *
 * O juiz da descrição livre (2026-12-03) contou 11 tarefas na raia de outra pessoa: o passo
 * encadeado só sabia herdar a linha do anterior. A coluna continua do `autoPlace`; só o y vai
 * para o centro da raia dita. */

const posicoesDoAppend = (g) => g.chamadas.filter((c) => c.fn === 'appendShape').map((c) => c.posicao);

testAsync('dois passos seguidos em raias diferentes: cada um no centro da SUA raia', async () => {
  const g = montarGeometria();

  const r = await g.exec.criar_sequencia({
    depoisDe: 'Task_2',
    passos: [
      { tipo: 'Task', nome: 'Cozinhar', raia: 'Cozinha' },
      // Pelo nome que o aluno fala, sem caixa nem acento: é o que o modelo repassa.
      { tipo: 'Task', nome: 'Servir', raia: 'ATENDIMENTO' },
      // Sem raia: a linha do anterior, como sempre.
      { tipo: 'EndEvent', nome: 'Fim' },
    ],
  });

  assert.equal(r.criados.length, 3);
  const [cozinhar, servir, fim] = posicoesDoAppend(g);
  // Cozinha vai de 300 a 500; Atendimento, de 100 a 300. A âncora (y 390) já está na Cozinha:
  // ali a vaga é a do bpmn-js; só quem MUDA de raia vai para o centro da nova.
  assert.equal(cozinhar.y, 390);
  assert.equal(servir.y, 200);
  assert.notEqual(fim.y, 200, 'sem raia, o y é o do autoPlace (o dublê devolve a linha da âncora)');
  // A coluna NÃO muda: é a do autoPlace (o dublê põe 180 à direita da âncora).
  assert.equal(cozinhar.x, 420 + 180);
});

testAsync('raia por id também vale, e no ramo de uma decisão também', async () => {
  const g = montarGeometria();

  const d = await g.exec.criar_decisao({
    pergunta: 'Tem ingrediente?', depoisDe: 'Task_2', raia: 'Lane_cima',
    caminhos: [
      { rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Preparar', raia: 'Lane_baixo' }, { tipo: 'Task', nome: 'Embalar' }] },
      { rotulo: 'Não', passos: [{ tipo: 'Task', nome: 'Avisar cliente', raia: 'Atendimento' }] },
    ],
  });

  assert.equal(d.parou, null);
  const [gateway, preparar, embalar, avisar] = posicoesDoAppend(g);
  assert.equal(gateway.y, 200, 'a decisão fica na raia de quem decide');
  // A LINHA da raia de baixo é a do primeiro passo dela (o início, centro em 368), não o centro
  // da faixa (400): o centro muda quando a raia cresce, e a linha torta era isso (corrida 22 de 04/12).
  assert.equal(preparar.y, 368);
  assert.notEqual(embalar.y, 200, 'sem raia, segue a linha do anterior');
  assert.equal(avisar.y, 200);
});

testAsync('raia que não existe recusa ANTES de desenhar, com as raias que existem', async () => {
  const g = montarGeometria();

  await assert.rejects(
    g.exec.criar_sequencia({
      depoisDe: 'Task_2',
      passos: [{ tipo: 'Task', nome: 'Cozinhar', raia: 'Cozinha' }, { tipo: 'Task', nome: 'Entregar', raia: 'Entregador' }],
    }),
    (err) => {
      assert.equal(err.nome, ERROS_ESCRITA.NAO_ENCONTRADO);
      assert.match(err.message, /"Atendimento" \(Lane_cima\).*"Cozinha" \(Lane_baixo\)/);
      assert.deepEqual(err.candidatos.map((c) => c.id), ['Lane_cima', 'Lane_baixo']);
      return true;
    },
  );
  // Metade da fila na tela e a outra recusada é pior que nada: nem o passo certo entrou.
  assert.equal(posicoesDoAppend(g).length, 0);

  await assert.rejects(
    g.exec.criar_decisao({
      pergunta: 'Pago?', depoisDe: 'Task_2',
      caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'Task', raia: 'Financeiro' }] }],
    }),
    (err) => err.nome === ERROS_ESCRITA.NAO_ENCONTRADO,
  );
  assert.equal(posicoesDoAppend(g).length, 0, 'nem o gateway nasce');
});

testAsync('JÁ na raia dita, a vaga do bpmn-js fica — e caixa idêntica é vaga tomada', async () => {
  // ⚠ Corrida ao vivo de 2026-12-03: forçar o centro da raia desfazia o desvio do bpmn-js, e o 2º
  // caminho de uma decisão nascia exatamente em cima do 1º. E o empurrão não via: caixa igual
  // passava por "fundo", porque `dentro` vale nos dois sentidos quando as duas são iguais.
  const g = montarGeometria();
  // O dublê do autoPlace devolve (âncora.x + 180, âncora.y) = (600, 390): a caixa vai de 550,350.
  g.guardar({ id: 'Task_irma', type: 'bpmn:Task', parent: g.raiz, businessObject: { name: 'Irmã' }, x: 550, y: 350, width: 100, height: 80 });

  await g.exec.criar_elemento({ tipo: 'Task', nome: 'Lavar', depoisDe: 'Task_2', raia: 'Cozinha' });

  const [p] = posicoesDoAppend(g);
  assert.equal(p.y, 390, 'já estava na Cozinha (300 a 500): o y do bpmn-js não é trocado pelo centro');
  assert.ok(p.x > 600, `a irmã idêntica ocupa a vaga: empurrou para ${p.x}`);
});

testAsync('passo solto com raia nasce DENTRO dela', async () => {
  const g = montarGeometria();

  await g.exec.criar_elemento({ tipo: 'StartEvent', nome: 'Outro pedido', raia: 'Cozinha' });

  const criou = g.chamadas.find((c) => c.fn === 'createShape');
  assert.equal(criou.pai.id, 'Lane_baixo');
  assert.equal(criou.posicao.y, 400);
});

/* ---------------------------------------------------------------- pool e raia
 *
 * O pedido que faltava: *"cria uma raia para o entregador"*. Estava fora da lista de tipos
 * criáveis de propósito — pool e raia não são "mais um elemento": o PRIMEIRO pool troca a raiz do
 * XML do aluno (`bpmn:Process` → `bpmn:Collaboration`) e adota todo o desenho, e a primeira raia
 * cria DUAS faixas. Os dois fatos vão no resultado, porque o aluno vê o desenho mudar e pediu uma
 * coisa pequena. */

testAsync('o primeiro pool de um processo plano ADOTA o desenho — e o resultado diz isso', async () => {
  const falso = criarModeladorFalso();
  falso.guardar({
    id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: falso.raiz, businessObject: { name: 'Pedido' },
    x: 200, y: 200, width: 36, height: 36, incoming: [], outgoing: [],
  });
  falso.guardar({
    id: 'Task_1', type: 'bpmn:Task', parent: falso.raiz, businessObject: { name: 'Assar' },
    x: 300, y: 180, width: 100, height: 80, incoming: [], outgoing: [],
  });
  const acesso = criarAcessoBpmn(falso.modelador);
  const exec = criarExecutoresDeEscrita({ acesso, pedirConfirmacao: async () => true });

  const r = await exec.criar_pool({ nome: 'Pizzaria' });

  assert.equal(r.criado.tipo, 'Participant');
  assert.equal(r.criado.nome, 'Pizzaria');
  // Os dois fatos que explicam ao aluno por que o desenho inteiro mudou de lugar, ditos pela
  // leitura da tela: o campo por caso (`virouColaboracao`/`adotou`) foi aposentado.
  assert.match(r.tela, /virou uma colaboração/);
  assert.match(r.tela, /as 2 formas que já estavam desenhadas/);
  assert.equal(r.virouColaboracao, undefined);
  assert.equal(r.adotou, undefined);
  assert.equal(acesso.raiz().type, 'bpmn:Collaboration');
  // ⚠ A fábrica certa: participante SEM `processRef` é pool que não guarda nada.
  assert.ok(falso.chamadas.some((c) => c.fn === 'elementFactory.createParticipantShape'));
  // E o pool ENVOLVE o que adotou: criado por comando, o bpmn-js não o redimensiona sozinho —
  // conteúdo maior que 600×250 ficaria desenhado fora do próprio pool.
  const caixa = acesso.caixaDe(r.criado.id);
  assert.ok(caixa.x <= 200 - 50, `pool começa em ${caixa.x}`);
  assert.ok(caixa.x + caixa.w >= 400 + 20, `pool termina em ${caixa.x + caixa.w}`);
  assert.ok(caixa.y <= 180 - 20 && caixa.y + caixa.h >= 236 + 20);
});

testAsync('numa colaboração o pool novo nasce ABAIXO dos que já existem, sem mexer na raiz', async () => {
  const falso = colaboracaoFalsa();
  const acesso = criarAcessoBpmn(falso.modelador);
  const exec = criarExecutoresDeEscrita({ acesso, pedirConfirmacao: async () => true });

  const r = await exec.criar_pool({ nome: 'Entregador' });

  // Nada foi reestruturado: a leitura NÃO pode dizer que o diagrama virou colaboração (já era).
  assert.ok(!/virou uma colaboração/.test(r.tela));
  assert.match(r.tela, /O diagrama é uma colaboração/);
  assert.equal(r.poolsAntes, 2);
  assert.equal(r.totalDePools, 3);
  // Os pools de `colaboracaoFalsa` terminam em y=520; o novo entra embaixo, alinhado à esquerda.
  const caixa = acesso.caixaDe(r.criado.id);
  assert.ok(caixa.y >= 520, `nasceu em y=${caixa.y}`);
  assert.equal(caixa.x, 100);
});

testAsync('desfazer o primeiro pool devolve a raiz a processo — um Ctrl+Z, não dois', async () => {
  const falso = criarModeladorFalso();
  falso.guardar({
    id: 'Task_1', type: 'bpmn:Task', parent: falso.raiz, businessObject: { name: 'Assar' },
    x: 300, y: 180, width: 100, height: 80, incoming: [], outgoing: [],
  });
  const acesso = criarAcessoBpmn(falso.modelador);
  const exec = criarExecutoresDeEscrita({ acesso, pedirConfirmacao: async () => true });
  const r = await exec.criar_pool({});

  await exec.desfazer();

  assert.equal(acesso.porId(r.criado.id), null);
  assert.equal(acesso.raiz().type, 'bpmn:Process');
  assert.equal(acesso.porId('Task_1').parent, falso.raiz);
});

testAsync('raia num diagrama SEM pool é `sem_lugar` com o próximo passo no texto', async () => {
  // O modelo resolve isto sozinho se a recusa disser o que fazer — e não resolve com "deu erro".
  const falso = criarModeladorFalso();
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  await assert.rejects(
    () => exec.criar_raia({ nome: 'Entregador' }),
    (e) => e.nome === ERROS_ESCRITA.SEM_LUGAR && /pool primeiro/.test(e.message),
  );
  assert.deepEqual(falso.chamadas.filter((c) => c.fn === 'addLane'), []);
});

testAsync('com mais de um pool, a raia PERGUNTA em qual — e devolve os nomes', async () => {
  const falso = colaboracaoFalsa();
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  await assert.rejects(
    () => exec.criar_raia({ nome: 'Entregador' }),
    (e) => e.nome === ERROS_ESCRITA.SEM_LUGAR && /Pizza Customer/.test(e.message) && /Pizza vendor/.test(e.message),
  );
  assert.deepEqual(falso.chamadas.filter((c) => c.fn === 'addLane'), []);
});

testAsync('a PRIMEIRA raia de um pool cria duas faixas, e o resultado avisa', async () => {
  const falso = colaboracaoFalsa();
  const acesso = criarAcessoBpmn(falso.modelador);
  const exec = criarExecutoresDeEscrita({ acesso, pedirConfirmacao: async () => true });

  const r = await exec.criar_raia({ nome: 'Entregador', dentroDe: 'Pool_loja' });

  assert.equal(r.criada.tipo, 'Lane');
  assert.equal(r.criada.nome, 'Entregador');
  assert.equal(r.em.id, 'Pool_loja');
  assert.equal(r.raiasAntes, 0);
  assert.equal(r.raiasAgora, 2, 'a do conteúdo que já estava lá + a nova');
  assert.match(r.tela, /passou de 0 para 2 faixas/, 'a leitura avisa a faixa que ele não pediu');
  assert.equal(r.criouAFaixaDoQueJaExistia, undefined);

  // O primeiro nome vai para a faixa que ADOTOU o conteúdo (a do topo do pool, no dublê).
  const doPool = falso.mapa.get('Pool_loja');
  assert.equal(falso.mapa.get(r.criada.id).y, doPool.y ?? 0);

  // ⚠ D5 (juiz da descrição livre, 2026-12-03): a segunda NOMEIA a faixa que sobrou, em vez de
  // somar uma terceira e deixar uma raia sem nome no pool do aluno.
  const segunda = await exec.criar_raia({ nome: 'Atendimento', dentroDe: 'Pool_loja', onde: 'acima' });
  assert.equal(segunda.raiasAgora, 2);
  assert.equal(segunda.criada.nome, 'Atendimento');
  assert.ok(!/passou de/.test(segunda.tela), 'a segunda raia entra sozinha, sem surpresa a contar');

  // A terceira, sem órfã para nomear, cria de verdade.
  const terceira = await exec.criar_raia({ nome: 'Cozinha', dentroDe: 'Pool_loja', onde: 'acima' });
  assert.equal(terceira.raiasAgora, 3);
  assert.equal(terceira.onde, 'acima');
  assert.deepEqual(falso.chamadas.filter((c) => c.fn === 'addLane').map((c) => c.lugar), ['bottom', 'top']);
});

testAsync('alvo que não é pool nem raia, e `onde` desconhecido, são recusas nomeadas', async () => {
  const falso = colaboracaoFalsa();
  falso.guardar({ id: 'Task_1', type: 'bpmn:Task', parent: falso.raiz, businessObject: {}, x: 150, y: 150, width: 100, height: 80 });
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  await assert.rejects(
    () => exec.criar_raia({ dentroDe: 'Task_1' }),
    (e) => e.nome === ERROS_ESCRITA.SEM_LUGAR && /não é um pool/.test(e.message),
  );
  await assert.rejects(
    () => exec.criar_raia({ dentroDe: 'Pool_loja', onde: 'no meio' }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /abaixo/.test(e.message),
  );
  assert.deepEqual(falso.chamadas.filter((c) => c.fn === 'addLane'), []);
});

/* ---------------------------------------------------------------- desfazer e destacar */

/* ---------------------------------------------------------------- a folha limpa */

/**
 * A folha limpa e' ato da PAGINA (autosave, trilha, tira do que esta' aberto), entao o teste
 * injeta a pagina como funcao e mede o que o agente faz com ela.
 */
function montarFolhaLimpa({ confirmar = async () => true, comPagina = true } = {}) {
  const falso = criarModeladorFalso();
  const acesso = criarAcessoBpmn(falso.modelador);
  falso.guardar({ id: 'Task_1', type: 'bpmn:Task', parent: falso.raiz, businessObject: { name: 'Receber' }, incoming: [], outgoing: [] });
  const chamadas = [];
  const exec = criarExecutoresDeEscrita({
    acesso,
    pedirConfirmacao: async (pedido) => { chamadas.push(pedido); return confirmar(pedido); },
    portoes: ACOES_COM_PORTAO,
    comecarDoZero: comPagina ? async (opcoes) => { chamadas.push({ pagina: true, ...opcoes }); return { feito: true }; } : null,
  });
  return { ...falso, acesso, exec, chamadas };
}

testAsync('comecar do zero PERGUNTA antes, e a pergunta carrega a versao do diagrama', async () => {
  const { exec, chamadas } = montarFolhaLimpa({ confirmar: async () => true });
  const r = await exec.comecar_do_zero();

  const pedido = chamadas.find((c) => c.acao);
  assert.ok(pedido, 'ninguem foi perguntado antes de limpar a tela');
  assert.equal(pedido.acao, 'comecar_do_zero');
  assert.ok(pedido.versao, 'a pergunta precisa carregar a versao do diagrama (H14)');
  assert.equal(r.comecou, true);
  // O numero do que saiu e' o tamanho do que a pessoa perdeu de vista.
  assert.equal(r.formasAntes, 1, 'o resultado deveria contar o que estava na tela');
  assert.equal(r.oAnteriorSaiu, true);
});

testAsync('aluno RECUSANDO e fato que volta ao modelo \u2014 e a pagina nao e chamada', async () => {
  const { exec, chamadas } = montarFolhaLimpa({ confirmar: async () => false });
  const r = await exec.comecar_do_zero();

  assert.equal(r.comecou, false);
  assert.equal(r.recusadoPeloAluno, true);
  assert.ok(!chamadas.some((c) => c.pagina), 'a pagina foi chamada mesmo com o aluno recusando');
});

testAsync('pagina que nao troca o diagrama recusa com nome, sem perguntar nada', async () => {
  const { exec, chamadas } = montarFolhaLimpa({ comPagina: false });
  await assert.rejects(
    () => exec.comecar_do_zero(),
    (e) => e.nome === ERROS_ESCRITA.NAO_EDITAVEL,
  );
  assert.equal(chamadas.length, 0, 'perguntou ao aluno algo que nao teria como fazer');
});

/* ---------------------------------------------------------------- o caminho da decisao */

/**
 * Monta uma DECISAO com o primeiro caminho ja' aberto — o estado em que o modelo travava.
 *
 * ⚠ E' o cenario exato da sessao do dono (2026-11-17): o gateway tem UMA saida, e o que falta e'
 * a segunda. Com `depoisDe` isso encadeia (entra no meio do primeiro caminho), e era por ali que
 * o modelo ia, porque era a unica coisa que a declaracao oferecia.
 */
async function montarDecisao() {
  const g = montar();
  g.guardar({ id: 'Gateway_1', type: 'bpmn:ExclusiveGateway', parent: g.raiz, businessObject: { name: 'Tem componentes?' }, incoming: [], outgoing: [] });
  const primeiro = await g.exec.criar_elemento({ tipo: 'Task', nome: 'Montar base', depoisDe: 'Gateway_1' });
  return { ...g, primeiro };
}

const saidasDe = (acesso, id) => acesso.entradasESaidas(id).saidas;

testAsync('ramificar abre a SEGUNDA saida da decisao — nao encadeia na primeira', async () => {
  const { exec, acesso, primeiro } = await montarDecisao();
  assert.equal(saidasDe(acesso, 'Gateway_1').length, 1, 'o primeiro caminho deveria existir');

  const r = await exec.ramificar({ decisao: 'Gateway_1', tipo: 'Task', nome: 'Gerar resultado', rotulo: 'N\u00e3o' });

  const saidas = saidasDe(acesso, 'Gateway_1');
  assert.equal(saidas.length, 2, 'a decisao ficou com um caminho so');
  // E o primeiro caminho continua INTEIRO: encadear teria posto o novo no meio dele.
  const alvos = saidas.map((c) => c.target.id);
  assert.ok(alvos.includes(primeiro.criado.id), 'o primeiro caminho foi quebrado');
  assert.ok(alvos.includes(r.criado.id), 'o caminho novo nao saiu da decisao');
});

testAsync('o ROTULO fica na seta, e o id dela nunca precisa sair daqui', async () => {
  const { exec, acesso } = await montarDecisao();
  const r = await exec.ramificar({ decisao: 'Gateway_1', tipo: 'Task', nome: 'Gerar resultado', rotulo: 'N\u00e3o' });

  const seta = acesso.porId(r.caminho.id);
  assert.equal(seta.businessObject.name, 'N\u00e3o', 'a seta ficou sem o rotulo do caminho');
  // O contrato com o modelo: ele recebe o rotulo, nunca precisa carregar o id da ligacao.
  assert.equal(r.caminho.rotulo, 'N\u00e3o');
  assert.equal(r.caminhosDaDecisao, 2, 'o resultado deveria contar os caminhos da decisao');
  assert.equal(r.rotulados, 1, 'so o caminho novo tem rotulo neste ponto');
});

testAsync('caminho com rotulo so sai de DECISAO, e a recusa diz o que usar no lugar', async () => {
  const { exec, raiz, guardar } = montar();
  guardar({ id: 'Task_1', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'Receber' }, incoming: [], outgoing: [] });

  await assert.rejects(
    () => exec.ramificar({ decisao: 'Task_1', tipo: 'Task', rotulo: 'Sim' }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /comoRamo/.test(e.message),
  );
});

testAsync('caminho sem rotulo e recusado: seta sem resposta nao e caminho de decisao', async () => {
  const { exec } = await montarDecisao();
  await assert.rejects(
    () => exec.ramificar({ decisao: 'Gateway_1', tipo: 'Task', rotulo: '   ' }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /rotulo|r\u00f3tulo/i.test(e.message),
  );
});

testAsync('a leitura da tela conta os caminhos de cada decisao', async () => {
  const { exec, acesso } = await montarDecisao();
  // Um caminho, nenhum rotulo: a decisao esta' pela metade e o fato tem de estar legivel.
  assert.deepEqual(acesso.caminhosDe('Gateway_1'), { caminhos: 1, rotulados: 0 });

  await exec.ramificar({ decisao: 'Gateway_1', tipo: 'Task', nome: 'Gerar resultado', rotulo: 'N\u00e3o' });
  assert.deepEqual(acesso.caminhosDe('Gateway_1'), { caminhos: 2, rotulados: 1 });
});

testAsync('desfazer pela conversa é a MESMA pilha do Ctrl+Z: criar com nome é UM passo (T12)', async () => {
  // A declaração promete isto ao modelo, então o teste cobra. Era o contrário até 2026-11-15:
  // criar com nome custava dois `Ctrl+Z` (a forma e o rótulo), e a primeira desfeita deixava na
  // tela uma caixa anônima que o aluno não pediu. Promessa na descrição sem portão apodrece.
  const g = montarGeometria();
  const criado = await g.exec.criar_elemento({ tipo: 'Task', nome: 'Verificar pagamento', depoisDe: 'Task_2' });
  assert.equal(g.acesso.porId(criado.criado.id).businessObject.name, 'Verificar pagamento');

  const unico = await g.exec.desfazer();
  assert.equal(unico.desfeito, true);
  assert.equal(unico.desfeitos, 1);
  // UMA desfeita tira o elemento, o nome e a ligação — não sobra forma anônima na tela.
  assert.ok(unico.sairamDoDiagrama.includes(criado.criado.id));
  assert.equal(g.acesso.porId(criado.criado.id), null);
});

testAsync('desfazer EM LOTE volta o turno inteiro, e conta o que de fato voltou (E1)', async () => {
  // O agente escreveu três vezes no mesmo turno e o aluno diz "desfaz isso tudo". Um `undo` por
  // chamada fazia o modelo gastar um turno por comando; `quantos` resolve em uma chamada.
  const g = montarGeometria();
  const a = await g.exec.criar_elemento({ tipo: 'Task', nome: 'Primeira', depoisDe: 'Task_2' });
  const b = await g.exec.criar_elemento({ tipo: 'Task', nome: 'Segunda', depoisDe: a.criado.id });
  const c = await g.exec.criar_elemento({ tipo: 'Task', nome: 'Terceira', depoisDe: b.criado.id });

  const lote = await g.exec.desfazer({ quantos: 3 });
  assert.equal(lote.desfeitos, 3);
  assert.equal(lote.pedidos, 3);
  for (const id of [a.criado.id, b.criado.id, c.criado.id]) assert.equal(g.acesso.porId(id), null);
});

testAsync('pedir mais do que a pilha tem desfaz o que dá — e DIZ quantos, sem inventar', async () => {
  // "Desfiz 9" numa pilha de 1 seria a ferramenta assinando o que não aconteceu. E o teto de 10
  // existe porque a pilha é a MESMA do aluno: um lote maior apagaria o trabalho dele.
  const g = montarGeometria();
  await g.exec.criar_elemento({ tipo: 'Task', nome: 'Só uma', depoisDe: 'Task_2' });

  const lote = await g.exec.desfazer({ quantos: 99 });
  assert.equal(lote.desfeitos, 1);
  assert.equal(lote.pedidos, 10);
  assert.equal(lote.aindaDaParaDesfazer, false);
});

testAsync('desfazer com a pilha vazia é `nada_mudou` — não "pronto, desfiz"', async () => {
  const g = montarGeometria();

  await assert.rejects(
    () => g.exec.desfazer(),
    (e) => e.nome === ERROS_ESCRITA.NAO_MUDOU && /nada para desfazer/.test(e.message),
  );
});

testAsync('página sem histórico de comandos recusa desfazer com nome', async () => {
  const falso = criarModeladorFalso({ semPilha: true });
  const exec = criarExecutoresDeEscrita({ acesso: criarAcessoBpmn(falso.modelador), pedirConfirmacao: async () => true });

  await assert.rejects(
    () => exec.desfazer(),
    (e) => e.nome === ERROS_ESCRITA.NAO_EDITAVEL,
  );
});

testAsync('destacar pinta no DI — e a cor é LIDA de volta de onde o desenho a lê', async () => {
  const g = montarGeometria();

  const r = await g.exec.destacar({ ids: ['Task_1', 'Task_2'], cor: 'vermelho' });

  assert.equal(r.cor, 'vermelho');
  assert.equal(r.destacados.length, 2);
  assert.equal(g.acesso.corDe('Task_1').fundo, '#FFCDD2');
  assert.equal(g.acesso.corDe('Task_2').borda, '#E53935');
});

testAsync('destacar com `nenhuma` limpa a cor', async () => {
  const g = montarGeometria();
  await g.exec.destacar({ ids: ['Task_1'], cor: 'verde' });

  await g.exec.destacar({ ids: ['Task_1'], cor: 'nenhuma' });

  assert.equal(g.acesso.corDe('Task_1').fundo, null);
});

testAsync('cor fora da paleta e lista vazia são `tipo_invalido` — e nada é pintado', async () => {
  // Cor livre vinda do modelo põe cinza sobre cinza, e quem perde a leitura do diagrama é o aluno.
  const g = montarGeometria();

  await assert.rejects(
    () => g.exec.destacar({ ids: ['Task_1'], cor: 'ciano' }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /vermelho/.test(e.message),
  );
  await assert.rejects(
    () => g.exec.destacar({ ids: [], cor: 'verde' }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO,
  );
  assert.deepEqual(g.chamadas.filter((c) => c.fn === 'setColor'), []);
});

testAsync('cor que não pega devolve `nada_mudou`', async () => {
  const falso = processoComGeometria();
  falso.modelador.get('modeling').setColor = () => {};
  const g = montarGeometria(falso);

  await assert.rejects(
    () => g.exec.destacar({ ids: ['Task_1'], cor: 'azul' }),
    (e) => e.nome === ERROS_ESCRITA.NAO_MUDOU && /Task_1/.test(e.message),
  );
});

/* ---------------------------------------------------------------- a fila numa chamada */

testAsync('a fila de seis passos nasce encadeada, na ordem, numa chamada so', async () => {
  // Change `one-call-for-a-whole-sequence`: o que esta change compra nao e' desenho novo -- e'
  // UMA volta ao modelo em vez de seis. O desenho tem de sair identico ao de seis chamadas.
  const { exec, acesso, raiz, guardar } = montar();
  guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: raiz, businessObject: {}, incoming: [], outgoing: [] });

  const r = await exec.criar_sequencia({
    depoisDe: 'StartEvent_1',
    passos: [
      { tipo: 'Task', nome: 'Receber pedido' },
      { tipo: 'Task', nome: 'Conferir estoque' },
      { tipo: 'Task', nome: 'Cotar fornecedores' },
      { tipo: 'Task', nome: 'Escolher fornecedor' },
      { tipo: 'Task', nome: 'Emitir ordem' },
      { tipo: 'EndEvent', nome: 'Material recebido' },
    ],
  });

  assert.equal(r.criados.length, 6);
  assert.equal(r.parou, null);
  assert.deepEqual(r.criados.map((c) => c.nome), [
    'Receber pedido', 'Conferir estoque', 'Cotar fornecedores',
    'Escolher fornecedor', 'Emitir ordem', 'Material recebido',
  ]);

  // O ENCADEAMENTO, lido do desenho: a entrada de cada passo vem do passo anterior.
  const antes = ['StartEvent_1', ...r.criados.slice(0, -1).map((c) => c.id)];
  r.criados.forEach((c, i) => {
    const entradas = acesso.entradasESaidas(c.id).entradas;
    assert.equal(entradas[0]?.source?.id, antes[i], `passo ${i + 1} ligado em ${entradas[0]?.source?.id}`);
  });
});

testAsync('falha no MEIO devolve o que entrou -- nunca estoura', async () => {
  /**
   * ⚠ A regra do D3, e ela e' mecanica: exceção virа `{ok:false}` no despachante e o corpo e'
   * DESCARTADO. Lançar aqui diria ao modelo que nada aconteceu enquanto o aluno olha tres
   * elementos novos na tela -- e ele tentaria a fila inteira de novo.
   */
  const { exec, acesso, raiz, guardar } = montar();
  guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: raiz, businessObject: {}, incoming: [], outgoing: [] });

  const r = await exec.criar_sequencia({
    depoisDe: 'StartEvent_1',
    passos: [
      { tipo: 'Task', nome: 'Abrir' },
      { tipo: 'Task', nome: 'Conferir' },
      { tipo: 'Task', nome: 'Fechar' },
      // O quarto repete o terceiro, colado nele: o gemeo e' recusado (ja_existe).
      { tipo: 'Task', nome: 'Fechar' },
      { tipo: 'EndEvent', nome: 'Fim' },
    ],
  });

  assert.equal(r.criados.length, 3);
  assert.equal(r.passosPedidos, 5);
  assert.equal(r.parou.passo, 4);
  assert.equal(r.parou.erro, ERROS_ESCRITA.JA_EXISTE);
  assert.equal(r.parou.pedido.nome, 'Fechar');
  // E os tres FICAM no desenho: o aluno os viu aparecer.
  for (const c of r.criados) assert.ok(acesso.porId(c.id), `${c.id} saiu do desenho`);
});

testAsync('falha no PRIMEIRO passo estoura com o erro nomeado -- nada foi desenhado', async () => {
  const { exec, mapa } = montar();
  const quantos = mapa.size;

  await assert.rejects(
    () => exec.criar_sequencia({ passos: [{ tipo: 'Banana' }, { tipo: 'Task', nome: 'Depois' }] }),
    /tipo_invalido/,
  );
  assert.equal(mapa.size, quantos, 'o desenho mudou numa fila que nao comecou');
});

testAsync('a fila tem TETO declarado, e a recusa diz quantos cabem', async () => {
  const { exec, mapa } = montar();
  const quantos = mapa.size;
  const passos = Array.from({ length: TETO_DE_PASSOS + 1 }, (_, i) => ({ tipo: 'Task', nome: `P${i}` }));

  // O numero na mensagem e' o que permite ao modelo quebrar em duas chamadas em vez de repetir.
  await assert.rejects(() => exec.criar_sequencia({ passos }), new RegExp(`muitos_passos.*${TETO_DE_PASSOS}`));
  await assert.rejects(() => exec.criar_sequencia({ passos: [] }), /tipo_invalido/);
  assert.equal(mapa.size, quantos);
});

testAsync('UMA tela no fim, e o desfazer da fila inteira vem contado', async () => {
  const { exec, raiz, guardar } = montar();
  guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: raiz, businessObject: {}, incoming: [], outgoing: [] });

  const r = await exec.criar_sequencia({
    depoisDe: 'StartEvent_1',
    passos: [{ tipo: 'Task', nome: 'A' }, { tipo: 'Task', nome: 'B' }, { tipo: 'EndEvent', nome: 'Fim' }],
  });

  // Uma tela, nao uma lista: seis retratos completos estourariam o teto do corpo sozinhos (D5).
  // Ela e' a PROSA do desenho de agora, e por isso traz a contagem final -- nao a intermediaria.
  assert.equal(typeof r.tela, 'string');
  // 4 formas (o inicio + os tres passos) e 3 ligações: o retrato do FIM, nao de um passo do meio.
  assert.match(r.tela, /4 formas e 3 liga/);
  // `total` conta formas E ligações, como em `criar_elemento` -- medida diferente, de propósito.
  assert.equal(r.total, 7);
  // O `quantos` de `desfazer`: menos que o numero de passos seria mentira na mao do aluno.
  assert.ok(r.comandos >= 3, `fila de 3 passos custou ${r.comandos} comandos`);
  assert.equal(r.ligacoes, 3);
});

/* ---------------------------------------------------------------- a decisao numa chamada */

/** O diagrama de partida das provas da decisao: um inicio onde a decisao se pendura. */
function comInicio(opcoes) {
  const m = montar(opcoes);
  m.guardar({ id: 'StartEvent_1', type: 'bpmn:StartEvent', parent: m.raiz, businessObject: {}, incoming: [], outgoing: [] });
  return m;
}

testAsync('a decisao sai com os dois caminhos ROTULADOS e os passos de cada um', async () => {
  // Change `one-call-for-a-whole-decision`: a arvore inteira numa chamada. O desenho tem de sair
  // identico ao de seis chamadas -- por dentro sao os mesmos tres verbos.
  const { exec, acesso } = comInicio();

  const r = await exec.criar_decisao({
    pergunta: 'Componentes suficientes?',
    depoisDe: 'StartEvent_1',
    caminhos: [
      { rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Montar a base' }, { tipo: 'EndEvent', nome: 'Entregue ao dev' }] },
      { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Gerar o resultado' }, { tipo: 'EndEvent', nome: 'Entregue ao cliente' }] },
    ],
  });

  assert.equal(r.decisao.tipo, 'ExclusiveGateway');
  assert.equal(r.decisao.nome, 'Componentes suficientes?');
  assert.equal(r.parou, null);
  assert.deepEqual(r.caminhos.map((c) => c.rotulo), ['Sim', 'Nao']);
  assert.deepEqual(r.caminhos.map((c) => c.criados.length), [2, 2]);

  // Os ROTULOS no desenho, lidos das ligacoes que saem da decisao -- nao do que a chamada pediu.
  const saidas = acesso.entradasESaidas(r.decisao.id).saidas
    .filter((f) => String(f.type) === 'bpmn:SequenceFlow');
  assert.equal(saidas.length, 2);
  assert.deepEqual(saidas.map((f) => f.businessObject?.name).sort(), ['Nao', 'Sim']);

  // E o segundo passo de cada caminho pendurado no primeiro: a fila dentro do galho.
  for (const c of r.caminhos) {
    const entradas = acesso.entradasESaidas(c.criados[1].id).entradas;
    assert.equal(entradas[0]?.source?.id, c.criados[0].id, `${c.rotulo} nao encadeou`);
  }
});

testAsync('caminho sem rotulo recusa ANTES de desenhar -- nao fica meia decisao na tela', async () => {
  /**
   * ⚠ O erro estava na chamada desde o comeco. Desenhar o gateway e um caminho so deixaria na
   * tela exatamente o desenho pela metade que a change do gateway existiu para consertar.
   */
  const { exec, mapa } = comInicio();
  const quantos = mapa.size;

  await assert.rejects(
    () => exec.criar_decisao({
      pergunta: 'Pagou?',
      depoisDe: 'StartEvent_1',
      caminhos: [
        { rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Entregar' }] },
        { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Cobrar' }] },
        { rotulo: '   ', passos: [{ tipo: 'Task', nome: 'Sei la' }] },
      ],
    }),
    /tipo_invalido.*caminho 3/s,
  );
  assert.equal(mapa.size, quantos, 'desenhou algo numa decisao recusada na entrada');
});

testAsync('falha no SEGUNDO caminho preserva a decisao e o primeiro caminho', async () => {
  /**
   * Dois caminhos de codigo diferentes, os dois provados aqui:
   *  · o galho estoura na ABERTURA (`ramificar` recusa) -> o `catch` vira `parou`;
   *  · o galho estoura no MEIO da fila dele -> o `parou` da fila sobe com o passo deslocado.
   *
   * ⚠ LIMITE QUE ESTE TESTE ACHOU: a guarda de GEMEO vive em `criar_elemento`, e `ramificar`
   * nao a tem. Entao dois caminhos que abrem a MESMA tarefa, com o mesmo nome, nao sao recusados
   * -- a decisao herda isso. Nao e o que esta change conserta (e dois caminhos podem levar a
   * tarefas homonimas de verdade); fica medido para quem for mexer em `ramificar`.
   */
  const a = comInicio();
  const r1 = await a.exec.criar_decisao({
    pergunta: 'Pagou?',
    depoisDe: 'StartEvent_1',
    caminhos: [
      { rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Entregar' }] },
      // Tipo que nao existe: a recusa nomeada acontece na ABERTURA do caminho.
      { rotulo: 'Nao', passos: [{ tipo: 'Banana', nome: 'Cobrar' }] },
    ],
  });

  assert.equal(r1.parou.caminho, 2);
  assert.equal(r1.parou.rotulo, 'Nao');
  assert.equal(r1.parou.passo, 1);
  assert.match(r1.parou.motivo, /tipo_invalido/);
  // A decisao e o primeiro caminho FICAM: o aluno os viu aparecer.
  assert.ok(a.acesso.porId(r1.decisao.id));
  assert.equal(r1.caminhos[0].criados.length, 1);
  assert.ok(a.acesso.porId(r1.caminhos[0].criados[0].id));
  // E a contagem lida do DESENHO conta a verdade: um caminho, nao dois.
  assert.equal(r1.caminhosDaDecisao, 1);

  const b = comInicio();
  const r2 = await b.exec.criar_decisao({
    pergunta: 'Pagou?',
    depoisDe: 'StartEvent_1',
    caminhos: [
      { rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Entregar' }] },
      // O gemeo DENTRO da fila do caminho: o terceiro passo repete o segundo, colado nele.
      {
        rotulo: 'Nao',
        passos: [
          { tipo: 'Task', nome: 'Cobrar' },
          { tipo: 'Task', nome: 'Avisar' },
          { tipo: 'Task', nome: 'Avisar' },
        ],
      },
    ],
  });

  assert.equal(r2.parou.caminho, 2);
  assert.equal(r2.parou.erro, ERROS_ESCRITA.JA_EXISTE);
  /**
   * O PASSO CONTA O RAMO, e e' por isso que o numero e' deslocado em um.
   *
   * ⚠ A fila daquele caminho recebeu [Avisar, Avisar] -- o gemeo e' o 2o passo DELA, e o 3o
   * elemento do CAMINHO. Quem le o resultado e' o modelo, que vai contar para o aluno ("parei no
   * terceiro passo do caminho Nao"): numero da fila interna seria um numero que so' faz sentido
   * aqui dentro.
   */
  assert.equal(r2.parou.passo, 3);
  assert.equal(r2.caminhos[1].criados.length, 2);
  assert.equal(r2.caminhosDaDecisao, 2);
});


testAsync('os TETOS da decisao: caminhos e total de elementos', async () => {
  const { exec, mapa } = comInicio();
  const quantos = mapa.size;
  const umCaminho = (i) => ({ rotulo: `R${i}`, passos: [{ tipo: 'Task', nome: `T${i}` }] });

  // Cinco caminhos: uma decisao que o aluno nao le.
  await assert.rejects(
    () => exec.criar_decisao({ pergunta: 'Qual?', depoisDe: 'StartEvent_1', caminhos: [1, 2, 3, 4, 5].map(umCaminho) }),
    new RegExp(`muitos_passos.*${TETO_DE_CAMINHOS}`),
  );
  // Dentro do teto de caminhos, mas estourando o de elementos (gateway + 12 passos).
  const gordo = [1, 2].map((i) => ({
    rotulo: `R${i}`,
    passos: Array.from({ length: 6 }, (_, k) => ({ tipo: 'Task', nome: `T${i}-${k}` })),
  }));
  await assert.rejects(
    () => exec.criar_decisao({ pergunta: 'Qual?', depoisDe: 'StartEvent_1', caminhos: gordo }),
    new RegExp(`muitos_passos.*${TETO_DE_PASSOS}`),
  );
  // Caminho sem passo, sem `para` e sem `depois` nao leva a lugar nenhum (D3).
  await assert.rejects(
    () => exec.criar_decisao({ pergunta: 'Qual?', depoisDe: 'StartEvent_1', caminhos: [{ rotulo: 'Sim', passos: [] }] }),
    /tipo_invalido/,
  );
  await assert.rejects(() => exec.criar_decisao({ caminhos: [] }), /tipo_invalido/);
  assert.equal(mapa.size, quantos, 'desenhou algo numa decisao recusada pelo teto');
});

testAsync('UMA tela no fim, os caminhos contados pelo DESENHO e o desfazer da arvore inteira', async () => {
  const { exec } = comInicio();

  const r = await exec.criar_decisao({
    pergunta: 'Pagou?',
    depoisDe: 'StartEvent_1',
    caminhos: [
      { rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Entregar' }] },
      { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Cobrar de novo' }] },
    ],
  });

  assert.equal(r.caminhosDaDecisao, 2);
  assert.equal(r.rotulados, 2);
  assert.equal(typeof r.tela, 'string');
  // 4 formas: o inicio, a decisao e os dois caminhos. O retrato e' do FIM.
  assert.match(r.tela, /4 formas/);
  // O `quantos` de `desfazer` cobre a arvore inteira: tres elementos, no minimo tres comandos.
  assert.ok(r.comandos >= 3, `a arvore custou ${r.comandos} comandos`);
});

/* ---------------------------------------------------------------- caminho que nao cria nada (D3)
 * Medido no juiz de 2026-12-03: "se sim, segue direto" virava uma tarefa "Seguir fluxo", e
 * "volta para implementar" virava uma segunda "Implementar tarefas da spec".
 */

const tarefas = (acesso) => acesso.elementos().filter((e) => String(e.type) === 'bpmn:Task').map((e) => e.businessObject?.name);
const saidaRotulada = (acesso, de, rotulo) => acesso.entradasESaidas(de).saidas.find((f) => f.businessObject?.name === rotulo);

testAsync('D3: "se sim, segue direto" nao cria tarefa -- a seta Sim vai ao primeiro passo de depois', async () => {
  const { exec, acesso } = comInicio();
  const r = await exec.criar_decisao({
    pergunta: 'Projeto ja esta na base?',
    depoisDe: 'StartEvent_1',
    caminhos: [
      { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Cadastrar projeto' }] },
      { rotulo: 'Sim', passos: [] },
    ],
    depois: [{ tipo: 'Task', nome: 'Implementar' }, { tipo: 'EndEvent', nome: 'Pronto' }],
  });

  assert.equal(r.parou, null);
  assert.deepEqual(tarefas(acesso).sort(), ['Cadastrar projeto', 'Implementar']);
  const implementar = r.depois[0].id;
  assert.equal(saidaRotulada(acesso, r.decisao.id, 'Sim')?.target?.id, implementar);
  // O caminho com passos termina na junção, e a junção continua a fila.
  assert.equal(acesso.entradasESaidas(r.caminhos[0].criados[0].id).saidas[0]?.target?.id, implementar);
  assert.equal(acesso.entradasESaidas(implementar).saidas[0]?.target?.id, r.depois[1].id);
  assert.equal(r.caminhosDaDecisao, 2);
  assert.equal(r.rotulados, 2);
});

testAsync('ramificar com uma resposta que a decisao JA tem recusa e diz para onde ela leva', async () => {
  // Corrida 18 de 04/12: "Foi aceita?" com "Nao -> Ajustar" e mais ramificar(Nao, para: Revisar).
  const { exec, acesso } = comInicio();
  const revisar = (await exec.criar_elemento({ tipo: 'Task', nome: 'Revisar', depoisDe: 'StartEvent_1' })).criado.id;
  const d = await exec.criar_decisao({ pergunta: 'Foi aceita?', depoisDe: revisar,
    caminhos: [{ rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Ajustar' }] }, { rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Arquivar' }] }] });
  const saidas = () => acesso.entradasESaidas(d.decisao.id).saidas.length;
  const antes = saidas();
  await assert.rejects(() => exec.ramificar({ decisao: d.decisao.id, rotulo: 'Não', para: revisar }),
    (e) => e.nome === ERROS_ESCRITA.JA_EXISTE && /Ajustar/.test(e.message) && /conectar\(de: "/.test(e.message));
  assert.equal(saidas(), antes);
  // O mesmo destino de novo e a seta que ja existe: nao recusa.
  const ajustar = saidaRotulada(acesso, d.decisao.id, 'Nao').target.id;
  assert.equal((await exec.ramificar({ decisao: d.decisao.id, rotulo: 'Nao', para: ajustar })).ligou.id, ajustar);
});

testAsync('D3: "se nao, volta para X" liga em X pelo NOME e nao repete X', async () => {
  const { exec, acesso } = comInicio();
  const revisar = (await exec.criar_elemento({ tipo: 'Task', nome: 'Revisar entrega', depoisDe: 'StartEvent_1' })).criado.id;
  const r = await exec.criar_decisao({
    pergunta: 'Foi aceita?',
    depoisDe: revisar,
    caminhos: [
      { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Ajustar' }], para: 'revisar entrega' },
      { rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Arquivar' }] },
    ],
  });

  assert.equal(r.parou, null);
  assert.equal(tarefas(acesso).filter((n) => n === 'Revisar entrega').length, 1);
  const ajustar = r.caminhos[0].criados[0].id;
  assert.equal(acesso.entradasESaidas(ajustar).saidas[0]?.target?.id, revisar);
  assert.equal(r.caminhos[0].ligadoA.id, revisar);
});

testAsync('D3: caminho vazio com para so liga; todos vazios abrem a juncao pela propria decisao', async () => {
  const { exec, acesso } = comInicio();
  const revisar = (await exec.criar_elemento({ tipo: 'Task', nome: 'Revisar', depoisDe: 'StartEvent_1' })).criado.id;
  const antes = tarefas(acesso).length;
  const r = await exec.criar_decisao({
    pergunta: 'Tudo certo?',
    depoisDe: revisar,
    caminhos: [{ rotulo: 'Sim', passos: [] }, { rotulo: 'Nao', passos: [], para: revisar }],
    depois: [{ tipo: 'EndEvent', nome: 'Fim' }],
  });

  assert.equal(r.parou, null);
  assert.equal(tarefas(acesso).length, antes, 'criou tarefa num caminho vazio');
  assert.equal(saidaRotulada(acesso, r.decisao.id, 'Sim')?.target?.id, r.depois[0].id);
  assert.equal(saidaRotulada(acesso, r.decisao.id, 'Nao')?.target?.id, revisar);

  // `ramificar` com `para`, sozinho: nada criado, a seta rotulada existe.
  const gw = (await exec.criar_elemento({ tipo: 'ExclusiveGateway', nome: 'De novo?' })).criado.id;
  const n = acesso.elementos().length;
  const ramo = await exec.ramificar({ decisao: gw, rotulo: 'Sim', para: 'Revisar' });
  assert.equal(ramo.criado, null);
  assert.equal(ramo.ligou.id, revisar);
  assert.equal(saidaRotulada(acesso, gw, 'Sim')?.target?.id, revisar);
  assert.equal(acesso.elementos().filter((e) => !e.waypoints && !e.labelTarget).length,
    acesso.elementos().slice(0, n).filter((e) => !e.waypoints && !e.labelTarget).length);
});

testAsync('ramificar com nome E para cria o passo e o liga ao destino (chamado 11 de 05/12)', async () => {
  const { exec, acesso } = comInicio();
  const triagem = (await exec.criar_elemento({ tipo: 'Task', nome: 'Fazer triagem', depoisDe: 'StartEvent_1' })).criado.id;
  const gw = (await exec.criar_elemento({ tipo: 'ExclusiveGateway', nome: 'Faltam informacoes?', depoisDe: triagem })).criado.id;
  const r = await exec.ramificar({ decisao: gw, rotulo: 'Sim', tipo: 'Task', nome: 'Mandar perguntas', para: 'Fazer triagem' });
  assert.equal(r.criado?.nome, 'Mandar perguntas', 'o passo novo sumiu');
  assert.equal(saidaRotulada(acesso, gw, 'Sim')?.target?.id, r.criado.id);
  assert.equal(acesso.entradasESaidas(r.criado.id).saidas[0]?.target?.id, triagem);
  assert.equal(r.depoisVaiPara.id, triagem);
  // O mesmo nome nos dois, e o passo ainda nao existe: um passo so, novo.
  const s = await exec.ramificar({ decisao: gw, rotulo: 'Nao', tipo: 'Task', nome: 'Revisar resultado', para: 'Revisar resultado' });
  assert.equal(s.criado?.nome, 'Revisar resultado');
  assert.equal(tarefas(acesso).filter((x) => x === 'Revisar resultado').length, 1);
});

testAsync('criar_decisao sem a pergunta e recusa nomeada, sem desenhar nada (corrida 38 de 05/12)', async () => {
  const { exec, mapa } = comInicio();
  const quantos = mapa.size;
  const caminhos = [{ rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Abrir' }] }, { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Retomar' }] }];
  await assert.rejects(() => exec.criar_decisao({ depoisDe: 'StartEvent_1', caminhos }), /tipo_invalido: pergunta/);
  await assert.rejects(() => exec.criar_decisao({ pergunta: '  ', depoisDe: 'StartEvent_1', caminhos }), /tipo_invalido: pergunta/);
  assert.equal(mapa.size, quantos, 'desenhou o losango mudo');
  // O paralelo nao pergunta nada.
  const p = await exec.criar_decisao({ tipo: 'ParallelGateway', depoisDe: 'StartEvent_1', caminhos });
  assert.ok(p.decisao?.id);
});

testAsync('D3: "se sim, segue direto" dito antes do proximo passo fica ABERTO e liga nele', async () => {
  const { exec, acesso } = comInicio();
  const d1 = await exec.criar_decisao({
    pergunta: 'Ja esta na base?', depoisDe: 'StartEvent_1',
    caminhos: [{ rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Cadastrar' }] }, { rotulo: 'Sim', passos: [] }],
  });
  assert.equal(d1.parou, null);
  assert.deepEqual(d1.caminhosAbertos, ['Sim']);
  assert.equal(tarefas(acesso).length, 1, 'caminho aberto criou tarefa');
  // A frase seguinte do aluno: "aí vem outra decisão" -- o gateway novo recebe o Sim.
  const d2 = await exec.criar_decisao({
    pergunta: 'E nova?', depoisDe: d1.caminhos[0].criados[0].id,
    caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Abrir' }] }, { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Retomar' }] }],
  });
  assert.equal(saidaRotulada(acesso, d1.decisao.id, 'Sim')?.target?.id, d2.decisao.id);
  // Uma vez só: o passo seguinte não recebe outro "Sim".
  assert.equal(acesso.entradasESaidas(d2.caminhos[0].criados[0].id).entradas.length, 1);
  // Nenhum caminho levando a lugar algum continua recusado.
  await assert.rejects(() => exec.criar_decisao({ pergunta: 'Qual?', depoisDe: 'StartEvent_1', caminhos: [{ rotulo: 'A', passos: [] }, { rotulo: 'B', passos: [] }] }), /tipo_invalido/);
});

testAsync('D3: caminho aberto ja ligado vem no resultado da decisao, e ligar de novo nao duplica a seta', async () => {
  // Corridas de 04/12: a 2a decisão (depois de "Cadastrar") ligou sozinha o "Sim" aberto da 1a,
  // mas o resultado não dizia; o modelo chamou conectar de novo e ficaram duas setas por cima.
  const { exec, acesso } = comInicio();
  const d1 = await exec.criar_decisao({
    pergunta: 'Ja esta na base?', depoisDe: 'StartEvent_1',
    caminhos: [{ rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Cadastrar' }] }, { rotulo: 'Sim', passos: [] }],
  });
  const d2 = await exec.criar_decisao({
    pergunta: 'E nova?', depoisDe: d1.caminhos[0].criados[0].id,
    caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Abrir' }] }, { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Retomar' }] }],
  });
  assert.deepEqual(d2.caminhoAbertoLigado, [{ decisao: d1.decisao.id, rotulo: 'Sim' }]);
  const doD1 = () => acesso.entradasESaidas(d2.decisao.id).entradas.filter((c) => c.source?.id === d1.decisao.id);
  const c = await exec.conectar({ de: d1.decisao.id, para: d2.decisao.id });
  assert.equal(c.jaExistia, true);
  await exec.ramificar({ decisao: d1.decisao.id, rotulo: 'Sim', para: d2.decisao.id });
  assert.equal(doD1().length, 1, 'duas setas do mesmo gateway para a decisao seguinte');
  assert.equal(saidaRotulada(acesso, d1.decisao.id, 'Sim')?.target?.id, d2.decisao.id);
});

testAsync('fila com dentroDe uma RAIA e depoisDe: os passos sem raia vao para aquela raia', async () => {
  // Corrida 1 de 04/12: "a pessoa valida a spec" com dentroDe = raia da pessoa e depoisDe = gateway.
  const g = montarGeometria();
  await g.exec.criar_sequencia({ depoisDe: 'Task_2', dentroDe: 'Lane_cima', passos: [{ tipo: 'Task', nome: 'Validar' }] });
  const [validar] = posicoesDoAppend(g);
  assert.equal(validar.y, 200, 'o passo ficou na raia da ancora (baixo), nao na do dentroDe');
});

testAsync('sem depoisDe a fila segue de onde o processo parou: o inicio sem saida liga no primeiro passo', async () => {
  // Corrida por voz 2 de 04/12: "Pegar projeto" nasceu solto e o inicio ficou sem saida.
  const { exec, acesso } = comInicio();
  const r = await exec.criar_sequencia({ passos: [{ tipo: 'Task', nome: 'Pegar projeto' }, { tipo: 'Task', nome: 'Conferir specs' }] });
  const pegar = r.criados[0].id;
  assert.equal(acesso.entradasESaidas('StartEvent_1').saidas[0]?.target?.id, pegar);
});

testAsync('"nos dois casos" sem depoisDe: os dois caminhos que pararam juntam no passo seguinte', async () => {
  // Corrida por voz 1 de 04/12: "Acrescentar" e "Retomar" ficaram sem saida, "Implementar" solto.
  const { exec, acesso } = comInicio();
  const d = await exec.criar_decisao({
    pergunta: 'Mudanca nova?', depoisDe: 'StartEvent_1',
    caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Abrir' }, { tipo: 'Task', nome: 'Acrescentar' }] },
      { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Retomar' }] }],
  });
  const [, acrescentar] = d.caminhos[0].criados;
  const [retomar] = d.caminhos[1].criados;
  const r = await exec.criar_elemento({ tipo: 'Task', nome: 'Implementar' });
  for (const p of [acrescentar, retomar]) {
    assert.equal(acesso.entradasESaidas(p.id).saidas[0]?.target?.id, r.criado.id, `${p.nome} nao seguiu`);
  }
  assert.ok(r.seguiuDe && r.juntou?.length === 1, JSON.stringify({ seguiuDe: r.seguiuDe, juntou: r.juntou }));
});

testAsync('depois de uma DECISAO, o caminho que parou ("cadastra e segue") junta no passo novo', async () => {
  // Corrida por voz 1: "Se nao, cadastra o projeto e segue" -- "Cadastrar" ficou sem saida.
  const { exec, acesso } = comInicio();
  const d = await exec.criar_decisao({
    pergunta: 'Projeto na base?', depoisDe: 'StartEvent_1',
    caminhos: [{ rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Cadastrar' }] }, { rotulo: 'Sim' }],
  });
  const cadastrar = d.caminhos[0].criados[0].id;
  const r = await exec.criar_decisao({ pergunta: 'Mudanca nova?', depoisDe: d.decisao.id, caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Abrir' }] }, { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Retomar' }] }] });
  assert.equal(acesso.entradasESaidas(cadastrar).saidas[0]?.target?.id, r.decisao.id);
  assert.equal(saidaRotulada(acesso, d.decisao.id, 'Sim')?.target?.id, r.decisao.id);
});

testAsync('passo sem ancora com um caminho ABERTO e o conteudo dele: as pontas dos outros caminhos nao juntam', async () => {
  // Corrida por voz 1 de 04/12: "Retomar" pedido solto com o "Nao" aberto; "Acrescentar" (fim do Sim) juntou nele.
  const { exec, acesso } = comInicio();
  const d = await exec.criar_decisao({
    pergunta: 'Mudanca nova?', depoisDe: 'StartEvent_1',
    caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Acrescentar' }] }, { rotulo: 'Nao' }],
  });
  const acrescentar = d.caminhos[0].criados[0].id;
  const r = await exec.criar_elemento({ tipo: 'Task', nome: 'Retomar' });
  assert.equal(saidaRotulada(acesso, d.decisao.id, 'Nao')?.target?.id, r.criado.id);
  assert.equal(acesso.entradasESaidas(acrescentar).saidas.length, 0, 'o Sim passou por Retomar');
});

testAsync('dentroDe uma raia DENTRO do passo da fila vale como a raia do passo', async () => {
  const g = montarGeometria();
  await g.exec.criar_sequencia({ depoisDe: 'Task_2', passos: [{ tipo: 'Task', nome: 'Validar', dentroDe: 'Lane_cima' }] });
  const [validar] = posicoesDoAppend(g);
  assert.equal(validar.y, 200);
});

testAsync('ancora VELHA no mesmo lote: o segundo passo depois do inicio vai para o fim da fila recem-criada', async () => {
  // Corrida por voz 2 de 04/12: "Receber" e "Conferir" pedidos os dois depois do inicio; Conferir entrou antes.
  const { exec, acesso } = comInicio();
  const receber = (await exec.criar_sequencia({ depoisDe: 'StartEvent_1', passos: [{ tipo: 'Task', nome: 'Receber' }] })).criados[0].id;
  const r = await exec.criar_elemento({ tipo: 'Task', nome: 'Conferir', depoisDe: 'StartEvent_1' });
  assert.equal(acesso.entradasESaidas('StartEvent_1').saidas[0]?.target?.id, receber, 'Conferir entrou antes de Receber');
  assert.equal(acesso.entradasESaidas(receber).saidas[0]?.target?.id, r.criado.id);
  assert.equal(r.ancoraPedida?.id, 'StartEvent_1');
});

testAsync('passo depois de uma fila que JA FECHOU com fim entra antes do fim, e o fim continua o fim', async () => {
  // Corrida 14 de 04/12: "Lancar -> Fim da tarefa" e, depois, "Revisar" depois de "Lancar" saia do FIM.
  const { exec, acesso } = comInicio({ regras: () => true }); // entrar antes do fim e o `entre`
  const [lancar, fim] = (await exec.criar_sequencia({ depoisDe: 'StartEvent_1', passos: [{ tipo: 'Task', nome: 'Lancar' }, { tipo: 'EndEvent', nome: 'Fim' }] })).criados.map((c) => c.id);
  const r = await exec.criar_elemento({ tipo: 'Task', nome: 'Revisar', depoisDe: lancar });
  assert.equal(acesso.entradasESaidas(lancar).saidas[0]?.target?.id, r.criado.id);
  assert.equal(acesso.entradasESaidas(r.criado.id).saidas[0]?.target?.id, fim);
  assert.deepEqual(acesso.entradasESaidas(fim).saidas, []);
  // E pedido depois do proprio fim, tambem.
  const r2 = await exec.criar_elemento({ tipo: 'Task', nome: 'Arquivar', depoisDe: fim });
  assert.equal(acesso.entradasESaidas(r2.criado.id).saidas[0]?.target?.id, fim);
  assert.deepEqual(acesso.entradasESaidas(fim).saidas, []);
});

testAsync('7.5: evento com gatilho, e o prazo de uma tarefa nasce na borda dela', async () => {
  const { exec, chamadas } = comInicio();
  const espera = await exec.criar_elemento({ tipo: 'ReceiveTask', nome: 'Receber o material', depoisDe: 'StartEvent_1' });
  const r = await exec.criar_elemento({ tipo: 'BoundaryEvent', naBordaDe: espera.criado.id, gatilho: 'tempo', nome: '3 dias', interrompe: false });
  assert.equal(r.criado.tipo, 'BoundaryEvent');
  assert.equal(r.naBordaDe.id, espera.criado.id);
  const fabrica = chamadas.filter((c) => c.fn === 'elementFactory.createShape').at(-1);
  assert.equal(fabrica.gatilho, 'bpmn:TimerEventDefinition');
  assert.equal(fabrica.cancelActivity, false);
  assert.equal(chamadas.filter((c) => c.fn === 'createShape').at(-1).pai.id, espera.criado.id, 'a borda e da tarefa');
  await exec.criar_elemento({ tipo: 'IntermediateCatchEvent', gatilho: 'mensagem', nome: 'Pagamento recebido', depoisDe: espera.criado.id });
  assert.equal(chamadas.filter((c) => c.fn === 'elementFactory.createShape').at(-1).gatilho, 'bpmn:MessageEventDefinition');
  await assert.rejects(exec.criar_elemento({ tipo: 'Task', gatilho: 'tempo', nome: 'X' }), (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO);
  await assert.rejects(exec.criar_elemento({ tipo: 'BoundaryEvent', gatilho: 'tempo' }), (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /naBordaDe/.test(e.message));
});

testAsync('7.4: a espera sem prazo vira UMA sugestao, so com o processo fechado', async () => {
  const { exec } = comInicio({ regras: () => true }); // entrar no meio e o `entre`
  const aberto = await exec.criar_elemento({ tipo: 'ReceiveTask', nome: 'Receber o material', depoisDe: 'StartEvent_1' });
  assert.equal(aberto.sugestao, undefined, 'sem fim ainda: nada a sugerir');
  const r = await exec.criar_elemento({ tipo: 'EndEvent', nome: 'Material entregue', depoisDe: aberto.criado.id });
  assert.match(r.sugestao ?? '', /naBordaDe: "ReceiveTask_\d+"/);
  assert.match(r.sugestao, /UMA vez, no fim/);
  await exec.renomear({ id: 'StartEvent_1', nome: 'Pedido recebido' });
  const de = await exec.criar_elemento({ tipo: 'Task', nome: 'Registrar', entre: [aberto.criado.id, r.criado.id] });
  assert.equal(de.sugestao, undefined, 'a mesma sugestao nao volta');
});

testAsync('7.4: a espera que nasceu tarefa COMUM tambem traz a sugestao do prazo (pobre 7 de 05/12)', async () => {
  const { exec } = comInicio();
  const r = await exec.criar_sequencia({ depoisDe: 'StartEvent_1', passos: [
    { tipo: 'Task', nome: 'Esperar material chegar' }, { tipo: 'EndEvent', nome: 'Material entregue' }] });
  assert.match(r.sugestao ?? '', /"Esperar material chegar" espera algo chegar/);
});

testAsync('7.4: a FILA que fecha o processo traz a sugestao (a chamada interna nao a gasta)', async () => {
  // Prova ao vivo de 05/12: criar_sequencia ate o fim, com uma espera no meio, e nenhuma sugestao:
  // a fila chama criar_elemento por dentro, e o ultimo passo gastava a sugestao num resultado que ninguem le.
  const { exec } = comInicio();
  const r = await exec.criar_sequencia({ depoisDe: 'StartEvent_1', passos: [
    { tipo: 'ReceiveTask', nome: 'Receber a cotacao' }, { tipo: 'EndEvent', nome: 'Compra registrada' }] });
  assert.match(r.sugestao ?? '', /naBordaDe: "ReceiveTask_\d+"/);
});

testAsync('7.5: o caminho do prazo nasce ABAIXO da tarefa, e a raia cresce para caber', async () => {
  // Prova ao vivo de 05/12: "Cobrar o fornecedor" nasceu colado ao lado de "Receber a cotacao", e a
  // seta do prazo voltava por cima da saida da tarefa. O bpmn-js poe abaixo; a linha da raia puxava.
  const g = montarGeometria();
  g.primeira.y = 180; // "Registrar pedido" na raia de cima, perto da divisa com a Cozinha
  const b = await g.exec.criar_elemento({ tipo: 'BoundaryEvent', naBordaDe: 'Task_1', gatilho: 'tempo', nome: '3 dias', interrompe: false });
  await g.exec.criar_elemento({ tipo: 'Task', nome: 'Cobrar o fornecedor', depoisDe: b.criado.id });
  const vaga = g.chamadas.filter((c) => c.fn === 'appendShape').at(-1).posicao; // o centro; a caixa tem 80 de altura
  assert.ok(vaga.y - 40 >= 260, `nasceu ao lado da tarefa, e nao abaixo: ${JSON.stringify(vaga)}`);
  const cresceu = g.chamadas.find((c) => c.fn === 'resizeLane' && c.id === 'Lane_cima');
  assert.ok(cresceu && vaga.y + 40 <= cresceu.caixa.y + cresceu.caixa.height, 'a raia de quem faz nao cresceu para caber');
});

testAsync('7.7: o caminho que repete o passo de outro caminho JUNTA nele, sem copia', async () => {
  // Descricao pobre de 05/12: "tendo, separa e entrega; nao tendo, pede, espera chegar, ai separa e
  // entrega tambem". O modelo mandou os dois caminhos com "Separar" e saiu "Separar material" duas vezes.
  const { exec, acesso } = comInicio({ regras: () => true });
  const r = await exec.criar_decisao({ depoisDe: 'StartEvent_1', pergunta: 'Tem em estoque?', depois: [{ tipo: 'ServiceTask', nome: 'Registrar a saida' }], caminhos: [
    { rotulo: 'Sim', passos: [{ tipo: 'UserTask', nome: 'Separar material' }, { tipo: 'UserTask', nome: 'Entregar material' }] },
    { rotulo: 'Não', passos: [{ tipo: 'UserTask', nome: 'Fazer pedido' }, { tipo: 'ReceiveTask', nome: 'Aguardar chegada' },
      { tipo: 'UserTask', nome: 'Separar material' }, { tipo: 'UserTask', nome: 'Entregar material' }] }] });
  const porNome = (n) => acesso.elementos().filter((e) => e.businessObject?.name === n);
  assert.equal(porNome('Separar material').length, 1);
  assert.equal(porNome('Entregar material').length, 1);
  assert.equal(r.parou, null);
  assert.ok(acesso.entradasESaidas(porNome('Aguardar chegada')[0].id).saidas.some((f) => f.target === porNome('Separar material')[0]));
  assert.equal(porNome('Registrar a saida').length, 1);
  assert.match(r.juntou ?? '', /"Não" junta em "Separar material"/);
});

testAsync('7.5: a base depois de um passo nasce ligada a ele, sem entrar no meio da seta', async () => {
  // Prova ao vivo de 05/12: "Sistema de compras" depois de "Registrar a compra" deu sem_lugar, porque o
  // passo tinha uma saida e a base ia para o MEIO dela, como um passo do fluxo.
  const g = montarGeometria();
  const r = await g.exec.criar_elemento({ tipo: 'DataStoreReference', nome: 'Base de pedidos', depoisDe: 'Task_1' });
  assert.equal(r.criado.tipo, 'DataStoreReference');
  assert.ok(g.acesso.entradasESaidas('Task_1').saidas.some((f) => f.target?.id === 'Task_2'), 'a seta Registrar -> Despachar foi partida');
});

testAsync('7.4: ordenar_raias leva cada raia com o que esta nela, e pede todas', async () => {
  const g = montarGeometria();
  const r = await g.exec.ordenar_raias({ ordem: ['Cozinha', 'Atendimento'] });
  assert.equal(r.andaram, 2);
  assert.equal(g.deBaixo.y, 100);
  assert.equal(g.deCima.y, 300);
  // Os passos da raia de baixo (inicio, Registrar, Despachar) subiram junto com ela.
  assert.equal(g.acesso.caixaDe('Task_2').y, 190);
  await assert.rejects(g.exec.ordenar_raias({ ordem: ['Cozinha'] }), (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /Atendimento/.test(e.message));
});

testAsync('o inicio sem nome e dito a quem cria, com a chamada pronta, ate ganhar nome', async () => {
  // 7.3: o inicio ficou sem nome em todas as corridas de 04/12 (o diagrama em branco ja o traz assim).
  const { exec } = comInicio();
  const r = await exec.criar_elemento({ tipo: 'Task', nome: 'Receber task', depoisDe: 'StartEvent_1' });
  assert.match(r.eventoSemNome ?? '', /renomear\(id: "StartEvent_1"/);
  await exec.renomear({ id: 'StartEvent_1', nome: 'Task recebida' });
  const r2 = await exec.criar_elemento({ tipo: 'Task', nome: 'Conferir', depoisDe: r.criado.id });
  assert.equal(r2.eventoSemNome, undefined);
});

testAsync('fila sem ancora com dentroDe o POOL tambem segue de onde o processo parou', async () => {
  // Corrida por voz 1 de 04/12: dentroDe = pool, e "Receber" nasceu solto ao lado do inicio.
  const { exec, acesso } = comInicio();
  const pool = (await exec.criar_pool({ nome: 'Time' })).criado.id;
  const r = await exec.criar_sequencia({ dentroDe: pool, passos: [{ tipo: 'Task', nome: 'Receber' }] });
  assert.equal(acesso.entradasESaidas('StartEvent_1').saidas[0]?.target?.id, r.criados[0].id);
});

testAsync('elemento com depoisDe e dentroDe uma RAIA vai para aquela raia', async () => {
  const g = montarGeometria();
  await g.exec.criar_elemento({ depoisDe: 'Task_2', dentroDe: 'Lane_cima', tipo: 'Task', nome: 'Revisar' });
  const [revisar] = posicoesDoAppend(g);
  assert.equal(revisar.y, 200);
});

testAsync('conectar a decisao que tem caminho ABERTO e esse caminho: a seta leva a resposta', async () => {
  // Corrida por voz 1 de 04/12: "Nao" aberto e ligado a mao em "Implementar" saiu sem resposta.
  const { exec, acesso } = comInicio();
  const impl = (await exec.criar_elemento({ tipo: 'Task', nome: 'Implementar', depoisDe: 'StartEvent_1' })).criado.id;
  const d = await exec.criar_decisao({ pergunta: 'Todas?', depoisDe: impl, caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Validar' }] }, { rotulo: 'Nao' }] });
  const r = await exec.conectar({ de: d.decisao.id, para: impl });
  assert.equal(r.resposta, 'Nao');
  assert.equal(saidaRotulada(acesso, d.decisao.id, 'Nao')?.target?.id, impl);
  // E o caminho foi consumido: o proximo passo solto nao ganha outra seta "Nao".
  await exec.criar_elemento({ tipo: 'Task', nome: 'Outro' });
  assert.equal(acesso.entradasESaidas(d.decisao.id).saidas.length, 2);
});

testAsync('forma ISOLADA nao e onde o processo parou: o passo novo nao liga nela', async () => {
  const { exec, acesso, guardar, raiz } = comInicio();
  await exec.criar_elemento({ tipo: 'Task', nome: 'A', depoisDe: 'StartEvent_1' });
  guardar({ id: 'Task_orfa', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'Orfa' }, incoming: [], outgoing: [] });
  await exec.criar_elemento({ tipo: 'Task', nome: 'B' });
  assert.equal(acesso.entradasESaidas('Task_orfa').saidas.length, 0);
});

testAsync('tarefa com quem faz no nome ("Tech lead revisa a entrega") vira verbo no infinitivo', async () => {
  const { exec, acesso } = comInicio();
  await exec.criar_pool({ nome: 'Time' });
  await exec.criar_raia({ nome: 'Tech lead' });
  await exec.criar_elemento({ tipo: 'Task', nome: 'Tech lead revisa a entrega', depoisDe: 'StartEvent_1', raia: 'Tech lead' });
  await exec.criar_elemento({ tipo: 'Task', nome: 'Tech lead confere o PR', depoisDe: 'Revisar a entrega' });
  const nomes = acesso.elementos().map((e) => e.businessObject?.name).filter(Boolean);
  assert.ok(nomes.includes('Revisar a entrega'), nomes.join(' | '));
  assert.ok(nomes.includes('Conferir o PR'), nomes.join(' | '));
});

testAsync('caminho de UM passo com o nome de uma tarefa de ANTES da decisao volta para ela, sem criar outra', async () => {
  // Corrida de 04/12: "Todas concluídas? Não → Implementar as tarefas" virou um 2º "Implementar".
  const { exec, acesso } = comInicio();
  const impl = (await exec.criar_elemento({ tipo: 'UserTask', nome: 'Implementar as tarefas', depoisDe: 'StartEvent_1' })).criado.id;
  const reg = (await exec.criar_elemento({ tipo: 'ServiceTask', nome: 'Registrar andamento', depoisDe: impl })).criado.id;
  const d = await exec.criar_decisao({
    pergunta: 'Todas concluidas?', depoisDe: reg,
    caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Validar' }] }, { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'implementar as tarefas' }] }],
  });
  const iguais = acesso.elementos().filter((e) => /implementar as tarefas/i.test(e.businessObject?.name ?? ''));
  assert.equal(iguais.length, 1, 'criou outro Implementar');
  assert.equal(saidaRotulada(acesso, d.decisao.id, 'Nao')?.target?.id, impl);
  assert.match(d.voltouAoQueExiste ?? '', /"Nao" volta para "Implementar as tarefas"/);
  // Nome de tarefa que NÃO vem antes (outro ramo, ou nenhum) continua criando o passo.
  assert.ok(acesso.elementos().some((e) => e.businessObject?.name === 'Validar'));
});

testAsync('caminho com o passo de ANTES e para nele mesmo, e decisao sem depoisDe: volta, sem criar outro', async () => {
  // Corrida 7 de 04/12: passos [Implementar] com para: Implementar criou o segundo "Implementar".
  const { exec, acesso } = comInicio();
  const impl = (await exec.criar_elemento({ tipo: 'UserTask', nome: 'Implementar as tarefas', depoisDe: 'StartEvent_1' })).criado.id;
  await exec.criar_elemento({ tipo: 'ServiceTask', nome: 'Registrar andamento', depoisDe: impl });
  const d = await exec.criar_decisao({
    pergunta: 'Todas concluidas?',
    caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Validar' }] },
      { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Implementar as tarefas' }], para: impl }],
  });
  const iguais = acesso.elementos().filter((e) => /implementar as tarefas/i.test(e.businessObject?.name ?? ''));
  assert.equal(iguais.length, 1, 'criou outro Implementar');
  assert.equal(saidaRotulada(acesso, d.decisao.id, 'Nao')?.target?.id, impl);
});

testAsync('caminho aberto ligado na decisao seguinte: o caminho que "cadastra e segue" e avisado, nao ligado', async () => {
  // Corrida 7 de 04/12: "Cadastrar" ficou solto e "Mudanca nova?" so recebeu o "Sim".
  const { exec, acesso } = comInicio();
  const d = await exec.criar_decisao({
    pergunta: 'Ja esta na base?', depoisDe: 'StartEvent_1',
    caminhos: [{ rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Cadastrar' }] }, { rotulo: 'Sim' }],
  });
  const cadastrar = d.caminhos[0].criados[0].id;
  const r = await exec.criar_decisao({
    pergunta: 'Mudanca nova?',
    caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Abrir' }] }, { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Retomar' }] }],
  });
  assert.equal(saidaRotulada(acesso, d.decisao.id, 'Sim')?.target?.id, r.decisao.id);
  assert.deepEqual(r.aindaSoltos?.map((e) => e.id), [cadastrar]);
  assert.ok((r.avisoSoltos ?? '').includes(`conectar(de: "${cadastrar}", para: "${r.decisao.id}")`), r.avisoSoltos);
  assert.equal(acesso.entradasESaidas(cadastrar).saidas.length, 0, 'ligou sozinho');
});

testAsync('passo sem raia pendurado no caminho ABERTO fica na raia da decisao, nao onde o autoPlace desviou', async () => {
  // Corrida 15 de 04/12: a direita da decisao tinha "Cadastrar", o autoPlace desceu, e
  // "E uma mudanca nova?" caiu na raia do tech lead.
  const g = montarGeometria();
  const d = await g.exec.criar_decisao({
    pergunta: 'Tem estoque?', raia: 'Lane_cima', depoisDe: 'Task_2',
    caminhos: [{ rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Pedir' }] }, { rotulo: 'Sim' }],
  });
  // O dublê nao guarda a vaga na forma: a decisao fica onde o append a pos (centro y 200).
  const [vagaDaDecisao] = posicoesDoAppend(g);
  Object.assign(g.acesso.porId(d.decisao.id), { x: vagaDaDecisao.x - 25, y: vagaDaDecisao.y - 25, width: 50, height: 50 });
  const bus = g.modelador.get('eventBus');
  const original = bus.fire;
  bus.fire = (nome, dados) => { const p = original.call(bus, nome, dados); return p && { x: p.x, y: p.y + 300 }; };
  await g.exec.criar_elemento({ tipo: 'Task', nome: 'Separar' });
  const separar = posicoesDoAppend(g).at(-1);
  assert.equal(separar.y, 200, 'saiu da raia de quem decidiu');
});

testAsync('a raia escrita na PERGUNTA vira a raia da decisao, e o resultado lembra do trabalho de antes', async () => {
  // Corrida 7 de 04/12: "(Tech lead) Revisao aceita?" ficou na raia da pessoa, sem "Revisar".
  const g = montarGeometria();
  const d = await g.exec.criar_decisao({
    pergunta: '(Atendimento) Foi aceita?', depoisDe: 'Task_2',
    caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Arquivar' }] }],
  });
  assert.equal(d.decisao.nome, 'Foi aceita?');
  const [gw] = posicoesDoAppend(g);
  assert.equal(gw.y, 200, 'a decisao nao foi para a raia da pergunta');
  assert.match(d.raiaNaPergunta ?? '', /entre: \["Task_2", "/);
});

testAsync('a mesma raia pedida duas vezes nao cria outra', async () => {
  // Corrida 6 de 04/12: "Claude" duas vezes, e uma raia vazia no desenho.
  const { exec, acesso } = comInicio();
  await exec.criar_pool({ nome: 'Time' });
  await exec.criar_raia({ nome: 'Pessoa' });
  const primeira = await exec.criar_raia({ nome: 'Claude' });
  const segunda = await exec.criar_raia({ nome: 'claude' });
  assert.equal(segunda.jaExistia, true);
  assert.equal(segunda.criada.id, primeira.criada.id);
  assert.equal(acesso.elementos().filter((e) => e.type === 'bpmn:Lane').length, 2);
});

testAsync('passo com depoisDe = a decisao sem caminho aberto entra na JUNCAO, nao abre caminho sem resposta', async () => {
  // Corrida 9 de 04/12: "nos dois casos, implementa" com depoisDe = "Mudanca nova?" abriu um 3o caminho.
  const { exec, acesso } = comInicio();
  const d = await exec.criar_decisao({
    pergunta: 'Mudanca nova?', depoisDe: 'StartEvent_1',
    caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'Task', nome: 'Acrescentar' }] }, { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Retomar' }] }],
  });
  const r = await exec.criar_elemento({ tipo: 'Task', nome: 'Implementar', depoisDe: d.decisao.id });
  assert.equal(acesso.entradasESaidas(d.decisao.id).saidas.length, 2, 'abriu um caminho novo');
  for (const c of d.caminhos) assert.equal(acesso.entradasESaidas(c.criados[0].id).saidas[0]?.target?.id, r.criado.id);
  assert.match(r.juncaoDe ?? '', /se juntam/);
});

testAsync('saida nova de uma decisao sem resposta escrita e dita, com o id da seta', async () => {
  // Corrida 8 de 04/12: "Foi aceita?" -> "Arquivar" pela fila, sem o "Sim".
  const { exec, acesso } = comInicio();
  const t1 = (await exec.criar_elemento({ tipo: 'Task', nome: 'Revisar', depoisDe: 'StartEvent_1' })).criado.id;
  const d = await exec.criar_decisao({
    pergunta: 'Foi aceita?', depoisDe: t1,
    caminhos: [{ rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Ajustar' }], para: t1 }, { rotulo: 'Talvez', passos: [{ tipo: 'EndEvent', nome: 'Fim' }] }],
  });
  const r = await exec.criar_elemento({ tipo: 'Task', nome: 'Arquivar', depoisDe: d.decisao.id });
  const seta = acesso.entradasESaidas(r.criado.id).entradas[0];
  assert.ok((r.semResposta ?? '').includes(`renomear(id: "${seta.id}"`), r.semResposta);
});

testAsync('conectar que volta MUITOS passos e dito para conferir; o laco curto nao', async () => {
  // Corridas 7 e 9 de 04/12: "ajusta e volta para a revisao" ligado no primeiro passo do processo.
  const { exec } = comInicio();
  const r1 = (await exec.criar_sequencia({ depoisDe: 'StartEvent_1', passos: ['Pegar', 'Implementar', 'Validar', 'Lancar', 'Revisar'].map((nome) => ({ tipo: 'Task', nome })) })).criados;
  const ajustar = (await exec.criar_elemento({ tipo: 'Task', nome: 'Ajustar', depoisDe: r1.at(-1).id })).criado.id;
  const curta = await exec.conectar({ de: ajustar, para: r1.at(-1).id });
  assert.equal(curta.voltaLonga, undefined);
  const longa = await exec.conectar({ de: ajustar, para: r1[0].id });
  assert.ok((longa.voltaLonga ?? '').includes('volta para "Pegar", 5 passos antes de "Ajustar" (o passo logo antes é "Revisar")'), longa.voltaLonga);
});

testAsync('passo sem ancora com caminho ABERTO nasce DEPOIS da decisao dele, pendurado nela', async () => {
  // Corrida 11 de 04/12: "Mudanca nova?" (com raia, sem ancora) nasceu no comeco da raia.
  const m = comInicio();
  const d = await m.exec.criar_decisao({
    pergunta: 'Ja esta na base?', depoisDe: 'StartEvent_1',
    caminhos: [{ rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Cadastrar' }] }, { rotulo: 'Sim' }],
  });
  const antes = m.chamadas.length;
  const r = await m.exec.criar_elemento({ tipo: 'ExclusiveGateway', nome: 'Mudanca nova?' });
  const nova = m.chamadas.slice(antes).find((c) => c.fn === 'appendShape' || c.fn === 'createShape');
  assert.equal(nova?.fn, 'appendShape', 'nasceu solto, sem ancora');
  assert.equal(saidaRotulada(m.acesso, d.decisao.id, 'Sim')?.target?.id, r.criado.id);
  assert.equal(m.acesso.entradasESaidas(d.decisao.id).saidas.length, 2, 'seta a mais da decisao');
});

testAsync('volta DIRETO para o passo de antes da decisao: o resultado sugere o passo que falta, e a sugestao funciona', async () => {
  // Corridas de 04/12: "ajusta o que foi pedido e volta para a revisão" virou "Não → Revisar".
  const { exec, acesso } = comInicio({ regras: () => true }); // `entre` pede as regras do bpmn-js
  const revisar = (await exec.criar_elemento({ tipo: 'Task', nome: 'Revisar', depoisDe: 'StartEvent_1' })).criado.id;
  const d = await exec.criar_decisao({
    pergunta: 'Aceita?', depoisDe: revisar,
    caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'EndEvent', nome: 'Fim' }] }, { rotulo: 'Nao', passos: [], para: revisar }],
  });
  assert.match(d.voltaSemPasso ?? '', new RegExp(`"Nao" volta direto para "Revisar".*entre: \\["${d.decisao.id}", "${revisar}"\\]`));
  await exec.criar_elemento({ tipo: 'Task', nome: 'Ajustar', entre: [d.decisao.id, revisar] });
  const ajustar = acesso.elementos().find((e) => e.businessObject?.name === 'Ajustar');
  assert.equal(saidaRotulada(acesso, d.decisao.id, 'Nao')?.target?.id, ajustar.id);
  assert.ok(acesso.entradasESaidas(ajustar.id).saidas.some((c) => c.target?.id === revisar));
  // Corrida de 04/12: o modelo seguiu o aviso com `depoisDe: decisão` em vez de `entre`. O passo
  // entra na volta seca do mesmo jeito: sem um 3º caminho sem rótulo.
  const { exec: e2, acesso: a2 } = comInicio({ regras: () => true });
  const rev2 = (await e2.criar_elemento({ tipo: 'Task', nome: 'Revisar', depoisDe: 'StartEvent_1' })).criado.id;
  const dd = await e2.criar_decisao({
    pergunta: 'Aceita?', depoisDe: rev2,
    caminhos: [{ rotulo: 'Sim', passos: [{ tipo: 'EndEvent', nome: 'Fim' }] }, { rotulo: 'Nao', passos: [], para: rev2 }],
  });
  const aj2 = (await e2.criar_elemento({ tipo: 'Task', nome: 'Ajustar', depoisDe: dd.decisao.id })).criado.id;
  assert.equal(saidaRotulada(a2, dd.decisao.id, 'Nao')?.target?.id, aj2);
  assert.equal(a2.caminhosDe(dd.decisao.id).caminhos, 2, 'nasceu um 3o caminho');
  assert.equal((await e2.conectar({ de: aj2, para: rev2 })).jaExistia, true);
  // Volta para um passo mais atrás não é volta seca: sem aviso.
  const d2 = await exec.criar_decisao({
    pergunta: 'De novo?', depoisDe: ajustar.id,
    caminhos: [{ rotulo: 'Sim', passos: [], para: 'StartEvent_1' }, { rotulo: 'Nao', passos: [{ tipo: 'Task', nome: 'Seguir' }] }],
  });
  assert.equal(d2.voltaSemPasso, undefined);
});

testAsync('passo depois de uma DECISAO com a resposta "Nao" ja ligada nasce como caminho novo, e o "Sim" aberto vai nele', async () => {
  // Corridas de 04/12: "Se não, volta para implementar. Se sim, valida e abre o PR" — a fila
  // `depoisDe: decisão` entrava no meio da seta "Não", e o "Sim" aberto se perdia.
  const { exec, acesso } = comInicio({ regras: () => true });
  const impl = (await exec.criar_elemento({ tipo: 'Task', nome: 'Implementar', depoisDe: 'StartEvent_1' })).criado.id;
  const d = await exec.criar_decisao({
    pergunta: 'Concluidas?', depoisDe: impl,
    caminhos: [{ rotulo: 'Nao', passos: [], para: impl }, { rotulo: 'Sim', passos: [] }],
  });
  const fila = await exec.criar_sequencia({ depoisDe: d.decisao.id, passos: [{ tipo: 'Task', nome: 'Validar' }, { tipo: 'Task', nome: 'Lancar' }] });
  assert.equal(saidaRotulada(acesso, d.decisao.id, 'Nao')?.target?.id, impl, 'a resposta Nao foi sequestrada');
  assert.equal(saidaRotulada(acesso, d.decisao.id, 'Sim')?.target?.id, fila.criados[0].id);
  assert.equal(acesso.entradasESaidas(fila.criados[1].id).saidas.length, 0, 'Lancar ganhou a seta da resposta');
});

testAsync('D3: para que nao existe recusa com nome; nome repetido pede o id', async () => {
  const { exec } = comInicio();
  const gw = (await exec.criar_elemento({ tipo: 'ExclusiveGateway', nome: 'Ok?', depoisDe: 'StartEvent_1' })).criado.id;
  await assert.rejects(() => exec.ramificar({ decisao: gw, rotulo: 'Nao', para: 'Fantasma' }), /elemento_nao_encontrado.*Fantasma/);
});

testAsync('"nos dois casos": o mesmo passo de novo, logo depois, recusa UMA vez com o id para ligar', async () => {
  const { exec, acesso } = comInicio();
  const a = (await exec.criar_elemento({ tipo: 'Task', nome: 'Abrir spec', depoisDe: 'StartEvent_1' })).criado.id;
  const b = (await exec.criar_elemento({ tipo: 'Task', nome: 'Retomar spec', depoisDe: 'StartEvent_1', comoRamo: true })).criado.id;
  const primeira = await exec.criar_sequencia({ depoisDe: a, passos: [{ tipo: 'Task', nome: 'Implementar' }] });
  const id = primeira.criados[0].id;
  await assert.rejects(
    () => exec.criar_sequencia({ depoisDe: b, passos: [{ tipo: 'Task', nome: 'implementar' }] }),
    new RegExp(`ja_existe.*${id}.*conectar`, 's'),
  );
  assert.equal(tarefas(acesso).filter((n) => /implementar/i.test(n)).length, 1);
  // Em OUTRO lugar é o mesmo engano de novo (corrida 2 de 04/12): recusa outra vez.
  const c = (await exec.criar_elemento({ tipo: 'Task', nome: 'Outro caminho', depoisDe: 'StartEvent_1', comoRamo: true })).criado.id;
  await assert.rejects(() => exec.criar_sequencia({ depoisDe: c, passos: [{ tipo: 'Task', nome: 'Implementar' }] }), /ja_existe/);
  // Pediu de novo NO MESMO lugar: é decisão dele, e o passo com o mesmo nome nasce.
  await exec.criar_sequencia({ depoisDe: b, passos: [{ tipo: 'Task', nome: 'Implementar' }] });
  assert.equal(tarefas(acesso).filter((n) => /implementar/i.test(n)).length, 2);
});

testAsync('gemeo de pool: o mesmo nome duas vezes recusa e devolve o id do que existe', async () => {
  const { exec } = comInicio();
  const p = await exec.criar_pool({ nome: 'Time INFIS' });
  await assert.rejects(() => exec.criar_pool({ nome: 'time infis' }), new RegExp(`ja_existe.*${p.criado?.id ?? p.pool?.id ?? ''}`));
});

/* ---------------------------------------------------------------- catálogo */

test('os tipos criáveis são uma lista fechada e pequena: o que cabe num processo de aula', () => {
  assert.ok(TIPOS_CRIAVEIS.length > 10 && TIPOS_CRIAVEIS.length < 30);
  // `bpmn:Definitions` e companhia travam o modelador de formas que o aluno não sabe desfazer.
  for (const proibido of ['Definitions', 'Process', 'Collaboration', 'Participant', 'Lane']) {
    assert.ok(!TIPOS_CRIAVEIS.includes(proibido), proibido);
  }
});

test('toda ferramenta que ESCREVE tem executor, nome coerente e portão no viewer', () => {
  // ⚠ Portão ESTRUTURAL, e é o que protege a PRÓXIMA ferramenta: declarar no catálogo sem rotear
  // um executor vira `ferramenta_nao_roteada` no meio da conversa — que o aluno lê como o
  // ajudante quebrado. A lista por nome, logo acima, não pega a que nascer amanhã.
  const falso = criarModeladorFalso();
  const exec = criarExecutoresDeEscrita({
    acesso: criarAcessoBpmn(falso.modelador),
    pedirConfirmacao: async () => true,
  });
  const escritoras = FERRAMENTAS.filter((f) => f.escreve);
  assert.ok(escritoras.length >= 11, `só ${escritoras.length} ferramentas de escrita no catálogo`);
  for (const f of escritoras) {
    assert.equal(typeof exec[f.nome], 'function', `${f.nome} declarada e não roteada`);
    assert.equal(f.declaracao?.name, f.nome, `${f.nome} com nome divergente na declaração`);
    assert.equal(permitida(f.nome, { pagina: 'viewer' }), false, `${f.nome} aparece no viewer`);
  }
});

report('escrita');

// A juncao antes da decisao com duas chegadas: o falso nao remove setas, a prova e' o portao
// "a 2a chegada numa decisao passa por uma juncao" em `tools/battery.mjs`.

testAsync('evento que espera sem gatilho e recusado, e o passo da fila leva o gatilho (pobre 14)', async () => {
  const { exec, chamadas } = comInicio();
  await assert.rejects(exec.criar_elemento({ tipo: 'IntermediateCatchEvent', nome: 'Esperar chegada', depoisDe: 'StartEvent_1' }),
    (e) => e.nome === ERROS_ESCRITA.TIPO_INVALIDO && /ReceiveTask/.test(e.message));
  await exec.criar_sequencia({ depoisDe: 'StartEvent_1', passos: [{ tipo: 'Task', nome: 'Pedir' }, { tipo: 'IntermediateCatchEvent', gatilho: 'mensagem', nome: 'Material chegou' }] });
  assert.equal(chamadas.filter((x) => x.fn === 'elementFactory.createShape').at(-1).gatilho, 'bpmn:MessageEventDefinition');
});
