/**
 * AssistantSessionManager — modos, ciclo de vida, teardown idempotente, historico em memoria.
 * Tudo com dublês: sem rede, sem AudioContext, sem chave.
 *
 * Run: node src/assistant/__tests__/session-manager.mjs
 */
import assert from 'node:assert/strict';

import { createCredentialStore } from '../credential.js';
import { createAssistantSession, describeError, legendaVisivel } from '../session-manager.js';
import { forgetSecrets } from '../live/redact.js';
import { report, test, testAsync } from '../../../tools/test-harness.mjs';

const CHAVE = 'AQ.CHAVE-SINTETICA-DE-TESTE-NAO-E-DE-NINGUEM-0123456';

/** Dublê da sessão Live: registra o que foi pedido e deixa o teste dirigir os eventos. */
function fakeLive() {
  const criadas = [];
  const factory = (opts) => {
    let state = 'idle';
    const s = {
      opts,
      enviados: [],
      turnos: 0,
      setups: 0,
      fechada: false,
      audioEncerrado: false,
      get state() { return state; },
      get lastUsage() { return null; },
      start() { state = 'connecting'; opts.onState?.({ state, reason: null }); },
      // Como a sessao de verdade: devolve a identidade do turno E ABRE o turno.
      //
      // ⚠ O `setState('listening')` não é enfeite do dublê: é o que a `live/session.js` faz dentro
      // de `ask`. Sem ele o dublê ficava em 'pronto' com uma pergunta em voo — e aí qualquer coisa
      // que dependa de "o modelo está calado" (a fila da página, por exemplo) media o estado
      // errado e passava por engano.
      ask(t, ctx = null) {
        s.enviados.push({ tipo: 'texto', t, ctx });
        state = 'listening';
        opts.onState?.({ state, reason: null });
        return ++s.turnos;
      },
      // F3: o contexto viaja por fora do `setup`. O dublê registra os dois frames para o teste
      // poder perguntar O QUE o modelo recebeu, e não só se a chamada aconteceu.
      enviarContexto(texto) { s.enviados.push({ tipo: 'contexto', t: texto }); return true; },
      enviarHistorico(turnos) { s.enviados.push({ tipo: 'historico', turnos }); return true; },
      /**
       * Devolve o NÚMERO DO TURNO, como a sessão de verdade — e `null` quando descarta.
       *
       * ⚠ O dublê devolvia `undefined`, e isso escondia um contrato que o gerente passou a
       * usar: quadro que SAIU significa pergunta em voo (a fala que a queda leva no meio).
       */
      pushAudio(b) { s.enviados.push({ tipo: 'audio', b }); return s.turnos || 1; },
      endAudio() { s.audioEncerrado = true; },
      close() { s.fechada = true; state = 'idle'; },
      // gatilhos do teste
      // `pronta` = o servidor aceitou o setup. O ESTADO `ready` volta ao fim de cada turno;
      // o setup aceito, nao - e so o segundo que significa reconexao.
      // `retomou` = a volta foi COM a alca (T17): mesma sessao do lado do servidor.
      pronta(extra = {}) {
        state = 'ready';
        s.setups++;
        opts.onSetupComplete?.({ reconectou: s.setups > 1, retomou: s.setups > 1 && Boolean(extra.retomou) });
        opts.onState?.({ state, reason: null });
      },
      fimDeTurno() { state = 'ready'; opts.onState?.({ state, reason: null }); },
      /** Fecho por INATIVIDADE: o transporte dorme em vez de brigar pela vaga (portao M4). */
      dorme() { state = 'dormindo'; opts.onState?.({ state, reason: 'inatividade' }); },
      /** O envio ACORDA a sessao: o setup volta com a alca, e nada se perdeu. */
      acorda() {
        state = 'ready';
        s.setups++;
        opts.onSetupComplete?.({ reconectou: true, retomou: true, acordou: true });
        opts.onState?.({ state, reason: null });
      },
      falha(reason) { state = 'error'; opts.onState?.({ state, reason }); },
      texto(t, extra = {}) { opts.onText?.({ text: t, fallback: false, complete: false, ...extra }); },
      /**
       * A legenda, COM O TURNO quando ele e' conhecido — como o transporte de verdade, que manda
       * `turno` em todo `onTranscript` (`live/session.js`).
       *
       * ⚠ SAIDA: o turno e' o da pergunta aberta por `ask`. O dube omitia, o gerente caia no
       * `turnoLocal(undefined)` (o turno CORRENTE) e a legenda podia nascer num turno que nao
       * era o da pergunta. Teste de uma legenda so nao notava; o de proveniencia (K6) notou na
       * hora — a bolha nascia num turno sem as fontes da consulta daquele turno.
       *
       * ⚠ ENTRADA: fica `undefined` de proposito. O turno da FALA do aluno e' do provedor (ele
       * abre um por fala), e o dube nao tem como saber onde uma fala termina e outra comeca —
       * fingir um numero fixo juntaria duas falas num turno so, que e' exatamente o que o teste
       * da epoca do portao mede. Quem precisa de um turno de entrada passa o terceiro argumento.
       */
      legenda(t, side = 'output', turno = (side === 'output' ? (s.turnos || 1) : undefined)) {
        opts.onTranscript?.({ side, text: t, turno });
      },
      audio(b) { opts.onAudio?.(b); },
      interrompe() { opts.onInterrupted?.(); },
    };
    criadas.push(s);
    return s;
  };
  return { factory, criadas, get ultima() { return criadas.at(-1); } };
}

function fakeAudio() {
  const estado = { micsAbertos: 0, micsFechados: 0, playbacksAbertos: 0, playbacksFechados: 0, flushes: 0, quadrosTocados: 0, negarMic: null };
  const startCapture = async ({ onFrame }) => {
    if (estado.negarMic) { const e = new Error('negado'); e.reason = estado.negarMic; throw e; }
    estado.micsAbertos++;
    estado.emitir = onFrame;
    return { stop: async () => { estado.micsFechados++; } };
  };
  const startPlayback = async () => {
    estado.playbacksAbertos++;
    return {
      push() { estado.quadrosTocados++; }, flush() { estado.flushes++; }, stats() {},
      resume: async () => {}, state: 'running',
      stop: async () => { estado.playbacksFechados++; },
    };
  };
  return { estado, startCapture, startPlayback };
}

function montar(deps = {}) {
  const credentials = createCredentialStore();
  credentials.set(CHAVE);
  credentials.setConsent(true);
  const live = fakeLive();
  const audio = fakeAudio();
  const vistas = [];
  const session = createAssistantSession({
    credentials,
    onUpdate: (v) => vistas.push(v),
    deps: {
      createSession: live.factory,
      startCapture: audio.startCapture,
      startPlayback: audio.startPlayback,
      ...deps,
    },
  });
  return { session, credentials, live, audio, vistas };
}

console.log('\n▶ a sessão que dorme (fecho por inatividade)');

testAsync('dormindo, o aluno AINDA pode perguntar — e é a pergunta que acorda', async () => {
  /**
   * Medido ao vivo no portão M4 (2026-11-15): o servidor fecha a sessão do aluno que está LENDO
   * com `1008 Session closed due to client inactivity` — aos 74 s na primeira corrida, aos 119 s
   * na segunda. O transporte passou a DORMIR nessa hora (em vez de reabrir e disputar a vaga do
   * fio morto, o que terminava em *"o limite de sessões da sua chave foi atingido"*).
   *
   * Só que dormir desligava a caixa de texto: `canAsk` não conhecia o estado novo, e o aluno
   * ficava olhando um campo morto sem nada ter acontecido na tela. O conserto do sono não
   * chegava a ninguém.
   */
  const { session, live, vistas } = montar();
  await session.connect('texto');
  live.ultima.pronta();
  live.ultima.dorme();

  assert.equal(session.state, 'dormindo');
  assert.equal(vistas.at(-1).canAsk, true, 'a caixa de texto continua viva: o envio é que acorda');

  assert.equal(session.ask('e o gateway paralelo?'), true, 'a pergunta foi aceita');
  assert.ok(
    live.ultima.enviados.some((e) => e.tipo === 'texto' && /paralelo/.test(e.t)),
    'ela desceu ao transporte, que a enfileira e reabre',
  );
});

testAsync('DESPERTAR não é queda: nenhum aviso de conexão, e a pergunta não é refeita', async () => {
  // O gerente refaz a pergunta perdida quando a sessão CAI no meio da resposta. No despertar, a
  // pergunta está na fila e acabou de sair: refazer aqui mandaria a MESMA pergunta duas vezes, e
  // o aviso "a conexão caiu" seria um aviso mentindo — o tipo que o aluno aprende a ignorar.
  const { session, live } = montar();
  await session.connect('texto');
  live.ultima.pronta();
  live.ultima.dorme();
  session.ask('e o gateway paralelo?');
  live.ultima.acorda();

  const perguntas = live.ultima.enviados.filter((e) => e.tipo === 'texto');
  assert.equal(perguntas.length, 1, 'uma pergunta, uma vez');
  const avisos = session.messages.filter((m) => m.role === 'system').map((m) => m.text);
  assert.equal(
    avisos.filter((t) => /conexão caiu/i.test(t)).length, 0,
    'nada caiu na cara do aluno, então nada é dito',
  );
});

console.log('\n▶ a queda da sessão não para a conversa');

testAsync('queda no meio da resposta: volta, avisa e REFAZ a pergunta digitada', async () => {
  // ⚠ Relato do dono (2026-11-14): "está acontecendo frequentemente a queda da sessão e nós não
  // estamos tratando isso, o que interrompe a conversa". A sessão volta sozinha (o socket calado
  // reabre), mas a PERGUNTA ia junto: a bolha de "pensando…" ficava pendurada para sempre.
  const { session, live } = montar();
  await session.connect('texto');
  live.ultima.pronta();
  session.ask('o que é um gateway exclusivo?');

  // O setup aceito de novo NA MESMA sessão é o sinal de que esta é a reconexão.
  live.ultima.pronta();

  const sistema = session.messages.filter((m) => m.role === 'system').at(-1);
  assert.match(sistema.text, /refiz a sua pergunta/i);
  const repetidas = session.messages.filter((m) => m.role === 'user' && /gateway exclusivo/.test(m.text));
  assert.equal(repetidas.length, 2, 'a pergunta perdida foi refeita');
  // E uma só bolha de espera: a antiga sai quando a nova entra.
  assert.equal(session.messages.filter((m) => m.rodando).length, 1);
});

testAsync('queda seguinte AVISA mas não refaz a mesma pergunta de novo', async () => {
  const { session, live } = montar();
  await session.connect('texto');
  live.ultima.pronta();
  session.ask('o que é um gateway exclusivo?');
  live.ultima.pronta();   // 1a queda: refaz
  live.ultima.pronta();   // 2a queda: so avisa

  const repetidas = session.messages.filter((m) => m.role === 'user' && /gateway exclusivo/.test(m.text));
  assert.equal(repetidas.length, 2, 'duas e o teto: conexão instável não vira enxurrada');
  assert.match(session.messages.filter((m) => m.role === 'system').at(-1).text, /repetir a pergunta/i);
});

testAsync('sem pergunta pendente, a volta é só um aviso curto', async () => {
  const { session, live } = montar();
  await session.connect('texto');
  live.ultima.pronta();
  live.ultima.pronta();
  assert.match(session.messages.filter((m) => m.role === 'system').at(-1).text, /caiu e voltou/i);
});

console.log('\n▶ parar de falar');

