// Ponto de entrada único do ajudante. As duas páginas chamam `mountAssistant()` e mais nada.
//
// Guarda de instância única: as duas entries do webpack (`bundle` e `viewer`) nunca carregam na
// mesma página, mas uma importação repetida, um hot-reload ou uma segunda chamada por engano
// duplicariam botão, listeners e — pior — sessões Live, cada uma consumindo a cota do aluno.
// A marca vai no `document`, não num módulo, porque dois bundles têm escopos de módulo
// diferentes e um `let montado` não os enxergaria.

import './ui/assistant.css';
import { observarDiagrama } from './agent/diagram.js';
import { assinaturaDoDiagrama } from './tools/leitura.js';
import { criarAcessoBpmn } from './tools/bpmn-api.js';
import { criarAcervo } from './knowledge/acervo.js';
import { calcularReserva } from './layout.js';
import { createCredentialStore } from './credential.js';
import { createAssistantSession } from './session-manager.js';
import { createWidget } from './ui/widget.js';
import { ligarAnunciosDaPagina } from './pagina.js';
import { citacoesFaladas } from './agent/fala.js';
import { diagnosticoDoPrompt } from './agent/render.js';
import { startCapture } from './live/audio.js';

const MARK = 'bpmnAssistantMounted';

/** Barras do produto que vivem no mesmo canto inferior e nao devem ser cobertas. */
const BARRAS_DO_RODAPE = '.bz-toolbar';

/**
 * A casca: mede a barra e escreve o resultado numa variavel CSS. `ResizeObserver` porque a barra
 * expande e recolhe no clique do usuario — reservar so a altura inicial deixaria o problema
 * voltar no primeiro toque.
 */
function reservarRodape(root) {
  const barra = document.querySelector(BARRAS_DO_RODAPE);
  if (!barra || typeof ResizeObserver === 'undefined') return () => {};

  const aplicar = () => {
    const px = calcularReserva({
      larguraJanela: window.innerWidth,
      alturaJanela: window.innerHeight,
      alturaBarra: barra.getBoundingClientRect().height,
    });
    root.style.setProperty('--bpmn-assist-bottom', `${px}px`);
  };

  const ro = new ResizeObserver(aplicar);
  ro.observe(barra);
  window.addEventListener('resize', aplicar);
  aplicar();

  return () => { ro.disconnect(); window.removeEventListener('resize', aplicar); };
}

/**
 * `pagina` diz QUAL das duas entries montou o ajudante: `'modelador'` ou `'viewer'`. Não é
 * cosmético — é o que faz o contexto nascer `somenteLeitura` e, quando as ferramentas de escrita
 * existirem (F7), o que impede que elas sejam declaradas ao modelo numa página que não edita.
 * Explícito em vez de adivinhado pela URL: o viewer pode ser servido em qualquer caminho.
 *
 * `modelador` é o `BpmnModeler` (ou o `NavigatedViewer`) da página. É o que faz o agente
 * ENXERGAR a tela (fase F3): sem ele o ajudante monta igual e conversa sobre BPMN em geral, com
 * o diagrama chegando vazio ao prompt — que era o estado até aqui (dívida T7).
 */
