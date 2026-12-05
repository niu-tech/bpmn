/**
 * Fase F1 — o despacho honesto.
 *
 * O portão desta fase (openspec/roadmap.md): uma ferramenta que falha devolve `ok:false`, uma que
 * demora devolve `tempo_esgotado`, e em nenhum dos casos o turno fica pendurado.
 *
 * Antes disto, `buildToolResponse` respondia `{ok:true}` para TODA chamada, enviada antes de
 * existir executor. Servia para a entrega textual e mentia para qualquer ferramenta real.
 *
 * Run: node src/assistant/__tests__/despacho.mjs
 */
import assert from 'node:assert/strict';

import { ERROS, createToolDispatcher } from '../agent/dispatch.js';
import { createSession } from '../live/session.js';
import { forgetSecrets, rememberSecret } from '../live/redact.js';
import { MockSocket, fakeClock, mockFactory } from '../../../tools/mock-socket.mjs';
import { report, test, testAsync } from '../../../tools/test-harness.mjs';

const tudoPermitido = () => true;

console.log('\n▶ resultado REAL, nunca ok:true de graça');

await (async () => {
  await testAsync('executor que conclui devolve ok:true com o resultado', async () => {
    const d = createToolDispatcher({
      permitido: tudoPermitido,
      executores: { contar: async () => ({ tarefas: 7 }) },
    });
    const [r] = await d.despachar([{ id: 'a1', name: 'contar', args: {} }]);
    assert.equal(r.id, 'a1');
    assert.equal(r.response.ok, true);
    assert.deepEqual(r.response.resultado, { tarefas: 7 });
  });

  await testAsync('executor que lanca devolve ok:false, nao sucesso', async () => {
    const d = createToolDispatcher({
      permitido: tudoPermitido,
      executores: { quebrar: async () => { throw new Error('o elemento sumiu'); } },
    });
    const [r] = await d.despachar([{ id: 'a2', name: 'quebrar', args: {} }]);
    assert.equal(r.response.ok, false);
    assert.equal(r.response.erro, ERROS.FALHOU);
    assert.match(r.response.motivo, /elemento sumiu/);
  });

  await testAsync('default-deny: sem politica, nada executa', async () => {
    let chamou = false;
    const d = createToolDispatcher({ executores: { apagar: async () => { chamou = true; } } });
    const [r] = await d.despachar([{ id: 'a3', name: 'apagar', args: {} }]);
    assert.equal(r.response.erro, ERROS.NAO_PERMITIDA);
    assert.equal(chamou, false, 'o executor nao pode nem ser tocado');
  });

  await testAsync('permitida mas sem executor e OUTRO erro: catalogo furado', async () => {
    // Separar os dois importa: um e decisao de politica, o outro e defeito nosso.
    const d = createToolDispatcher({ permitido: tudoPermitido, executores: {} });
    const [r] = await d.despachar([{ id: 'a4', name: 'fantasma', args: {} }]);
    assert.equal(r.response.erro, ERROS.NAO_ROTEADA);
  });

  await testAsync('sessao encerrada recusa em vez de executar no vazio', async () => {
    let chamou = false;
    const d = createToolDispatcher({
      permitido: tudoPermitido,
      executores: { tarde: async () => { chamou = true; } },
    });
    d.encerrar();
    const [r] = await d.despachar([{ id: 'a5', name: 'tarde', args: {} }]);
    assert.equal(r.response.erro, ERROS.ENCERRADA);
    assert.equal(chamou, false);
  });
})();

console.log('\n▶ teto proprio da ferramenta');