testAsync('"parar de falar" cala o RESTO do turno, não só a fila', async () => {
  // ⚠ Esvaziar a fila sozinho faria o botão parecer quebrado: o servidor continua mandando os
  // quadros do resto da resposta, e meio segundo depois a voz volta. O pedido do aluno vale até
  // o fim deste turno (relato do dono, 2026-11-14: "não temos um botão para o ajudante parar de
  // falar").
  const { session, live, audio } = montar();
  await session.connect('texto');
  live.ultima.pronta();
  session.ask('me explica o diagrama');
  live.ultima.audio('AAAA');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(audio.estado.quadrosTocados, 1, 'estava falando');

  assert.equal(session.pararDeFalar(), true);
  assert.equal(audio.estado.flushes, 1, 'o que já estava na fila morre agora');

  live.ultima.audio('BBBB');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(audio.estado.quadrosTocados, 1, 'o que chega depois do "chega" não toca');

  // E o silêncio é DESTE turno: a próxima pergunta é respondida em voz normalmente.
  session.ask('e agora?');
  live.ultima.audio('CCCC');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(audio.estado.quadrosTocados, 2, 'turno novo volta a falar');
});

testAsync('sem nada tocando, parar de falar não finge que parou', async () => {
  const { session } = montar();
  assert.equal(session.pararDeFalar(), false);
});

console.log('\n▶ o contrato na tela diz a verdade');

test('a linha de contrato segue a POLITICA, nao a pagina que alguem digitou', () => {
  // ⚠ A tela dizia "ele le o seu diagrama - nao altera nada" logo abaixo da conversa em que ele
  // acabara de criar uma tarefa (print do portao F7, 2026-11-14). A frase vem de `podeEscrever`,
  // e `podeEscrever` vem das ferramentas que a politica de fato liberou: assim as duas nunca
  // discordam. Poder sem contrato na tela e o aluno descobrindo por acidente.
  assert.equal(montar({ pagina: 'modelador' }).session.vista.podeEscrever, true);
  assert.equal(montar({ pagina: 'viewer' }).session.vista.podeEscrever, false);
  // Default-deny tambem aqui: sem pagina declarada, o contrato e o de leitura.
  assert.equal(montar().session.vista.podeEscrever, false);
});

console.log('\n▶ fail closed');

