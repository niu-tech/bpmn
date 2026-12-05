// Sessão Live: máquina de estados + fio. O WebSocket entra por INJEÇÃO (`socketFactory`), e é só
// por isso que o CI consegue provar turno, tool, reconexão e truncamento sem chave e sem rede.
//
// Estados (openspec design D8):
//   idle -> connecting -> ready -> (listening | speaking) -> closing -> idle
//   error(reason) alcançável de qualquer um. `reason` SEMPRE nomeado:
//   mic-denied | insecure-context | unsupported | bad-key | quota | ws-closed:<code> | timeout
//
// Invariantes que o código garante, não que a documentação pede:
//  - todo `toolCall` recebe `toolResponse` ANTES do próximo pedido (sem isso o turno pendura);
//  - nenhuma mensagem sai antes do `setupComplete`: o que chega antes é enfileirado;
//  - nenhum retry infinito: recuo exponencial com TETO, e depois do teto o erro FICA visível;
//  - toda mensagem de erro passa por `redact` antes de sair (a chave viaja na URL do socket).

import { redact, rememberSecret } from './redact.js';
import { MARCA_XML } from '../agent/frame.js';
import {
  buildAudioChunk, buildAudioStreamEnd, buildHistory, buildSetup, buildTextTurn, buildToolResponse,
  parseServerFrame, respostaDeEntrega, socketUrl, DELIVERY_TOOL,
} from './protocol.js';
import { RastreadorDeTurnos } from './turn-tracker.js';

export const STATES = ['idle', 'connecting', 'ready', 'listening', 'speaking', 'closing', 'error'];

/**
 * A vez do modelo que FECHA o quadro de contexto. Não é fala que alguém ouça — é o que impede
 * o turno do aluno de ficar aberto no servidor (ver `enviarContexto`).
 */
const ACK_CONTEXTO = 'Entendido, estou com o estado atual da tela.';

const DEFAULTS = {
  connectTimeoutMs: 20000,
  // Silêncio total DEPOIS do setup aceito. Existe porque o provedor às vezes aceita o setup e não
  // manda nada — nem transcrição, nem turnComplete, nem fechamento. Sem isto a UI fica em
  // `connecting` para sempre, que é pior que um erro.
  idleTurnTimeoutMs: 45000,
  maxReconnects: 3,
  reconnectBaseMs: 500,
  /**
   * Quantas vezes esperar por uma VAGA DE SESSÃO antes de desistir, e o passo da espera.
   *
   * ⚠ Separado do recuo de queda comum de propósito: queda de rede volta em meio segundo, vaga
   * de sessão leva **segundos** para o servidor liberar depois que o fio anterior morreu. Com o
   * recuo curto, a tentativa chegava antes da vaga e o aluno levava "o limite da sua chave foi
   * atingido" por causa da nossa própria reconexão (relato do dono, 2026-11-15: *"a gente
   * simplesmente estava com uma sessão aberta e ela parou do nada... era para reconectar"*).
   */
  maxEsperasPorVaga: 4,
  esperaDeVagaBaseMs: 1500,
};

/**
 * UMA SESSÃO LIVE POR VEZ, nesta aba — invariante do produto (dono, 2026-11-15: *"não precisamos
 * ficar criando múltiplas sessões, só usamos uma por vez"*).
 *
 * Por que existe: o plano gratuito limita quantas Live cabem **de uma vez por projeto**, e vaga
 * de sessão foi o que a gente leu como "cota" por um dia inteiro. O gerente já fazia `teardown`
 * antes de abrir, mas isso vale só para o caminho dele — sonda de diagnóstico, bateria, dois
 * pontos de montagem ou um `start()` repetido abriam a segunda sem ninguém notar. Aqui a regra
 * deixa de depender de quem chama.
 *
 * ⚠ Fechar o socket da anterior **não basta**: a sessão dona dele veria um fecho inesperado e
 * **reconectaria** (é o caminho de resiliência), abrindo outra. Por isso o registro guarda a
 * própria sessão e chama o encerramento DELA, que marca `closedByUs` e não reconecta.
 */
let sessaoNoAr = null;