await (async () => {
  await testAsync('estourar o teto devolve tempo_esgotado', async () => {
    const d = createToolDispatcher({
      permitido: tudoPermitido,
      tetoMs: 20,
      executores: { lenta: () => new Promise((r) => setTimeout(() => r('tarde demais'), 200)) },
    });
    const [r] = await d.despachar([{ id: 'b1', name: 'lenta', args: {} }]);
    assert.equal(r.response.ok, false);
    assert.equal(r.response.erro, ERROS.TEMPO);
    assert.equal(r.response.tetoMs, 20);
  });

  await testAsync('executor lento que termina DEPOIS do teto nao sobrescreve a resposta', async () => {
    let resolver;
    const d = createToolDispatcher({
      permitido: tudoPermitido,
      tetoMs: 15,
      executores: { lenta: () => new Promise((r) => { resolver = r; }) },
    });
    const [r] = await d.despachar([{ id: 'b2', name: 'lenta', args: {} }]);
    assert.equal(r.response.erro, ERROS.TEMPO);
    resolver('chegou tarde');
    await new Promise((x) => setTimeout(x, 10));
    assert.equal(r.response.erro, ERROS.TEMPO, 'a resposta ja foi: nao muda depois');
  });
})();

console.log('\n▶ correlacao, corte e segredo');

await (async () => {
  await testAsync('toda chamada recebe resposta, na ordem e com o id', async () => {
    const d = createToolDispatcher({
      permitido: (n) => n !== 'proibida',
      executores: { ok1: async () => 1, ok2: async () => 2 },
    });
    const r = await d.despachar([
      { id: 'x', name: 'ok1', args: {} },
      { id: 'y', name: 'proibida', args: {} },
      { id: 'z', name: 'ok2', args: {} },
    ]);
    assert.deepEqual(r.map((e) => e.id), ['x', 'y', 'z']);
    assert.equal(r[1].response.erro, ERROS.NAO_PERMITIDA);
    assert.equal(r[2].response.ok, true);
  });

  await testAsync('resultado gigante e cortado, e o corte e declarado', async () => {
    const d = createToolDispatcher({
      permitido: tudoPermitido,
      executores: { despejar: async () => ({ texto: 'x'.repeat(9000) }) },
    });
    const [r] = await d.despachar([{ id: 'c1', name: 'despejar', args: {} }]);
    assert.equal(r.response.resultado.cortado, true);
    assert.ok(r.response.resultado.de > 9000);
    assert.ok(r.response.resultado.previa.length <= 4000);
  });

  await testAsync('a chave nao vaza pela mensagem de erro da ferramenta', async () => {
    const CHAVE = 'AQ.CHAVE-SINTETICA-DO-DESPACHO-NAO-E-DE-NINGUEM-01';
    rememberSecret(CHAVE);
    const d = createToolDispatcher({
      permitido: tudoPermitido,
      executores: { vazar: async () => { throw new Error(`falhou em wss://x?key=${CHAVE}`); } },
    });
    const [r] = await d.despachar([{ id: 'c2', name: 'vazar', args: {} }]);
    assert.ok(!r.response.motivo.includes(CHAVE), 'erro de ferramenta e onde a URL com a chave vaza');
    forgetSecrets();
  });

  await testAsync('ocupado e verdadeiro enquanto executa', async () => {
    let liberar;
    const d = createToolDispatcher({
      permitido: tudoPermitido,
      executores: { segura: () => new Promise((r) => { liberar = r; }) },
    });
    const emVoo = d.despachar([{ id: 'c3', name: 'segura', args: {} }]);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(d.ocupado, true);
    liberar('pronto');
    await emVoo;
    assert.equal(d.ocupado, false);
  });
})();

console.log('\n▶ na sessao: o relogio do turno nao corre durante a ferramenta');