await (async () => {
  await testAsync('sem chave nao conecta, e NAO deixa recado preso', async () => {
    const credentials = createCredentialStore();
    const live = fakeLive();
    const s = createAssistantSession({ credentials, deps: { createSession: live.factory } });
    assert.equal(await s.connect('texto'), false);
    assert.equal(live.criadas.length, 0, 'nenhum socket pode ser aberto');
    // A recusa e DERIVADA na UI (a dica), nao uma mensagem guardada: mensagem guardada nao some
    // quando o aluno resolve o que faltava. Incidente 2026-11-11.
    assert.equal(s.messages.length, 0, 'recusa nao vira mensagem na conversa');
    assert.equal(s.diagnostics.count('state.recusado'), 1, 'mas fica registrada no diario');
  });

  await testAsync('com chave mas SEM consentimento tambem nao conecta', async () => {
    const credentials = createCredentialStore();
    credentials.set(CHAVE);
    const live = fakeLive();
    const s = createAssistantSession({ credentials, deps: { createSession: live.factory } });
    assert.equal(await s.connect('texto'), false);
    assert.equal(live.criadas.length, 0);
    assert.equal(s.messages.length, 0);
    forgetSecrets();
  });

  await testAsync('REGRESSAO: aceitar o aviso depois da recusa conecta e nao sobra erro antigo', async () => {
    // O que o dono viu na URL publica: marcou o aviso, conectou, e o painel seguia mostrando em
    // vermelho "aceite o aviso sobre a chave antes de conectar" ao lado de "Conectado".
    const credentials = createCredentialStore();
    credentials.set(CHAVE);
    const live = fakeLive();
    const s = createAssistantSession({ credentials, deps: { createSession: live.factory } });

    assert.equal(await s.connect('texto'), false);
    credentials.setConsent(true);
    assert.equal(await s.connect('texto'), true);

    assert.equal(live.criadas.length, 1);
    assert.equal(
      s.messages.filter((m) => m.kind === 'error').length,
      0,
      'nenhum erro pode sobreviver ao conserto do que faltava',
    );
    forgetSecrets();
  });

  await testAsync('trocar de modo SEM nada dito nao avisa nada', async () => {
    // Escolher voz logo depois de conectar nao perde contexto nenhum: o aviso ali so confunde
    // quem acabou de abrir o painel (visto no drive de UI, 2026-11-11).
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    await session.switchMode('voz');
    assert.equal(session.messages.filter((m) => m.kind === 'context-reset').length, 0);
    forgetSecrets();
  });

  test('perguntar sem sessao nao envia nada', () => {
    const { session, live } = montar();
    assert.equal(session.ask('oi'), false);
    assert.equal(live.criadas.length, 0);
    forgetSecrets();
  });

  await testAsync('chave recusada pelo servidor marca a credencial', async () => {
    const { session, credentials, live } = montar();
    await session.connect('texto');
    live.ultima.falha('bad-key');
    assert.equal(credentials.lastRejection, 'bad-key');
    assert.equal(session.state, 'error');
    forgetSecrets();
  });

  await testAsync('chave recusada DIZ ao aluno o que fazer, nao so o codigo', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.falha('bad-key');
    const textos = session.messages.map((m) => m.text).join(' ');
    assert.match(textos, /aistudio\.google\.com/, 'o conserto e do aluno: dizer onde');
    forgetSecrets();
  });

  await testAsync('a chave NAO e apagada quando o servidor recusa (daria para redigitar tudo)', async () => {
    const { session, credentials, live } = montar();
    await session.connect('texto');
    live.ultima.falha('bad-key');
    assert.equal(credentials.hasKey, true);
    forgetSecrets();
  });

  console.log('\n▶ contratos por modo');

  await testAsync('modo texto declara a funcao de entrega', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    assert.equal(live.ultima.opts.setupOptions.withDeliveryTool, true);
    forgetSecrets();
  });

  await testAsync('modo voz NAO declara a funcao (senao o modelo fica mudo)', async () => {
    const { session, live } = montar();
    await session.connect('voz');
    assert.equal(live.ultima.opts.setupOptions.withDeliveryTool, false);
    forgetSecrets();
  });

  await testAsync('o contexto declarado CHEGA ao modelo - pelo quadro, nao pelo prompt', async () => {
    // ⚠ Ate a F2 este teste procurava o diagrama dentro do `systemInstruction`. Em F3 o
    // volatil saiu do `setup` (que e imutavel depois de aceito) e passou a viajar por
    // `clientContent`: o dado chega igual, por outro caminho, e o caminho e o ponto.
    const { session, live } = montar();
    session.definirContexto({
      diagrama: {
        total: 2,
        amostra: [
          { id: 'Task_1', tipo: 'bpmn:Task', nome: 'Assar a pizza' },
          { id: 'Task_2', tipo: 'bpmn:Task', nome: 'Entregar' },
        ],
      },
    });
    await session.connect('texto');
    const prompt = live.ultima.opts.setupOptions.systemInstruction;
    const quadro = live.ultima.enviados.find((e) => e.tipo === 'contexto')?.t ?? '';
    assert.match(quadro, /Assar a pizza/);
    assert.match(quadro, /DADOS_DO_ALUNO/, 'o dado do aluno continua delimitado no quadro');
    assert.ok(!prompt.includes('Assar a pizza'), 'o diagrama nao pode voltar para o setup');
    assert.match(prompt, /O que é dado e o que é ordem/, 'a REGRA fica no setup, imutavel');
    forgetSecrets();
  });

  await testAsync('mudar o contexto no MEIO da sessao ALCANCA o modelo (divida T6, fechada)', async () => {
    // Este teste documentava uma limitacao: o `setup` e imutavel depois de aceito, entao o agente
    // via o retrato do momento em que a sessao abriu, e criar uma tarefa durante a conversa nao
    // chegava nele. F3 fecha isso — o setup continua intocado (e tem de continuar), e o que
    // mudou vai por `clientContent` no comeco do proximo turno.
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    const antes = live.ultima.opts.setupOptions.systemInstruction;

    session.definirContexto({ diagrama: { total: 1, amostra: [{ id: 'X', tipo: 'bpmn:Task', nome: 'tarefa nova' }] } });
    assert.equal(live.ultima.opts.setupOptions.systemInstruction, antes, 'o setup NAO pode mudar');
    assert.ok(!antes.includes('tarefa nova'));

    session.ask('e agora?');
    const pergunta = live.ultima.enviados.filter((e) => e.tipo === 'texto').at(-1);
    assert.match(pergunta.ctx, /tarefa nova/, 'a mesma sessao tem de receber o que mudou');
    forgetSecrets();
  });

  await testAsync('a prosa do prompt so difere no que E DO MODO: entrega no texto, canais na voz', async () => {
    // O contrato continua sendo "nada de prosa divergente por acaso" - o que mudou e que agora ha
    // DUAS diferencas legitimas, e as duas sao do modo:
    //   texto -> "Como responder" (chamar a funcao de entrega, nao falar)
    //   voz   -> "O que nao se diz em voz alta" (id e caminho sao da tela, H2)
    const { session, live } = montar();
    await session.connect('texto');
    const texto = live.ultima.opts.setupOptions.systemInstruction;
    await session.switchMode('voz');
    const voz = live.ultima.opts.setupOptions.systemInstruction;
    assert.notEqual(texto, voz);

    assert.ok(texto.includes('## Como responder'), 'a entrega e do texto');
    assert.ok(!voz.includes('## Como responder'), 'a entrega NAO aparece na voz');
    assert.ok(voz.includes('## O que não se diz em voz alta'), 'os canais sao da voz');
    assert.ok(!texto.includes('## O que não se diz em voz alta'), 'os canais NAO aparecem no texto');

    // Tirando as duas secoes que sao do modo, o resto e identico - caracter por caracter.
    const semAsDoModo = (p) => p
      .split('## Como responder')[0]
      .split('## O que não se diz em voz alta')[0]
      .trim();
    assert.equal(semAsDoModo(texto), semAsDoModo(voz));
    forgetSecrets();
  });

  await testAsync('trocar de modo abre OUTRA sessao e fecha a anterior', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    const primeira = live.ultima;
    live.ultima.pronta();
    await session.switchMode('voz');
    assert.equal(live.criadas.length, 2);
    assert.equal(primeira.fechada, true);
    assert.equal(live.ultima.opts.setupOptions.withDeliveryTool, false);
    forgetSecrets();
  });

  await testAsync('turno aberto SEM nada dito: o aviso antigo continua valendo, palavra por palavra', async () => {
    // ⚠ Ate a F2 este teste exigia o aviso de perda SEMPRE: nao havia reconstrucao, entao
    // afirmar continuidade seria mentira. Em F3 a sessao nova nasce com o diagrama e com o
    // resumo da conversa — e o aviso passou a seguir o que de fato aconteceu. O caso sem nada a
    // reconstruir (microfone aberto, ninguem falou) continua existindo, e nele a verdade e a
    // antiga: o modelo recomeca do zero.
    const { session, live } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    await session.startMic();                      // abre turno, mas nenhuma fala foi transcrita
    await session.switchMode('texto');
    const aviso = session.messages.find((m) => m.kind === 'context-reset');
    assert.ok(aviso, 'sem reconstrucao, o aviso de perda e obrigatorio');
    assert.match(aviso.text, /recome[cç]a/i);
    assert.equal(live.ultima.enviados.filter((e) => e.tipo === 'historico').length, 0);
    forgetSecrets();
  });

  await testAsync('o historico VISUAL sobrevive a troca de modo', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    session.ask('primeira');
    await session.switchMode('voz');
    assert.ok(session.messages.some((m) => m.role === 'user' && m.text === 'primeira'));
    forgetSecrets();
  });

  console.log('\n▶ turnos e historico');

  await testAsync('pergunta digitada vira bolha e vai para a sessao', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    assert.equal(session.ask('o que e um gateway?'), true);
    // `ctx: null` = sem diagrama declarado e sem modelador, nao ha quadro para viajar junto.
    assert.deepEqual(live.ultima.enviados, [{ tipo: 'texto', t: 'o que e um gateway?', ctx: null }]);
    // A bolha de ESPERA entra junto da pergunta: entre uma e a resposta nao havia nada na tela.
    const ultimas = session.messages.slice(-2).map((m) => m.role);
    assert.deepEqual(ultimas, ['user', 'assistant']);
    assert.equal(session.messages.at(-1).rodando, true, 'a de espera nasce marcada como rodando');
    forgetSecrets();
  });

  await testAsync('pergunta vazia nao conta turno nem envia', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    assert.equal(session.ask('   '), false);
    assert.equal(live.ultima.enviados.length, 0);
    forgetSecrets();
  });

  await testAsync('a legenda da voz CRESCE uma bolha so, nao uma por pedaco', async () => {
    const { session, live } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    session.ask('explique');
    live.ultima.legenda('Uma raia ');
    live.ultima.legenda('serve para ');
    live.ultima.legenda('organizar.');
    const doAssistente = session.messages.filter((m) => m.role === 'assistant');
    assert.equal(doAssistente.length, 1, 'uma bolha por turno');
    assert.equal(doAssistente[0].text, 'Uma raia serve para organizar.');
    forgetSecrets();
  });

  /**
   * K6 NA VOZ (2026-11-16) — o dono perguntou se o modo voz usa o acervo. Usa: `consultar_norma`
   * e' declarada nos dois modos e o modelo a chama falando. O que NAO acontecia era a
   * conferência: este caminho (a legenda) escrevia o texto CRU na tela, e marca inventada
   * aparecia ali como se tivesse sido conferida — pior que não conferir, porque a tela
   * empresta credibilidade a uma fonte que nenhuma consulta devolveu.
   */
  await testAsync('a legenda da VOZ tambem e conferida: marca inventada cai e a tela AVISA (K6)', async () => {
    const { session, live } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    session.ask('o que e um gateway exclusivo?');
    live.ultima.legenda('O exclusivo escolhe UM caminho [fonte:gateways:exclusivo].');

    const bolha = session.messages.filter((m) => m.role === 'assistant').at(-1);
    assert.ok(/fonte n[\u00e3a]o conferida/.test(bolha.text), bolha.text);
    assert.ok(!/fonte:gateways/.test(bolha.text), 'a marca inventada continuou na tela');
    // E o aviso, porque o AUDIO ja foi falado: a tela nao pode consertar o que foi dito, diz.
    assert.deepEqual(bolha.citacaoSuspeita, ['gateways:exclusivo'],
      'a tela nao avisou que a fala citou fonte que nenhuma consulta devolveu');
    forgetSecrets();
  });

  // A mesma licao da divida T10, agora na marca: `[fonte:gat` + `eways:...]` nao casa em nenhum
  // dos dois pedacos. Quem e conferido e o ACUMULADO.
  await testAsync('marca PARTIDA entre dois pedacos da legenda tambem e conferida', async () => {
    const { session, live } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    session.ask('e o paralelo?');
    live.ultima.legenda('O paralelo abre TODOS [fonte:gat');
    live.ultima.legenda('eways:paralelo].');

    const bolha = session.messages.filter((m) => m.role === 'assistant').at(-1);
    assert.ok(/fonte n[\u00e3a]o conferida/.test(bolha.text), bolha.text);
    assert.deepEqual(bolha.citacaoSuspeita, ['gateways:paralelo'],
      'marca partida entre dois pedacos escapou da conferencia');
    forgetSecrets();
  });

  /**
   * E O OUTRO LADO: consulta de verdade, marca que FECHA, e a proveniência na bolha.
   *
   * ⚠ A lista de fontes NÃO vem do que o modelo disse — vem do que a consulta SERVIU, que e'
   * registro nosso. E' isso que torna a citação conferivel na voz, onde o modelo não escreve
   * marca nenhuma (dizer "abre colchete fonte dois pontos" em voz alta seria pior que não citar).
   */
  await testAsync('consulta servida: a marca FICA e a bolha carrega titulo e localizador (K6)', async () => {
    const acervo = {
      consultar: async () => ({
        resultados: [{
          citationKey: 'gateways:exclusivo',
          title: 'Gateways',
          locator: '\u00a710.5',
          contentMode: 'curated_card_only',
          excerpt: 'o exclusivo escolhe um caminho',
          officialUrl: 'https://www.omg.org/spec/BPMN/2.0.2/',
        }],
        acervo: { verbetes: 12, trechos: 28 },
      }),
    };
    const { session, live } = montar({ acervo });
    await session.connect('voz');
    live.ultima.pronta();
    session.ask('o que e um gateway exclusivo?');
    await live.ultima.opts.dispatcher.despachar([
      { id: 'c1', name: 'consultar_norma', args: { termo: 'gateway exclusivo' } },
    ]);
    live.ultima.legenda('Pelo meu material, o exclusivo escolhe UM caminho [fonte:gateways:exclusivo].');

    const bolha = session.messages.filter((m) => m.role === 'assistant').at(-1);
    assert.ok(/\[fonte:gateways:exclusivo\]/.test(bolha.text), bolha.text);
    assert.equal(bolha.citacaoSuspeita, undefined, 'marca servida nao e suspeita');
    // ⚠ A mensagem aqui nao e' zelo: esta linha ja' reprovou com "undefined !== 1" e eu
    // precisei ADICIONAR PRINT no teste para descobrir que o turno da legenda nao era o da
    // consulta. O vermelho tem de dizer o que quebrou, nao so' que quebrou.
    assert.equal(bolha.fontes?.length, 1, 'a resposta falada nao carregou a fonte servida');
    assert.equal(bolha.fontes[0].titulo, 'Gateways', 'o titulo do verbete nao chegou a bolha');
    assert.equal(bolha.fontes[0].localizador, '\u00a710.5', 'o localizador do acervo nao chegou a bolha');
    // Material NOSSO: nao pode ser lido como texto da norma da OMG.
    assert.equal(bolha.fontes[0].nosso, true,
      'material NOSSO perdeu a marca, e viraria texto da norma da OMG na tela');

    // E a LINHA da ferramenta diz o que foi lido — nao "usei consultar_norma".
    const linha = session.messages.filter((m) => m.role === 'tool').at(-1);
    // O LOCALIZADOR e o ponteiro humano do acervo; o titulo e a frase inteira do verbete, e
    // os dois juntos repetiam a mesma palavra numa linha de 90 caracteres.
    assert.ok(/\u00a710\.5/.test(linha.text), linha.text);
    assert.ok(!/usei consultar_norma/.test(linha.text), linha.text);
    forgetSecrets();
  });

  /**
   * O QUE O NAVEGADOR DESCOBRIU, guardado aqui (2026-11-16).
   *
   * A primeira versao da proveniencia indexava as fontes POR TURNO. Passava na bancada e
   * falhava na tela: na voz o turno da RESPOSTA falada nem sempre e' o da pergunta — o servidor
   * fecha o turno da fala e abre outro para o audio, e o portao mostrou `tool:1` com
   * `assistant:2`. Uma tabela por turno nunca casava, e a fonte nao aparecia.
   *
   * O recorte certo e' conversacional: o que foi consultado DESDE QUE O ALUNO FALOU. Este teste
   * reproduz a assimetria de proposito (legenda num turno diferente do da consulta) e cobra que
   * a proveniencia chegue assim mesmo.
   */
  await testAsync('a fonte chega a resposta mesmo quando o turno da fala NAO e o da consulta', async () => {
    const acervo = {
      consultar: async () => ({
        resultados: [{ citationKey: 'eventos:inicio', title: 'Eventos', locator: '\u00a710.4', contentMode: 'curated_card_only' }],
        acervo: { verbetes: 12 },
      }),
    };
    const { session, live } = montar({ acervo });
    await session.connect('voz');
    live.ultima.pronta();
    // A fala do aluno abre um turno; a consulta roda nele.
    live.ultima.legenda('o que e um evento de inicio?', 'input', 1);
    await live.ultima.opts.dispatcher.despachar([
      { id: 'c1', name: 'consultar_norma', args: { termo: 'evento de inicio' } },
    ]);
    // E a resposta falada chega com OUTRO turno — como o servidor faz de verdade.
    live.ultima.legenda('O inicio dispara o processo.', 'output', 7);

    const bolha = session.messages.filter((m) => m.role === 'assistant').at(-1);
    assert.equal(bolha.fontes?.length, 1, 'a fonte nao chegou a resposta');
    assert.equal(bolha.fontes[0].localizador, '\u00a710.4',
      'a fonte chegou, mas sem o localizador que o aluno confere');
    forgetSecrets();
  });

  /**
   * E o outro lado da mesma regra: PERGUNTA NOVA zera a proveniencia. Sem isto, a fonte da
   * resposta anterior apareceria embaixo da seguinte — uma citacao herdada, que e' pior que
   * nenhuma: ela parece conferida.
   */
  await testAsync('pergunta nova NAO herda a fonte da resposta anterior', async () => {
    const acervo = {
      consultar: async () => ({
        resultados: [{ citationKey: 'eventos:inicio', title: 'Eventos', locator: '\u00a710.4', contentMode: 'curated_card_only' }],
        acervo: { verbetes: 12 },
      }),
    };
    const { session, live } = montar({ acervo });
    await session.connect('texto');
    live.ultima.pronta();
    session.ask('o que e um evento de inicio?');
    await live.ultima.opts.dispatcher.despachar([
      { id: 'c1', name: 'consultar_norma', args: { termo: 'evento de inicio' } },
    ]);
    live.ultima.texto('O inicio dispara o processo.', { complete: true });
    const comFonte = session.messages.filter((m) => m.role === 'assistant').at(-1);
    assert.equal(comFonte.fontes?.length, 1, 'a primeira resposta nao recebeu a fonte consultada');

    // Pergunta nova, SEM consulta nenhuma: a bolha nao pode carregar a fonte da anterior.
    session.ask('e um gateway?');
    live.ultima.texto('O gateway decide o caminho.', { complete: true });
    const semFonte = session.messages.filter((m) => m.role === 'assistant').at(-1);
    assert.equal(semFonte.fontes, undefined, 'a fonte da resposta anterior foi herdada');
    forgetSecrets();
  });

  await testAsync('ferramenta rodando VIRA LINHA na conversa, e a linha vira o resultado', async () => {
    // O aluno via a resposta e nao via o que foi consultado: a ferramenta rodava invisivel, e
    // quando demorava ele nao sabia se o ajudante pensava, travou, ou se a cota acabou (H3).
    let soltar;
    const { session, live } = montar({
      acesso: {
        disponivel: () => true,
        elementos: () => [],
        porId: () => null,
        selecionado: () => null,
        entradasESaidas: () => ({ entradas: [], saidas: [] }),
        assinar: () => () => {},
      },
    });
    await session.connect('voz');
    live.ultima.pronta();
    session.ask('quantos elementos?');
    const d = live.ultima.opts.dispatcher;
    const espera = d.despachar([{ id: 'c1', name: 'descrever_diagrama', args: {} }]);
    // Enquanto roda: a linha existe e o selo NAO diz 'pronto'.
    const rodando = session.messages.filter((m) => m.role === 'tool');
    assert.equal(rodando.length, 1, 'uma linha de ferramenta');
    assert.ok(/olhando o diagrama/.test(rodando[0].text), rodando[0].text);
    assert.equal(rodando[0].rodando, true);
    assert.equal(session.state, 'tool', `o selo deveria dizer consultando, e diz ${session.state}`);
    await espera;
    const depois = session.messages.filter((m) => m.role === 'tool');
    assert.equal(depois.length, 1, 'a MESMA linha vira o resultado, nao uma linha nova');
    assert.equal(depois[0].rodando, false);
    assert.ok(!/olhando o diagrama…/.test(depois[0].text), `a linha nao virou resultado: ${depois[0].text}`);
    assert.notEqual(session.state, 'tool', 'o selo volta quando a ferramenta termina');
    forgetSecrets();
  });

  // PORTAO F3 — fallback que o filtro limpa ate nao sobrar nada TAMBEM e turno vazio.
  //
  // No modo texto o modelo as vezes fecha com um turno de audio sem fala, cuja legenda e so
  // `<no speech>`. O turno nao era `vazio` (tinha `spoken`), o filtro limpava tudo e o produto
  // saia calado: o aluno via a propria pergunta ate o relogio de 45 s dizer "o servidor nao
  // respondeu". Falso - o servidor respondeu, so nao tinha o que mostrar.
  await testAsync('fallback que vira texto vazio AVISA, nao fica calado', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    session.ask('o que e um gateway?');
    live.ultima.texto('<no speech>{pause}', { fallback: true, complete: true });
    const notas = session.messages.filter((m) => m.role === 'system' || m.kind === 'error');
    const tudo = session.messages.map((m) => m.text ?? '').join(' | ');
    assert.ok(/encerrou o turno sem responder/.test(tudo), `nenhum aviso na tela: ${tudo}`);
    assert.equal(session.messages.filter((m) => m.role === 'assistant').length, 0, 'sem bolha de resposta');
    assert.ok(notas.length >= 0);
    forgetSecrets();
  });

  // DIVIDA T10 — o marcador de nao-fala chega PARTIDO entre dois pedacos da legenda.
  //
  // O filtro rodava em cada pedaco, entao `<no speech>` cortado ao meio nao casava em nenhum dos
  // dois e o rabo virava bolha: o portao F6 respondeu `"speech>"` ao vivo em 2026-11-13, e antes
  // dele o F3 tinha mostrado `"9<no speech>{pause}"`. Era o mesmo bug, e o conserto anterior so
  // cobria o caso em que o marcador cabia inteiro num pedaco.
  test('o marcador partido entre pedacos some do acumulado', () => {
    assert.equal(legendaVisivel('Uma raia <no ' + 'speech> serve.'), 'Uma raia serve.');
    assert.equal(legendaVisivel('9<no speech>{pause}'), '9');
    // Cauda que AINDA pode virar marcador fica segura ate o resto chegar.
    assert.equal(legendaVisivel('9<no spe'), '9');
    assert.equal(legendaVisivel('9{pau'), '9');
    // E o texto normal nao e tocado.
    assert.equal(legendaVisivel('Uma raia serve para organizar.'), 'Uma raia serve para organizar.');
  });

  await testAsync('legenda com marcador PARTIDO nao suja a bolha', async () => {
    const { session, live } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    session.ask('explique');
    // A fronteira dos pedacos cai NO MEIO do marcador — que e o caso que a T10 descreve.
    live.ultima.legenda('Uma raia <no ');
    live.ultima.legenda('speech>serve para ');
    live.ultima.legenda('organizar.');
    const doAssistente = session.messages.filter((m) => m.role === 'assistant');
    assert.equal(doAssistente.length, 1, 'uma bolha por turno');
    assert.equal(doAssistente[0].text, 'Uma raia serve para organizar.');
    forgetSecrets();
  });

  await testAsync('turno que so tem marcador nao cria bolha nenhuma', async () => {
    const { session, live } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    session.ask('explique');
    live.ultima.legenda('<no ');
    live.ultima.legenda('speech>');
    live.ultima.legenda('{pause}');
    // A bolha de espera existe (a pergunta foi feita), mas o marcador NAO escreve nela.
    const resp = session.messages.filter((m) => m.role === 'assistant');
    assert.equal(resp.length, 1, 'marcador nao cria bolha nova');
    assert.equal(resp[0].text, 'pensando…', 'marcador nao vira texto de resposta');
    forgetSecrets();
  });

  await testAsync('a pergunta falada em PEDACOS vira UMA bolha que cresce', async () => {
    // O consumidor empurrava uma bolha por fragmento. Com fixture curta nao aparecia; com fala de
    // verdade o aluno veria a propria pergunta picada. Agora o rastreador junta (divida H1).
    const { session, live } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    live.ultima.legenda('O que e', 'input');
    live.ultima.legenda('O que e um gateway', 'input');
    live.ultima.legenda('O que e um gateway exclusivo?', 'input');
    const falas = session.messages.filter((m) => m.role === 'user' && m.via === 'voz');
    assert.equal(falas.length, 1, `uma bolha de fala, nao ${falas.length}`);
    assert.equal(falas[0].text, 'O que e um gateway exclusivo?');
    assert.equal(falas[0].parcial, true, 'ainda parcial: o servidor nao disse que ela acabou');
    // O primeiro audio do modelo e o servidor dizendo que o aluno parou.
    live.ultima.audio?.();
    forgetSecrets();
  });

  await testAsync('a fala fecha quando o modelo comeca a responder', async () => {
    const { session, live } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    live.ultima.legenda('quantas tarefas', 'input');
    live.ultima.legenda('saida do modelo', 'output');
    const fala = session.messages.find((m) => m.role === 'user' && m.via === 'voz');
    assert.equal(fala.parcial, false, 'a fala do aluno fechou quando o modelo comecou');
    forgetSecrets();
  });

  await testAsync('a fala do aluno entra como mensagem marcada "voz"', async () => {
    const { session, live } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    live.ultima.legenda('o que e uma pool', 'input');
    const m = session.messages.at(-1);
    assert.equal(m.role, 'user');
    assert.equal(m.via, 'voz');
    forgetSecrets();
  });

  await testAsync('historico so em memoria: um gerente novo nasce vazio', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    session.ask('alguma coisa');
    assert.ok(session.messages.length > 0);
    const outro = montar();
    assert.deepEqual(outro.session.messages, []);
    forgetSecrets();
  });

  console.log('\n▶ microfone');

  await testAsync('microfone so no modo voz', async () => {
    const { session, live, audio } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    assert.equal(await session.startMic(), false);
    assert.equal(audio.estado.micsAbertos, 0);
    forgetSecrets();
  });

  await testAsync('abrir o microfone liga captura e reproducao', async () => {
    const { session, live, audio } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    assert.equal(await session.startMic(), true);
    assert.equal(audio.estado.micsAbertos, 1);
    assert.equal(audio.estado.playbacksAbertos, 1, 'o mesmo gesto libera o alto-falante');
    assert.equal(session.micOn, true);
    forgetSecrets();
  });

  await testAsync('abrir duas vezes nao abre dois microfones', async () => {
    const { session, live, audio } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    await session.startMic();
    await session.startMic();
    assert.equal(audio.estado.micsAbertos, 1);
    forgetSecrets();
  });

  await testAsync('fechar o microfone manda audioStreamEnd (fim de fala explicito)', async () => {
    const { session, live, audio } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    await session.startMic();
    assert.equal(await session.stopMic(), true);
    assert.equal(audio.estado.micsFechados, 1);
    assert.equal(live.ultima.audioEncerrado, true);
    assert.equal(session.micOn, false);
    forgetSecrets();
  });

  await testAsync('fechar o microfone duas vezes e inofensivo', async () => {
    const { session, live, audio } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    await session.startMic();
    await session.stopMic();
    assert.equal(await session.stopMic(), false);
    assert.equal(audio.estado.micsFechados, 1);
    forgetSecrets();
  });

  await testAsync('microfone negado vira estado nomeado, sem derrubar a sessao', async () => {
    const { session, live, audio } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    audio.estado.negarMic = 'mic-denied';
    assert.equal(await session.startMic(), false);
    assert.equal(session.reason, 'mic-denied');
    assert.equal(session.micOn, false);
    assert.match(session.messages.at(-1).text, /microfone/i);
    /**
     * ⚠ "SEM DERRUBAR A SESSAO" passou a ser medido, e nao so' prometido no titulo.
     *
     * Marcar a SESSAO como `error` desliga a caixa de texto (`canAsk`): quem clicava em
     * "Bloquear" no aviso do navegador perdia o ajudante inteiro, inclusive o modo TEXTO, que nao
     * tem nada a ver com microfone. Achado no portao M3 (2026-11-15), no navegador de verdade,
     * com `getUserMedia` recusando como o Chrome recusa: `estado: error`, `podeEscrever: false`.
     * O teste daqui dizia "sem derrubar" e nao conferia nada disso.
     */
    assert.notEqual(session.state, 'error', 'a sessao Live segue de pe: o que falhou foi a VOZ');
    assert.equal(session.ask('posso continuar escrevendo?'), true, 'o modo texto continua vivo');
    forgetSecrets();
  });

  await testAsync('quadros do microfone chegam a sessao', async () => {
    const { session, live, audio } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    await session.startMic();
    audio.estado.emitir('QUJD');
    assert.deepEqual(live.ultima.enviados.at(-1), { tipo: 'audio', b: 'QUJD' });
    forgetSecrets();
  });

  console.log('\n▶ encerramento');

  await testAsync('stop fecha microfone, reproducao e socket', async () => {
    const { session, live, audio } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    await session.startMic();
    await session.stop();
    assert.equal(audio.estado.micsFechados, 1);
    assert.equal(audio.estado.playbacksFechados, 1);
    assert.equal(live.ultima.fechada, true);
    assert.equal(session.state, 'idle');
    forgetSecrets();
  });

  await testAsync('stop e IDEMPOTENTE: tres vezes nao fecha tres vezes', async () => {
    const { session, live, audio } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    await session.startMic();
    await Promise.all([session.stop(), session.stop(), session.stop()]);
    assert.equal(audio.estado.micsFechados, 1);
    assert.equal(audio.estado.playbacksFechados, 1);
    forgetSecrets();
  });

  await testAsync('conectar de novo nao deixa a sessao anterior viva', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    const primeira = live.ultima;
    await session.connect('texto');
    assert.equal(primeira.fechada, true);
    assert.equal(live.criadas.length, 2);
    forgetSecrets();
  });

  await testAsync('forgetKey encerra a sessao E limpa a credencial', async () => {
    const { session, credentials, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    await session.forgetKey();
    assert.equal(credentials.hasKey, false);
    assert.equal(live.ultima.fechada, true);
    assert.equal(session.state, 'idle');
  });

  await testAsync('interrupcao descarta o audio pendente (barge-in)', async () => {
    const { session, live, audio } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    await session.startMic();
    live.ultima.interrompe();
    assert.equal(audio.estado.flushes, 1);
    forgetSecrets();
  });

  await testAsync('texto escrito por cima da fala NAO vira aviso de eco (juiz de 2026-12-04)', async () => {
    const { session, live } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    const eco = () => session.messages.filter((m) => /cortado sem parar/i.test(m.text ?? '')).length;
    for (let i = 0; i < 3; i++) { session.ask(`pergunta ${i}`); live.ultima.interrompe(); }
    assert.equal(eco(), 0, 'tres cortes por texto viraram aviso de eco');
    // E o laço de eco de verdade (cortes sem ninguém escrever) continua sendo pego.
    const outro = montar();
    await outro.session.connect('voz');
    outro.live.ultima.pronta();
    for (let i = 0; i < 3; i++) outro.live.ultima.interrompe();
    assert.equal(outro.session.messages.filter((m) => /cortado sem parar/i.test(m.text ?? '')).length, 1);
    forgetSecrets();
  });

  console.log('\n▶ mensagens ao aluno');

  test('erro vira frase em portugues, nao codigo cru', () => {
    assert.equal(describeError('mic-denied'), 'o microfone foi negado');
    assert.equal(describeError('ws-closed:1007'), 'o servidor recusou a configuração da sessão');
    assert.match(describeError('ws-closed:1006'), /conex[aã]o caiu/);
    assert.equal(describeError(null), null);
  });

  console.log('\n▶ F3: a sessão nasce sabendo da tela, e o turno leva o que mudou');

  await testAsync('conectar SEMEIA o quadro de contexto, fora do setup', async () => {
    const { session, live } = montar();
    session.definirContexto({ diagrama: { processo: { id: 'P1', nome: 'Pizza' }, total: 1, amostra: [{ id: 'Task_1', tipo: 'Task', nome: 'Assar' }] } });
    await session.connect('texto');
    const quadros = live.ultima.enviados.filter((e) => e.tipo === 'contexto');
    assert.equal(quadros.length, 1, 'uma sessao nova, um quadro');
    assert.match(quadros[0].t, /Assar/);
    // E o setup NAO leva o diagrama: ele e imutavel depois de aceito (divida T6).
    assert.ok(!live.ultima.opts.setupOptions.systemInstruction.includes('Assar'));
  });

  await testAsync('turno seguinte sem mudanca NAO remanda o diagrama', async () => {
    const { session, live } = montar();
    session.definirContexto({ diagrama: { total: 1, amostra: [{ id: 'Task_1', tipo: 'Task', nome: 'Assar' }] } });
    await session.connect('texto');
    live.ultima.pronta();
    session.ask('quantas tarefas?');
    const quadros = live.ultima.enviados.filter((e) => e.tipo === 'contexto');
    assert.equal(quadros.length, 1, 'o segundo quadro seria o aluno pagando duas vezes pelo mesmo texto');
    assert.equal(live.ultima.enviados.at(-1).ctx, null, 'sem mudanca, a pergunta vai sozinha');
  });

  await testAsync('o diagrama mudou antes da pergunta -> o delta vai JUNTO com ela', async () => {
    const { session, live } = montar();
    session.definirContexto({ diagrama: { total: 1, amostra: [{ id: 'Task_1', tipo: 'Task', nome: 'Assar' }] } });
    await session.connect('texto');
    live.ultima.pronta();
    session.definirContexto({ diagrama: { total: 2, amostra: [{ id: 'Task_1', tipo: 'Task', nome: 'Assar' }, { id: 'Task_2', tipo: 'Task', nome: 'Entregar' }] } });
    session.ask('e agora?');
    const ordem = live.ultima.enviados.map((e) => e.tipo);
    // ⚠ Um frame so. Em dois frames seguidos a PERGUNTA ULTRAPASSA o contexto: medido ao vivo em
    // 2026-11-13, o modelo respondia "voce nao selecionou nenhum elemento" com a selecao enviada
    // milissegundos antes. So o quadro da CONEXAO vai sozinho — ali ninguem esta perguntando.
    assert.deepEqual(ordem, ['contexto', 'texto']);
    assert.match(live.ultima.enviados[1].ctx, /Entregar/, 'o quadro tem de viajar com a pergunta');
    assert.equal(live.ultima.enviados[1].t, 'e agora?');
  });

  await testAsync('a projecao viva so e lida quando nao ha contexto declarado', async () => {
    let leituras = 0;
    const credentials = createCredentialStore();
    credentials.set(CHAVE);
    credentials.setConsent(true);
    const live = fakeLive();
    const s = createAssistantSession({
      credentials,
      deps: {
        createSession: live.factory,
        lerDiagrama: () => { leituras++; return { total: 3, amostra: [{ id: 'G1', tipo: 'ExclusiveGateway', nome: 'Tem queijo?' }] }; },
      },
    });
    await s.connect('texto');
    assert.ok(leituras >= 1, 'a pagina e a fonte quando ninguem declarou contexto');
    assert.match(live.ultima.enviados[0].t, /Tem queijo/);
    forgetSecrets();
  });

  await testAsync('trocar de modo LEVA o resumo da conversa, e o aviso conta a verdade', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    session.ask('o que e um gateway?');
    live.ultima.texto('é um desvio no fluxo');

    await session.switchMode('voz');
    const historico = live.ultima.enviados.filter((e) => e.tipo === 'historico');
    assert.equal(historico.length, 1, 'a sessao nova precisa nascer com o passado');
    assert.deepEqual(historico[0].turnos.map((t) => t.role), ['user', 'model']);
    assert.match(historico[0].turnos[1].text, /desvio no fluxo/);

    // ⚠ O aviso segue a realidade: dizer "o modelo recomeca sem esse contexto" depois de levar o
    // contexto seria mentira, e aviso que mente e aviso que o aluno aprende a ignorar.
    const avisos = session.messages.filter((m) => m.role === 'system');
    assert.ok(avisos.some((m) => /levei junto/.test(m.text)), 'o aviso novo nao apareceu');
    assert.ok(!avisos.some((m) => m.kind === 'context-reset'), 'o aviso antigo nao pode sobrar');
  });

  await testAsync('o socket caiu e voltou: o contexto e semeado DE NOVO', async () => {
    // Reconexao e sessao nova do lado do servidor. O `setup` volta sozinho (o `onopen` o manda);
    // o quadro, nao — ele ja tinha saido da fila na primeira vez. Sem este reenvio o agente fica
    // cego para o diagrama ate o aluno reconectar a mao, e nada na tela diz que ele ficou cego.
    const { session, live } = montar();
    session.definirContexto({ diagrama: { total: 1, amostra: [{ id: 'T1', tipo: 'Task', nome: 'Assar' }] } });
    await session.connect('texto');
    live.ultima.pronta();
    assert.equal(live.ultima.enviados.filter((e) => e.tipo === 'contexto').length, 1);
    // Fim de turno devolve o estado para `ready` o tempo todo - e NAO pode re-semear nada.
    live.ultima.fimDeTurno();
    live.ultima.fimDeTurno();
    assert.equal(live.ultima.enviados.filter((e) => e.tipo === 'contexto').length, 1,
      'ouvir o estado em vez do setup re-semearia o contexto a cada pergunta');

    live.ultima.pronta();                          // setup aceito DE NOVO = o socket caiu e voltou
    assert.equal(live.ultima.enviados.filter((e) => e.tipo === 'contexto').length, 2);
  });

  await testAsync('sem conversa nenhuma, trocar de modo nao inventa historico', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    await session.switchMode('voz');
    assert.equal(live.ultima.enviados.filter((e) => e.tipo === 'historico').length, 0);
  });

  await testAsync('T9: texto ATRASADO volta para a bolha do turno dele', async () => {
    // Visto ao vivo nos portoes F3 e F5 (2026-11-13): o fim da resposta anterior chegava depois
    // que a pergunta seguinte ja tinha sido enviada, virava bolha nova carimbada com o turno
    // recem-aberto, e o teste - e o aluno - liam aquilo como a resposta da pergunta nova.
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();

    session.ask('quantas tarefas?');          // turno 1 na sessao
    live.ultima.texto('O diagrama tem 9 tarefas.', { turno: 1 });
    session.ask('o que e isto?');             // turno 2
    // ... e so AGORA chega o resto do turno 1.
    live.ultima.texto('O diagrama tem 9 tarefas. Posso detalhar cada uma.', { turno: 1 });

    const respostas = session.messages.filter((m) => m.role === 'assistant');
    // Duas bolhas: a do turno 1 (ja respondida) e a de ESPERA do turno 2. O que nao pode e o
    // atrasado criar uma TERCEIRA, ou escrever na espera do turno 2.
    assert.equal(respostas.length, 2, 'o atrasado nao pode virar bolha nova');
    assert.match(respostas[0].text, /Posso detalhar/, 'ele atualiza a bolha de onde saiu');
    assert.equal(respostas[1].rodando, true, 'a espera do turno 2 continua esperando');
    assert.equal(respostas[1].text, 'pensando…', 'o atrasado NAO escreveu na bolha do turno novo');
    assert.equal(respostas[0].turn, session.messages.find((m) => m.text === 'quantas tarefas?').turn);
  });

  await testAsync('pergunta e resposta carregam o MESMO numero de turno', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    session.ask('primeira?');
    live.ultima.texto('resposta um', { turno: 1 });
    session.ask('segunda?');
    live.ultima.texto('resposta dois', { turno: 2 });

    const porTurno = (n) => session.messages.filter((m) => m.turn === n).map((m) => m.text);
    assert.deepEqual(porTurno(1), ['primeira?', 'resposta um']);
    assert.deepEqual(porTurno(2), ['segunda?', 'resposta dois']);
  });

  await testAsync('no modo TEXTO a legenda do audio nao suja a resposta', async () => {
    // Visto no portao F3 (2026-11-13): a bolha do aluno virou "9<no speech>{pause}". O modelo
    // emite um turno de audio vazio mesmo com a funcao de entrega declarada, e a legenda dele
    // colava na resposta. Legenda e do modo voz.
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    session.ask('quantas tarefas?');
    live.ultima.texto('9');
    live.ultima.legenda('<no speech>');
    live.ultima.legenda('{pause}');
    assert.equal(session.messages.at(-1).text, '9');
  });

  await testAsync('texto: turno respondido SO falando ainda vira bolha, limpa', async () => {
    // O par do teste acima. Filtrar a legenda no modo texto e NAO deixar o fallback do fim do
    // turno passar deixava o aluno sem resposta nenhuma - pior que uma resposta feia.
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    session.ask('quantas tarefas?');
    live.ultima.texto('<no speech>O diagrama tem 9 tarefas.{pause}', { fallback: true, complete: true });
    assert.equal(session.messages.at(-1).text, 'O diagrama tem 9 tarefas.');
  });

  await testAsync('turno que termina sem nada utilizavel AVISA, nao fica mudo', async () => {
    const { session, live } = montar();
    await session.connect('texto');
    live.ultima.pronta();
    session.ask('quantas tarefas?');
    live.ultima.texto('', { fallback: true, complete: true, vazio: true });
    const ultima = session.messages.at(-1);
    assert.equal(ultima.role, 'system');
    assert.match(ultima.text, /sem responder/);
  });

  await testAsync('no modo VOZ a legenda continua sendo a resposta', async () => {
    const { session, live } = montar();
    await session.connect('voz');
    live.ultima.pronta();
    live.ultima.legenda('o gateway ');
    live.ultima.legenda('exclusivo escolhe um caminho');
    assert.equal(session.messages.at(-1).text, 'o gateway exclusivo escolhe um caminho');
  });

  await testAsync('nota do sistema passa pelo redator', async () => {
    const { session, live, credentials } = montar();
    await session.connect('texto');
    live.ultima.falha(`ws-closed:1006 em wss://x?key=${CHAVE}`);
    const texto = session.messages.map((m) => m.text).join(' ');
    assert.ok(!texto.includes(CHAVE), `chave vazou na conversa: ${texto}`);
    assert.equal(credentials.hasKey, true);
    forgetSecrets();
  });

  /* ---------------------------------------------------------------- portões de confirmação
 *
 * Change `spoken-confirmation-gates`. O que estes testes protegem é ORDEM: a ação fica recusada
 * até o aluno falar ou digitar DEPOIS de a pergunta ter sido feita. Nenhum deles olha o conteúdo
 * do que ele disse — "sim" não é lido em lugar nenhum, e é assim de propósito (constituição §III).
 *
 * Os dois erros possíveis são caros e opostos: para o lado frouxo, o agente apaga o diagrama do
 * aluno sem ele ter dito nada; para o lado duro, a conversa trava. */