export function createSession({
  apiKey,
  socketFactory,
  setupOptions = {},
  onState,
  onText,
  onTranscript,
  onAudio,
  onInterrupted,
  onLog,
  /**
   * Setup ACEITO pelo servidor. `reconectou` diz se este socket substitui um que caiu;
   * `retomou` diz que ele reabriu com a ALÇA, ou seja, no mesmo fio de conversa (T17).
   */
  onSetupComplete,
  /**
   * A REDE DO NAVEGADOR, injetável como o relógio e o socket: `online` diz se há rota, e
   * `aoVoltar` chama de volta quando ela retorna. O default é o próprio navegador — sem
   * `navigator` (Node, teste), assume-se que há rede, que é o comportamento de antes.
   */
  rede = {
    get online() { return typeof navigator === 'undefined' ? true : navigator.onLine !== false; },
    aoVoltar(fn) {
      try { globalThis.addEventListener?.('online', fn, { once: true }); } catch { /* sem DOM */ }
    },
  },
  // Diário da sessão: um evento por frame que entra e por frame que sai. É o que transforma
  // "o modelo foi interrompido" numa sequência (`out.audio x12 -> ws.interrupted`) que diz a
  // CAUSA. Opcional: sem ele a sessão funciona igual.
  onEvent,
  /**
   * Quem executa ferramenta (`agent/dispatch.js`). Sem ele, chamada que não seja a entrega
   * textual é respondida `ferramenta_nao_roteada` — que é a verdade, e não `{ok:true}`.
   */
  dispatcher,
  /**
   * Esta chave já abriu uma sessão com sucesso nesta aba? Quem sabe é quem guarda a credencial.
   * Sem isto, a recusa de SESSÃO (M7) vira "a chave foi recusada" na cara do aluno.
   */
  chaveJaFuncionou = () => false,
  /**
   * A invariante "UMA sessão Live por vez" vale para esta sessão? **Ligada por padrão**: no
   * produto há um aluno e uma conversa, e vaga de sessão é recurso escasso (ver `sessaoNoAr`).
   *
   * Desligue SÓ para testar o transporte em isolamento, onde um processo hospeda várias sessões
   * de propósito e elas não representam alunos concorrentes.
   */
  umaPorVez = true,
  // ⚠ Envoltórios, NUNCA as referências cruas. No navegador `setTimeout` é método de `window`:
  // guardá-lo num objeto e chamar `clock.setTimeout(...)` perde o `this` e o browser lança
  // `TypeError: Illegal invocation`. No node a mesma linha funciona — então o defeito é
  // INVISÍVEL para os testes e fatal na página. Medido ao vivo em 2026-11-10: a sessão chegava
  // a `ready` e a primeira pergunta morria antes de ser enviada.
  clock = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) },
  ...options
} = {}) {
  const cfg = { ...DEFAULTS, ...options };

  let ws = null;
  let state = 'idle';
  let reason = null;
  let ready = false;
  let pending = [];            // o que tentou sair antes do setupComplete
  let attempts = 0;
  /**
   * Código de fechamento NOSSO para "o servidor ficou calado" (a faixa 4000-4999 é do aplicativo).
   * Existe para o diário distinguir a queda que nós provocamos da que a rede provocou.
   */
  const CODIGO_SILENCIO = 4000;
  let connectTimer = null;
  let turnTimer = null;
  let closedByUs = false;
  const turns = [];            // histórico de turnos concluídos, para diagnóstico
  let turn = null;
  let seqTurno = 0;            // identidade do turno DENTRO desta sessão (1, 2, 3…)
  /**
   * O turno que o aluno atropelou perguntando por cima, e que o servidor ainda vai terminar.
   *
   * ⚠ Existe porque o Live NÃO carimba turno no frame. Quando uma pergunta nova entra com o
   * turno anterior ainda aberto, o servidor termina o anterior ANTES de começar o novo — então
   * tudo que chega até o próximo `turnComplete` pertence ao velho. Sem essa regra, o fim da
   * resposta anterior era carimbado com o turno novo e aparecia como resposta à pergunta nova
   * (dívida T9: *"…para responder dúvidas sobre o seu diagrama"* respondendo outra coisa).
   */
  let pendente = null;
  /**
   * A alça de retomada que o servidor manda (T17). Com ela, reabrir é CONTINUAR — ver `open()`.
   * Vive no fechamento da sessão: ela é do fio de conversa, não da aba.
   */
  let resumptionHandle = null;
  /** Mandamos alça no último setup? É o que separa "reconectou" de "retomou" para quem ouve. */
  let pediuRetomada = false;
  /** Quantas vezes esta sessão já esperou por uma vaga nesta tentativa de voltar. */
  let esperasPorVaga = 0;
  /** Identidade desta sessão no registro de "uma por vez". Objeto vazio basta: compara-se por referência. */
  const marca = {};
  /**
   * Esta sessão JÁ CEDEU o lugar para outra desta aba — e então não volta.
   *
   * ⚠ Sem isto a invariante se morde: uma sessão abandonada no meio do recuo de reconexão
   * acorda no tique seguinte, chama `open()` **depois** de a nova estar no ar, e mata a nova
   * tomando o lugar de volta. Apareceu no primeiro `npm test` com a guarda ligada (o dublê de
   * um teste fechou o socket do teste seguinte) e aconteceria igual na página: quem foi
   * substituído não tem direito ao lugar.
   */
  let retirado = false;
  let lastUsage = null;
  /**
   * O USO ACUMULADO da sessão (change `sustain-a-class-session`, 5.1).
   *
   * O servidor manda `usageMetadata` por turno; somar é nosso. Sem a soma, "quanto custou esta
   * aula" não tem resposta — e é a pergunta que decide se o produto cabe na chave de um aluno.
   */
  let usoTotal = { entrada: 0, saida: 0, total: 0, turnos: 0 };
  /** Carimbo de tempo, injetável como o resto do relógio: teste mede ordem, não espera. */
  const agora = () => (typeof clock.now === 'function' ? clock.now() : Date.now());
  let setupsAceitos = 0;       // quantos setups o servidor ja aceitou nesta sessao (reconexao > 1)
  /**
   * DORMINDO: o servidor devolveu a sessão por inatividade e nós **não** reabrimos — a alça fica
   * guardada e o próximo envio acorda a conversa. É o estado de quem está lendo a resposta: zero
   * socket, zero vaga ocupada, e o fio intacto.
   */
  let dormindo = false;
  let acordando = false;      // este setup é de um despertar, não de uma queda
  let esperandoARede = false; // já há uma espera de rede armada (uma por queda)        // contagem de tokens do último turno (custo é a cota do aluno)

  const log = (...parts) => onLog?.(parts.map((p) => redact(p)).join(' '));
  const ev = (src, kind, detail) => { try { onEvent?.(src, kind, detail); } catch { /* diário nunca derruba a sessão */ } };

  /** Nome curto do frame que sai, para o diário. Não serializa conteúdo — só a forma. */
  function nomeDoEnvio(frame) {
    if (frame.setup) return 'setup';
    if (frame.toolResponse) return 'tool-response';
    const r = frame.realtimeInput;
    if (r?.audio) return 'audio';
    if (r?.audioStreamEnd) return 'audio-end';
    if (r?.text !== undefined) return 'text';
    if (frame.clientContent) return 'history';
    return 'outro';
  }

  function setState(next, why = null) {
    if (state === next && reason === why) return;
    state = next;
    reason = why;
    onState?.({ state, reason: why });
  }

  function fail(why, detail) {
    clearTimers();
    ev('state', 'error', detail ? `${why}: ${detail}` : why);
    if (detail) log('falha:', detail);
    setState('error', why);
  }

  function clearTimers() {
    if (connectTimer) { clock.clearTimeout(connectTimer); connectTimer = null; }
    if (turnTimer) { clock.clearTimeout(turnTimer); turnTimer = null; }
  }

  /**
   * ⚠ O relógio de silêncio do turno NÃO corre enquanto uma ferramenta executa. Com um relógio
   * só, o cliente desiste no meio da execução e o turno morre por "servidor calado" — o mesmo
   * defeito registrado na cadeia de orçamento de turno do CopilotSpeaker.
   */
  let ferramentasEmVoo = 0;

  function armTurnTimer() {
    if (turnTimer) clock.clearTimeout(turnTimer);
    turnTimer = null;
    if (ferramentasEmVoo > 0) return;
    /**
     * ⚠ SEM TURNO ABERTO NÃO HÁ SILÊNCIO PARA CONTAR — e foi isto que, por três dias, transformou
     * uma resposta descartada em *"o servidor não respondeu"*.
     *
     * Medido no portão F7 (2026-11-14), com a linha do tempo da sessão:
     *
     *   out.text                     ← a pergunta saiu
     *   ws.interrupted               ← o servidor cortou a geração anterior
     *   ws.turn-complete idle=true   ← e fechou o turno
     *   ws.audio x25                 ← a resposta chegou DEPOIS, numa geração nova
     *   ws.generation-complete
     *   ws.turn-complete idle=true
     *   state.error timeout: servidor calado após o setup      ← 45 s depois
     *
     * O servidor respondeu — 25 quadros de áudio. O que aconteceu é que cada um desses quadros
     * re-armou o relógio de silêncio de um turno que já estava fechado, e quando eles pararam o
     * relógio cobrou a conta de alguém que não devia nada. A mensagem no fim era falsa, e é a
     * pior espécie de mensagem: ela acusa o servidor do defeito que é nosso.
     *
     * O relógio existe para dizer *"pedi e não vieram"*. Nada pedido, nada a cobrar.
     */
    if (!turn && !pendente) return;
    /**
     * ⚠ Silêncio no prazo NÃO é mais o fim da sessão.
     *
     * Antes virava `error: timeout` e a conversa parava ali: o aluno tinha de clicar em Começar
     * de novo (dono, 2026-11-14: "está acontecendo frequentemente a queda da sessão e nós não
     * estamos tratando isso, o que interrompe a conversa"). Mas servidor calado quase sempre é
     * SOCKET MORTO — e para socket morto já existe caminho: fechar faz o laço de reconexão agir,
     * com recuo e teto, e o setup novo volta com o contexto semeado.
     *
     * Só vira erro se o teto de reconexões estourar: aí o nome é `ws-closed`, que é a verdade,
     * em vez de acusar o servidor de não responder.
     */
    turnTimer = clock.setTimeout(() => {
      ev('state', 'silencio', `sem resposta em ${cfg.idleTurnTimeoutMs} ms — reabrindo a sessão`);
      // A geração travada mora na sessão DO SERVIDOR: reabrir com a alça a trazia de volta, e
      // nenhum turno respondia mais (chamados 5 e 6 de 05/12). Sem a alça, o setup aceito chega
      // com `retomou: false` e o gerente semeia o histórico nosso na sessão nova.
      resumptionHandle = null;
      try {
        ws?.close(CODIGO_SILENCIO, 'silencio');
      } catch (err) {
        fail('timeout', `servidor calado e o socket não fechou: ${err?.message ?? err}`);
      }
    }, cfg.idleTurnTimeoutMs);
  }

  function pausarRelogioDoTurno() {
    ferramentasEmVoo++;
    if (turnTimer) { clock.clearTimeout(turnTimer); turnTimer = null; }
  }

  function retomarRelogioDoTurno() {
    ferramentasEmVoo = Math.max(0, ferramentasEmVoo - 1);
    if (ferramentasEmVoo === 0) armTurnTimer();
  }

  /**
   * ESPERAR A REDE VOLTAR, em vez de queimar as reconexões contra um cabo desligado.
   *
   * ⚠ Medido em 2026-11-15 com a rede cortada de verdade (`tools/probe-offline.mjs` e o portão
   * M4): o teto de 3 reconexões com recuo de 500 ms se esgota em **3,5 segundos**. Qualquer
   * quedinha de Wi-Fi mais longa que isso matava a sessão para sempre — e o aluno levava um erro
   * nomeado culpando o socket, quando o que faltava era internet que voltaria sozinha.
   *
   * O navegador JÁ sabe disso e JÁ avisa: `navigator.onLine` e o evento `online`. Enquanto ele
   * diz que não há rede, nenhuma tentativa conta; quando a rede volta, a sessão reabre COM a
   * alça e a conversa continua de onde parou (T20).
   */
  function esperarARedeVoltar() {
    if (esperandoARede) return;
    esperandoARede = true;
    ev('ws', 'sem-rede', 'o navegador está offline: esperando a rede voltar');
    setState('connecting', 'sem-rede');
    rede.aoVoltar(() => {
      if (!esperandoARede) return;
      esperandoARede = false;
      if (closedByUs || retirado) return;
      ev('ws', 'rede-voltou', 'reabrindo com a alça');
      attempts = 0;
      open();
    });
  }

  function send(frame) {
    if (!ready) {
      pending.push(frame);
      ev('out', 'enfileirado', nomeDoEnvio(frame));
      // DESPERTAR: dormindo não há socket nem relógio de reconexão — quem reabre é o próprio
      // envio. O frame já está na fila e sai no `flushPending` do setup aceito.
      if (dormindo && !closedByUs && !retirado) {
        dormindo = false;
        acordando = true;
        attempts = 0;
        ev('ws', 'acordar', `envio novo (${nomeDoEnvio(frame)}): reabrindo a sessão parada`);
        open();
      }
      return false;
    }
    try {
      ws.send(JSON.stringify(frame));
      ev('out', nomeDoEnvio(frame));
      return true;
    } catch (err) {
      fail('ws-closed:send', err);
      return false;
    }
  }

  function flushPending() {
    const queued = pending;
    pending = [];
    for (const frame of queued) send(frame);
  }

  function beginTurn(kind, prompt) {
    // Perguntar por cima não apaga o turno anterior: ele vira `pendente` e continua recebendo o
    // que o servidor ainda mandar, até o `turnComplete` que o fecha.
    if (turn && !turn.complete) {
      if (pendente) encerrarTurno(pendente, false);   // dois atropelos seguidos: fecha o mais velho
      pendente = turn;
      ev('state', 'turno-atropelado', `n=${turn.n}`);
    }
    turn = {
      n: ++seqTurno, kind, prompt, text: '', spoken: '', delivered: false, audioFrames: 0, complete: false,
      /**
       * Os quatro instantes que descrevem a ESPERA do aluno (tarefa 4.1). Cada um responde uma
       * pergunta diferente quando ele diz "está lento":
       *   t0        quando o turno abriu (ele falou / mandou a pergunta);
       *   tOuviu    quando o servidor devolveu a transcrição do que ele disse — é o "ele me ouviu";
       *   tPrimeira a primeira coisa que voltou (texto ou áudio) — é o "ele começou a responder";
       *   tAudio*   a janela em que a fala chegou — é onde se vê fala picotada;
       *   tFim      o turno fechado.
       */
      t0: agora(), tOuviu: null, tPrimeira: null, tAudioInicio: null, tAudioFim: null, tFim: null,
    };
    // Turno novo no rastreador: tudo preso ao anterior passa a ser velho, inclusive chamada.
    rastreador.abrirTurno();
    armTurnTimer();
    return turn;
  }

  /**
   * O turno que acabou de FECHAR. É dele o quadro que chega depois do fim e antes da pergunta
   * seguinte — o protocolo não carimba turno em quadro nenhum, e a ordem é a única pista.
   *
   * Sem isto, esse quadro voltava sem dono (`turno: null`) e a camada de cima o entregava ao
   * "turno mais recente". Entre turnos os dois coincidem; depois de uma pergunta nova, não — e a
   * diferença é um pedaço da resposta anterior virando resposta da pergunta seguinte (portão F5).
   */
  let ultimoEncerrado = null;

  /**
   * Uma execução por `{turno, chamada}` (H1 · tarefa 1.4).
   *
   * O turno dele anda junto do nosso `beginTurn`. Chamada repetida — reconexão, retransmissão do
   * servidor — reaproveita o resultado memorizado em vez de executar de novo. Enquanto a
   * ferramenta só LÊ, repetir custa uma consulta; com a escrita da F7, repetir custa um elemento
   * duplicado no diagrama do aluno.
   */
  const rastreador = new RastreadorDeTurnos();

  /** De quem é o frame que acabou de chegar: do atropelado, do atual, ou do que acabou de fechar. */
  function dono() {
    return pendente ?? turn ?? ultimoEncerrado;
  }

  function encerrarTurno(alvo, idle) {
    if (!alvo) return;
    alvo.complete = true;
    const turn = alvo;   // o corpo abaixo fala do turno que está fechando, não do atual
    // Fallback: turno que termina sem chamada de entrega usa a transcrição da fala, e o registro
    // DIZ que foi fallback. JSON falado não sobrevive à transcrição, então isto é degradação
    // conhecida, não equivalência.
    //
    // ⚠ LEGENDA SEM ÁUDIO NÃO É FALA DESTE TURNO. O protocolo não carimba o turno nos quadros, e
    // um pedaço da legenda da geração ANTERIOR chega depois de o turno dela ter fechado — se a
    // pergunta seguinte já abriu, esse pedaço entra no `spoken` do turno NOVO. Foi assim que
    // *"sobre modelagem e boas práticas em BPMN 2.0 no seu diagrama aberto."* (o fim da recusa da
    // pergunta 1) virou a "resposta" da pergunta 2, no portão F5 de 2026-11-13 — um fragmento que
    // começa no meio da frase, que é a assinatura do problema.
    //
    // A regra que separa os dois casos sem adivinhar tempo: fala de verdade TRAZ ÁUDIO. Turno que
    // acumulou legenda e não recebeu um único quadro de áudio não falou — herdou. Esse turno é
    // VAZIO, e vazio o produto já sabe anunciar.
    const falouDeVerdade = turn.spoken && turn.audioFrames > 0;
    if (!turn.delivered && falouDeVerdade) {
      turn.text = turn.spoken;
      turn.fallback = true;
      onText?.({ text: turn.text, fallback: true, complete: true, turno: turn.n });
    } else if (turn.delivered) {
      onText?.({ text: turn.text, fallback: false, complete: true, turno: turn.n });
    } else {
      // Nem entrega nem fala: turno vazio. Não inventar resposta — mas AVISAR.
      //
      // ⚠ Ficava calado, e o aluno via a própria pergunta e mais nada. Apareceu no portão F3
      // (2026-11-13): no modo texto o modelo às vezes fecha o turno com um áudio sem fala, cuja
      // legenda é só `<no speech>`; depois que essas marcas passaram a ser limpas, não sobrava
      // bolha nenhuma. Silêncio é pior que resposta feia: o aluno não sabe se perguntou errado,
      // se travou, ou se a cota acabou.
      turn.empty = true;
      // Legenda emprestada é registrada, não exibida: some da tela e continua no diário, que é
      // onde se investiga de quem era.
      if (turn.spoken) {
        turn.legendaEmprestada = turn.spoken;
        ev('state', 'legenda-sem-audio', `n=${turn.n} chars=${turn.spoken.length}`);
      }
      if (!turn.usouFerramenta) onText?.({ text: '', fallback: true, complete: true, vazio: true, turno: turn.n });
    }
    turn.idle = idle;
    turn.usage = lastUsage;
    turn.tFim = agora();
    /**
     * Os tempos do turno, em milissegundos, no DIÁRIO — que é onde a trilha os lê.
     *
     * ⚠ Em relação ao INÍCIO DO TURNO, não ao relógio de parede: o que interessa é a espera de
     * quem perguntou. `ouviu` só existe em turno de voz (no digitado o servidor não transcreve
     * nada), e `janela` é o tempo entre o primeiro e o último quadro de áudio — fala picotada
     * aparece como janela muito maior que a duração do áudio.
     */
    const dif = (t) => (t == null ? null : t - turn.t0);
    turn.tempos = {
      ouviuMs: dif(turn.tOuviu),
      primeiraMs: dif(turn.tPrimeira),
      audioMs: dif(turn.tAudioInicio),
      janelaDeAudioMs: turn.tAudioInicio != null && turn.tAudioFim != null ? turn.tAudioFim - turn.tAudioInicio : null,
      totalMs: dif(turn.tFim),
    };
    const s = (ms) => (ms == null ? '-' : (ms / 1000).toFixed(1) + 's');
    ev('state', 'turno-fechado',
      `n=${turn.n} ouviu=${s(turn.tempos.ouviuMs)} primeira=${s(turn.tempos.primeiraMs)} `
      + `audio=${s(turn.tempos.audioMs)} janela=${s(turn.tempos.janelaDeAudioMs)} total=${s(turn.tempos.totalMs)}`
      + (turn.usage ? ` tokens=${turn.usage.totalTokenCount ?? '?'}` : ''));
    if (turn.usage) {
      usoTotal = {
        entrada: usoTotal.entrada + (turn.usage.promptTokenCount ?? 0),
        saida: usoTotal.saida + (turn.usage.responseTokenCount ?? 0),
        total: usoTotal.total + (turn.usage.totalTokenCount ?? 0),
        turnos: usoTotal.turnos + 1,
      };
    }
    ultimoEncerrado = turn;
    turns.push(turn);
    if (turnTimer) { clock.clearTimeout(turnTimer); turnTimer = null; }
    setState('ready');
  }

  /**
   * Fecha o turno certo. O PRIMEIRO `turnComplete` depois de uma pergunta por cima fecha o
   * ATROPELADO — o servidor termina o anterior antes de começar o novo —, e o seguinte fecha o
   * atual. É a única pista de fronteira que o protocolo dá.
   */
  function endTurn(idle) {
    const alvo = pendente ?? turn;
    if (!alvo) return;

    // ⚠ TURNO DE FERRAMENTA É INTERMEDIÁRIO. Medido ao vivo no portão F6 (2026-11-13):
    //
    //   1,7s  ws.tool-call → tool.executando buscar_elemento → out.tool-response
    //   1,7s  ws.turn-complete idle=true          ← o servidor FECHA aqui
    //   2,3s  ws.tool-call (a entrega) → out.tool-response
    //   4,2s  ws.audio x21
    //
    // Ou seja: a resposta ao aluno vem numa GERAÇÃO NOVA, depois do turno que só executou a
    // ferramenta. Fechando o nosso turno no primeiro `turnComplete`, a entrega chegava sem
    // turno aberto e era descartada — o aluno via a pergunta, nenhuma resposta, e 45 s depois
    // "o servidor não respondeu". Era o turno certo fechando na hora errada.
    if (alvo.usouFerramenta && !alvo.delivered && !alvo.spoken) {
      log('turno de ferramenta fechado pelo servidor; aguardando a resposta na geração seguinte');
      ev('state', 'turno-de-ferramenta', `n=${alvo.n}`);
      armTurnTimer();
      return;
    }

    // ⚠ MESMA FORMA, outra causa: o servidor manda `interrupted` e fecha o turno, e a resposta
    // vem na geração seguinte. Fechando aqui, os quadros que chegam depois não têm turno e são
    // descartados — o aluno vê a pergunta, nenhuma resposta, e o relógio de silêncio depois
    // acusa o servidor. Medido no portão F7 (2026-11-14): `interrupted` → `turn-complete` →
    // 25 quadros de áudio no vazio.
    //
    // A condição é a mesma do caso de cima, e é ela que separa os dois sentidos de
    // `interrupted`: nada entregue e nada falado = a resposta ainda não veio, espera. Barge-in
    // de verdade já trouxe fala antes de ser cortado, então cai fora desta porta.
    if (alvo.interrupted && !alvo.delivered && !alvo.spoken) {
      log('turno interrompido e vazio; aguardando a resposta na geração seguinte');
      ev('state', 'turno-interrompido-vazio', `n=${alvo.n}`);
      armTurnTimer();
      return;
    }

    if (pendente) {
      pendente = null;
      encerrarTurno(alvo, idle);
      return;
    }
    turn = null;
    encerrarTurno(alvo, idle);
  }

  /**
   * Carimba o instante da PRIMEIRA resposta deste turno (tarefa 4.1).
   *
   * Vale para texto e para áudio: o que o aluno percebe como "ele começou a responder" é o que
   * vier primeiro, e nos dois modos isso é coisa diferente (no texto, a entrega; na voz, o áudio).
   */
  function marcarPrimeira(alvo) {
    if (alvo && alvo.tPrimeira == null) alvo.tPrimeira = agora();
  }

  function handleFrame(raw) {
    const frame = parseServerFrame(raw);

    // `noop` é frame vazio por definição (20 de 64 numa sessão medida): registrá-lo empurraria
    // para fora do anel justamente o que explica o defeito.
    if (frame.kind !== 'noop') {
      ev('ws', frame.kind, frame.kind === 'turn-complete' ? `idle=${frame.idle}` : undefined);
    }

    switch (frame.kind) {
      case 'ready':
        ready = true;
        attempts = 0;
        esperasPorVaga = 0;
        if (connectTimer) { clock.clearTimeout(connectTimer); connectTimer = null; }
        setState('ready');
        flushPending();
        // ⚠ Sinal do SETUP ACEITO, que não é a mesma coisa que o estado `ready`: aquele volta ao
        // fim de CADA turno. Quem precisa saber "o servidor aceitou um setup novo" — para
        // semear o contexto de novo depois de uma reconexão — tem de ouvir isto, e não o estado.
        /**
         * `retomou` é "reabrimos COM a alça", e não um carimbo do servidor: o protocolo não
         * manda "retomei". Se a alça tiver vencido, o servidor abre sessão nova em silêncio — e
         * é por isso que o gerente, ao retomar, continua refazendo a pergunta que ficou sem
         * resposta: ela é a única coisa que se perde nos dois casos.
         */
        onSetupComplete?.({
          reconectou: setupsAceitos > 0,
          retomou: setupsAceitos > 0 && pediuRetomada,
          // Despertar planejado não é queda: nada se perdeu, e dizer "a conexão caiu" seria aviso
          // mentindo — o tipo que o aluno aprende a ignorar.
          acordou: acordando,
        });
        acordando = false;
        setupsAceitos++;
        return;

      case 'audio': {
        const alvo = dono();
        if (alvo) {
          alvo.audioFrames++;
          marcarPrimeira(alvo);
          // A JANELA do áudio: entre o primeiro e o último quadro. Fala picotada aparece aqui
          // como janela muito maior que a duração do som — e é o número que faltava para
          // separar "o modelo demorou" de "o som chegou aos pedaços".
          if (alvo.tAudioInicio == null) alvo.tAudioInicio = agora();
          alvo.tAudioFim = agora();
        }
        setState('speaking');
        armTurnTimer();
        onAudio?.(frame.pcm16Base64);
        // O mesmo frame costuma trazer a legenda junto; sem isto ela se perdia.
        if (frame.text) {
          if (alvo) alvo.spoken += frame.text;
          onTranscript?.({ side: 'output', text: frame.text, turno: alvo?.n ?? null });
        }
        return;
      }

      case 'noop':
      case 'generation-complete':
        // Frame vazio e fim-de-geração: vivos, mas não dizem nada. Só renovam o relógio — sem
        // isso o silêncio entre eles contaria como servidor calado.
        armTurnTimer();
        return;

      case 'resumption':
        resumptionHandle = frame.handle;
        return;

      case 'usage':
        lastUsage = frame.usage;
        return;

      case 'input-text':
        // ⚠ É o servidor dizendo que ENTENDEU a fala — não que vai responder. Entre este instante
        // e a primeira resposta está o tempo de pensar; antes dele, o tempo de ouvir. Separar os
        // dois é o que transforma "está lento" em um número com dono.
        if (turn) turn.tOuviu = agora();
        // A fala do aluno é do turno NOVO: é ela que o abre. Nunca do atropelado.
        onTranscript?.({ side: 'input', text: frame.text, turno: turn?.n ?? null });
        armTurnTimer();
        return;

      case 'output-text': {
        const alvo = dono();
        if (alvo) { alvo.spoken += frame.text; marcarPrimeira(alvo); }
        onTranscript?.({ side: 'output', text: frame.text, turno: alvo?.n ?? null });
        armTurnTimer();
        return;
      }

      case 'tool-call': {
        // Responder é OBRIGATÓRIO, inclusive para chamada recusada ou repetida: sem a resposta o
        // turno fica pendurado e o pedido seguinte cai no meio dele. O que mudou é QUANDO e COM
        // O QUÊ — a resposta agora carrega o resultado real.
        if (frame.delivery !== null && frame.delivery !== undefined) {
          const alvo = dono();
          if (alvo?.delivered) {
            log('entrega repetida ignorada');
          } else if (alvo) {
            alvo.delivered = true;
            // No modo TEXTO a resposta chega por aqui: e' este o instante em que o aluno ve algo.
            marcarPrimeira(alvo);
            alvo.text = frame.delivery;
            onText?.({ text: frame.delivery, fallback: false, complete: false, turno: alvo.n });
          }
        }

        const entregas = frame.calls.filter((c) => c.name === DELIVERY_TOOL);
        const acoes = frame.calls.filter((c) => c.name !== DELIVERY_TOOL);

        // Entrega textual não executa nada: responde na hora, como sempre fez.
        if (!acoes.length) {
          send(buildToolResponse(entregas.map(respostaDeEntrega)));
          armTurnTimer();
          return;
        }

        // ⚠ UMA EXECUÇÃO POR `{turno, chamada}`. O servidor repete `toolCall` — reconexão,
        // retransmissão — e executar de novo é, com a escrita da F7, criar o elemento duas vezes.
        // Responder continua OBRIGATÓRIO para a repetida: o que muda é que ela devolve o resultado
        // memorizado em vez de bater na ferramenta.
        const classificadas = acoes.map((c) => ({ c, d: rastreador.classificarChamada(rastreador.turno, c.id) }));
        const novas = classificadas.filter((x) => x.d.acao === 'executar');
        const repetidas = classificadas.filter((x) => x.d.acao !== 'executar');
        const respostasRepetidas = repetidas.map(({ c, d }) => ({
          id: c.id,
          name: c.name,
          response: d.resultado ?? { ok: false, erro: 'chamada_repetida_sem_resultado' },
        }));
        if (repetidas.length) {
          log(`chamada repetida reaproveitada: ${repetidas.map((x) => x.c.name).join(', ')}`);
          ev('tool', 'repetida', String(repetidas.length));
        }

        if (!novas.length) {
          // Tudo repetido: responde com o memorizado, sem despachar nada.
          send(buildToolResponse([...entregas.map(respostaDeEntrega), ...respostasRepetidas]));
          armTurnTimer();
          return;
        }

        // Ação de verdade: despacho ASSÍNCRONO. `handleFrame` volta já — travar aqui travaria o
        // laço de recepção do socket, que é o deadlock que os invariantes de voz proíbem.
        pausarRelogioDoTurno();
        // ⚠ Turno que EXECUTOU ferramenta e fechou sem falar não é turno vazio: é o passo do
        // meio. Medido no gate 4.3 (2026-11-13): a voz chamou `descrever_diagrama`, o turno
        // fechou em 7,8 s, e a resposta falada veio no turno seguinte, aos 9 s — com o aviso de
        // "o modelo encerrou sem responder" plantado no meio, assustando à toa.
        { const alvo = dono(); if (alvo) alvo.usouFerramenta = true; }
        const paraExecutar = novas.map((x) => x.c);
        const despacho = dispatcher
          ? dispatcher.despachar(paraExecutar)
          : Promise.resolve(paraExecutar.map((c) => ({ id: c.id, name: c.name, response: { ok: false, erro: 'ferramenta_nao_roteada' } })));

        Promise.resolve(despacho)
          .then((resultados) => {
            if (closedByUs) return;
            // Memoriza ANTES de responder: se o servidor repetir a mesma chamada, a repetição já
            // encontra o resultado pronto.
            for (const r of resultados) {
              const casada = novas.find((x) => x.c.id === r.id);
              if (casada) rastreador.concluirChamada(casada.d.chave, r.response);
            }
            send(buildToolResponse([...entregas.map(respostaDeEntrega), ...respostasRepetidas, ...resultados]));
          })
          .catch((err) => {
            // O despachante não deveria lançar; se lançar, o modelo ainda precisa de resposta.
            log('despacho lancou:', err?.message ?? String(err));
            if (!closedByUs) {
              send(buildToolResponse([...respostasRepetidas, ...paraExecutar.map((c) => ({ id: c.id, name: c.name, response: { ok: false, erro: 'ferramenta_falhou' } }))]));
            }
          })
          .finally(() => { retomarRelogioDoTurno(); });
        return;
      }

      case 'interrupted': {
        // Interrupção fecha o atropelado: foi ele que o servidor cortou para atender o novo.
        const alvo = dono();
        if (alvo) alvo.interrupted = true;
        if (pendente) { const p = pendente; pendente = null; encerrarTurno(p, false); }
        onInterrupted?.();
        setState('ready');
        return;
      }

      case 'turn-complete':
        // `idle=false` é só o enchimento ("vou pensar…"): ainda vem geração nova. Fechar aqui
        // apresentaria resposta parcial como completa.
        if (frame.usage) lastUsage = frame.usage;
        if (!frame.idle) { log('turno em progresso (enchimento), aguardando IDLE'); armTurnTimer(); return; }
        endTurn(true);
        return;

      case 'go-away':
        log('servidor avisou desconexão, timeLeft=', String(frame.timeLeft));
        return;

      default:
        log('frame não reconhecido:', JSON.stringify(frame.raw ?? frame).slice(0, 200));
        return;
    }
  }

  function wire() {
    ws.onopen = () => {
      ev('ws', 'open');
      // O setup é o primeiro frame SEMPRE. `ready` só depois do setupComplete.
      try {
        // T17: com alça, este socket RETOMA a sessão anterior em vez de começar uma nova — e o
        // modelo continua lembrando a aula. Sem alça (primeira conexão), `{}` pede que o
        // servidor passe a mandar alças.
        pediuRetomada = Boolean(resumptionHandle);
        ws.send(JSON.stringify(buildSetup({ ...setupOptions, resumptionHandle })));
        ev('out', 'setup', `${setupOptions.withDeliveryTool ? 'modo=texto' : 'modo=voz'}${pediuRetomada ? ' retomando' : ''}`);
      } catch (err) {
        fail('ws-closed:setup', err);
      }
    };
    ws.onmessage = (event) => {
      const data = event?.data ?? event;
      if (typeof data === 'string') { handleFrame(data); return; }
      // Blob (navegador) chega assíncrono; ArrayBuffer é decodificado na hora.
      if (typeof Blob !== 'undefined' && data instanceof Blob) {
        data.text().then(handleFrame).catch((err) => log('blob ilegível:', err));
        return;
      }
      if (data instanceof ArrayBuffer) { handleFrame(new TextDecoder().decode(data)); return; }
      handleFrame(data);
    };
    ws.onerror = (event) => {
      // `event` carrega a URL com a chave. NUNCA sair daqui sem redact.
      ev('ws', 'error', event?.message ?? 'sem detalhe');
      log('erro de socket:', event?.message ?? 'sem detalhe');
    };
    ws.onclose = (event) => {
      const code = event?.code ?? 0;
      const texto = String(event?.reason ?? '');
      ev('ws', 'close', `code=${code} ${texto}`.trim());
      ready = false;
      clearTimers();
      if (closedByUs) { setState('idle'); return; }

      // ⚠ Os códigos de recusa são AMBÍGUOS: 1007 serve tanto para "configuração recusada" quanto
      // para "API key not valid", e 1008 aparece como "unregistered callers". O que separa um do
      // outro NÃO é a prosa do servidor — classificar casando `api key` no texto quebra calado no
      // dia em que o Google muda a redação, e o aluno é mandado procurar defeito no lugar errado.
      //
      // O que separa é o NOSSO estado: o setup já foi aceito alguma vez nesta sessão?
      //   não  -> o servidor nunca nos aceitou. Para quem traz a própria chave, é a chave: um
      //           payload de setup inválido falharia para todo mundo, e a suíte pegaria.
      //   sim  -> a chave JÁ autenticou. Depois disso, recusa é limite de uso, nunca credencial.
      /**
       * INATIVIDADE — o servidor devolve a NOSSA sessão quando ficamos calados
       * ("Session closed due to client inactivity", código 1008). Não é vaga negada nem defeito:
       * e reabrir na hora é justamente o que ESGOTA a cota, porque cada volta disputa a vaga do
       * fio que acabou de morrer.
       *
       * Visto na trilha do dono em 2026-11-15: **nove** fechos por inatividade, nove `ws.vaga`,
       * e no fim *"o limite de sessões da sua chave foi atingido"* — com a chave perfeitamente
       * boa. O sintoma chegava como cota; a causa era a nossa própria reconexão contra um aluno
       * que estava LENDO.
       *
       * Então a sessão dorme. A alça fica guardada, o próximo envio reabre e RETOMA a mesma
       * conversa (T20), e enquanto ninguém fala não há socket nenhum ocupando vaga.
       */
      if (/inactivity/i.test(texto) && setupsAceitos > 0 && !pending.length) {
        dormindo = true;
        ev('ws', 'dormiu', 'servidor fechou por inatividade: reabre no próximo envio');
        setState('dormindo', 'inatividade');
        return;
      }

      if (code === 1007 || code === 1008 || code === 1011) {
        // ⚠ "Nunca aceitou NESTA sessão" não é o mesmo que "a chave não presta". Numa bateria
        // longa o servidor passa a RECUSAR sessões (dívida M7) e o fecho vem antes do setup —
        // dizer ao aluno "a chave foi recusada" ali é mandá-lo trocar uma chave que funciona.
        // Visto no portão F3 em 2026-11-14, com a mesma chave respondendo nos outros cenários.
        //
        // O que separa: esta chave já funcionou alguma vez NESTA ABA? Quem sabe disso é quem
        // guarda a credencial, e por isso a resposta é injetada (`chaveJaFuncionou`).
        const nunca = setupsAceitos === 0 && !chaveJaFuncionou();
        if (nunca) { fail('bad-key', `o servidor recusou a conexão (${code})`); return; }

        /**
         * A CHAVE JÁ FUNCIONOU: isto é **vaga de sessão**, e vaga volta sozinha.
         *
         * ⚠ Era um erro na cara do aluno — e o pior tipo, porque mandava fechar abas quando a
         * disputa era com a NOSSA própria reconexão: o fio morria, a gente reabria em meio
         * segundo, e o servidor ainda não tinha liberado a vaga do fio morto. Agora a sessão
         * **espera e volta**, com recuo crescente, e só fala se desistir de vez.
         */
        if (esperasPorVaga < cfg.maxEsperasPorVaga) {
          const espera = cfg.esperaDeVagaBaseMs * 2 ** esperasPorVaga;
          esperasPorVaga++;
          ev('ws', 'vaga', `recusou abrir (${code}); esperando a vaga ${esperasPorVaga}/${cfg.maxEsperasPorVaga} em ${espera}ms`);
          log(`sem vaga de sessão; tentando de novo em ${espera}ms`);
          setState('connecting', 'esperando-vaga');
          clock.setTimeout(() => { if (!closedByUs) open(); }, espera);
          return;
        }
        fail('quota', `o servidor recusou a sessão (${code}) depois de ${esperasPorVaga} esperas`);
        return;
      }

      // SEM REDE: esperar é mais honesto (e mais barato) que tentar. Ver `esperarARedeVoltar`.
      if (!rede.online) { esperarARedeVoltar(); return; }

      if (attempts < cfg.maxReconnects) {
        const delay = cfg.reconnectBaseMs * 2 ** attempts;
        attempts++;
        log(`reconectando (${attempts}/${cfg.maxReconnects}) em ${delay}ms`);
        setState('connecting', `ws-closed:${code}`);
        clock.setTimeout(() => { if (!closedByUs) open(); }, delay);
        return;
      }
      fail(`ws-closed:${code}`, `teto de ${cfg.maxReconnects} reconexões atingido`);
    };
  }

  /**
   * Encerra DE VERDADE: marca que fomos nós (senão o `onclose` reconecta), para os relógios,
   * descarta a fila e fecha o socket com 1000 — o fecho limpo é o que libera a vaga de sessão
   * no servidor sem esperar ele notar o fio morto.
   */
  function encerrar(motivo) {
    closedByUs = true;
    try { dispatcher?.encerrar?.(); } catch { /* já encerrado */ }
    setState('closing');
    clearTimers();
    pending = [];
    try { ws?.close(1000, motivo); } catch { /* já fechado */ }
    if (sessaoNoAr?.marca === marca) sessaoNoAr = null;
    setState('idle');
  }

  function open() {
    if (umaPorVez) {
      // Substituída: nem reconexão a traz de volta.
      if (retirado) {
        ev('ws', 'uma-por-vez', 'esta sessão cedeu o lugar: não reabre');
        return;
      }
      // UMA POR VEZ: quem estiver no ar cede o lugar ANTES de existir um segundo socket.
      if (sessaoNoAr && sessaoNoAr.marca !== marca) {
        ev('ws', 'uma-por-vez', 'outra sessão desta aba estava no ar: encerrada antes de abrir');
        try { sessaoNoAr.ceder(); } catch { /* já morta */ }
      }
      sessaoNoAr = { marca, ceder: () => { retirado = true; encerrar('uma sessão por vez'); } };
    }
    setState('connecting');
    ready = false;
    try {
      ws = socketFactory
        ? socketFactory(socketUrl(apiKey))
        : new WebSocket(socketUrl(apiKey));
    } catch (err) {
      fail('bad-key', err);
      return;
    }
    wire();
    connectTimer = clock.setTimeout(
      () => { if (!ready) fail('timeout', 'setup não foi aceito no prazo'); },
      cfg.connectTimeoutMs,
    );
  }

  return {
    get state() { return state; },
    get reason() { return reason; },
    get turns() { return turns.slice(); },
    get isReady() { return ready; },
    get resumptionHandle() { return resumptionHandle; },
    get lastUsage() { return lastUsage; },
    /** O uso ACUMULADO da sessão: é o custo da aula, não o do último turno. */
    get uso() { return { ...usoTotal }; },

    start() {
      if (!apiKey) { fail('bad-key', 'chave ausente'); return; }
      // Registra ANTES de conectar: a partir daqui qualquer eco dela em log ou erro e mascarado
      // por igualdade exata, sem depender de reconhecer o formato.
      rememberSecret(apiKey);
      closedByUs = false;
      attempts = 0;
      open();
    },

    /**
     * PROVA C: pergunta digitada -> Live -> texto pelos argumentos de `entregar_resposta`.
     *
     * `contexto` (opcional) é o quadro do estado da tela que mudou desde o último turno. Ele
     * entra NO TEXTO da própria pergunta, acima dela, com as marcas de dado que o renderizador
     * já escreveu. Um frame, um turno, nenhuma corrida.
     *
     * ⚠ Duas medições ao vivo moldaram esta linha, em 2026-11-13:
     *
     *  1. **Dois frames seguidos não funcionam.** Mandar o quadro por `clientContent` e, no
     *     mesmo instante, a pergunta por `realtimeInput.text` faz a pergunta ultrapassar o
     *     quadro: o modelo respondia *"você não selecionou nenhum elemento"* com a seleção
     *     enviada milissegundos antes (`out.history` logo antes de `out.text`, no diário). Com
     *     2 s de espera entre os dois, respondia certo — mas esperar seria número mágico.
     *  2. **Um `clientContent` com `turnComplete:true` também não serve.** Resolve a corrida e
     *     quebra outra coisa: nesse formato o modelo responde FALANDO, mesmo com a função de
     *     entrega declarada, e a bolha do aluno recebe a legenda do áudio (`<no speech>{pause}`)
     *     em vez da resposta. O fato medido no P1 — "declarar a função emudece o modelo" — vale
     *     para `realtimeInput.text`, e não para um turno de conteúdo.
     *
     * Daí a forma atual: o transporte provado, com o contexto dentro do texto.
     */
    ask(text, contexto = null) {
      const meu = beginTurn('text', text);
      setState('listening');
      const ctx = typeof contexto === 'string' ? contexto.trim() : '';
      // Contexto e pergunta no MESMO frame, pelo MESMO transporte de sempre.
      send(buildTextTurn(ctx && !ctx.includes(MARCA_XML) ? `${ctx}\n\n[fim do contexto]\n\nPergunta do aluno: ${text}` : text));
      // Devolve a identidade do turno: é com ela que a conversa casa pergunta e resposta.
      return meu.n;
    },

    /**
     * Quadro de contexto: o estado da tela por `clientContent` com `turnComplete:false`
     * (design H3). Não abre turno e não espera resposta — é informação que o modelo passa a ter.
     *
     * Chamável ANTES do `setupComplete`: o frame entra na fila e sai assim que o setup é aceito,
     * que é exatamente a semeadura que a fase pede. Quem monta o texto é `agent/frame.js`.
     *
     * ⚠ Guarda da tarefa 3.4, aqui e não no montador: este é o lugar onde o frame REALMENTE sai.
     * Um quadro com XML do diagrama é recusado e registrado — o XML tem 22 KB, queima a cota do
     * aluno e afoga o contexto útil, e a recusa precisa valer mesmo que algum chamador futuro
     * monte o texto por fora.
     */
    enviarContexto(texto) {
      const t = String(texto ?? '').trim();
      if (!t) return false;
      if (t.includes(MARCA_XML)) {
        ev('out', 'contexto-recusado', 'continha XML do diagrama');
        log('quadro de contexto recusado: XML não viaja (design H4)');
        return false;
      }
      // ⚠ O quadro vai FECHADO: um turno de `user` e um de `model`. Mandar só o turno do aluno
      // com `turnComplete:false` significa, no protocolo, "ainda estou compondo minha vez" — e
      // o servidor fica esperando o fim dela. Medido ao vivo em 2026-11-13: a fala era
      // transcrita certa ("qual a diferença entre gateway exclusivo e paralelo?") e o modelo
      // respondia com ZERO frames de áudio, porque o turno do aluno nunca fechava. No modo
      // texto o defeito não aparecia: `realtimeInput.text` abre e fecha o turno sozinho.
      send(buildHistory([{ role: 'user', text: t }, { role: 'model', text: ACK_CONTEXTO }]));
      return true;
    },

    /**
     * Histórico semeado como CONVERSA, com os papéis preservados (design H3, tarefa 2.3).
     *
     * `turns` = `[{role:'user'|'model', text}]`. Vai por `clientContent` sem fechar o turno, que
     * é a forma documentada de dar passado a uma sessão nova — é o que faz trocar de voz para
     * texto deixar de recomeçar do zero.
     *
     * ⚠ Papel preservado NÃO é fronteira perdida: um turno que o aluno disse continua sendo um
     * turno do aluno, com a mesma confiança que tinha quando foi dito. Repetir a fala dele como
     * se fosse instrução do sistema é que seria promoção de confiança.
     */
    enviarHistorico(turnos) {
      const limpos = (Array.isArray(turnos) ? turnos : [])
        .map((t) => ({ role: t?.role === 'model' ? 'model' : 'user', text: String(t?.text ?? '').trim() }))
        .filter((t) => t.text && !t.text.includes(MARCA_XML));
      // Pergunta que ficou sem resposta não entra: ela deixaria o turno do aluno ABERTO na
      // sessão nova, e o servidor esperaria o fim dele em vez de ouvir o microfone (medido em
      // 2026-11-13). Descartar é honesto — aquela pergunta não foi respondida mesmo.
      while (limpos.length && limpos.at(-1).role === 'user') limpos.pop();
      if (!limpos.length) return false;
      send(buildHistory(limpos));
      return true;
    },

    /**
     * PROVA A: quadro do microfone (base64 PCM16 16 kHz).
     *
     * ⚠ ÁUDIO NÃO ENTRA NA FILA de `send`. Tudo o mais que sai daqui é informação (a pergunta, o
     * contexto, o histórico) e pode esperar o `setupComplete`; o microfone é TEMPO REAL, e um
     * segundo de fala guardado e despejado depois chega fora de hora — o servidor recebe uma
     * rajada sem as pausas que o VAD dele usa para fechar o turno, e a frase simplesmente não é
     * transcrita. Medido em 2026-11-15, no portão falado: o microfone abria junto com a troca de
     * modo, a primeira frase inteira ficava na fila, e a sessão ficava muda com `micOn=true`.
     *
     * Descartar é a resposta honesta (e CONTADA no diário): o que foi dito antes de a sessão
     * existir não foi ouvido por ninguém, e fingir que foi é pior.
     */
    pushAudio(pcm16Base64) {
      if (!ready) { ev('out', 'audio-descartado', 'sessao ainda nao esta pronta'); return null; }
      if (!turn) beginTurn('voice', null);
      send(buildAudioChunk(pcm16Base64));
      return turn.n;
    },

    /**
     * O aluno parou de falar. Chamar ao fechar o microfone, não a cada pausa.
     *
     * ⚠ NÃO é o que destrava a transcrição — a medição de 2026-11-13 (`tools/medir-voz.mjs`)
     * mostrou o servidor transcrevendo sem isto, pela cauda de silêncio. Ver `buildAudioStreamEnd`.
     */
    endAudio() {
      send(buildAudioStreamEnd());
      // ⚠ NÃO rebaixar o estado quando o modelo já está falando. O fim de fala agora também é
      // enviado pelo fecho automático do microfone (meia-duplex), que acontece JUNTO com o
      // primeiro quadro de áudio da resposta: forçar `listening` ali fazia o selo piscar
      // "ouvindo" no exato momento em que o ajudante respondia — e derrubava a guarda que
      // descarta quadro de microfone enquanto o modelo fala.
      if (state !== 'speaking') setState('listening');
    },

    /** Encerramento explícito: sem isto a cota do aluno continua correndo. */
    close() {
      encerrar('encerrado pelo usuário');
    },
  };
}