await (async () => {
  function sessaoPronta(dispatcher) {
    // `mockFactory()` nao recebe o socket: ele CRIA um por conexao, e o teste pega o ultimo.
    const clock = fakeClock();
    const factory = mockFactory();
    const session = createSession({
      apiKey: 'AQ.CHAVE-SINTETICA-DO-DESPACHO-NAO-E-DE-NINGUEM-01',
      socketFactory: factory,
      dispatcher,
      clock,
      idleTurnTimeoutMs: 1000,
    });
    session.start();
    const ws = MockSocket.instances.at(-1);
    ws.open();
    ws.emit({ setupComplete: {} });
    return { session, ws, clock };
  }

  await testAsync('ferramenta em execucao SEGURA o relogio de silencio do turno', async () => {
    let liberar;
    const d = createToolDispatcher({
      permitido: tudoPermitido,
      tetoMs: 60000,
      executores: { demorada: () => new Promise((r) => { liberar = r; }) },
    });
    const { session, ws, clock } = sessaoPronta(d);
    session.ask('faz ai');
    ws.emit({ toolCall: { functionCalls: [{ id: 'd1', name: 'demorada', args: {} }] } });
    await new Promise((r) => setTimeout(r, 0));

    // `flush` dispara TODO relogio pendente. Se o de silencio do turno estivesse armado, ele
    // dispararia aqui e a sessao morreria por "servidor calado" com a ferramenta ainda rodando.
    const disparados = clock.flush();
    assert.equal(disparados, 0, 'nenhum relogio pode estar armado enquanto a ferramenta roda');
    assert.notEqual(session.state, 'error', 'o turno nao pode morrer enquanto a ferramenta roda');

    liberar({ feito: true });
    await new Promise((r) => setTimeout(r, 0));
    const frames = ws.framesOf('toolResponse');
    assert.equal(frames.length, 1);
    assert.equal(frames[0].toolResponse.functionResponses[0].response.ok, true);
    forgetSecrets();
  });

  await testAsync('silencio reabre SEM a alca: a sessao travada no servidor nao volta (chamados 5 e 6 de 05/12)', async () => {
    // O relogio de silencio fechava e reabria COM a alca de retomada, e o servidor devolvia a
    // mesma sessao, travada: cada pergunta seguinte saia e nada voltava ("o modelo encerrou o
    // turno sem responder", tres vezes). Sem a alca, a sessao nova nasce com o historico nosso.
    const d = createToolDispatcher({ permitido: tudoPermitido, executores: {} });
    const clock = fakeClock();
    const session = createSession({
      apiKey: 'AQ.CHAVE-SINTETICA-DO-DESPACHO-NAO-E-DE-NINGUEM-01',
      socketFactory: mockFactory(),
      dispatcher: d,
      clock,
      idleTurnTimeoutMs: 1000,
      setupOptions: { systemInstruction: 'prompt de teste' },
    });
    session.start();
    const ws = MockSocket.instances.at(-1);
    ws.open();
    ws.emit({ setupComplete: {} });
    ws.emit({ sessionResumptionUpdate: { newHandle: 'ALCA-1', resumable: true } });
    session.ask('faz ai');
    clock.flush();                       // o servidor calou: o relogio fecha o socket
    await new Promise((r) => setTimeout(r, 0));
    clock.flush();                       // o recuo da reconexao
    const nova = MockSocket.instances.at(-1);
    assert.notEqual(nova, ws, 'reabriu um socket novo');
    nova.open();
    const [setup] = nova.framesOf('setup');
    assert.ok(setup, 'o socket novo mandou o setup');
    assert.deepEqual(setup.setup.sessionResumption, {}, 'sem a alca da sessao travada');
    session.close();
    forgetSecrets();
  });

  await testAsync('fechar a sessao no meio nao envia resposta em socket morto', async () => {
    let liberar;
    const d = createToolDispatcher({
      permitido: tudoPermitido,
      tetoMs: 60000,
      executores: { demorada: () => new Promise((r) => { liberar = r; }) },
    });
    const { session, ws } = sessaoPronta(d);
    session.ask('faz ai');
    ws.emit({ toolCall: { functionCalls: [{ id: 'd2', name: 'demorada', args: {} }] } });
    await new Promise((r) => setTimeout(r, 0));

    session.close();
    liberar({ feito: true });
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(ws.framesOf('toolResponse').length, 0, 'nada sai depois do fechamento');
    forgetSecrets();
  });
})();