function montarComDiagrama(extra = {}) {
  const raiz = { id: 'Process_1', type: 'bpmn:Process', businessObject: {} };
  const alvo = { id: 'Task_1', type: 'bpmn:Task', parent: raiz, businessObject: { name: 'Assar a pizza' } };
  const estado = { removido: false, perguntasNoBotao: 0 };
  const vivos = () => (estado.removido ? [raiz] : [raiz, alvo]);
  const acesso = {
    disponivel: true,
    editavel: true,
    elementos: vivos,
    porId: (id) => vivos().find((e) => e.id === id) ?? null,
    selecionado: () => null,
    entradasESaidas: () => ({ entradas: [], saidas: [] }),
    remover: () => { estado.removido = true; },
    // O clique num candidato DESTACA o elemento: o aluno clicou num nome e o que ele quer saber
    // é qual é no desenho. Sem estas duas, o destaque falha calado e o teste não veria nada.
    destacar: ({ els, cores }) => { estado.pintados = els.map((e) => e.id); estado.cor = cores.fill; },
    corDe: () => ({ fundo: estado.cor ?? null, borda: null }),
    assinar: () => () => {},
  };
  // Tolerância curta: o que se mede aqui é a ordem, não o relógio.
  //
  // `lerDiagrama` existe porque o contexto do prompt NÃO sai do `acesso`: ele sai da projeção
  // (`agent/diagram.js`), que na página vem do observador. Sem isto, uma sessão com diagrama
  // aberto aparecia para o modelo como página vazia — e um teste que afirme "o diagrama continua
  // no contexto" estaria medindo o dublê, não o produto.
  const montado = montar({
    acesso,
    pagina: 'modelador',
    toleranciaDeConfirmacaoMs: 40,
    lerDiagrama: () => ({
      processo: { id: raiz.id, nome: null },
      total: vivos().length - 1,
      contagem: { Task: estado.removido ? 0 : 1 },
      raias: [],
      amostra: vivos().filter((e) => e !== raiz).map((e) => ({ id: e.id, tipo: 'Task', nome: e.businessObject?.name ?? null })),
      selecionado: null,
    }),
    ...extra,
  });
  return { ...montado, estado };
}