export function mountAssistant({
  container = document.body,
  debug = false,
  pagina = 'modelador',
  modelador = null,
  /**
   * O diagrama que ESTA página abre quando não há nada salvo. Quem sabe é a página, e por isso
   * ela passa: duplicar a constante aqui foi o defeito de 2026-11-15, quando o reset da corrida
   * ao vivo recarregou o `diagram.bpmn` (um starter com um evento de início e nada mais) em vez
   * do `pizza-collaboration.bpmn` — e metade do acervo passou a reprovar por **fixture**:
   * *"Não encontrei as tarefas 'Bake the pizza'..."*, que é a resposta CERTA para o diagrama
   * errado. Sem este parâmetro, `recarregarDiagrama` recusa em vez de adivinhar.
   */
  diagramaBase = null,
  /**
   * A FOLHA LIMPA da página. Trocar o diagrama inteiro envolve o autosave, a escolha de
   * trilha e a tira do que está aberto — nada disso é do bpmn-js, e por isso a página passa a
   * função em vez de o agente reimplementar. Ausente, a ferramenta recusa com nome.
   */
  comecarDoZero = null,
} = {}) {
  if (document.documentElement.dataset[MARK] === '1') return null;
  document.documentElement.dataset[MARK] = '1';

  let widget = null;

  // UMA camada fina sobre o bpmn-js, usada pelo observador E pelas ferramentas (design T6).
  const acesso = criarAcessoBpmn(modelador);
  // O observador só marca sujo; quem recalcula é o `lerDiagrama` abaixo, nas bordas de turno.
  const olho = observarDiagrama(acesso);

  /**
   * A última corrida de simulação, como a PÁGINA a registrou. O ajudante não dispara simulação
   * (design T5) — ele comenta o que o aluno rodou. A assinatura do diagrama é guardada JUNTO,
   * para a ferramenta poder avisar quando o desenho mudou depois da corrida.
   */
  let simulacao = null;

  const credentials = createCredentialStore({
    onChange: () => widget?.render(view()),
  });

  /**
   * O ACERVO da página (change `add-bpmn-norm-knowledge-base`). Carrega sob demanda: quem nunca
   * pergunta sobre a notação não baixa os 18 KB do índice (K3).
   */
  const acervo = criarAcervo();

  const session = createAssistantSession({
    credentials,
    deps: {
      debug,
      pagina,
      acesso,
      acervo,
      lerDiagrama: () => olho.atual(),
      lerSimulacao: () => simulacao,
      comecarDoZero,
    },
    // ⚠ Renderiza o que RECEBEU. Antes isto montava a vista de novo, do zero, e ignorava o
    // argumento: o estado da interface existia em dois lugares, e um campo novo na sessão podia
    // ficar provado pelos testes e invisível na tela. Quem define a vista é a sessão.
    onUpdate: (vista) => widget?.render(vista),
  });

  const view = () => session.vista;

  /**
   * O canal da PÁGINA (change `close-the-loop-with-the-canvas`): seleção, import e Ctrl+Z do
   * aluno chegam ao modelo marcados como fato da tela, nunca como fala dele.
   *
   * ⚠ `ocupado` é o estado `tool` OU `escrevendo`: enquanto uma ferramenta roda, tudo o que muda
   * no canvas é o AGENTE mexendo. Sem essa guarda, cada criação dele viraria um "o aluno
   * selecionou…" — o agente contando a própria ação de volta e decidindo em cima dela. O
   * `escrevendo` (o selo de quem escreve no desenho) ficou fora quando nasceu, e o `desfazer` do
   * tutor chegou ao modelo como "o aluno desfez", 18 vezes (chamado 4 de 05/12).
   */
  const daPagina = ligarAnunciosDaPagina({
    acesso,
    anunciar: (frase) => session.anunciarNaPagina(frase),
    ocupado: () => session.state === 'tool' || session.state === 'escrevendo',
  });

  widget = createWidget({ session, credentials });
  container.append(widget.root);
  widget.render(view());

  const pararDeMedir = reservarRodape(widget.root);

  // Depuração pelo console, sem precisar abrir o painel: `__bpmnAssist.report()` devolve o mesmo
  // texto redigido do botão "Copiar". Pedido do dono (2026-11-11): "precisamos ter uma forma de
  // estruturar a saída e os logs de uma forma que a gente consiga ir debugando".
  // Só leitura e diagnóstico — a chave não é exposta aqui (o store não tem getter de valor).
  window.__bpmnAssist = {
    report: () => session.report(),
    /**
     * A sessão inteira num objeto, para SALVAR e investigar depois — conversa com número de
     * turno, diário completo, contagens, contexto enviado, saúde do som e o desenho.
     *
     * É o que o `tools/attach-edge.mjs` puxa da aba do dono, e o que o botão "Salvar sessão"
     * grava em arquivo. Sem isto, "me manda o contexto" dependia de alguém copiar um painel.
     */
    capturar: () => session.capturar(),
    get estado() { return { modo: session.mode, estado: session.state, micOn: session.micOn, nivel: session.level }; },
    get eventos() { return session.diagnostics.events; },
    get contagem() { return session.diagnostics.counts; },
    /** O contexto como o prompt o vê — e por onde a prova de injeção pelo diagrama entra (F2). */
    get contexto() { return session.contexto; },
    /**
     * A conversa com o NÚMERO DO TURNO em cada mensagem. É o que permite dizer "esta resposta é
     * desta pergunta" — a bolha sozinha não diz, e uma entrega atrasada do turno anterior já foi
     * lida como resposta do seguinte (portão F3, 2026-11-13). Cópia, só leitura.
     */
    get mensagens() { return session.messages; },
    /** A projeção crua do diagrama aberto, recalculada na leitura (F3). `null` sem modelador. */
    get diagrama() { return olho.atual(); },
    /**
     * O desenho CRU para quem precisa julgar: `{ nos, ligacoes }`, sem teto de amostra.
     *
     * Existe porque "o agente montou o processo" só é verificável se dá para perguntar **o que
     * está ligado a quê** — e isso não aparece em lugar nenhum: o DOM desenha a linha, não as
     * pontas, e a projeção do prompt é uma AMOSTRA com teto, feita para caber no contexto. Sem
     * isto, um portão conta caixas e chama de processo um punhado de elementos soltos.
     *
     * Diagnóstico, como o resto deste objeto: não entra no prompt e não muda nada.
     */
    get desenho() {
      const tipo = (e) => String(e?.type ?? '').replace('bpmn:', '');
      const todos = acesso.elementos().filter((e) => e && !e.labelTarget);
      return {
        nos: todos
          .filter((e) => !Array.isArray(e.waypoints))
          .map((e) => ({ id: e.id, tipo: tipo(e), nome: e.businessObject?.name ?? null })),
        ligacoes: todos
          .filter((e) => Array.isArray(e.waypoints))
          // ⚠ O NOME da ligação entra aqui desde 2026-11-17: caminho de decisão é seta COM
          // rótulo ("Sim", "Não"), e a projeção dizia só de onde para onde — então nenhum
          // portão conseguia perguntar se o caminho tinha resposta escrita nele.
          .map((c) => ({
            id: c.id,
            tipo: tipo(c),
            de: c.source?.id ?? null,
            para: c.target?.id ?? null,
            nome: c.businessObject?.name ?? null,
          })),
      };
    },
    /** O último quadro que o modelo de fato recebeu. É o espelho do delta. */
    get contextoEnviado() { return session.contextoEnviado; },
    /** A corrida de simulação que o agente enxerga. Só leitura. */
    get simulacao() { return simulacao; },
    sincronizarContexto: () => session.sincronizarContexto(),
    /**
     * Dirige UMA ferramenta pelo caminho do modelo, sem sessão e sem cota — é com isto que o
     * portão do navegador prova as ferramentas de escrita contra o bpmn-js de verdade.
     * Ver `session-manager.js::dirigirFerramenta`.
     */
    ferramenta: (nome, args) => session.dirigirFerramenta(nome, args),
    /** O prompt, as funções e o quadro do modo texto, para a ponte de outro modelo. Ver `session-manager.js::ponte`. */
    ponte: () => session.ponte(),
    definirContexto: (c) => session.definirContexto(c),
    /**
     * Seleciona um elemento como o clique do aluno selecionaria (mesmo `selection.select`).
     * Diagnostico: e com isto que o portao do navegador prova o canal da pagina sem uma pessoa
     * na frente da tela.
     */
    selecionar: (id) => acesso.selecionar(id),
    /** Seleciona VÁRIOS, como o laço do mouse ou o Shift do aluno. Diagnóstico. */
    selecionarVarios: (ids) => acesso.selecionarVarios(ids),
    /**
     * RECARREGA o diagrama base, **sem tocar na sessão Live**.
     *
     * ⚠ Existe porque a corrida ao vivo passou a usar UMA sessão para o lote inteiro (dono,
     * 2026-11-15: *"só usamos uma por vez"*) — e aí o que precisa voltar ao início entre duas
     * perguntas é o DESENHO, não a conversa. Antes cada pergunta abria uma aba nova, que vinha
     * com o diagrama limpo de graça e cobrava uma vaga de sessão por isso.
     *
     * Diagnóstico: importa o XML base pelo mesmo `importXML` do produto e re-sincroniza o olho,
     * para o modelo não seguir falando do diagrama anterior.
     */
    async recarregarDiagrama(url = diagramaBase) {
      if (!url) throw new Error('esta página não declarou `diagramaBase`: não há base para voltar');
      const resposta = await fetch(new URL(url, location.href).href);
      if (!resposta.ok) throw new Error(`diagrama base não veio: ${resposta.status}`);
      await modelador.importXML(await resposta.text());
      session.sincronizarContexto();
      return { ok: true };
    },
    /** O que o aluno escolheu num candidato clicavel, pelo caminho do painel. */
    escolher: (candidato) => session.escolherCandidato(candidato),
    /**
     * Esquece portões de confirmação pendentes. Diagnóstico: devolve o estado que uma aba nova
     * daria de graça, para quem roda várias provas na MESMA sessão (ver `session-manager`).
     */
    limparPortoes: () => session.limparPortoes(),
    /** A nota da pagina que ainda nao saiu (fila de um). So leitura, so diagnostico. */
    get notaPendente() { return session.notaDaPagina; },
    /**
     * Grava o audio que o modelo mandar, para a prova em VIDEO poder ter trilha sonora.
     * Diagnostico: desligado por padrao, morre com a aba, nunca entra no diario.
     */
    gravarAudio: (ligar = true) => session.gravarAudioDoModelo(ligar),
    get audioDoModelo() { return session.audioGravado; },
    /**
     * PROVA DA CAPTURA — grava o que o microfone produziria e devolve o PCM, SEM abrir sessão.
     *
     * Existe porque faltava exatamente isto para fechar a dívida M6 (2026-11-13): o relatório
     * sabia dizer o NÍVEL do que sai (`estado.nivel`) e não sabia devolver o ÁUDIO. Com nível
     * sozinho, "o microfone capturou ruído de fundo", "capturou um tom de teste" e "capturou a
     * fala" são a mesma linha — e foi assim que um tom sintético passou dias sendo lido como
     * "o servidor está mudo". O que se mede agora é o conteúdo: o PCM volta e pode ser ouvido,
     * medido ou mandado ao servidor de verdade por `tools/medir-voz.mjs`.
     *
     * Não gasta cota: roda `startCapture` direto, sem socket. Só diagnóstico, só leitura.
     */
    /**
     * Fecha o microfone pelo diagnóstico. Na injeção é obrigatório: com o microfone aberto, o
     * dispositivo falso do navegador despeja o tom dele JUNTO da fala injetada, e a prova mede os
     * dois misturados.
     */
    /**
     * O que, numa fala, soaria como máquina (H2). MEDIÇÃO, nunca filtro: serve para a bateria
     * reprovar a prosa do prompt quando ela não segura o modelo — não para esconder o que ele
     * disse. Zero é o contrato.
     */
    citacoesFaladas: (texto) => citacoesFaladas(texto),
    /** O que o prompt de AGORA leva, por seção, e o que foi cortado (H8). Só leitura. */
    diagnosticoDoPrompt: (opcoes) => diagnosticoDoPrompt(session.contexto, opcoes),
    pararMicrofone: () => session.stopMic(),
    /**
     * ENCERRA a sessão como o botão "Encerrar" encerra — mesmo `teardown`, mesmo fecho 1000 no
     * socket.
     *
     * ⚠ Existe por causa de um defeito do HARNESS que passava por cota (medido 2026-11-15): toda
     * corrida dirigida terminava **matando o navegador** (`drive-page.mjs`), e processo morto não
     * dispara `beforeunload`/`pagehide` — então o quadro de fecho nunca saía. O servidor segura a
     * vaga de sessão por um tempo depois de um fio que cai sem avisar; com 20 s de descanso entre
     * perguntas, a corrida competia com as próprias sessões abandonadas e levava recusa na
     * ADMISSÃO — que a tela chamava de "a chave foi recusada", porque aquela aba nunca tinha
     * tido um setup aceito.
     */
    encerrar: () => session.stop(),
    /**
     * Abre o microfone pelo diagnóstico — é o que torna o barge-in provável SEM calibração: com a
     * pergunta injetada e o microfone aberto no instante em que o modelo começa a falar, a frase de
     * corte toca do começo, e os 16 s de silêncio na frente da fixture deixam de ser necessários.
     */
    abrirMicrofone: () => session.startMic(),
    /** Injeta fala sem microfone (H11). Ver `session-manager.js::injetarFala`. */
    injetarFala: (quadros, opcoes) => session.injetarFala(quadros, opcoes),
    async provarCaptura(segundos = 8) {
      const quadros = [];
      let niveis = [];
      const cap = await startCapture({
        onFrame: (base64) => { if (quadros.length < 2000) quadros.push(base64); },
        onLevel: (n) => { if (niveis.length < 4000) niveis.push(Number(n.toFixed(3))); },
      });
      await new Promise((r) => setTimeout(r, Math.max(1, segundos) * 1000));
      await cap.stop();
      return {
        taxaDoDispositivo: cap.sampleRate,
        quadros: quadros.length,
        // Base64 de cada quadro, na ordem. Quem chama remonta o WAV (PCM16 16 kHz mono).
        pcmBase64: quadros,
        nivelMaximo: niveis.length ? Math.max(...niveis) : 0,
      };
    },
  };

  // Sair da página sem isto deixa o microfone aberto e a sessão consumindo cota. `pagehide`
  // cobre o caso que `beforeunload` não cobre em iOS/Safari (bfcache).
  const bye = () => { try { session.stop(); } catch { /* indo embora de qualquer jeito */ } };
  window.addEventListener('beforeunload', bye);
  window.addEventListener('pagehide', bye);

  return {
    session,
    credentials,
    widget,

    /**
     * A página avisa que o aluno rodou uma simulação. Guardamos o resultado E a assinatura do
     * diagrama naquele momento — é a comparação dessas duas assinaturas que permite dizer "esta
     * métrica é do desenho anterior" em vez de apresentar número velho como atual (tarefa 2.4).
     */
    registrarSimulacao(resultado) {
      if (!resultado) { simulacao = null; return null; }
      simulacao = {
        quando: new Date().toISOString(),
        resumo: resultado,
        assinatura: acesso.disponivel ? assinaturaDoDiagrama(acesso.elementos()) : null,
      };
      // O quarto fato do canal da página: o agente comenta a corrida, não a dispara (design T5).
      daPagina.simulacaoRodou(resultado);
      return simulacao;
    },
    /** Desmonta de verdade: encerra a sessão, tira os listeners e libera a marca. */
    async destroy() {
      pararDeMedir();
      daPagina.dispose();
      olho.dispose();
      widget.dispose?.();
      if (window.__bpmnAssist) delete window.__bpmnAssist;
      window.removeEventListener('beforeunload', bye);
      window.removeEventListener('pagehide', bye);
      await session.stop();
      widget.root.remove();
      delete document.documentElement.dataset[MARK];
    },
  };
}