testAsync('o lote roda EM ORDEM: a segunda escrita só começa quando a primeira acabou', async () => {
  // Corridas de 04/12: `conectar` e `criar_decisao` no mesmo lote escreviam juntas no desenho.
  const linha = [];
  const d = createToolDispatcher({
    permitido: tudoPermitido,
    executores: {
      lenta: async () => { linha.push('lenta:inicio'); await new Promise((r) => setTimeout(r, 30)); linha.push('lenta:fim'); return {}; },
      rapida: async () => { linha.push('rapida'); return {}; },
    },
  });
  const r = await d.despachar([{ id: 'a', name: 'lenta', args: {} }, { id: 'b', name: 'rapida', args: {} }]);
  assert.deepEqual(linha, ['lenta:inicio', 'lenta:fim', 'rapida']);
  assert.deepEqual(r.map((x) => x.id), ['a', 'b']);
});

testAsync('ferramenta que exige confirmação não chega ao executor sem ela', async () => {
  // O mecanismo, no nível do despachante: o portão é do ALUNO (a página responde), e é conferido
  // ANTES do executor — uma remoção recusada não pode ter tocado no diagrama.
  const chamou = [];
  let aberto = false;
  const d = createToolDispatcher({
    executores: { remover: async () => { chamou.push('remover'); return { removido: true }; } },
    permitido: () => true,
    portaoDe: (nome) => (nome === 'remover' ? 'remover' : null),
    esperarPortao: async () => aberto,
  });

  const recusada = (await d.despachar([{ id: 'c1', name: 'remover', args: {} }]))[0].response;
  assert.equal(recusada.ok, false);
  assert.equal(recusada.erro, ERROS.SEM_CONFIRMACAO);
  assert.equal(recusada.portao, 'remover');
  assert.match(recusada.comoProsseguir, /UMA frase/);
  assert.deepEqual(chamou, [], 'o executor não pode ter rodado');

  aberto = true;
  const feita = (await d.despachar([{ id: 'c2', name: 'remover', args: {} }]))[0].response;
  assert.equal(feita.ok, true);
  assert.deepEqual(chamou, ['remover']);
});

testAsync('sem portão declarado, nada espera — o default não pode travar o produto', async () => {
  let perguntou = 0;
  const d = createToolDispatcher({
    executores: { ler: async () => ({ ok: true }) },
    permitido: () => true,
    esperarPortao: async () => { perguntou++; return false; },
  });

  assert.equal((await d.despachar([{ id: 'c1', name: 'ler', args: {} }]))[0].response.ok, true);
  assert.equal(perguntou, 0, 'ferramenta sem portão nem consulta');
});

testAsync('a recusa por ambiguidade ATRAVESSA com os candidatos', async () => {
  // Change `close-the-loop-with-the-canvas`, tarefa 4: a unica recusa em que a proxima decisao
  // nao e do modelo nem nossa, e do aluno. O painel precisa da lista em forma para desenhar um
  // botao por candidato; o modelo continua recebendo o texto, que ja nomeava os dois.
  const d = createToolDispatcher({
    executores: {
      criar_elemento: async () => {
        const e = new Error('sem_lugar: ha mais de um lugar possivel');
        e.nome = 'sem_lugar';
        e.candidatos = [{ id: 'Pool_a', nome: 'Cliente', tipo: 'Participant' }, { id: 'Pool_b', nome: 'Loja', tipo: 'Participant' }];
        throw e;
      },
    },
    permitido: () => true,
  });

  const r = (await d.despachar([{ id: 'c1', name: 'criar_elemento', args: {} }]))[0].response;

  assert.equal(r.ok, false);
  assert.equal(r.erro, ERROS.FALHOU);
  assert.deepEqual(r.candidatos.map((c) => c.id), ['Pool_a', 'Pool_b']);
  assert.match(r.motivo, /mais de um lugar/);
});

testAsync('falha comum NAO ganha campo de candidatos', async () => {
  const d = createToolDispatcher({
    executores: { criar_elemento: async () => { throw new Error('tipo_invalido: banana'); } },
    permitido: () => true,
  });

  const r = (await d.despachar([{ id: 'c1', name: 'criar_elemento', args: {} }]))[0].response;

  assert.equal('candidatos' in r, false, 'botao que aparece sem haver escolha e ruido');
});

report('despacho');