const apagar = (d, id) => d.despachar([{ id, name: 'remover', args: { id: 'Task_1' } }]).then((r) => r[0].response);

testAsync('apagar fica RECUSADO até o aluno responder — e a resposta dele basta, sem clique', async () => {
  const { session, live, estado } = montarComDiagrama();
  await session.connect('voz');
  live.ultima.pronta();
  const d = live.ultima.opts.dispatcher;

  // 1. O modelo tenta apagar antes de o aluno responder: recusa NOMEADA, e nada é apagado.
  const primeira = await apagar(d, 'c1');
  assert.equal(primeira.ok, false);
  assert.equal(primeira.erro, 'falta_confirmacao');
  assert.match(primeira.comoProsseguir, /espere/i);
  assert.equal(estado.removido, false);

  // 2. O aluno responde. (Digitar e falar produzem o mesmo turno de aluno.)
  session.ask('pode apagar');

  // 3. Agora passa — e sem nenhum clique: o diálogo não foi usado.
  const segunda = await apagar(d, 'c2');
  assert.equal(segunda.ok, true, JSON.stringify(segunda));
  assert.equal(estado.removido, true);
  forgetSecrets();
});

testAsync('a marca pendente NÃO vira mina: duas falas depois, o portão pergunta de novo', async () => {
  // Achado da corrida ao vivo de 2026-11-15, a primeira a rodar as 33 perguntas numa SESSÃO SÓ
  // (antes cada pergunta tinha a sua, e a marca morria com a aba): a recusa deixava a marca viva
  // para sempre, e qualquer fala posterior do aluno — sobre qualquer assunto — abria o portão.
  // Numa aula de 50 minutos, isso é apagar sem perguntar porque alguém pediu outra coisa antes.
  const { session, live, estado } = montarComDiagrama();
  await session.connect('voz');
  live.ultima.pronta();
  const d = live.ultima.opts.dispatcher;

  const primeira = await apagar(d, 'c1');
  assert.equal(primeira.erro, 'falta_confirmacao', 'recusa, como sempre');

  // O aluno fala DUAS vezes, sobre outra coisa: a janela da resposta passou.
  session.ask('como eu faço um gateway?');
  session.ask('e uma raia?');

  const segunda = await apagar(d, 'c2');
  assert.equal(segunda.erro, 'falta_confirmacao', 'a marca velha não autoriza: pergunta de novo');
  assert.equal(estado.removido, false, 'nada foi apagado');

  // E a pergunta nova vale: a PRÓXIMA fala abre.
  session.ask('pode apagar');
  const terceira = await apagar(d, 'c3');
  assert.equal(terceira.ok, true, JSON.stringify(terceira));
  forgetSecrets();
});

testAsync('um "sim" dito ANTES da pergunta não autoriza nada', async () => {
  const { session, live, estado } = montarComDiagrama();
  await session.connect('voz');
  live.ultima.pronta();
  const d = live.ultima.opts.dispatcher;

  // O aluno falou — mas sobre outra coisa, antes de o agente perguntar qualquer coisa.
  session.ask('pode apagar, sim');

  const r = await apagar(d, 'c1');

  assert.equal(r.erro, 'falta_confirmacao', 'a fala anterior à pergunta não conta');
  assert.equal(estado.removido, false);
  forgetSecrets();
});

testAsync('o modelo alegando que o aluno confirmou não abre o portão', async () => {
  const { session, live, estado } = montarComDiagrama();
  await session.connect('voz');
  live.ultima.pronta();
  const d = live.ultima.opts.dispatcher;

  const r = (await d.despachar([
    { id: 'c1', name: 'remover', args: { id: 'Task_1', confirmadoPeloAluno: true, oAlunoDisseSim: 'sim' } },
  ]))[0].response;

  assert.equal(r.erro, 'falta_confirmacao', 'quem conta é a aba, não a narração do modelo');
  assert.equal(estado.removido, false);
  forgetSecrets();
});

testAsync('a legenda atrasada ainda conta: o aluno falou, a transcrição chegou depois', async () => {
  const { session, live, estado } = montarComDiagrama({ toleranciaDeConfirmacaoMs: 1500 });
  await session.connect('voz');
  live.ultima.pronta();
  const d = live.ultima.opts.dispatcher;

  // A pergunta aparece e o modelo já chama a ferramenta; a resposta do aluno chega 150 ms depois.
  const esperando = apagar(d, 'c1');
  setTimeout(() => session.ask('pode apagar'), 150);

  assert.equal((await esperando).ok, true, 'a espera curta existe por causa deste atraso');
  assert.equal(estado.removido, true);
  forgetSecrets();
});

testAsync('o portão é CONSUMIDO: um sim autoriza uma remoção, não todas as próximas', async () => {
  const { session, live } = montarComDiagrama();
  await session.connect('voz');
  live.ultima.pronta();
  const d = live.ultima.opts.dispatcher;

  assert.equal((await apagar(d, 'c1')).erro, 'falta_confirmacao');
  session.ask('pode apagar');
  assert.equal((await apagar(d, 'c2')).ok, true);

  // Mesmo aluno, mesma conversa, elemento já apagado: a próxima remoção pergunta de novo.
  assert.equal((await apagar(d, 'c3')).erro, 'falta_confirmacao');
  forgetSecrets();
});

testAsync('ferramenta sem portão não espera por ninguém', async () => {
  const { session, live } = montarComDiagrama();
  await session.connect('voz');
  live.ultima.pronta();
  const d = live.ultima.opts.dispatcher;

  const r = (await d.despachar([{ id: 'c1', name: 'descrever_diagrama', args: {} }]))[0].response;

  assert.equal(r.ok, true, 'ler o diagrama nunca precisou de autorização');
  forgetSecrets();
});


console.log('\n▶ o canal da página (close-the-loop-with-the-canvas)');

/** O que o modelo de fato recebeu pelo canal — frames de contexto com a marca. */
const notasEnviadas = (live) => live.ultima.enviados
  .filter((e) => e.tipo === 'contexto' && e.t.startsWith('(da página)'))
  .map((e) => e.t);

testAsync('a nota sai marcada, vira nota de SISTEMA e nunca bolha de aluno', async () => {
  const { session, live } = montarComDiagrama();
  await session.connect('texto');
  live.ultima.pronta();

  assert.equal(session.anunciarNaPagina('o aluno selecionou "Assar a pizza" (task) no desenho.'), true);

  const notas = notasEnviadas(live);
  assert.equal(notas.length, 1, 'o modelo recebeu a nota');
  assert.match(notas[0], /^[(]da página[)] o aluno selecionou/, 'a marca é posta pela sessão, não pelo chamador');

  const bolha = session.messages.at(-1);
  assert.equal(bolha.role, 'system', 'o aluno não disse isso: a bolha é nota de sistema');
  assert.equal(bolha.kind, 'pagina');
  assert.equal(session.messages.filter((m) => m.role === 'user').length, 0, 'nenhuma bolha de aluno foi criada');
  forgetSecrets();
});

testAsync('nota com turno aberto NÃO atropela: espera a brecha entre turnos', async () => {
  const { session, live } = montarComDiagrama();
  await session.connect('texto');
  live.ultima.pronta();
  session.ask('o que é um gateway?');          // turno aberto: o estado deixa de ser 'pronto'

  session.anunciarNaPagina('o aluno rodou a simulação do diagrama.');
  assert.equal(notasEnviadas(live).length, 0, 'nada sai enquanto o turno está aberto');
  assert.ok(session.notaDaPagina, 'a nota fica pendente');

  live.ultima.texto('um gateway exclusivo escolhe um caminho.', { complete: true });
  live.ultima.fimDeTurno();                    // a brecha
  assert.equal(notasEnviadas(live).length, 1, 'saiu na brecha entre turnos');
  forgetSecrets();
});

testAsync('o aluno falou primeiro: a nota é DESCARTADA, não enfileirada para depois', async () => {
  const { session, live } = montarComDiagrama();
  await session.connect('texto');
  live.ultima.pronta();
  session.ask('primeira pergunta');            // turno aberto

  session.anunciarNaPagina('o aluno selecionou "Assar a pizza" (task) no desenho.');
  assert.ok(session.notaDaPagina, 'pendente');

  // ⚠ A vez é dele. Perguntar algo novo mata o fato velho: entregá-lo depois faria o agente
  // responder sobre um clique que o aluno já esqueceu.
  session.ask('na verdade, me explica raia');
  assert.equal(session.notaDaPagina, null, 'a nota morreu quando ele falou');

  live.ultima.fimDeTurno();
  assert.equal(notasEnviadas(live).length, 0, 'ela nunca chegou ao modelo');
  const descartes = session.diagnostics.events.filter((e) => e.key === 'pagina.descartou');
  assert.equal(descartes.length, 1, 'o diário registra o descarte com o motivo');
  forgetSecrets();
});

testAsync('fato velho não vira pergunta fora de hora: expira', async () => {
  const { session, live } = montarComDiagrama();
  await session.connect('texto');
  live.ultima.pronta();
  session.ask('pergunta');

  session.anunciarNaPagina('o aluno desfez a última mudança (Ctrl+Z).');
  // Envelhece a nota à mão: o que se mede é o PRAZO, e relógio falso para 45 s seria teatro.
  const pendente = session.notaDaPagina;
  assert.ok(pendente.ate > Date.now(), 'nasce com prazo no futuro');

  const { session: s2, live: l2 } = montarComDiagrama();
  await s2.connect('texto');
  l2.ultima.pronta();
  s2.ask('pergunta');
  s2.anunciarNaPagina('fato velho');
  // 45 s depois, do ponto de vista da fila.
  const original = Date.now;
  Date.now = () => original() + 46000;
  try {
    l2.ultima.fimDeTurno();
  } finally {
    Date.now = original;
  }
  assert.equal(notasEnviadas(l2).length, 0, 'nota vencida não é entregue');
  assert.equal(s2.notaDaPagina, null);
  assert.ok(s2.diagnostics.events.some((e) => e.key === 'pagina.descartou'), 'e o descarte é registrado');
  forgetSecrets();
});

testAsync('uma nota por vez: a nova substitui a velha', async () => {
  const { session, live } = montarComDiagrama();
  await session.connect('texto');
  live.ultima.pronta();
  session.ask('pergunta');

  session.anunciarNaPagina('o aluno selecionou A.');
  session.anunciarNaPagina('o aluno selecionou B.');
  live.ultima.fimDeTurno();

  const notas = notasEnviadas(live);
  assert.equal(notas.length, 1, 'uma só chegou');
  assert.match(notas[0], /selecionou B/, 'a última é a que vale — a de antes já não é o estado da tela');
  forgetSecrets();
});

testAsync('sem sessão não há a quem contar, e nada fica guardado', async () => {
  const { session } = montarComDiagrama();
  assert.equal(session.anunciarNaPagina('o aluno selecionou A.'), false);
  assert.equal(session.notaDaPagina, null);
  forgetSecrets();
});

testAsync('encerrar a sessão derruba a nota pendente', async () => {
  const { session, live } = montarComDiagrama();
  await session.connect('texto');
  live.ultima.pronta();
  session.ask('pergunta');
  session.anunciarNaPagina('o aluno selecionou A.');

  await session.stop();

  assert.equal(session.notaDaPagina, null, 'a nota não atravessa para a sessão seguinte');
  forgetSecrets();
});

console.log('\n▶ ambiguidade resolvida em um clique');

testAsync('escolher um candidato manda a escolha MARCADA e destaca no desenho', async () => {
  const { session, live, estado } = montarComDiagrama();
  await session.connect('texto');
  live.ultima.pronta();

  const ok = session.escolherCandidato({ id: 'Task_1', nome: 'Assar a pizza', tipo: 'Task', rotulo: 'Assar a pizza (task)' });
  assert.equal(ok, true);
  // Deixa o destaque (que corre pelo caminho do modelo) terminar.
  await new Promise((r) => setTimeout(r, 10));

  const enviado = live.ultima.enviados.filter((e) => e.tipo === 'texto').at(-1);
  assert.match(enviado.t, /^\(escolhido no chat\) Assar a pizza \(task\)/, 'o modelo sabe que foi um clique, nao digitacao');

  const bolha = session.messages.filter((m) => m.role === 'user').at(-1);
  assert.equal(bolha.via, 'escolha', 'a conversa nao mente sobre o gesto');
  assert.equal(bolha.text, 'Assar a pizza (task)');
  assert.deepEqual(estado.pintados, ['Task_1'], 'o elemento escolhido aparece destacado');
  // E a bolha de espera e a mesma de qualquer pergunta: a escolha abre um turno.
  assert.ok(session.messages.at(-1).rodando);
  forgetSecrets();
});

testAsync('clicar num candidato NAO abre o portao de confirmacao', async () => {
  // ⚠ A invariante que liga as duas changes: clicar em "Pizza vendor" para desambiguar um pool
  // nao e o aluno autorizando apagar nada. Se o clique contasse como fala, um candidato clicado
  // viraria consentimento para a proxima remocao — e o aluno nunca disse sim a ela.
  const { session, live, estado } = montarComDiagrama();
  await session.connect('voz');
  live.ultima.pronta();
  const d = live.ultima.opts.dispatcher;

  // O modelo tenta apagar: recusado, como deve ser.
  assert.equal((await apagar(d, 'c1')).erro, 'falta_confirmacao');

  // O aluno clica num candidato (outra conversa, outro assunto).
  session.escolherCandidato({ id: 'Task_1', rotulo: 'Assar a pizza' });
  await new Promise((r) => setTimeout(r, 10));

  // E a remocao continua recusada.
  assert.equal((await apagar(d, 'c2')).erro, 'falta_confirmacao', 'um clique nao e um sim');
  assert.equal(estado.removido, false);
  forgetSecrets();
});

testAsync('o selo de ESCRITA volta quando a ferramenta termina \u2014 e a tela nao fica travada', async () => {
  // \u26a0 Regress\u00e3o achada pelo pr\u00f3prio port\u00e3o do navegador, no commit que separou *desenhando*
  // de *consultando*: a volta do estado conhecia s\u00f3 `tool`, e o selo de escrita ficava PRESO.
  //
  // Selo preso n\u00e3o \u00e9 cosm\u00e9tico \u2014 ele TRAVA a tela: `escolherCandidato` s\u00f3 aceita clique em
  // estado de conversa, ent\u00e3o clicar num candidato respondia *"conecte antes de escolher"* com a
  // sess\u00e3o aberta e saud\u00e1vel. Por isso o teste afirma as DUAS coisas: o selo volta **e** o
  // gesto do aluno continua funcionando. Afirmar s\u00f3 o selo deixaria passar o dano real.
  const { session, live } = montarComDiagrama();
  await session.connect('voz');
  live.ultima.pronta();
  session.ask('pinte o assar');
  const d = live.ultima.opts.dispatcher;

  const espera = d.despachar([{ id: 'c1', name: 'destacar', args: { ids: ['Task_1'], cor: 'azul' } }]);
  assert.equal(session.state, 'escrevendo', `escrita devia dizer desenhando, e diz ${session.state}`);
  await espera;

  // \u26a0 DEPOIS de a ferramenta terminar o selo CONTINUA: a escrita e sincrona, e sem este tempo
  // de leitura o estado nascia e morria no mesmo passo do laco de eventos -- medido ao vivo, onde
  // `escrevendo` nunca foi observado nem amostrando a tela a cada 120 ms.
  assert.equal(session.state, 'escrevendo', 'o selo de escrita nao deu tempo de ler');

  // E o gesto do aluno vale mais que a espera: clicar encurta o selo em vez de ser recusado.
  assert.equal(session.escolherCandidato({ id: 'Task_1', rotulo: 'Assar a pizza' }), true,
    'o clique do aluno foi recusado com a sessao aberta: o selo travou a tela');
  assert.notEqual(session.state, 'escrevendo', 'o clique devia ter encurtado o selo');
  forgetSecrets();
});

testAsync('o selo de escrita volta SOZINHO depois do tempo de leitura, sem ninguem clicar', async () => {
  // A outra metade: sem gesto nenhum, o relogio devolve o selo. Um selo que so volta no clique
  // ficaria preso em "desenhando" na tela de quem olha e nao mexe -- e selo preso mente.
  const { session, live } = montarComDiagrama();
  await session.connect('texto');
  live.ultima.pronta();
  session.ask('pinte o assar');
  const d = live.ultima.opts.dispatcher;

  await d.despachar([{ id: 'c1', name: 'destacar', args: { ids: ['Task_1'], cor: 'azul' } }]);
  assert.equal(session.state, 'escrevendo', 'o selo precisa ficar para ser lido');

  await new Promise((r) => setTimeout(r, 900));
  assert.notEqual(session.state, 'escrevendo', 'o selo nao voltou sozinho: ficou preso em desenhando');
  forgetSecrets();
});

testAsync('sem sessao, escolher avisa em vez de perder o clique', async () => {
  const { session } = montarComDiagrama();
  assert.equal(session.escolherCandidato({ id: 'Task_1', rotulo: 'Assar' }), false);
  assert.match(session.messages.at(-1).text, /conecte antes/i);
  forgetSecrets();
});

testAsync('candidato vazio nao vira turno', async () => {
  const { session, live } = montarComDiagrama();
  await session.connect('texto');
  live.ultima.pronta();
  const antes = live.ultima.enviados.length;

  assert.equal(session.escolherCandidato({}), false);
  assert.equal(session.escolherCandidato(null), false);
  assert.equal(live.ultima.enviados.length, antes);
  forgetSecrets();
});

testAsync('a FALA do aluno conta UMA vez por turno, nao uma por pedaco de legenda', async () => {
  // Tarefa 1.3 da change `spoken-confirmation-gates`. A legenda de entrada chega em pedacos (e as
  // vezes com a frase inteira repetida): se cada pedaco contasse como "o aluno falou", a epoca
  // subiria tres vezes numa fala so — e um portao perguntado DEPOIS da fala pareceria respondido.
  const { session, live, estado } = montarComDiagrama();
  await session.connect('voz');
  live.ultima.pronta();
  const d = live.ultima.opts.dispatcher;

  // 1. Uma fala do aluno, em tres pedacos, ANTES de qualquer pergunta.
  live.ultima.legenda('Apaga', 'input');
  live.ultima.legenda('Apaga essa', 'input');
  live.ultima.legenda('Apaga essa tarefa', 'input');

  // 2. O modelo tenta apagar: a fala veio ANTES da pergunta, entao o portao continua fechado.
  assert.equal((await apagar(d, 'c1')).erro, 'falta_confirmacao');
  assert.equal(estado.removido, false);

  // 2b. E SEM fala nova ele continua fechado. Esta e a metade que prova a contagem: se cada
  // pedaco de legenda contasse como "o aluno falou", os tres pedacos ja teriam passado da epoca
  // da pergunta, e esta chamada abriria o portao sem ninguem ter respondido nada.
  assert.equal((await apagar(d, 'c1b')).erro, 'falta_confirmacao', 'tres pedacos nao sao tres falas');

  // 3. Agora o aluno responde — tambem em pedacos. UMA fala, uma autorizacao.
  live.ultima.legenda('Pode', 'input');
  live.ultima.legenda('Pode apagar', 'input');
  assert.equal((await apagar(d, 'c2')).ok, true, 'a resposta falada abre o portao');
  assert.equal(estado.removido, true);
  forgetSecrets();
});

console.log('\n\u25b6 a aula inteira cabe numa sessao (sustain-a-class-session)');

testAsync('40 turnos: uma sessao so, sem corte e sem reabrir', async () => {
  // Tarefa 1.3. O medo e' concreto: ao encostar no teto de contexto o servidor ENCERRA a sessao,
  // e a conversa morre no meio da aula. A compressao de janela deslizante (no setup) e' o que
  // evita isso do lado do servidor; deste lado, o que se prova e' que NADA no produto reabre a
  // sessao sozinho ao longo de uma conversa longa — reabrir perderia o contexto do modelo.
  const { session, live } = montarComDiagrama();
  await session.connect('texto');
  live.ultima.pronta();
  const socketsNoComeco = live.criadas.length;

  for (let i = 1; i <= 40; i++) {
    session.ask(`pergunta ${i}`);
    live.ultima.texto(`resposta ${i}`, { complete: true });
    live.ultima.fimDeTurno();
  }

  assert.equal(live.criadas.length, socketsNoComeco, 'nenhuma sessao nova foi aberta');
  assert.equal(session.state, 'ready');
  assert.equal(session.messages.filter((m) => m.role === 'assistant' && m.completa).length, 40);
  // E o modelo continua enxergando o diagrama no fim da conversa: o contexto e' recalculado a
  // cada turno, nao semeado uma vez no comeco.
  assert.ok(session.contexto.diagrama, 'o diagrama continua no contexto depois de 40 turnos');
  forgetSecrets();
});

testAsync('o historico que viaja tem TETO: conversa longa nao vira transcricao', async () => {
  // O outro lado da mesma moeda: a sessao aguenta 40 turnos, mas o que se manda para uma sessao
  // NOVA nao pode ser a conversa inteira — isso e' cota do aluno indo embora.
  const { session, live } = montarComDiagrama();
  await session.connect('texto');
  live.ultima.pronta();
  for (let i = 1; i <= 40; i++) {
    session.ask(`pergunta ${i}`);
    live.ultima.texto(`resposta ${i}`, { complete: true });
    live.ultima.fimDeTurno();
  }

  await session.switchMode('voz');
  live.ultima.pronta();
  const historico = live.ultima.enviados.find((e) => e.tipo === 'historico');
  assert.ok(historico, 'a sessao nova nasce com o passado');
  assert.ok(historico.turnos.length <= 12, `levou ${historico.turnos.length} turnos`);
  forgetSecrets();
});

testAsync('a sessao tem TETO de tempo, e ela diz por que encerrou', async () => {
  // Tarefa 2.1/2.2/2.3. A sessao cobra enquanto existe, nao enquanto e' usada: a aba esquecida
  // depois da aula gasta a cota DO ALUNO. O teto e' injetado aqui para o teste medir ORDEM, nao
  // esperar 25 minutos.
  const { session, live } = montarComDiagrama({ tetoDaSessaoMs: 60 });
  await session.connect('texto');
  live.ultima.pronta();
  assert.equal(session.state, 'ready');

  await new Promise((r) => setTimeout(r, 140));

  assert.equal(session.state, 'idle', 'a sessao encerrou sozinha');
  assert.equal(live.ultima.fechada, true, 'e o socket foi fechado de verdade');
  const aviso = session.messages.filter((m) => m.role === 'system').at(-1);
  assert.match(aviso.text, /Encerrei a sess/i);
  assert.match(aviso.text, /cota/i, 'diz POR QUE encerrou');
  assert.match(aviso.text, /Comec|Começar/i, 'e como recomecar');
  assert.ok(session.diagnostics.events.some((e) => e.key === 'state.teto-da-sessao'), 'com motivo nomeado no diario');
  forgetSecrets();
});

testAsync('abaixo do teto, a sessao NAO encerra', async () => {
  const { session, live } = montarComDiagrama({ tetoDaSessaoMs: 5000 });
  await session.connect('texto');
  live.ultima.pronta();
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(session.state, 'ready');
  await session.stop();
  forgetSecrets();
});

testAsync('o recado de cota diz o que foi MEDIDO, e aponta o verbo que resolve', async () => {
  // Tarefa 3.4, CORRIGIDA em 2026-11-15 a' noite. A medicao derrubou "ha sessoes demais" como
  // leitura de CADENCIA (seis seguidas e quatro ao mesmo tempo passam), e dai se concluiu
  // "consumo do minuto" — que a corrida de 33 perguntas desmentiu: recusa na ADMISSAO alternando
  // com sucesso no MESMO minuto. E' vaga de sessao. O que se cobra aqui e' o que o aluno pode
  // FAZER: o rotulo nao manda trocar a chave, e o recado aponta o verbo que diz quando voltou.
  const { session, live } = montarComDiagrama();
  await session.connect('texto');
  live.ultima.pronta();
  live.ultima.falha('quota');

  const avisos = session.messages.filter((m) => m.role === 'system').map((m) => m.text).join(' | ');
  assert.match(avisos, /tentei algumas vezes/i, 'diz que JA tentou sozinho antes de falar');
  assert.ok(!/minuto/.test(avisos), 'nao promete janela de tempo que ninguem mediu');
  const rotulo = avisos.split('|')[0];
  assert.match(rotulo, /limite de sessões/);
  assert.ok(!/chave foi recusada/.test(rotulo), 'nunca manda trocar uma chave que funciona');
  // ⚠ Aviso de conexao e' ESTADO: quando ela volta, sai da tela (o dono viu "pronto" com o
  // recado vermelho ainda la' em cima, 2026-11-15).
  assert.ok(session.messages.filter((m) => m.role === 'system').every((m) => m.transitorio),
    'os avisos de conexao nascem transitorios');
  live.ultima.pronta();
  assert.equal(session.messages.filter((m) => m.role === 'system' && m.transitorio).length, 0,
    'a conexao de volta limpa o recado de quando ela caiu');
  forgetSecrets();
});

testAsync('a queda que leva a FALA dele no meio nao passa em branco', async () => {
  // ⚠ Sessao do dono, 2026-11-15: o turno 8 sumiu inteiro entre dois turnos numerados. Ele
  // falou, o fio morreu antes de o servidor devolver uma silaba, e a tela ficou IGUAL a uma
  // conversa em que ninguem falou — e a reconexao ainda disse "pode continuar". Nao havia bolha
  // de espera para encontrar, porque nunca chegou transcricao. O rastro e' nosso: o quadro saiu.
  const { session, live, audio } = montar();
  await session.connect('voz');
  live.ultima.pronta();
  await session.startMic();
  audio.estado.emitir?.('UXVhZHJvIGRlIGF1ZGlv', 1, 0.3);   // ele falou: um quadro saiu

  live.ultima.pronta();                                    // a queda voltou (setup aceito de novo)

  const aviso = session.messages.filter((m) => m.role === 'system').at(-1).text;
  assert.match(aviso, /enquanto você falava/i, 'diz o que aconteceu com a fala dele');
  assert.match(aviso, /repetir/i, 'e o que fazer agora');
  assert.ok(!/pode continuar/i.test(aviso), 'nunca mais "pode continuar" em cima de uma fala perdida');
  forgetSecrets();
});


testAsync('a PAUSA dele vira "pensando" antes de o modelo responder', async () => {
  // ⚠ Dono, duas rodadas seguidas: "quando eu falo para apagar a tarefa, nao tem nenhuma
  // resposta visual". Em escuta continua nada fecha quando ele para de falar — o unico "fim de
  // fala" era o do servidor, que chega JUNTO com a resposta. A pausa na transcricao e' o sinal
  // que existe antes disso.
  const { session, live } = montar();
  await session.connect('voz');
  live.ultima.pronta();
  live.ultima.legenda('apaga essa tarefa', 'input');

  assert.equal(session.messages.filter((m) => m.role === 'assistant').length, 0, 'enquanto fala, nada');
  await new Promise((r) => setTimeout(r, 1100));
  const espera = session.messages.filter((m) => m.role === 'assistant').at(-1);
  assert.ok(espera, 'a pausa dele fez a espera aparecer');
  assert.equal(espera.rodando, true);
  assert.match(espera.text, /pensando/i);
  forgetSecrets();
});


testAsync('citacao inventada chega ao aluno como NAO CONFERIDA (K6)', async () => {
  // ⚠ Prompt pede; codigo impede. O modelo pode escrever qualquer marca [fonte:*] — o que vale
  // e' o conjunto que as consultas DESTA sessao serviram. Sem consulta nenhuma, toda marca cai.
  // O texto dele continua inteiro: so' a etiqueta erra  da e' trocada.
  const { session, live } = montar();
  await session.connect('texto');
  live.ultima.pronta();
  session.ask('o que e um gateway exclusivo?');
  live.ultima.texto('O exclusivo escolhe um caminho [fonte:gateways:exclusivo].', { complete: true });

  const resposta = session.messages.filter((m) => m.role === 'assistant').at(-1).text;
  assert.ok(!resposta.includes('[fonte:gateways:exclusivo]'), 'a marca nao consultada nao passa');
  assert.match(resposta, /não conferida/i);
  assert.match(resposta, /O exclusivo escolhe um caminho/, 'o texto do modelo continua inteiro');
  forgetSecrets();
});


console.log('\n▶ os dois mudos');

testAsync('mutar o microfone NAO encerra a voz, e abrir o microfone DESMUTA', async () => {
  // ⚠ Relato do dono, 2026-11-15: "quando a gente clica em mutar o meu microfone, ele volta como
  // se fosse a mesma coisa do botão stop... e quando eu clico para voltar, aparece ainda 'ativar
  // meu microfone' como se tivesse desativado, só que ele está me ouvindo". Duas verdades sobre a
  // mesma coisa e' uma a mais: o estado tem de ser UM.
  const { session, live, audio, vistas } = montar();
  const agora = () => vistas.at(-1);
  await session.connect('voz');
  live.ultima.pronta();
  await session.startMic();
  assert.equal(agora().micOn, true);

  await session.mutarMicrofone(true);
  assert.equal(agora().micMudo, true, 'mudo');
  assert.equal(agora().micOn, false, 'a captura fecha de verdade');
  assert.equal(agora().mode, 'voz', 'a conversa por voz CONTINUA: mudo nao e' + "' encerrar");
  assert.equal(audio.estado.micsFechados, 1);

  // Voltar pelo caminho do microfone (o botão grande), e nao pelo botão de mudo:
  await session.startMic();
  assert.equal(agora().micOn, true);
  assert.equal(agora().micMudo, false, 'abrir o microfone DESMUTA, por qualquer caminho');
  forgetSecrets();
});

testAsync('"so texto" cala a voz, e voltar faz o PROXIMO turno falar de novo', async () => {
  // ⚠ "Quando eu cliquei para voltar ele nao continuou falando": calar chamava `pararDeFalar`,
  // que tranca o `calado` ate' um turno novo — e no modo voz, com o microfone ja' aberto, nao
  // havia turno novo que o destravasse. O audio JA' descartado nao volta; a voz, sim.
  const { session, live, audio } = montar();
  await session.connect('voz');
  live.ultima.pronta();

  session.silenciarAgente(true);
  live.ultima.audio('cXVhZHJv');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(audio.estado.quadrosTocados ?? 0, 0, 'mudo: nao toca');

  session.silenciarAgente(false);
  live.ultima.audio('cXVhZHJv');
  await new Promise((r) => setTimeout(r, 0));
  assert.ok((audio.estado.quadrosTocados ?? 0) > 0, 'voltou a falar sem precisar de turno novo');
  forgetSecrets();
});

testAsync('a bolha PARA de pulsar quando a resposta falada chega', async () => {
  // ⚠ "Todas as mensagens estao piscando sempre": o caminho da VOZ escrevia o texto por cima da
  // bolha de espera e nao limpava `rodando`. No modo voz isso e' a conversa inteira.
  const { session, live } = montar();
  await session.connect('voz');
  live.ultima.pronta();
  session.ask('o que e um gateway?');
  const esperando = session.messages.filter((m) => m.role === 'assistant').at(-1);
  assert.equal(esperando.rodando, true, 'enquanto espera, pulsa');

  live.ultima.legenda('Um gateway e um ponto de decisao.', 'output');
  assert.equal(session.messages.filter((m) => m.role === 'assistant').at(-1).rodando, false,
    'chegou resposta: parou de pulsar');
  forgetSecrets();
});


console.log('\n▶ uma sessao Live por vez');

testAsync('com a conversa aberta, "Testar conexao" NAO abre uma segunda sessao', async () => {
  // Dono, 2026-11-15: "so usamos uma por vez". A sonda abria um socket proprio "sem tocar na
  // sessao em curso" — mas o que ela tomava era uma VAGA DE SESSAO do projeto, o mesmo recurso
  // escasso que a gente leu como cota; e com a invariante do transporte ela passaria a ENCERRAR
  // a sessao do aluno para perguntar ao servidor se ele responde.
  const { session, live } = montar();
  await session.connect('texto');
  live.ultima.pronta();

  const r = await session.testarConexao();
  assert.equal(live.criadas.length, 1, 'nenhuma sessao nova foi criada');
  assert.equal(r.jaAberta, true);
  assert.equal(r.ok, true);
  const aviso = session.messages.filter((m) => m.role === 'system').at(-1).text;
  assert.match(aviso, /sess\u00e3o est\u00e1 aberta/i, 'diz o que ele queria saber, sem gastar vaga');
  assert.ok(!live.ultima.fechada, 'a sessao do aluno continua de pe');
  forgetSecrets();
});

testAsync('SEM sessao no ar, a sonda abre a dela (e fecha)', async () => {
  const { session, live } = montar();
  const promessa = session.testarConexao();
  assert.equal(live.criadas.length, 1, 'a sonda abriu a sessao dela');
  live.ultima.pronta();
  const r = await promessa;
  assert.equal(r.ok, true, 'o setup aceito e o veredito da sonda');
  assert.ok(live.ultima.fechada, 'e ela morre no fim do teste: vaga devolvida');
  forgetSecrets();
});

testAsync('RETOMADA (T17) nao reenvia o historico; queda sem alca reenvia', async () => {
  // Com a alca e' a MESMA sessao do lado do servidor: o modelo nao esqueceu nada, e reenviar a
  // conversa duplicaria tudo dentro do contexto dele (pago em tokens). O que pode ter mudado
  // enquanto o fio esteve fora e' a TELA.
  const comAlca = montar();
  await comAlca.session.connect('texto');
  comAlca.live.ultima.pronta();
  comAlca.session.ask('o que e um gateway?');
  const antes = comAlca.live.ultima.enviados.length;
  comAlca.live.ultima.pronta({ retomou: true });
  const depois = comAlca.live.ultima.enviados.slice(antes);
  assert.ok(!depois.some((e) => e.tipo === 'historico'), 'historico NAO volta: o servidor ainda o tem');
  const aviso = comAlca.session.messages.filter((m) => m.role === 'system').at(-1).text;
  assert.match(aviso, /mesma conversa/i, 'a tela diz a verdade: a conversa continua');

  const semAlca = montar();
  await semAlca.session.connect('texto');
  semAlca.live.ultima.pronta();
  semAlca.session.ask('o que e um gateway?');
  const antes2 = semAlca.live.ultima.enviados.length;
  semAlca.live.ultima.pronta();
  const depois2 = semAlca.live.ultima.enviados.slice(antes2);
  assert.ok(depois2.some((e) => e.tipo === 'historico'), 'sessao NOVA precisa da conversa de volta');
  forgetSecrets();
});

report('session-manager');
})();
