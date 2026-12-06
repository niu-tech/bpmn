// As quatro ferramentas que ESCREVEM no diagrama (fase F7, bloco 3 do `add-bpmn-diagram-tools`).
//
// A diferença de todas as anteriores: estas mudam a tela do aluno. Daí as quatro regras que
// valem para as quatro:
//
//  1. **Toda escrita passa por `modeling`** (tarefa 3.5). Nunca pelo XML, nunca pelo
//     `businessObject` na mão: só o `modeling` registra no `commandStack`, e é o commandStack que
//     faz `Ctrl+Z` desfazer o que o agente fez. Escrita que o aluno não consegue desfazer é
//     escrita que ele vai ter medo de pedir.
//  2. **Confirmação lida de volta, nunca presumida.** O retorno não diz "mandei criar": ele
//     procura o elemento no registro DEPOIS da operação e devolve o que achou. Chamada que
//     retorna sem erro e não mudou nada é o jeito mais fácil de o instrumento mentir.
//  3. **Remover pede confirmação na interface** (tarefa 3.4) e a confirmação carrega a VERSÃO do
//     diagrama: se o desenho mudou entre o pedido do modelo e o clique do aluno, a remoção é
//     recusada com `diagrama_mudou` — porque o `id` de então pode ser outro elemento agora (H14).
//  4. **Recusa é resposta, não silêncio.** Aluno que diz "não" devolve um fato ao modelo
//     (`recusadoPeloAluno`), e ele narra isso. Sem resposta, o modelo reconta a remoção como
//     feita.
//
// ponytail: funções sobre a camada fina, como as de leitura. Sem transação, sem fila de
// comandos própria — o `commandStack` do bpmn-js já é as duas coisas.

import { assinaturaDoDiagrama, estadoDaTela, fatosDaTela, instantaneoDaTela } from './leitura.js';

export const ERROS_ESCRITA = Object.freeze({
  SEM_DIAGRAMA: 'sem_diagrama',
  NAO_EDITAVEL: 'pagina_somente_leitura',
  NAO_ENCONTRADO: 'elemento_nao_encontrado',
  TIPO_INVALIDO: 'tipo_invalido',
  CONEXAO_INVALIDA: 'conexao_invalida',
  DIAGRAMA_MUDOU: 'diagrama_mudou',
  NAO_MUDOU: 'nada_mudou',
  SEM_LUGAR: 'sem_lugar',
  /**
   * JÁ EXISTE um elemento igual, no mesmo lugar do pedido.
   *
   * ⚠ Nasceu de dois gêmeos entregues ao dono (2026-11-15): *"conferir estoque"* duas vezes e
   * *"Notify delay"* duas vezes. Nos dois casos o modelo criou, conferiu o desenho, não
   * reconheceu o próprio trabalho e criou de novo — e o aluno ficou com um elemento a mais,
   * solto no meio do processo dele. Recusa nomeada é o único jeito de o modelo saber que o que
   * ele ia fazer já está feito: o resultado diz o id do que existe, para ele seguir dali.
   */
  JA_EXISTE: 'ja_existe',
  /**
   * A fila pedida é maior que o teto de passos.
   *
   * ⚠ Erro próprio, e não `tipo_invalido`, porque o que o modelo tem de fazer a respeito é
   * específico e ele só sabe se a gente disser: **quebrar o pedido em mais de uma chamada**. A
   * mensagem leva o teto; sem ele, o modelo repete a mesma lista e é recusado de novo.
   */
  MUITOS_PASSOS: 'muitos_passos',
});

/**
 * Quantos passos uma fila aceita por chamada (D4 da change `one-call-for-a-whole-sequence`).
 *
 * O número não é estético: o resultado volta ao modelo e é cortado em 4000 caracteres pelo
 * despachante, cada passo mexe no canvas que o aluno está acompanhando, e fila de 40 passos é
 * ditado longo — outro problema de produto. Doze cobre o processo de aula inteiro; acima disso,
 * duas chamadas ainda são 1/12 do custo de hoje.
 */
export const TETO_DE_PASSOS = 12;

/**
 * Quantos caminhos uma decisão aceita por chamada (D5 da change `one-call-for-a-whole-decision`).
 *
 * Quatro porque decisão de aula tem dois ou três, e cinco saídas num exclusivo é um desenho que o
 * aluno não consegue ler — o problema deixa de ser quantas chamadas custou e passa a ser o que
 * ficou na tela dele.
 */
export const TETO_DE_CAMINHOS = 4;

/**
 * As direções de `mover`, em palavras — porque o modelo NÃO vê coordenadas (a projeção manda id,
 * tipo e nome, design H4). Pedir pixel a quem não vê a régua é pedir palpite.
 */
export const DIRECOES_MOVER = Object.freeze(['direita', 'esquerda', 'cima', 'baixo']);

/**
 * Os eixos de `alinhar`, nas palavras do aluno, mapeados para os do bpmn-js:
 * "mesma linha" = centros na mesma altura (`middle`), "mesma coluna" = `center`.
 */
const EIXOS = Object.freeze({ linha: 'middle', coluna: 'center' });
export const EIXOS_ALINHAR = Object.freeze(Object.keys(EIXOS));

/**
 * A paleta de `destacar`, nas palavras do aluno. Lista FECHADA — e não por desconfiança: cor
 * livre vinda do modelo põe texto cinza sobre fundo cinza, e quem perde a leitura do próprio
 * diagrama é o aluno. Os pares são os da paleta do bpmn.io (fundo claro, borda forte).
 */
const CORES = Object.freeze({
  vermelho: { fill: '#FFCDD2', stroke: '#E53935' },
  amarelo: { fill: '#FFF9C4', stroke: '#FBC02D' },
  verde: { fill: '#C8E6C9', stroke: '#43A047' },
  azul: { fill: '#BBDEFB', stroke: '#1E88E5' },
  roxo: { fill: '#E1BEE7', stroke: '#8E24AA' },
  // Limpar é um pedido legítimo ("tira a cor"): `undefined` apaga a propriedade no DI.
  nenhuma: { fill: undefined, stroke: undefined },
});
export const CORES_DESTAQUE = Object.freeze(Object.keys(CORES));

/**
 * Erro NOMEADO, e — quando a recusa é por AMBIGUIDADE — com os candidatos em forma.
 *
 * ⚠ Os nomes já iam no texto da recusa, e o modelo lia bem. Quem não lê prosa é a TELA: o aluno
 * ouvia "em qual pool?" e tinha de digitar a resposta, num produto em que ele está falando, de
 * mãos livres, olhando o desenho. Os candidatos estruturados são o que o painel transforma em
 * botão (change `close-the-loop-with-the-canvas`, tarefa 4).
 */
function nomeado(nome, detalhe, candidatos = null) {
  const e = new Error(detalhe ? `${nome}: ${detalhe}` : nome);
  e.nome = nome;
  if (candidatos?.length) e.candidatos = candidatos;
  return e;
}

/**
 * Os tipos que o agente pode criar. Lista FECHADA, e não por desconfiança do modelo: `bpmn:`
 * tem mais de cem tipos, e os que não cabem num processo simples (artefatos, correlação,
 * `bpmn:Definitions`) travam o modelador de formas que o aluno não sabe desfazer.
 *
 * ⚠ Isto NÃO é classificação por palavra-chave do texto do aluno (constituição §III): é a lista
 * do que a ferramenta aceita como argumento, declarada ao modelo no catálogo. Quem escolhe o
 * tipo continua sendo ele.
 */
export const TIPOS_CRIAVEIS = Object.freeze([
  'Task', 'UserTask', 'ServiceTask', 'ManualTask', 'ScriptTask', 'SendTask', 'ReceiveTask',
  'StartEvent', 'EndEvent', 'IntermediateThrowEvent', 'IntermediateCatchEvent',
  'ExclusiveGateway', 'ParallelGateway', 'InclusiveGateway', 'EventBasedGateway',
  'SubProcess', 'DataObjectReference', 'DataStoreReference', 'BoundaryEvent',
]);

/**
 * O GATILHO de um evento (7.5): "toda segunda às 9h" é início de tempo, "quando o pagamento
 * chegar" é de mensagem, "se não responder em 3 dias" é borda de tempo. Sem isto, o "tem prazo?"
 * que o tutor sugere não tinha como ser desenhado.
 */
export const GATILHOS = Object.freeze({
  tempo: 'bpmn:TimerEventDefinition', mensagem: 'bpmn:MessageEventDefinition',
  sinal: 'bpmn:SignalEventDefinition', erro: 'bpmn:ErrorEventDefinition',
});

function tipoCurto(type) {
  const t = String(type ?? 'desconhecido');
  return t.startsWith('bpmn:') ? t.slice(5) : t;
}

/**
 * O nome de um elemento é o do `businessObject` — e SÓ ele.
 *
 * ⚠ Havia um `?? el.name` aqui, e ele mentia. `elementFactory.createShape({ type, name })` deixa
 * o `name` como atributo da FORMA e nunca o leva ao `businessObject`; o desenho lê o
 * businessObject, então a tarefa nascia em branco na tela — e a leitura de volta, caindo no
 * atributo da forma, devolvia o nome pedido e dizia que tinha dado certo. Confirmação que lê o
 * campo errado é pior que confirmação nenhuma: ela ASSINA a mentira (print do portão F7,
 * 2026-11-14, tarefa criada sem rótulo com o agente narrando o nome).
 */
/**
 * O gateway exclusivo É uma pergunta, com "?" (boas práticas, research-boas-praticas.md). O modelo
 * escreveu "Verificar se é uma mudança nova" (04/12): o verbo vira pergunta e o nome encurta.
 * ponytail: só os verbos de conferir; o resto ganha só o "?".
 */
export function comoPergunta(texto) {
  let t = String(texto ?? '').trim();
  if (!t) return t;
  t = t.replace(/^(verificar|checar|conferir|avaliar|analisar|validar)\s+se\s+/i, '');
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return /[?]$/.test(t) ? t : `${t.replace(/[.!:;]+$/, '')}?`;
}

function nomeDe(el) {
  const n = el?.businessObject?.name ?? null;
  const t = typeof n === 'string' ? n.trim() : '';
  return t.length ? t : null;
}

function resumir(el) {
  return { id: el?.id ?? '?', tipo: tipoCurto(el?.type), nome: nomeDe(el) };
}

/** `task` / `Task` / `bpmn:Task` -> `bpmn:Task`. Tipo fora da lista é erro NOMEADO. */
function resolverTipo(tipo) {
  const curto = tipoCurto(tipo).trim();
  const achado = TIPOS_CRIAVEIS.find((t) => t.toLowerCase() === curto.toLowerCase());
  if (!achado) throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, `${tipo} (use um de: ${TIPOS_CRIAVEIS.join(', ')})`);
  return `bpmn:${achado}`;
}

function resolverGatilho(gatilho, tipoBpmn) {
  /**
   * EVENTO QUE ESPERA SEM DIZER O QUÊ não existe no BPMN: o pobre 14 de 05/12 saiu com "Esperar
   * chegada" assim, e sem a tarefa de receber o prazo da espera nunca foi sugerido.
   */
  if ((gatilho == null || gatilho === '') && tipoBpmn === 'bpmn:IntermediateCatchEvent') {
    throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, 'evento que espera precisa do gatilho: mensagem (algo chega), tempo (uma data, um '
      + 'intervalo) ou sinal. Esperar o que alguém manda, e que pode atrasar, é tarefa de receber (ReceiveTask)');
  }
  if (gatilho == null || gatilho === '') return null;
  const def = GATILHOS[String(gatilho).trim().toLowerCase()];
  if (!def) throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, `gatilho ${gatilho} (use um de: ${Object.keys(GATILHOS).join(', ')})`);
  if (!/Event$/.test(tipoBpmn)) throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, `gatilho é de evento, e ${tipoCurto(tipoBpmn)} não é evento`);
  return def;
}

/**
 * Monta os executores de escrita.
 *
 * `pedirConfirmacao({ acao, alvo, versao })` devolve `Promise<boolean>` e é da INTERFACE — quem
 * decide é o aluno, nunca este módulo. Sem ela, remover é recusado: ferramenta destrutiva sem
 * quem perguntar não roda.
 */
export function criarExecutoresDeEscrita({
  acesso, pedirConfirmacao = null, portaoAberto = () => false, comecarDoZero = null,
  /**
   * Os nomes das ações com portão, vindos do CATÁLOGO (uma fonte só). Acesso de propriedade,
   * e não literal: dois nomes de ferramenta citados como string no mesmo arquivo são uma
   * tabela de roteamento esperando para acontecer (guardrail).
   */
  portoes = {},
} = {}) {
  const exigirEdicao = () => {
    if (!acesso?.disponivel) throw nomeado(ERROS_ESCRITA.SEM_DIAGRAMA);
    // ⚠ Segunda trava, DEPOIS da política. A política esconde a ferramenta do modelo numa página
    // que só lê; esta recusa a execução mesmo que a declaração de uma sessão anterior tenha
    // vazado. Duas travas porque o custo de errar aqui é a tela do aluno.
    if (!acesso.editavel) throw nomeado(ERROS_ESCRITA.NAO_EDITAVEL);
  };

  /**
   * A TELA, depois da ação — e não o que a ferramenta fez.
   *
   * Toda escrita devolve `tela`, porque o modelo decide o passo seguinte DENTRO do turno e o que
   * ele precisa é o desenho de agora. O retrato de antes é de três números e serve para a leitura
   * contar a transição (o diagrama virou colaboração, o pool ganhou duas faixas) sem que cada
   * ferramenta precise do seu próprio campo para isso — foram cinco em 48 horas antes desta regra.
   */
  const retrato = () => instantaneoDaTela(acesso);
  /**
   * Quantos `Ctrl+Z` uma escrita custou, lido no contador da camada de acesso.
   *
   * Existe porque uma escrita nao e' UM comando: inserir no meio de um fluxo abre espaco,
   * cria a forma e redesenha as setas da vizinhanca. Medido em 2026-11-15, criar um gateway
   * com nome no meio do caminho custava **7** desfazeres — e o aluno que dizia "desfaz isso"
   * via o agente desfazer um roteamento de seta e anunciar que havia voltado atras. Aninhar a
   * cosmetica derrubou para 2; o numero exato depende do desenho, e por isso e' MEDIDO.
   *
   * Vai ao MODELO no resultado, e e' o `quantos` de `desfazer`. Nao e' estimativa: sai do
   * `commandStack.changed` do proprio bpmn-js.
   */
  const contarComandos = () => Number(acesso.comandosRegistrados ?? 0);
  const tela = (tocado, antes) => estadoDaTela(acesso, { tocado, antes });
  /**
   * Os mesmos fatos, EM FORMA, para a linha que o aluno lê na tela.
   *
   * ⚠ Só nas três ferramentas cujo desenho se reorganiza (ramo paralelo, pool que adota o que já
   * existia, primeira raia que nasce em dupla). Não é o sexto campo de ocasião: é UM campo, com
   * forma declarada, produzido pela MESMA leitura — e existe porque o apresentador perdeu essas
   * três frases quando os cinco campos saíram, e a tela do aluno emagreceu em silêncio.
   */
  const fatos = (tocado, antes) => fatosDaTela(acesso, { tocado, antes });

  const chave = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
  // Os passos que o tutor criou há pouco, e os gêmeos já avisados uma vez (ver criar_elemento).
  const criadosAgora = new Map();
  /** Id → quando o tutor criou, para reconhecer a âncora velha (abaixo). */
  const nascidos = new Map();
  const avisados = new Set();
  /**
   * CAMINHOS ABERTOS (D3): "se sim, segue direto" dito ANTES do passo seguinte existir. O caminho
   * fica esperando e liga, com o rótulo, no próximo passo criado. Recusar custou caro ao vivo
   * (04/12): duas recusas seguidas e o modelo largou a decisão seguinte inteira.
   */
  let abertos = [];
  /**
   * A seta que JÁ vai de `origem` a `destino`. Duas setas de sequência entre o mesmo par nunca é o
   * que o aluno quis: nas corridas de 04/12 o modelo ligava à mão o que o caminho aberto já tinha
   * ligado, e ficavam duas linhas uma por cima da outra.
   */
  const deSequencia = (l) => (l ?? []).filter((c) => String(c?.type) === 'bpmn:SequenceFlow');
  const ehDecisao = (g) => String(g?.type) === 'bpmn:ExclusiveGateway' && !!nomeDe(g);
  /** A junção sem nome que `juntarAntes` pôs na frente de uma decisão: chegar nela é chegar na decisão. */
  const juncaoDe = (d) => {
    const e = d ? deSequencia(acesso.entradasESaidas(d.id).entradas) : [];
    const j = e.length === 1 ? e[0].source : null;
    return j && String(j.type) === 'bpmn:ExclusiveGateway' && !nomeDe(j) && deSequencia(acesso.entradasESaidas(j.id).entradas).length > 1 ? j : null;
  };
  const setaEntre = (origem, destino) => {
    const s = deSequencia(acesso.entradasESaidas(origem.id).saidas);
    const j = juncaoDe(destino);
    return s.find((f) => f.target?.id === destino.id) ?? (j && s.find((f) => f.target?.id === j.id)) ?? null;
  };
  /**
   * A DECISÃO SÓ PERGUNTA. Os caminhos abertos que chegavam direto no losango faziam dele junção e
   * pergunta: com as quatro pontas tomadas, a chegada de "Cadastrar" desceu por cima do nome e o
   * "Não" contornou a tarefa seguinte para entrar por trás (corridas 45 e 46 de 05/12). Com duas
   * chegadas, uma junção sem nome nasce na seta da chegada mais perto, e as outras passam para ela.
   * Chamar só DEPOIS de ler as setas do comando: as chegadas viram setas novas.
   */
  const juntarAntes = (d) => {
    if (!ehDecisao(d)) return null;
    // A junção entra no vão da chegada mais PERTO pela esquerda: o meio da seta Gw1→Gw2 ficava em
    // cima de "Cadastrar", que estava entre as duas (portão da bateria, 05/12). A volta vem por último.
    const centro = (e) => ({ x: (e?.x ?? 0) + (e?.width ?? 0) / 2, y: (e?.y ?? 0) + (e?.height ?? 0) / 2 });
    const perto = (c) => { const s = centro(c.source); const o = centro(d); return (s.x > o.x ? 1e6 : 0) + Math.hypot(o.x - s.x, o.y - s.y); };
    const chegadas = deSequencia(acesso.entradasESaidas(d.id).entradas).sort((a, b) => perto(a) - perto(b));
    if (chegadas.length < 2) return null;
    const vem = chegadas.map((c) => ({ de: c.source, rotulo: nomeDe(c) }));
    const juncao = acesso.inserirEntre({ fluxo: chegadas[0], tipo: 'bpmn:ExclusiveGateway' });
    /**
     * TODAS as setas da junção refeitas do zero, na ordem que dá as pontas: a seta partida herda a
     * rota velha, e o "Sim" tomava a ponta da esquerda enquanto "Cadastrar", logo ao lado, entrava
     * pela direita (portão da bateria, 05/12). A mais perto primeiro, depois a junção até a decisão.
     */
    const velhas = [...chegadas, ...deSequencia(acesso.entradasESaidas(juncao.id).entradas), ...deSequencia(acesso.entradasESaidas(juncao.id).saidas)];
    for (const c of velhas) if (acesso.porId(c.id)) acesso.remover({ el: c });
    acesso.ligar({ de: vem[0].de, para: juncao, rotulo: vem[0].rotulo });
    acesso.ligar({ de: juncao, para: d });
    for (const v of vem.slice(1)) acesso.ligar({ de: v.de, para: juncao, rotulo: v.rotulo });
    return { ...resumir(juncao), porque: `as chegadas de "${nomeDe(d)}" entram nesta junção, logo antes dela: a decisão só pergunta` };
  };

  /**
   * ONDE O PROCESSO PAROU: passo sem saída de sequência (o fim e a decisão com caminho aberto
   * ficam fora: um termina, a outra já liga sozinha). Nas corridas por voz de 04/12 o modelo
   * pediu filas e decisões SEM `depoisDe` e tudo nasceu solto: o início sem saída, "Cadastrar"
   * e os dois caminhos de "É uma mudança nova?" sem seguir para "Implementar".
   */
  const semSaida = (e) => e && !e.labelTarget
    && /Task|Event|Gateway|SubProcess|CallActivity/.test(String(e.type))
    && !/EndEvent|BoundaryEvent/.test(String(e.type))
    && !abertos.some((a) => a.decisao === e.id)
    && !acesso.entradasESaidas(e.id).saidas.some((f) => String(f.type) === 'bpmn:SequenceFlow');
  const poolDe = (e) => { let p = e; while (p && String(p.type) !== 'bpmn:Participant') p = p.parent; return p ?? null; };
  /** As pontas soltas do processo, na ordem em que nasceram; com raia dita, só as do mesmo pool. */
  // Forma ISOLADA (sem entrada nem saída) não é onde o processo parou: é o que o aluno deixou de
  // lado, e ligar nela seria palpite. Ponta é o fim de um caminho, ou o início que ainda não saiu.
  const pontasSoltas = (lugar) => acesso.elementos()
    .filter((e) => semSaida(e) && (!lugar || poolDe(e) === poolDe(lugar))
      && (String(e.type) === 'bpmn:StartEvent' || acesso.entradasESaidas(e.id).entradas.length));
  /** As pontas soltas que saem de uma decisão: os caminhos dela que pararam ("cadastra e segue"). */
  const soltasDepoisDe = (gw) => {
    const achadas = [];
    const vistos = new Set([gw.id]);
    const fila = acesso.entradasESaidas(gw.id).saidas.map((f) => f.target);
    while (fila.length) {
      const e = fila.shift();
      if (!e || vistos.has(e.id)) continue;
      vistos.add(e.id);
      if (semSaida(e)) achadas.push(e);
      for (const f of acesso.entradasESaidas(e.id).saidas) fila.push(f.target);
    }
    return achadas;
  };

  /**
   * A SAÍDA NOVA DE UMA DECISÃO sem a resposta escrita, quando as outras têm (corrida 8 de 04/12:
   * "Foi aceita?" → "Arquivar" pela fila com `depoisDe` = a decisão). Dito com o id da seta.
   */
  const semRespostaDe = (gw, alvo) => {
    if (!gw || !alvo || !/ExclusiveGateway|InclusiveGateway/.test(String(gw.type))) return null;
    const saidas = acesso.entradasESaidas(gw.id).saidas.filter((f) => String(f.type) === 'bpmn:SequenceFlow');
    const nova = saidas.find((f) => f.target?.id === alvo.id);
    if (!nova || nomeDe(nova) || !saidas.some((f) => f !== nova && nomeDe(f))) return null;
    return `a saída de "${nomeDe(gw) || gw.id}" para "${nomeDe(alvo) || alvo.id}" não tem resposta escrita: `
      + `renomear(id: "${nova.id}", nome: a resposta que o aluno disse)`;
  };
  /**
   * 7.3: INÍCIO E FIM COM NOME DE ESTADO, calado. O diagrama em branco já traz o início sem nome, e
   * ele ficou sem nome em todas as corridas de 04/12: o leitor não sabe o que dispara o processo.
   * Dito no resultado de quem cria, com a chamada pronta, até alguém dar o nome.
   */
  const eventoSemNome = () => {
    const sem = acesso.elementos().filter((e) => e && !e.labelTarget && /^bpmn:(Start|End)Event$/.test(String(e.type)) && !nomeDe(e));
    if (!sem.length) return null;
    return sem.map((e) => `${/Start/.test(String(e.type)) ? 'o início' : 'o fim'} [${e.id}] está sem nome: sem perguntar, `
      + `renomear(id: "${e.id}", nome: o estado, objeto + particípio, com as palavras do aluno, como "Pedido recebido")`).join(' · ');
  };
  /**
   * A VOLTA QUE PULA O PROCESSO: "ajusta e volta para a revisão" ligado no PRIMEIRO passo (corridas
   * 7 e 9 de 04/12, as duas sem o "Ajustar"). Volta é seta para quem já vem antes; até 3 passos
   * é o laço de sempre (refazer, revisar). Mais que isso vai dito, para o modelo conferir.
   */
  const voltaLonga = (de, para) => {
    const dist = new Map([[para.id, 0]]);
    const fila = [para];
    while (fila.length) {
      const e = fila.shift();
      for (const f of acesso.entradasESaidas(e.id).saidas) {
        const t = f.target;
        if (!t || dist.has(t.id) || String(f.type) !== 'bpmn:SequenceFlow') continue;
        dist.set(t.id, dist.get(e.id) + 1);
        fila.push(t);
      }
    }
    const n = dist.get(de.id);
    if (n == null || n <= 3) return null;
    const antes = acesso.entradasESaidas(de.id).entradas.map((c) => c.source).find((x) => x && x.id !== para.id);
    return `a seta volta para "${nomeDe(para) || para.id}", ${n} passos antes de "${nomeDe(de) || de.id}"`
      + (antes ? ` (o passo logo antes é "${nomeDe(antes) || antes.id}")` : '')
      + ': confira se é para lá que o aluno disse que volta; e, se alguém faz algo antes de voltar (ajustar), esse trabalho é um passo';
  };

  /**
   * Por id ou pelo NOME, como o aluno fala ("volta para Revisar entrega"). O nome é o que serve
   * dentro de uma chamada só (D3): o id de um passo criado nela o modelo ainda não conhece.
   * ⚠ Setas ficam fora: "Sim" é rótulo de seta e não pode virar destino.
   */
  const exigirElemento = (id, papel) => {
    const el = acesso.porId(id);
    if (el && !el.labelTarget) return el;
    const pedido = chave(id);
    const iguais = pedido
      ? acesso.elementos().filter((e) => e && !e.labelTarget && !e.waypoints && chave(nomeDe(e)) === pedido)
      : [];
    if (iguais.length === 1) return iguais[0];
    const onde = papel ? `${papel}=${id}` : String(id);
    throw nomeado(
      ERROS_ESCRITA.NAO_ENCONTRADO,
      iguais.length ? `${onde}: mais de um elemento com esse nome — use o id: ${iguais.map((e) => e.id).join(', ')}` : onde,
    );
  };

  /**
   * A RAIA de um passo, por id OU pelo nome que o aluno falou (D2 de
   * `draw-the-process-as-it-was-described`). O nome é de propósito: é o que o aluno diz ("isso é
   * com o tech lead"), e poupa ao modelo uma busca de id por passo.
   *
   * ⚠ Medido em 2026-12-03 (juiz da descrição livre): 11 tarefas na raia de outra pessoa, porque
   * o passo encadeado só sabia herdar a linha do anterior. Raia que não existe é recusa nomeada
   * COM as raias que existem — sem elas o modelo chuta outro nome.
   */
  /**
   * "Tech lead revisa a entrega": quem faz já é a RAIA, e a tarefa é verbo no infinitivo
   * (corrida 1 de 04/12; o juiz não achou "Revisar"). Só quando o nome começa pelo nome de uma
   * raia; o verbo em "-a" ganha "r" e os outros saem de uma lista curta.
   * ponytail: verbo fora da lista fica como veio, só sem o sujeito.
   */
  const INFINITIVO = { abre: 'abrir', confere: 'conferir', recebe: 'receber', faz: 'fazer', escreve: 'escrever',
    decide: 'decidir', define: 'definir', pede: 'pedir', segue: 'seguir', sobe: 'subir', corrige: 'corrigir',
    devolve: 'devolver', resolve: 'resolver', inclui: 'incluir', atende: 'atender' };
  const semQuemFaz = (texto) => {
    const raias = acesso.elementos().filter((e) => String(e?.type) === 'bpmn:Lane' && nomeDe(e));
    const quem = raias.map((r) => nomeDe(r)).find((n) => chave(texto).startsWith(`${chave(n)} `));
    if (!quem) return texto;
    const [verbo, ...resto] = texto.slice(quem.length).trim().split(/\s+/);
    const v = verbo.toLowerCase();
    const inf = INFINITIVO[v] ?? (/a$/.test(v) ? `${v}r` : v);
    return [inf.charAt(0).toUpperCase() + inf.slice(1), ...resto].join(' ');
  };

  const exigirRaia = (raia) => {
    if (raia === undefined || raia === null || String(raia).trim() === '') return null;
    const pedido = String(raia).trim();
    const raias = acesso.elementos().filter((e) => e && !e.labelTarget && String(e.type) === 'bpmn:Lane');
    const porId = raias.find((r) => r.id === pedido);
    if (porId) return porId;
    const porNome = raias.filter((r) => chave(nomeDe(r)) === chave(pedido));
    if (porNome.length === 1) return porNome[0];
    const lista = (porNome.length ? porNome : raias);
    const nomes = lista.map((r) => `"${nomeDe(r) ?? '(sem nome)'}" (${r.id})`).join(', ');
    throw nomeado(
      ERROS_ESCRITA.NAO_ENCONTRADO,
      !raias.length ? `raia=${pedido}: este diagrama não tem raias; crie com criar_raia`
        : porNome.length ? `raia=${pedido}: mais de uma raia com esse nome — use o id: ${nomes}`
          : `raia=${pedido}: as raias são ${nomes}`,
      lista.map(resumir),
    );
  };

  /**
   * Criar SEM âncora: o elemento precisa de um lugar que o aceite, e quem diz quais aceitam é o
   * bpmn-js (`lugaresParaCriar`).
   *
   * ⚠ Dois casos que parecem o mesmo e não são:
   *  - **nenhum lugar**: o diagrama não recebe este tipo solto. Erro nomeado, sem desenhar nada.
   *  - **mais de um** (uma colaboração tem um pool por participante): ADIVINHAR é pior que
   *    perguntar — o processo do aluno nasceria no pool errado, e mover depois é trabalho que
   *    ele não pediu. A ferramenta devolve os nomes para o agente perguntar em qual.
   *
   * Isto nasceu de um crash ao vivo (portão 4.5, 2026-11-14): criar solto numa colaboração
   * estourava dentro do bpmn-js e deixava a forma desenhada com o XML quebrado — três vezes,
   * porque o agente tentou de novo. Fantasma na tela é pior que recusa com nome.
   */
  const criarSemAncora = (tipoBpmn, dentro, nome = '', gatilho = null) => {
    if (!dentro) {
      const lugares = acesso.lugaresParaCriar(tipoBpmn);
      if (!lugares.length) {
        throw nomeado(ERROS_ESCRITA.SEM_LUGAR, 'este diagrama não recebe um elemento solto; use depoisDe');
      }
      if (lugares.length > 1) {
        const nomes = lugares.map((l) => {
          const r = resumir(l);
          return r.nome ? `"${r.nome}" (${r.id})` : `${r.tipo} ${r.id}`;
        }).join(', ');
        throw nomeado(
          ERROS_ESCRITA.SEM_LUGAR,
          `há mais de um lugar possível — diga em qual com dentroDe: ${nomes}`,
          lugares.map(resumir),
        );
      }
    }
    return acesso.criarSolto({ tipo: tipoBpmn, dentro, nome, gatilho });
  };

  /** 7.5: o evento de borda nasce na tarefa dita; o caminho dele sai com `depoisDe`. */
  const naBorda = ({ naBordaDe, def, nome, interrompe }) => {
    if (!naBordaDe) throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, 'evento de borda vai na borda de uma tarefa: diga qual com naBordaDe');
    const hospede = exigirElemento(naBordaDe, 'naBordaDe');
    if (!/Task|SubProcess|CallActivity/.test(String(hospede.type))) {
      throw nomeado(ERROS_ESCRITA.SEM_LUGAR, `${hospede.id} não é tarefa nem subprocesso: evento de borda só vai na borda de uma atividade`);
    }
    const antes = contarComandos();
    const criado = acesso.criarNaBorda({ hospede, gatilho: def ?? GATILHOS.tempo, nome: typeof nome === 'string' ? nome.trim() : '', interrompe: interrompe !== false });
    const confirmado = acesso.porId(criado?.id);
    if (!confirmado) throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'o evento de borda não apareceu no registro');
    nascidos.set(confirmado.id, Date.now());
    return {
      criado: resumir(confirmado), naBordaDe: resumir(hospede), interrompe: interrompe !== false,
      proximo: `o caminho do evento sai dele: criar_elemento(depoisDe: "${confirmado.id}", …) até um fim, ou conectar de volta ao processo`,
      comandos: Math.max(1, contarComandos() - antes),
    };
  };

  /**
   * 7.4: O QUE MUDA O SIGNIFICADO, O TUTOR SUGERE. Uma sugestão por vez (a primeira que vale, e
   * nenhuma outra por 60 s), cada uma uma vez por conversa, e só com o processo FECHADO (um fim,
   * nenhuma ponta sem saída, nenhum caminho aberto): no meio da construção, a ordem das raias e o
   * prazo ainda mudam. O texto diz ao modelo como dizer: no fim, em palavras do processo, sem mudar nada.
   */
  const sugeridas = new Set();
  let ultimaSugestao = -Infinity;
  // Só no resultado de FORA: a fila e a decisão chamam `criar_elemento` por dentro, e a interna
  // gastava a sugestão num resultado que ninguém lê (prova ao vivo de 05/12). Ver o fim do arquivo.
  let fundo = 0;
  const comSugestao = () => {
    try {
      if (fundo > 1 || abertos.length) return {};
      const els = acesso.elementos().filter((e) => e && !e.labelTarget && !e.waypoints);
      const nos = els.filter((e) => /Task|Event|Gateway|SubProcess|CallActivity/.test(String(e.type)));
      const saidas = (e) => acesso.entradasESaidas(e.id).saidas.filter((f) => String(f.type) === 'bpmn:SequenceFlow');
      // ⚠ Um aviso de "processo sem fim" em toda escrita fechou o processo do time no meio da
      // descrição (corrida 43 de 05/12). O fim dito mora na descrição dos passos (`FIM_DITO`).
      if (Date.now() - ultimaSugestao < 60000 || !nos.some((e) => /EndEvent/.test(String(e.type)))
        || nos.some((e) => !/EndEvent/.test(String(e.type)) && !saidas(e).length)) return {};
      for (const [tipo, fazer] of SUGESTOES) {
        if (sugeridas.has(tipo)) continue;
        const texto = fazer(els, nos);
        if (!texto) continue;
        sugeridas.add(tipo);
        ultimaSugestao = Date.now();
        return { sugestao: `${texto} Diga isto UMA vez, no fim da resposta, em palavras do processo (não da notação), e não mude nada se ele não quiser.` };
      }
    } catch { /* sugestão é extra: nunca derruba a escrita */ }
    return {};
  };
  const SUGESTOES = [
    ['prazo', (els, nos) => {
      // A espera pelo NOME também: no pobre 7 de 05/12 "Esperar material chegar" nasceu tarefa comum, e
      // a sugestão do prazo, que só olhava a tarefa de recebimento, não veio.
      const esperando = (e) => String(e.type) === 'bpmn:ReceiveTask'
        || (/^bpmn:(Task|UserTask|ManualTask)$/.test(String(e.type)) && /^(esperar|aguardar)\b/i.test(nomeDe(e) ?? ''));
      const espera = nos.find((e) => esperando(e)
        && !els.some((b) => String(b.type) === 'bpmn:BoundaryEvent' && b.host === e));
      return espera && `"${nomeDe(espera) || espera.id}" espera algo chegar e não tem prazo. Pergunte se tem ("E se não chegar em alguns dias?"); `
        + `se tiver, criar_elemento(tipo: "BoundaryEvent", naBordaDe: "${espera.id}", gatilho: "tempo", nome: o prazo) e o caminho dele com depoisDe.`;
    }],
    ['ordem', () => {
      for (const pool of acesso.pools()) {
        const raias = acesso.raiasDe(pool).map((r) => ({ r, c: acesso.caixaDe(r.id) })).filter((x) => x.c).sort((a, b) => a.c.y - b.c.y);
        if (raias.length < 3 || raias.length > 5) continue;
        const raiaDoNo = (id) => { const c = acesso.caixaDe(id); if (!c) return -1; const y = c.y + c.h / 2; return raias.findIndex((x) => y >= x.c.y && y <= x.c.y + x.c.h); };
        const passagens = acesso.elementos().filter((f) => String(f?.type) === 'bpmn:SequenceFlow' && f.source && f.target)
          .map((f) => [raiaDoNo(f.source.id), raiaDoNo(f.target.id)]).filter(([a, b]) => a >= 0 && b >= 0 && a !== b);
        const saltos = (ordem) => passagens.filter(([a, b]) => Math.abs(ordem.indexOf(a) - ordem.indexOf(b)) > 1).length;
        const perms = (xs) => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((q) => [x, ...q])));
        const atual = raias.map((_, i) => i);
        const melhor = perms(atual).reduce((m, q) => (saltos(q) < saltos(m) ? q : m), atual);
        if (saltos(melhor) >= saltos(atual)) continue;
        const nomes = (o) => o.map((i) => `"${nomeDe(raias[i].r) || raias[i].r.id}"`).join(', ');
        return `Das raias ${nomes(atual)}, ${saltos(atual)} setas pulam uma raia inteira; na ordem ${nomes(melhor)} ficam ${saltos(melhor)}. `
          + `Sugira a ordem ao aluno; se ele quiser, ordenar_raias(ordem: [${melhor.map((i) => `"${raias[i].r.id}"`).join(', ')}]).`;
      }
      return null;
    }],
    ['subprocesso', (els, nos) => {
      const tarefas = nos.filter((e) => /Task$/.test(String(e.type)));
      return tarefas.length > 10 && `O processo tem ${tarefas.length} tarefas, e acima de 10 a leitura cai. Sugira agrupar um trecho que `
        + 'forma uma etapa (como os passos de um laço) num subprocesso com nome de etapa, quando ele for refinar o desenho; isso ele faz à mão, eu ainda não agrupo.';
    }],
  ];

  // `const exec` em vez de `return {…}` direto: a fila chama o PRÓPRIO `criar_elemento` (D2), e
  // `this` não serve — o despachante chama `executor(entrada)` solto do objeto.
  const exec = {
    /**
     * Cria um elemento, de preferência ANCORADO num que já existe: `depoisDe` faz o bpmn-js
     * posicionar e JÁ LIGAR o novo elemento ao anterior, que é o que o aluno pede em palavras
     * ("uma tarefa depois do início").
     *
     * ⚠ A POSIÇÃO não é escolhida aqui nem na camada por cálculo nosso: com âncora, quem diz
     * onde cabe é o `autoPlace` do bpmn-js (o mesmo serviço do botão de append do aluno); sem
     * âncora, o elemento cai embaixo do que já está desenhado. Omitir a posição era o defeito:
     * o bpmn-js caía num ponto fixo e a tarefa nova nascia POR CIMA da vizinha.
     */
    async criar_elemento({ tipo, nome, depoisDe, dentroDe, entre, comoRamo = false, raia, gatilho, naBordaDe, interrompe } = {}) {
      exigirEdicao();
      const tipoBpmn = resolverTipo(tipo);
      const def = resolverGatilho(gatilho, tipoBpmn);
      if (naBordaDe || tipoBpmn === 'bpmn:BoundaryEvent') return naBorda({ naBordaDe, def, nome, interrompe });

      /**
       * `entre` vem PRIMEIRO porque é o pedido mais específico: inserir no meio de uma sequência
       * que já existe. Os outros dois criam numa ponta.
       */
      const nomesEntre = Array.isArray(entre) ? entre.filter((x) => typeof x === 'string' && x.trim()) : [];
      if (entre !== undefined && nomesEntre.length !== 2) {
        throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, 'entre pede exatamente dois ids, na ordem do fluxo');
      }
      const comandosAntes = contarComandos();
      const anterior = nomesEntre.length ? exigirElemento(nomesEntre[0], 'entre[0]') : null;
      const seguinte = nomesEntre.length ? exigirElemento(nomesEntre[1], 'entre[1]') : null;

      let ancora = !anterior && depoisDe ? exigirElemento(depoisDe, 'depoisDe') : null;
      /**
       * SETA NÃO É ÂNCORA. "O fim depois de Flow_1872ssg" fez o bpmn-js criar a forma sem posição,
       * estourar no SVG e deixar um fim solto no desenho, com o tutor dizendo que não deu (pobre 4
       * de 05/12). A recusa diz as duas pontas, para a próxima chamada já sair certa.
       */
      if (ancora && /(Flow|Association)$/.test(String(ancora.type))) {
        const [de, para] = [ancora.source, ancora.target].map((e) => `"${nomeDe(e) || e?.id}" [${e?.id}]`);
        throw nomeado(
          ERROS_ESCRITA.TIPO_INVALIDO,
          `depoisDe=${ancora.id} é uma seta, de ${de} para ${para}: para seguir depois dela use depoisDe `
          + `com o id de ${para}; para entrar no meio dela, entre: ["${ancora.source?.id}", "${ancora.target?.id}"]`,
        );
      }
      const dentro = !anterior && !ancora && dentroDe ? exigirElemento(dentroDe, 'dentroDe') : null;
      let faixa = exigirRaia(raia);
      // `dentroDe` uma RAIA junto da âncora é a raia dita (corrida por voz 2 de 04/12: "Revisar"
      // com dentroDe = raia do Tech lead caiu na raia da pessoa). Igual à fila.
      if (!faixa && dentroDe && (anterior || ancora)) {
        try { const l = exigirElemento(dentroDe); if (String(l.type) === 'bpmn:Lane') faixa = l; } catch { /* dentroDe errado: a âncora manda */ }
      }

      /**
       * SEGUE DE ONDE PAROU. Sem âncora, o passo novo é o próximo do processo: nasce depois da
       * ponta solta, e as outras pontas soltas juntam nele ("nos dois casos, a pessoa implementa").
       * Ancorado numa decisão, os caminhos dela que pararam juntam nele ("se não, cadastra e segue").
       * Caminho aberto à espera tem a vez: ele liga sozinho, e as pontas só juntam.
       * ponytail: ancorado num passo comum, as pontas irmãs NÃO juntam — o modelo pode continuar
       * só um caminho agora e o outro depois; juntar ali é palpite.
       */
      /**
       * ÂNCORA VELHA. Duas chamadas no mesmo lote não conhecem o id uma da outra, e o modelo repete
       * a âncora: "Receber" depois do início e "Conferir" também depois do início (corrida por voz
       * 2 de 04/12). Encadear punha "Conferir" ANTES de "Receber". Se a saída da âncora é uma fila
       * que o tutor acabou de criar e que termina solta, o passo novo vai para o fim dela.
       * ponytail: 60 s e só fila sem bifurcação; inserir de propósito ali continua com `entre`.
       */
      let ancoraPedida = null;
      if (ancora && !comoRamo && !/Gateway/.test(String(ancora.type))) {
        const saiSeq = (e) => acesso.entradasESaidas(e.id).saidas.filter((f) => String(f.type) === 'bpmn:SequenceFlow');
        let p = ancora;
        const vistos = new Set([ancora.id]);
        for (let s = saiSeq(p); s.length === 1; s = saiSeq(p)) {
          const t = s[0].target;
          if (!t || vistos.has(t.id) || !(Date.now() - (nascidos.get(t.id) ?? -Infinity) < 60000)) break;
          vistos.add(t.id);
          p = t;
        }
        if (p !== ancora && !saiSeq(p).length && !/Gateway/.test(String(p.type))) { ancoraPedida = ancora; ancora = p; }
      }

      /**
       * DEPOIS DO FIM É ANTES DELE. O modelo fechou a fila cedo ("Lançar → Fim da tarefa") e, no
       * turno seguinte, "Revisar" depois de "Lançar" virou depois do FIM (corrida 14 de 04/12):
       * seta saindo de evento de fim, dois `desfazer`, a revisão solta e o modelo parado,
       * perguntando se podia apagar o fim. Com uma entrada só, o passo entra antes do fim.
       */
      const antesDoFim = ancora && !comoRamo && tipoBpmn !== 'bpmn:EndEvent' && /EndEvent/.test(String(ancora.type))
        ? acesso.entradasESaidas(ancora.id).entradas.filter((f) => String(f.type) === 'bpmn:SequenceFlow')
        : [];

      let juntar = [];
      let depoisDaDecisao = null;
      if (!anterior && !comoRamo) {
        if (ancora && /Gateway/.test(String(ancora.type))) {
          juntar = soltasDepoisDe(ancora);
          /**
           * "NOS DOIS CASOS, IMPLEMENTA" com `depoisDe` = a decisão (corrida 9 de 04/12): sem
           * caminho aberto nela, o que vem depois da decisão é a JUNÇÃO dos caminhos que pararam,
           * não um caminho novo sem resposta. Caminho novo de verdade é `ramificar`.
           */
          if (juntar.length && !abertos.some((a) => a.decisao === ancora.id)) {
            depoisDaDecisao = ancora;
            ancora = juntar.pop();
          }
        }
        // Um início novo é começo, não continuação: nasce solto como sempre.
        else if (!ancora && tipoBpmn !== 'bpmn:StartEvent' && (!dentro || /Lane|Participant/.test(String(dentro.type)))) {
          /**
           * Com caminho aberto à espera, o passo novo é o CONTEÚDO daquele caminho, não o que vem
           * depois da decisão: juntar as pontas ali fez o "Sim" passar por "Retomar" (corrida por
           * voz de 04/12, "Retomar" pedido solto com o "Não" aberto). Nada junta.
           */
          juntar = abertos.length ? [] : pontasSoltas(faixa ?? dentro);
          if (juntar.length) {
            ancora = juntar.pop();
            faixa = faixa ?? dentro;
          }
          /**
           * E com caminho aberto, o passo nasce DEPOIS da decisão dele, não solto no começo da
           * raia: na corrida 11 de 04/12, "É uma mudança nova?" (com raia, sem âncora) nasceu ao
           * lado de "Receber task", e a seta "Sim" voltava para trás até ela. A seta que o bpmn-js
           * cria junto é o próprio caminho aberto: a ligação abaixo a acha e escreve a resposta.
           */
          const aberta = abertos.length ? acesso.porId(abertos.at(-1).decisao) : null;
          if (!ancora && aberta) {
            ancora = aberta;
            // Sem raia dita, a vaga fica na raia da decisão (`vagaDepoisDe`, corrida 15 de 04/12).
            faixa = faixa ?? (/Lane/.test(String(dentro?.type)) ? dentro : null);
          }
        }
      }

      const retratoAntes = retrato();

      /**
       * O GÊMEO: o mesmo tipo, com o mesmo nome, já ligado ao mesmo lugar.
       *
       * Só recusa quando as DUAS coisas batem — nome e vizinhança —, porque "duas tarefas
       * chamadas Revisar" é legítimo num processo grande; o que não é legítimo é a segunda nascer
       * colada à primeira, no lugar que o aluno pediu uma vez só.
       */
      const rotuloPedido = typeof nome === 'string'
        ? (/Task$/.test(tipoBpmn) ? semQuemFaz(nome.trim()) : nome.trim()) : '';
      if (rotuloPedido) {
        const vizinhos = [anterior, seguinte, ancora].filter(Boolean);
        const gemeo = acesso.elementos().find((e) => {
          if (!e || e.labelTarget || String(e.type) !== tipoBpmn) return false;
          if (nomeDe(e) !== rotuloPedido) return false;
          if (!vizinhos.length) return false;
          const { entradas, saidas } = acesso.entradasESaidas(e.id);
          const liga = [...entradas, ...saidas];
          return vizinhos.some((v) => liga.some((c) => c.source?.id === v.id || c.target?.id === v.id));
        });
        if (gemeo) {
          throw nomeado(
            ERROS_ESCRITA.JA_EXISTE,
            `já existe ${tipoCurto(tipoBpmn)} "${rotuloPedido}" [${gemeo.id}] ligado aí — não criei outro; `
            + 'use este id se quiser movê-lo, renomeá-lo ou ligá-lo',
          );
        }
        /**
         * O GÊMEO DE AGORA HÁ POUCO: o mesmo passo que o próprio tutor acabou de criar, em outro
         * lugar. Medido no juiz de 04/12: "nos dois casos, a pessoa implementa" virou duas filas
         * "Implementar → Registrar", uma no fim de cada caminho, com 500 ms entre elas.
         * Recusa UMA vez, com o id para ligar; se o modelo pedir de novo, acredita (nome repetido
         * num processo grande é legítimo, e a decisão é dele).
         */
        const chaveDoPasso = `${tipoBpmn}|${chave(rotuloPedido)}`;
        const recente = criadosAgora.get(chaveDoPasso);
        // ⚠ O aviso é por passo E lugar: insistir é pedir de novo NO MESMO lugar. Pedir em outro
        // lugar é o mesmo engano outra vez (corrida 2 de 04/12: um 3º "Implementar", depois de
        // "Retomar", criado porque o aviso já tinha sido dado para o de depois de "Abrir").
        const avisoAqui = `${chaveDoPasso}|${ancora?.id ?? anterior?.id ?? ''}`;
        if (recente && Date.now() - recente.em < 60000 && acesso.porId(recente.id) && !avisados.has(avisoAqui)) {
          avisados.add(avisoAqui);
          throw nomeado(
            ERROS_ESCRITA.JA_EXISTE,
            `acabei de criar ${tipoCurto(tipoBpmn)} "${rotuloPedido}" [${recente.id}] e não criei outro. Se é o MESMO `
            + `passo ("nos dois casos"), ligue este caminho nele com conectar(para: "${recente.id}"); se é outro `
            + 'passo com o mesmo nome, peça de novo e eu crio',
          );
        }
      }

      /**
       * `sem_lugar_para_criar` é o aviso da camada de acesso de que o bpmn-js NÃO guardaria o
       * elemento ali. Vale para os dois caminhos: o pai da âncora também pode recusar o tipo
       * ("uma tarefa depois do pool X"). Erro nomeado em vez de forma desenhada com XML quebrado.
       */
      let criado;
      let fluxoPartido = null;
      /** Entrou no meio do caminho que já existia (e não como ramo): quem narra precisa saber. */
      let encadeou = null;
      try {
        if (anterior) {
          fluxoPartido = acesso.fluxoEntre(anterior, seguinte);
          if (!fluxoPartido) {
            // Sem fluxo não há meio onde entrar. Nomear os dois lados faz o modelo ligar primeiro
            // (ou usar `depoisDe`) em vez de repetir a mesma chamada.
            throw nomeado(
              ERROS_ESCRITA.SEM_LUGAR,
              `não há fluxo de ${anterior.id} para ${seguinte.id}; ligue os dois antes, ou use depoisDe`,
            );
          }
          criado = acesso.inserirEntre({ fluxo: fluxoPartido, tipo: tipoBpmn, nome: rotuloPedido, raia: faixa, gatilho: def });
        } else if (antesDoFim.length === 1) {
          fluxoPartido = antesDoFim[0];
          encadeou = { de: resumir(fluxoPartido.source), para: resumir(ancora) };
          criado = acesso.inserirEntre({ fluxo: fluxoPartido, tipo: tipoBpmn, nome: rotuloPedido, raia: faixa, gatilho: def });
        } else if (ancora) {
          /**
           * "DEPOIS DE X" ENCADEIA — ramo paralelo só quando pedido.
           *
           * ⚠ Era o contrário, e custou a confiança do dono numa sessão ao vivo (2026-11-15):
           * ele pediu *"cria uma tarefa conferir estoque depois do início"*, a âncora já tinha
           * saída, e a tarefa nasceu como **ramo paralelo** pendurado embaixo da linha. Para
           * quem fala, "depois do início" é a próxima etapa do caminho, não um segundo caminho
           * — e o aviso `avisoDeRamo` chegava ao modelo, que não o repassou.
           *
           * A decisão é do DESENHO, não da frase: tem exatamente uma saída de sequência? entra
           * no meio dela. Quem quiser o ramo pede `comoRamo: true`.
           */
          const saidas = acesso.entradasESaidas(ancora.id).saidas
            .filter((f) => String(f.type) === 'bpmn:SequenceFlow');
          /**
           * Depois de uma DECISÃO, passo novo é caminho novo. A única saída com rótulo é uma
           * resposta ("Não → Implementar"), e entrar no meio dela trocava o caminho: nas corridas de
           * 04/12, "Validar" entrou na seta "Não" e o "Sim" aberto se perdeu.
           */
          const resposta = /Gateway/.test(String(ancora.type))
            && (abertos.some((a) => a.decisao === ancora.id) || saidas.some((f) => nomeDe(f)));
          /**
           * A VOLTA SECA da decisão ("Não → Revisar", direto para o passo de antes) recebe o passo
           * novo no meio dela, com a resposta: é o "ajusta e volta" que faltava. Na corrida de
           * 04/12 o modelo criou "Ajustar" depois da decisão e nasceu um 3º caminho sem rótulo.
           * Caminho aberto à espera vem antes: ele é o próximo passo dito.
           */
          const antesDela = resposta && !comoRamo && !abertos.some((a) => a.decisao === ancora.id)
            ? new Set(acesso.entradasESaidas(ancora.id).entradas.map((c) => c.source?.id))
            : null;
          const voltaSeca = antesDela && saidas.find((f) => nomeDe(f) && antesDela.has(f.target?.id));
          // A BASE e o documento não são passo do fluxo: nascem ao lado, ligados por associação. No
          // meio da seta o bpmn-js recusava, e "Sistema de compras" dava sem_lugar (prova de 05/12).
          const dado = /^bpmn:Data(Store|Object)Reference$/.test(tipoBpmn);
          if (dado) {
            criado = acesso.criarDepoisDe({ ancora, tipo: tipoBpmn, nome: rotuloPedido, raia: faixa });
          } else if (voltaSeca) {
            fluxoPartido = voltaSeca;
            encadeou = { de: resumir(ancora), para: resumir(voltaSeca.target) };
            criado = acesso.inserirEntre({ fluxo: voltaSeca, tipo: tipoBpmn, nome: rotuloPedido, raia: faixa, gatilho: def });
          } else if (!comoRamo && !resposta && saidas.length === 1) {
            fluxoPartido = saidas[0];
            encadeou = { de: resumir(ancora), para: resumir(saidas[0].target) };
            criado = acesso.inserirEntre({ fluxo: fluxoPartido, tipo: tipoBpmn, nome: rotuloPedido, raia: faixa, gatilho: def });
          } else {
            criado = acesso.criarDepoisDe({ ancora, tipo: tipoBpmn, nome: rotuloPedido, raia: faixa, gatilho: def });
          }
        } else {
          // Solto e sem `dentroDe`: a raia dita é o lugar.
          criado = criarSemAncora(tipoBpmn, dentro ?? faixa, rotuloPedido, def);
        }
      } catch (err) {
        if (!/sem_lugar_para_criar/.test(err?.message ?? '')) throw err;
        throw nomeado(
          ERROS_ESCRITA.SEM_LUGAR,
          anterior ? `um ${tipoCurto(tipoBpmn)} não entra no fluxo entre ${anterior.id} e ${seguinte.id}`
            : ancora ? `não cabe um ${tipoCurto(tipoBpmn)} depois de ${ancora.id}`
              : dentro ? `${dentro.id} não recebe este tipo` : 'não há onde criar',
        );
      }

      // Leitura de volta: é o registro que diz se existe, não a chamada que não deu erro.
      const confirmado = acesso.porId(criado?.id);
      if (!confirmado) throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'o elemento não apareceu no registro');

      /**
       * O NOME NASCE COM O ELEMENTO — um comando, um `Ctrl+Z` (divida T12, fechada).
       *
       * Era um comando a parte por um motivo que estava ERRADO pela metade: passar `name` nos
       * atributos de verdade nao funciona (fica na forma, e o desenho nasce anonimo), mas o nome
       * no **businessObject** da forma funciona — ver `formaDe` em `tools/bpmn-api.js`. Com ele,
       * tarefa desenha o rotulo direto e evento/gateway ganham o rotulo externo dentro do MESMO
       * comando, pelo `LabelBehavior` do bpmn-js.
       *
       * ⚠ O `renomear` fica como RESERVA, e a leitura de volta e quem decide: caminho sem
       * `elementFactory` (append cru) ainda nasce anonimo, e ali um comando a mais e melhor que
       * uma forma sem nome na tela do aluno.
       */
      if (rotuloPedido && nomeDe(acesso.porId(confirmado.id)) !== rotuloPedido) {
        acesso.renomear({ el: confirmado, nome: rotuloPedido });
      }
      if (rotuloPedido && nomeDe(acesso.porId(confirmado.id)) !== rotuloPedido) {
        throw nomeado(ERROS_ESCRITA.NAO_MUDOU, `o elemento nasceu sem o nome "${rotuloPedido}"`);
      }

      nascidos.set(confirmado.id, Date.now());
      if (rotuloPedido) criadosAgora.set(`${tipoBpmn}|${chave(rotuloPedido)}`, { id: confirmado.id, em: Date.now() });
      const caminhoAbertoLigado = [];
      for (const a of abertos.splice(0)) {
        const gw = acesso.porId(a.decisao);
        if (!gw || gw.id === confirmado.id) continue;
        try {
          const c = setaEntre(gw, confirmado) ?? acesso.ligar({ de: gw, para: confirmado, rotulo: a.rotulo });
          if (c && !nomeDe(c)) acesso.renomear({ el: c, nome: a.rotulo });
          if (c && acesso.porId(c.id)) caminhoAbertoLigado.push({ decisao: a.decisao, rotulo: a.rotulo });
        } catch { /* a regra do BPMN recusou: o caminho segue aberto no desenho, e o fato diz */ }
      }
      /**
       * "CADASTRA E SEGUE; SE SIM, SEGUE DIRETO": o caminho aberto ligou aqui, e o caminho com
       * passos da MESMA decisão terminou solto (corrida 7 de 04/12: "Cadastrar" ficou sem seguir
       * para "Mudança nova?"). Juntar sozinho erra quando o passo novo é o conteúdo do caminho
       * aberto (corrida por voz 1), e só a fala separa os dois casos: a ponta vai DITA, com a ligação.
       */
      const aindaSoltos = caminhoAbertoLigado
        .flatMap((a) => (acesso.porId(a.decisao) ? soltasDepoisDe(acesso.porId(a.decisao)) : []))
        .filter((e, i, l) => e.id !== confirmado.id && l.findIndex((x) => x.id === e.id) === i);
      const juntou = [];
      for (const s of juntar) {
        if (s.id === confirmado.id || !acesso.porId(s.id)) continue;
        try {
          if (setaEntre(s, confirmado) ?? acesso.ligar({ de: s, para: confirmado })) juntou.push(resumir(s));
        } catch { /* a regra do BPMN recusou (outro pool): a ponta segue solta, e a leitura mostra */ }
      }
      let juncaoAntes = null;
      try { juncaoAntes = juntarAntes(acesso.porId(confirmado.id)); } catch { /* sem lugar: a decisão junta, e o desenho ainda diz o processo */ }
      const { entradas, saidas } = acesso.entradasESaidas(confirmado.id);
      const semResposta = semRespostaDe(ancora, confirmado);
      return {
        criado: resumir(confirmado),
        ...(semResposta ? { semResposta } : {}),
        // O que veio de onde o processo parou, sem o modelo pedir: dito, para ele não ligar de novo.
        ...((!depoisDe || ancoraPedida) && ancora ? { seguiuDe: resumir(ancora) } : {}),
        ...(ancoraPedida ? { ancoraPedida: resumir(ancoraPedida) } : {}),
        ...(depoisDaDecisao ? { juncaoDe: `entrou onde os caminhos de "${nomeDe(depoisDaDecisao) || depoisDaDecisao.id}" se juntam, não como caminho novo dela` } : {}),
        ...(juntou.length ? { juntou } : {}),
        ...(juncaoAntes ? { juncaoAntes } : {}),
        // Quando há âncora o bpmn-js cria a ligação junto. Dizer isso evita o agente ligar de novo.
        ligadoA: ancora ? resumir(ancora) : null,
        ...(caminhoAbertoLigado.length ? { caminhoAbertoLigado } : {}),
        ...(aindaSoltos.length ? {
          aindaSoltos: aindaSoltos.map(resumir),
          avisoSoltos: aindaSoltos.map((e) => `"${nomeDe(e) || e.id}" [${e.id}] terminou solto num caminho da mesma `
            + `decisão: se ele também segue para "${rotuloPedido || confirmado.id}", ligue com `
            + `conectar(de: "${e.id}", para: "${confirmado.id}")`).join(' · '),
        } : {}),
        ligacao: entradas[0] ? resumir(entradas[0]) : null,
        // Inserido no meio: o bpmn-js religou os dois lados, então ele JÁ está no caminho.
        inseridoEntre: anterior
          ? { de: resumir(anterior), para: resumir(seguinte) }
          : encadeou,
        religado: anterior ? { entradas: entradas.length, saidas: saidas.length } : null,
        total: acesso.elementos().filter((e) => e && !e.labelTarget && e.parent).length,
        // Quantos `Ctrl+Z` isto custou — o `quantos` de `desfazer`, se o aluno nao gostar.
        ...(eventoSemNome() ? { eventoSemNome: eventoSemNome() } : {}),
        ...comSugestao(),
        comandos: Math.max(1, contarComandos() - comandosAntes),
        // O ramo paralelo (a âncora já tinha saída) sai daqui: a leitura olha o DESENHO.
        tela: tela(confirmado.id, retratoAntes),
        fatos: fatos(confirmado.id, retratoAntes),
      };
    },

    /**
     * A FILA INTEIRA NUMA CHAMADA — e o motivo é a volta ao modelo, não o nosso desenho.
     *
     * ⚠ Medido em 2026-11-17 (`artifacts/medicao/construcao.json`): o pedido do dono gastou **8**
     * chamadas para 8 elementos, e a nossa escrita foi **1%** do tempo — 0,01 s de mediana contra
     * 0,46 s de volta ao modelo por chamada. Não havia nada para otimizar aqui dentro: o que custa
     * é quantas vezes a conversa vai e volta.
     *
     * E o que serializava não era o nosso despachante (ele já roda N chamadas em paralelo): era a
     * DEPENDÊNCIA DE DADO. `depoisDe` precisa do id que a chamada anterior devolveu, e o modelo
     * não pode citar um id que ainda não recebeu. Aqui os ids nascem e são consumidos do nosso
     * lado, e a corrente desaparece.
     *
     * Cada passo é o `criar_elemento` de verdade (D2), e não um segundo caminho de desenho: a
     * vaga continua sendo do `autoPlace`, "depois de X" continua encadeando, o nome continua
     * nascendo no mesmo comando e o gêmeo continua recusado. Uma reimplementação nasceria errada
     * em pelo menos uma dessas regras — cada uma delas custou uma sessão ao vivo.
     */
    async criar_sequencia({ passos, depoisDe, dentroDe } = {}) {
      exigirEdicao();

      const lista = Array.isArray(passos) ? passos.filter((p) => p && typeof p === 'object') : [];
      if (!lista.length) {
        throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, 'passos pede uma lista de { tipo, nome }, na ordem do fluxo');
      }
      if (lista.length > TETO_DE_PASSOS) {
        throw nomeado(
          ERROS_ESCRITA.MUITOS_PASSOS,
          `a fila aceita ${TETO_DE_PASSOS} passos por chamada e o pedido tem ${lista.length}; `
          + 'divida em mais de uma chamada, começando a segunda no último elemento desta',
        );
      }

      // Raia errada recusa ANTES de desenhar: metade da fila na tela e a outra recusada é pior.
      // A raia dita como `dentroDe` DENTRO do passo (corrida por voz de 04/12) é a raia do passo.
      const ehRaia = (id) => { try { return String(exigirElemento(id).type) === 'bpmn:Lane'; } catch { return false; } };
      for (const p of lista) if (p.raia == null && p.dentroDe && ehRaia(p.dentroDe)) p.raia = p.dentroDe;
      for (const p of lista) exigirRaia(p.raia);
      /**
       * `dentroDe` uma RAIA, junto de `depoisDe`: o modelo disse a raia por ali (corrida 1 de
       * 04/12, "a pessoa valida a spec" foi para a raia do Claude, a do gateway de antes). O
       * `depoisDe` manda no lugar; a raia vale para os passos que não disseram a sua.
       */
      let raiaDoDentro = null;
      try { raiaDoDentro = dentroDe && String(exigirElemento(dentroDe).type) === 'bpmn:Lane' ? dentroDe : null; } catch { /* o dentroDe errado recusa abaixo */ }

      const comandosAntes = contarComandos();
      const retratoAntes = retrato();
      const criados = [];
      let ligacoes = 0;
      /** O primeiro passo nasce na âncora pedida; cada um depois nasce no passo anterior. */
      let ancora = typeof depoisDe === 'string' && depoisDe.trim() ? depoisDe : null;
      let parou = null;

      for (let i = 0; i < lista.length; i++) {
        const passo = lista[i];
        try {
          const r = await exec.criar_elemento({
            tipo: passo.tipo,
            nome: passo.nome,
            raia: passo.raia ?? raiaDoDentro ?? undefined,
            ...(passo.gatilho ? { gatilho: passo.gatilho } : {}),
            // Só UM dos dois: `dentroDe` vale enquanto não há âncora (o primeiro passo solto).
            ...(ancora ? { depoisDe: ancora } : (dentroDe ? { dentroDe } : {})),
          });
          criados.push(r.criado);
          if (r.ligacao) ligacoes++;
          ancora = r.criado?.id ?? ancora;
        } catch (err) {
          /**
           * PASSO 1: nada foi desenhado, então a recusa nomeada É o resultado — inclusive
           * `sem_lugar`, que leva os nomes dos pools e os candidatos clicáveis para a tela.
           */
          if (!criados.length) throw err;
          /**
           * DEPOIS DO PRIMEIRO: o que entrou FICA, e vira fato no resultado (D3).
           *
           * ⚠ Lançar aqui diria ao modelo que nada aconteceu: o despachante transforma exceção em
           * `{ok:false, erro:'ferramenta_falhou'}` e **descarta o corpo**. O aluno está olhando
           * três elementos novos na tela, e o modelo narraria o contrário do que ele vê — e
           * tentaria a fila inteira de novo, agora recusada pelos gêmeos.
           */
          parou = {
            passo: i + 1,
            pedido: { tipo: passo.tipo ?? null, nome: passo.nome ?? null },
            erro: err?.nome ?? null,
            motivo: String(err?.message ?? err).slice(0, 200),
            ...(Array.isArray(err?.candidatos) && err.candidatos.length
              ? { candidatos: err.candidatos.slice(0, 8) }
              : {}),
          };
          break;
        }
      }

      return {
        criados,
        passosPedidos: lista.length,
        ligacoes,
        // `null` quando a fila inteira entrou. Quem narra precisa saber que faltou um pedaço.
        parou,
        total: acesso.elementos().filter((e) => e && !e.labelTarget && e.parent).length,
        // O total da FILA: é o `quantos` de `desfazer` para voltar atrás de tudo de uma vez.
        ...(eventoSemNome() ? { eventoSemNome: eventoSemNome() } : {}),
        ...comSugestao(),
        comandos: Math.max(1, contarComandos() - comandosAntes),
        // UMA tela, no fim (D5): seis retratos completos estourariam o teto do corpo sozinhos.
        tela: tela(criados.at(-1)?.id ?? null, retratoAntes),
      };
    },

    /**
     * A DECISÃO INTEIRA NUMA CHAMADA — o gateway, cada caminho rotulado e os passos de cada um.
     *
     * ⚠ Medido em 2026-11-17, com o pedido em palavras de quem está aprendendo (*"e então uma
     * decisão se os componentes são suficientes; se sim, …; se não, …"*): **6 chamadas**. A fila
     * resolveu o tronco numa só, e sobrou a ÁRVORE — um `ramificar` por caminho mais uma chamada
     * por elemento depois de cada ramo. E é o pedaço que o aluno descreve de um jato: *"se sim…,
     * se não…"* é **uma** frase.
     *
     * Por dentro são os três verbos que já existem e já foram provados (D2): `criar_elemento` faz
     * o gateway, `ramificar` abre e ROTULA cada caminho, `criar_sequencia` completa cada um. O
     * rótulo da seta continua só em `ramificar`, porque rotular depois exigiria o id da ligação —
     * a única coisa do desenho que o aluno nunca diz, e que morre a cada desfazer.
     *
     * A assimetria é de propósito (D3): o gateway ENCADEIA (*"e então uma decisão"* é a próxima
     * etapa), e só os caminhos ramificam.
     */
    async criar_decisao({ pergunta, depoisDe, tipo, caminhos, raia, depois } = {}) {
      exigirEdicao();

      /**
       * ENTRADA CONFERIDA ANTES DE DESENHAR QUALQUER COISA (D4).
       *
       * ⚠ Um rótulo faltando no terceiro caminho não pode deixar meia decisão na tela: o erro
       * estava na chamada desde o começo, e o aluno ficaria com um gateway e um caminho só —
       * exatamente o desenho pela metade que a change do gateway existiu para consertar.
       */
      // A decisão de escolha sem a pergunta sai um losango mudo: o "É uma mudança nova?" veio sem
      // `pergunta` e foi desenhado assim (corrida 38 de 05/12). Paralelo e evento não perguntam nada.
      if (!/^(ParallelGateway|EventBasedGateway)$/.test(String(tipo ?? '').replace(/^bpmn:/, ''))
        && !(typeof pergunta === 'string' && pergunta.trim())) {
        throw nomeado(
          ERROS_ESCRITA.TIPO_INVALIDO,
          'pergunta é o que a decisão pergunta, escrito no losango do jeito que o aluno disse '
          + '("É uma mudança nova?"); sem ela ninguém sabe o que o "Sim" responde',
        );
      }
      const lista = Array.isArray(caminhos)
        ? caminhos.filter((c) => c && typeof c === 'object')
        : [];
      if (!lista.length) {
        throw nomeado(
          ERROS_ESCRITA.TIPO_INVALIDO,
          'caminhos pede uma lista de { rotulo, passos } — uma decisão com nenhum caminho não é uma decisão',
        );
      }
      if (lista.length > TETO_DE_CAMINHOS) {
        throw nomeado(
          ERROS_ESCRITA.MUITOS_PASSOS,
          `uma decisão aceita ${TETO_DE_CAMINHOS} caminhos por chamada e o pedido tem ${lista.length}`,
        );
      }
      const trilhas = lista.map((c, i) => {
        const marca = typeof c.rotulo === 'string' ? c.rotulo.trim() : '';
        if (!marca) {
          throw nomeado(
            ERROS_ESCRITA.TIPO_INVALIDO,
            `o caminho ${i + 1} veio sem rotulo: o rótulo é a resposta que leva por ali (Sim, Não, `
            + '"acima de R$ 1.000") e eu não invento a resposta do aluno',
          );
        }
        const passos = Array.isArray(c.passos) ? c.passos.filter((x) => x && typeof x === 'object') : [];
        const para = typeof c.para === 'string' && c.para.trim() ? c.para.trim() : null;
        return { rotulo: marca, passos, para };
      });
      // D3: o que vem quando os caminhos se juntam. Caminho vazio leva direto ao primeiro deles.
      const junta = Array.isArray(depois) ? depois.filter((x) => x && typeof x === 'object') : [];
      // Caminho vazio sem destino fica ABERTO e liga no próximo passo criado. Só a decisão em que
      // NENHUM caminho leva a lugar algum é recusada: ela não desenharia nada além do losango.
      if (!junta.length && trilhas.every((t) => !t.passos.length && !t.para)) {
        throw nomeado(
          ERROS_ESCRITA.TIPO_INVALIDO,
          'nenhum caminho leva a lugar algum: dê passos a pelo menos um, ou "para" (um elemento que já '
          + 'existe), ou "depois" (os passos de quando os caminhos se juntam)',
        );
      }
      // O gateway conta como elemento: o teto é do RESULTADO que volta ao modelo, não dos passos.
      const total = 1 + junta.length + trilhas.reduce((a, t) => a + t.passos.length, 0);
      if (total > TETO_DE_PASSOS) {
        throw nomeado(
          ERROS_ESCRITA.MUITOS_PASSOS,
          `a decisão e os caminhos somam ${total} elementos e o teto é ${TETO_DE_PASSOS}; `
          + 'desenhe a decisão com os primeiros passos e complete os caminhos com criar_sequencia',
        );
      }


      /**
       * "SENÃO, VOLTA PARA IMPLEMENTAR" PEDIDO COMO PASSO. O caminho criava um segundo
       * "Implementar as tarefas" (juiz de 04/12, família «repetida»). Caminho de UM passo com o nome
       * de uma tarefa que vem ANTES da decisão é a volta até ela: vira `para`, e o resultado diz.
       * ponytail: só o nome igual (sem acento e caixa); o mais perto, subindo pelas entradas.
       */
      /**
       * QUEM DECIDE ESCRITO NA PERGUNTA: "(Tech lead) Revisão aceita?" (corrida 7 de 04/12). O
       * modelo não deu `raia` e pôs a raia no nome, e a decisão caiu na raia de quem fez o passo de
       * antes. A raia sai do nome e vira a da decisão; o resultado lembra do trabalho de antes.
       */
      let texto = typeof pergunta === 'string' ? pergunta.trim() : pergunta;
      let raiaDaPergunta = null;
      if (typeof texto === 'string') {
        const m = /^\(([^)]+)\)\s*|^([^:?]{2,40}):\s+/.exec(texto);
        const quem = m ? (m[1] ?? m[2]) : null;
        raiaDaPergunta = quem ? acesso.elementos().find((e) => String(e?.type) === 'bpmn:Lane' && chave(nomeDe(e)) === chave(quem)) ?? null : null;
        if (raiaDaPergunta) texto = texto.slice(m[0].length);
      }
      const raiaDaDecisao = raia ?? raiaDaPergunta?.id;
      exigirRaia(raiaDaDecisao);
      for (const p of [...trilhas.flatMap((t) => t.passos), ...junta]) exigirRaia(p.raia);

      const comandosAntes = contarComandos();
      const retratoAntes = retrato();

      // 1. O GATEWAY. Falha aqui ⇒ lança: nada foi desenhado, e a recusa nomeada é o resultado.
      const gw = await exec.criar_elemento({
        tipo: tipo ?? 'ExclusiveGateway',
        nome: typeof texto === 'string' ? comoPergunta(texto) : undefined,
        raia: raiaDaDecisao,
        ...(typeof depoisDe === 'string' && depoisDe.trim() ? { depoisDe } : {}),
      });
      const idDaDecisao = gw?.criado?.id ?? null;
      if (!idDaDecisao) throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'a decisão não apareceu no registro');

      /**
       * "SENÃO, VOLTA PARA IMPLEMENTAR" PEDIDO COMO PASSO. O caminho criava um segundo
       * "Implementar as tarefas" (juiz de 04/12, família «repetida»). Caminho de UM passo com o nome
       * de uma tarefa que vem ANTES da decisão é a volta até ela: vira `para`, e o resultado diz.
       * Vale com o `para` apontando para ela mesma (corrida 7: passos [Implementar] e para:
       * Implementar) e sem `depoisDe`: a busca sobe pelas entradas da decisão já desenhada.
       * ponytail: só o nome igual (sem acento e caixa); o mais perto, subindo pelas entradas.
       */
      const voltas = [];
      {
        const anteriores = new Map();
        const fila = acesso.entradasESaidas(idDaDecisao).entradas.map((c) => c.source);
        const vistos = new Set([idDaDecisao]);
        while (fila.length) {
          const e = fila.shift();
          if (!e || vistos.has(e.id)) continue;
          vistos.add(e.id);
          const k = chave(nomeDe(e));
          if (k && /Task$/.test(String(e.type)) && !anteriores.has(k)) anteriores.set(k, e);
          for (const c of acesso.entradasESaidas(e.id).entradas) fila.push(c.source);
        }
        for (const t of trilhas) {
          const alvo = t.passos.length === 1 ? anteriores.get(chave(t.passos[0].nome)) : null;
          if (!alvo || (t.para && t.para !== alvo.id && chave(t.para) !== chave(nomeDe(alvo)))) continue;
          voltas.push(`"${t.rotulo}" volta para "${nomeDe(alvo)}" [${alvo.id}], que já existe: não criei outro`);
          t.para = alvo.id;
          t.passos = [];
        }
      }
      /**
       * O CAMINHO QUE REPETE UM PASSO DE OUTRO JUNTA NELE: "tendo, separa e entrega; não tendo, pede,
       * espera chegar, aí separa e entrega também" (descrição pobre de 05/12). O modelo mandou os dois
       * caminhos com "Separar material" e saíram duas cópias. Do passo repetido em diante o caminho é o
       * outro: o resto dele cai, e o fim liga no passo que já existe.
       * ponytail: só o nome igual (sem acento e caixa), contra os caminhos de ANTES na mesma chamada.
       */
      const juntas = [];
      trilhas.forEach((t, i) => {
        for (let k = 0; k < t.passos.length && i > 0; k++) {
          const j = trilhas.slice(0, i).findIndex((o) => o.passos.some((p) => chave(p.nome) && chave(p.nome) === chave(t.passos[k].nome)));
          if (j < 0) continue;
          t.juntaEm = { j, m: trilhas[j].passos.findIndex((p) => chave(p.nome) === chave(t.passos[k].nome)), nome: t.passos[k].nome };
          t.passos = t.passos.slice(0, k);
          break;
        }
      });
      const antesDaDecisao = acesso.entradasESaidas(idDaDecisao).entradas[0]?.source ?? null;
      const raiaNaPergunta = raiaDaPergunta
        ? `a pergunta trazia a raia "${nomeDe(raiaDaPergunta)}": tirei do nome e pus a decisão nela. Se a fala `
          + 'diz o que essa pessoa faz antes de decidir (revisar, conferir), esse trabalho é um passo antes da '
          + `decisão: criar_elemento(entre: ["${antesDaDecisao?.id ?? '…'}", "${idDaDecisao}"], raia: "${nomeDe(raiaDaPergunta)}")`
        : null;

      const feitos = trilhas.map((t) => ({ rotulo: t.rotulo, criados: [] }));
      let parou = null;
      const falhou = (caminho, rotulo, passo, err) => ({
        caminho, rotulo, passo, erro: err?.nome ?? null, motivo: String(err?.message ?? err).slice(0, 200),
      });

      for (let i = 0; i < trilhas.length; i++) {
        const { rotulo, passos } = trilhas[i];
        if (!passos.length) continue; // caminho que não cria nada: só a seta, no fim (D3)
        const criados = feitos[i].criados;
        try {
          // 2. O caminho nasce ROTULADO, pelo verbo que escreve na seta no mesmo comando.
          const ramo = await exec.ramificar({
            decisao: idDaDecisao, tipo: passos[0].tipo, nome: passos[0].nome, rotulo, raia: passos[0].raia,
          });
          criados.push(ramo.criado);
          // 3. E o resto do caminho é uma FILA, encadeada no ramo.
          if (passos.length > 1) {
            const fila = await exec.criar_sequencia({
              depoisDe: ramo.criado.id, passos: passos.slice(1),
            });
            criados.push(...fila.criados);
            // Fila que parou no meio é parada do CAMINHO: o número do passo conta o ramo.
            if (fila.parou) {
              parou = { caminho: i + 1, rotulo, passo: fila.parou.passo + 1, erro: fila.parou.erro, motivo: fila.parou.motivo };
            }
          }
        } catch (err) {
          /**
           * O que entrou FICA, e o galho que falhou vira fato (D4) — mesmo motivo mecânico da
           * fila: exceção vira `{ok:false}` no despachante e o corpo é descartado, então o modelo
           * narraria o contrário do que o aluno tem na tela.
           */
          parou = falhou(i + 1, rotulo, criados.length + 1, err);
        }
        if (parou) break;
      }
      // O passo onde cada caminho junta já existe agora: vira o `para` dele (a seta sai no fim, D3).
      for (const t of trilhas.filter((x) => x.juntaEm && !parou)) {
        const alvo = feitos[t.juntaEm.j].criados[t.juntaEm.m];
        if (!alvo?.id) continue;
        t.para = alvo.id;
        juntas.push(`"${t.rotulo}" junta em "${t.juntaEm.nome}" [${alvo.id}], que o caminho "${trilhas[t.juntaEm.j].rotulo}" já tem: não criei outro`);
      }

      /**
       * A JUNÇÃO (D3), encadeada no fim do primeiro caminho que tem passos e segue em frente. Sem
       * nenhum assim, ela abre da própria decisão pelo primeiro caminho vazio, que ela "consome".
       * Junção direta na tarefa, sem gateway de junção: BPMN válido para caminhos exclusivos.
       */
      const fimDe = (i) => feitos[i].criados.at(-1)?.id ?? null;
      const segue = (t) => t.passos.length && !t.para;
      let depoisCriados = [];
      let base = -1;
      let consumido = -1;
      if (!parou && junta.length) {
        base = trilhas.findIndex((t, i) => segue(t) && fimDe(i));
        try {
          if (base >= 0) {
            const fila = await exec.criar_sequencia({ depoisDe: fimDe(base), passos: junta });
            depoisCriados = fila.criados;
            if (fila.parou) parou = falhou('depois', null, fila.parou.passo, { nome: fila.parou.erro, message: fila.parou.motivo });
          } else {
            consumido = trilhas.findIndex((t) => !t.passos.length && !t.para);
            const ramo = await exec.ramificar({
              decisao: idDaDecisao, tipo: junta[0].tipo, nome: junta[0].nome, rotulo: trilhas[consumido].rotulo, raia: junta[0].raia,
            });
            depoisCriados = [ramo.criado];
            if (junta.length > 1) {
              const fila = await exec.criar_sequencia({ depoisDe: ramo.criado.id, passos: junta.slice(1) });
              depoisCriados.push(...fila.criados);
              if (fila.parou) parou = falhou('depois', null, fila.parou.passo + 1, { nome: fila.parou.erro, message: fila.parou.motivo });
            }
          }
        } catch (err) {
          parou = falhou('depois', null, depoisCriados.length + 1, err);
        }
      }
      const juncao = depoisCriados[0]?.id ?? null;

      // AS SETAS de quem não abriu a junção: o caminho vazio, o fim de cada caminho e a volta.
      if (!parou) {
        for (let i = 0; i < trilhas.length && !parou; i++) {
          const t = trilhas[i];
          if (i === base || i === consumido) continue;
          try {
            if (!t.passos.length && !t.para && !juncao) {
              feitos[i].aberto = true;
              continue;
            }
            if (!t.passos.length) {
              const ramo = await exec.ramificar({ decisao: idDaDecisao, rotulo: t.rotulo, para: t.para ?? juncao });
              feitos[i].ligadoA = ramo.ligou;
            } else {
              const destino = t.para ?? juncao;
              if (destino && fimDe(i)) {
                const seta = await exec.conectar({ de: fimDe(i), para: destino });
                feitos[i].ligadoA = seta.ligou.para;
              }
            }
          } catch (err) {
            parou = falhou(i + 1, t.rotulo, t.passos.length + 1, err);
          }
        }
      }
      if (base >= 0) feitos[base].ligadoA = depoisCriados[0] ?? null;
      if (consumido >= 0) feitos[consumido].ligadoA = depoisCriados[0] ?? null;

      const novosAbertos = feitos.filter((f) => f.aberto).map((f) => ({ decisao: idDaDecisao, rotulo: f.rotulo }));
      /**
       * Volta DIRETO para o passo de antes da decisão, sem nada no meio: quase sempre falta o
       * trabalho de quem corrige ("ajusta e volta para a revisão"). Nas corridas de 04/12 o modelo
       * desenhou "Não → Revisar" sem o "Ajustar" em 2 de 7. É uma sugestão, não recusa: repetir o
       * mesmo passo também existe.
       */
      const antes = new Set(acesso.entradasESaidas(idDaDecisao).entradas.map((c) => c.source?.id).filter(Boolean));
      const voltaSeca = trilhas.map((t, i) => (!t.passos.length && antes.has(feitos[i].ligadoA?.id)
        ? `"${t.rotulo}" volta direto para "${feitos[i].ligadoA.nome || feitos[i].ligadoA.id}" sem nenhum passo no `
          + `meio; se alguém faz algo antes de voltar (ajustar, corrigir), crie esse passo com `
          + `criar_elemento(entre: ["${idDaDecisao}", "${feitos[i].ligadoA.id}"])`
        : null)).filter(Boolean);
      abertos.push(...novosAbertos);
      const quantos = acesso.caminhosDe?.(idDaDecisao) ?? null;
      const ultimo = depoisCriados.at(-1)?.id ?? feitos.findLast((f) => f.criados.length)?.criados.at(-1)?.id ?? idDaDecisao;
      return {
        decisao: gw.criado,
        // O caminho aberto de uma decisão anterior que ESTA decisão recebeu: já está ligado.
        ...(gw.caminhoAbertoLigado ? { caminhoAbertoLigado: gw.caminhoAbertoLigado } : {}),
        ...(gw.juncaoAntes ? { juncaoAntes: gw.juncaoAntes } : {}),
        ...(gw.aindaSoltos ? { aindaSoltos: gw.aindaSoltos, avisoSoltos: gw.avisoSoltos } : {}),
        ...(raiaNaPergunta ? { raiaNaPergunta } : {}),
        caminhos: feitos,
        ...(junta.length ? { depois: depoisCriados } : {}),
        // O que ficou esperando o próximo passo — dito, para o modelo não ligar de novo à mão.
        ...(voltaSeca.length ? {
          voltaSemPasso: voltaSeca.join(' · '),
        } : {}),
        ...(voltas.length ? { voltouAoQueExiste: voltas.join(' · ') } : {}),
        ...(juntas.length ? { juntou: juntas.join(' · ') } : {}),
        ...(novosAbertos.length ? {
          caminhosAbertos: novosAbertos.map((a) => a.rotulo),
          aviso: `o caminho ${novosAbertos.map((a) => `"${a.rotulo}"`).join(' e ')} ficou aberto: liga sozinho, `
            + 'com o rótulo, no próximo passo que você criar',
        } : {}),
        /**
         * Quantos caminhos ela tem AGORA e quantos têm rótulo, lidos do DESENHO — como em
         * `ramificar`. É por aqui que o modelo descobre sozinho que a decisão ficou pela metade,
         * e nada no nosso código decide por ele o que fazer a respeito.
         */
        ...(quantos ? { caminhosDaDecisao: quantos.caminhos, rotulados: quantos.rotulados } : {}),
        parou,
        total: acesso.elementos().filter((e) => e && !e.labelTarget && e.parent).length,
        // O total da decisão inteira. Passa dos 10 que `desfazer` aceita por chamada: a volta sai
        // em duas, e a primeira avisa (`aindaDaParaDesfazer`) — está na declaração do desfazer.
        ...(eventoSemNome() ? { eventoSemNome: eventoSemNome() } : {}),
        ...comSugestao(),
        comandos: Math.max(1, contarComandos() - comandosAntes),
        tela: tela(ultimo, retratoAntes),
      };
    },

    /**
     * ABRE UM CAMINHO DE UMA DECISÃO — o ramo, a ligação e o RÓTULO, numa chamada.
     *
     * ⚠ Nasceu de uma sessão ao vivo do dono (2026-11-17) em que o agente **não conseguiu** abrir
     * o segundo caminho de um gateway. Não foi escolha errada de ferramenta: `depoisDe` num
     * elemento que já tem saída ENCADEIA (entra no meio do primeiro caminho), e essa regra é de
     * propósito. O que faltava era o verbo — e, sem ele, o modelo encadeou, desfez duas vezes e
     * terminou com três elementos soltos no desenho.
     *
     * O rótulo vem JUNTO porque rotular depois exige o id da ligação, e id de ligação é a única
     * coisa do desenho que o aluno nunca diz em voz alta: na mesma sessão o modelo tentou
     * renomear um `Flow_...` que um desfazer já havia matado, e o "Não" foi parar na seta que
     * ENTRA no gateway.
     */
    async ramificar({ decisao, tipo, nome, rotulo, raia, para } = {}) {
      exigirEdicao();
      const comandosAntes = contarComandos();
      const retratoAntes = retrato();

      const alvo = exigirElemento(decisao, 'decisao');
      // Caminho ROTULADO pertence a uma decisão. Em qualquer outro elemento o que o aluno quer é
      // um ramo (criar_elemento com comoRamo), e dizer isso no erro poupa a tentativa seguinte.
      if (!/Gateway$/.test(String(alvo.type))) {
        throw nomeado(
          ERROS_ESCRITA.TIPO_INVALIDO,
          `${nomeDe(alvo) || alvo.id} não é uma decisão; caminho com rótulo só sai de um gateway. `
          + 'Para uma segunda saída em outro elemento, use criar_elemento com comoRamo',
        );
      }
      const marca = typeof rotulo === 'string' ? rotulo.trim() : '';
      if (!marca) {
        throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, 'rotulo é a resposta que leva por este caminho (ex.: Sim, Não)');
      }
      /**
       * A MESMA RESPOSTA DUAS VEZES. "Foi aceita?" com "Não → Ajustar" e o modelo pediu também
       * `ramificar(Não, para: Revisar)` para dizer "e volta para a revisão" (corrida 18 de 04/12): dois
       * "Não" saindo do losango. A volta é de "Ajustar", não da decisão. Pedir o mesmo destino de novo
       * continua valendo (é a seta que já existe).
       */
      /**
       * NOME E PARA JUNTOS: "se faltar, manda as perguntas e volta para a triagem" veio como
       * `ramificar(Sim, nome: Mandar perguntas, para: Fazer triagem)`, e o passo novo sumia: a seta ia
       * direto para a triagem (chamado 11 de 05/12). Com os dois, o caminho cria o passo, e o passo
       * segue para `para`. O mesmo nome nos dois é um passo só: o que já existe, ou um novo.
       */
      let volta = null;
      if (typeof nome === 'string' && nome.trim() && typeof para === 'string' && para.trim()) {
        if (chave(nome) !== chave(para)) { volta = exigirElemento(para.trim(), 'para'); para = ''; } else {
          try { exigirElemento(para.trim(), 'para'); } catch { para = ''; }
        }
      }

      const jaVai = acesso.entradasESaidas(alvo.id).saidas
        .find((f) => String(f.type) === 'bpmn:SequenceFlow' && chave(nomeDe(f)) === chave(marca));
      const pedido = typeof para === 'string' && para.trim() ? exigirElemento(para.trim(), 'para') : null;
      if (jaVai && (!pedido || jaVai.target?.id !== pedido.id)) {
        const onde = jaVai.target;
        throw nomeado(
          ERROS_ESCRITA.JA_EXISTE,
          `"${nomeDe(alvo) || alvo.id}" já tem a resposta "${marca}", que leva a "${nomeDe(onde) || onde?.id}" [${onde?.id}]; `
          + 'duas setas com a mesma resposta não dizem por onde ir. Se depois desse passo o processo volta, '
          + `ligue o passo: conectar(de: "${onde?.id}", para: …). Se a resposta é outra, use outro rótulo`,
        );
      }

      /**
       * CAMINHO QUE NÃO CRIA NADA (D3): "se sim, segue direto", "se não, volta para X". Só a seta
       * rotulada até um elemento que já existe. Sem isto o modelo inventava uma tarefa de enchimento
       * ("Seguir fluxo") ou repetia a tarefa do laço — medido nas corridas do juiz de 2026-12-03.
       */
      if (typeof para === 'string' && para.trim()) {
        const destino = exigirElemento(para.trim(), 'para');
        let seta;
        try {
          seta = setaEntre(alvo, destino) ?? acesso.ligar({ de: alvo, para: destino, rotulo: marca });
        } catch (err) {
          throw nomeado(ERROS_ESCRITA.CONEXAO_INVALIDA, err?.message ?? `${alvo.id} -> ${destino.id}`);
        }
        const ligada = seta ? acesso.porId(seta.id) : null;
        if (!ligada) throw nomeado(ERROS_ESCRITA.CONEXAO_INVALIDA, `${alvo.id} -> ${destino.id}`);
        if (nomeDe(ligada) !== marca) acesso.renomear({ el: ligada, nome: marca });
        let juncaoAntes = null;
        try { juncaoAntes = juntarAntes(destino); } catch { /* sem lugar: a decisão junta */ }
        const quantos = acesso.caminhosDe?.(alvo.id) ?? null;
        return {
          criado: null,
          ligou: resumir(destino),
          decisao: resumir(alvo),
          caminho: { id: (setaEntre(alvo, destino) ?? ligada).id, rotulo: marca },
          ...(juncaoAntes ? { juncaoAntes } : {}),
          ...(quantos ? { caminhosDaDecisao: quantos.caminhos, rotulados: quantos.rotulados } : {}),
          ...(eventoSemNome() ? { eventoSemNome: eventoSemNome() } : {}),
          ...comSugestao(),
        comandos: Math.max(1, contarComandos() - comandosAntes),
          tela: tela(destino.id, retratoAntes),
        };
      }

      const tipoBpmn = resolverTipo(tipo);
      const rotuloDoRamo = typeof nome === 'string' ? nome.trim() : '';
      const faixa = exigirRaia(raia);

      let criado;
      let ligacao;
      try {
        ({ novo: criado, ligacao } = acesso.ramificar({
          decisao: alvo, tipo: tipoBpmn, nome: rotuloDoRamo, rotulo: marca, raia: faixa,
        }));
      } catch (err) {
        if (!/sem_lugar_para_criar/.test(err?.message ?? '')) throw err;
        throw nomeado(ERROS_ESCRITA.SEM_LUGAR, `não cabe um ${tipoCurto(tipoBpmn)} como caminho de ${alvo.id}`);
      }

      // Leitura de volta: é o registro que diz se existe, não a chamada que não deu erro.
      const confirmado = acesso.porId(criado?.id);
      if (!confirmado) throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'o caminho não apareceu no registro');
      if (rotuloDoRamo && nomeDe(confirmado) !== rotuloDoRamo) {
        acesso.renomear({ el: confirmado, nome: rotuloDoRamo });
      }
      // E o rótulo do CAMINHO, conferido no desenho e não na chamada que o pediu.
      const noDesenho = ligacao ? acesso.porId(ligacao.id) : null;
      if (!noDesenho) throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'o caminho nasceu sem ligação com a decisão');
      if (nomeDe(noDesenho) !== marca) {
        acesso.renomear({ el: noDesenho, nome: marca });
      }
      if (nomeDe(acesso.porId(noDesenho.id)) !== marca) {
        throw nomeado(ERROS_ESCRITA.NAO_MUDOU, `o caminho ficou sem o rótulo "${marca}"`);
      }
      if (volta) {
        try {
          setaEntre(confirmado, volta) ?? acesso.ligar({ de: confirmado, para: volta });
        } catch (err) {
          throw nomeado(ERROS_ESCRITA.CONEXAO_INVALIDA, err?.message ?? `${confirmado.id} -> ${volta.id}`);
        }
      }
      let juncaoAntes = null;
      try { juncaoAntes = volta ? juntarAntes(volta) : null; } catch { /* sem lugar: a decisão junta */ }

      const quantos = acesso.caminhosDe?.(alvo.id) ?? null;
      return {
        criado: resumir(confirmado),
        ...(volta ? { depoisVaiPara: resumir(volta) } : {}),
        ...(juncaoAntes ? { juncaoAntes } : {}),
        decisao: resumir(alvo),
        caminho: { id: noDesenho.id, rotulo: marca },
        // Quantos caminhos a decisão tem AGORA, e quantos têm rótulo: é por aqui que o modelo
        // descobre sozinho que ela ainda está pela metade (nada no código decide por ele).
        ...(quantos ? { caminhosDaDecisao: quantos.caminhos, rotulados: quantos.rotulados } : {}),
        ...(eventoSemNome() ? { eventoSemNome: eventoSemNome() } : {}),
        ...comSugestao(),
        comandos: Math.max(1, contarComandos() - comandosAntes),
        tela: tela(confirmado.id, retratoAntes),
        fatos: fatos(confirmado.id, retratoAntes),
      };
    },

    /**
     * Liga dois elementos. **Não reimplementa as regras do BPMN**: manda o `modeling` conectar e
     * LÊ o tipo que nasceu.
     *
     * É isso que faz a pergunta "liga a tarefa do cliente na do restaurante" responder certo: em
     * pools diferentes o bpmn-js cria um `MessageFlow`, não um `SequenceFlow`, e o retorno diz
     * qual foi — o agente narra a diferença porque ela está no fato, não num `if` nosso.
     */
    async conectar({ de, para } = {}) {
      exigirEdicao();
      const retratoAntes = retrato();
      const comandosAntes = contarComandos();
      const origem = exigirElemento(de, 'de');
      const destino = exigirElemento(para, 'para');

      const ja = setaEntre(origem, destino);
      if (ja) {
        return {
          ligou: { de: resumir(origem), para: resumir(destino) },
          jaExistia: true,
          id: ja.id,
          aviso: 'essa seta já existia (o caminho aberto liga sozinho): nada novo foi desenhado',
          tela: tela(destino.id, retratoAntes),
        };
      }

      let conexao;
      try {
        conexao = acesso.ligar({ de: origem, para: destino });
      } catch (err) {
        throw nomeado(ERROS_ESCRITA.CONEXAO_INVALIDA, err?.message ?? `${de} -> ${para}`);
      }
      if (!conexao || !acesso.porId(conexao.id)) {
        // O bpmn-js recusa silenciosamente o que as regras proíbem. Silêncio virando `{ok:true}`
        // faria o agente afirmar uma ligação que não existe no desenho.
        throw nomeado(ERROS_ESCRITA.CONEXAO_INVALIDA, `${de} -> ${para}`);
      }
      /**
       * Ligar À MÃO a decisão que tem caminho aberto É esse caminho: a seta leva a resposta. Na
       * corrida por voz de 04/12, "Não → Implementar" ligado assim saiu sem resposta escrita.
       */
      const aberto = abertos.findIndex((a) => a.decisao === origem.id);
      let resposta = null;
      if (aberto >= 0) {
        resposta = abertos.splice(aberto, 1)[0].rotulo;
        if (!nomeDe(conexao)) acesso.renomear({ el: conexao, nome: resposta });
      }

      const volta = String(conexao.type) === 'bpmn:SequenceFlow' ? voltaLonga(origem, destino) : null;
      const semResposta = resposta ? null : semRespostaDe(origem, destino);
      /**
       * TAREFA COM DUAS SAÍDAS é paralelo no BPMN: as duas acontecem. No chamado 8 de 05/12 o modelo
       * ligou "Rodar pré-validador" de volta a "Montar repositório" e direto a "Revisar", ao lado da
       * decisão que já fazia essa escolha, e o desenho passou a dizer que tudo acontecia junto.
       */
      const irmas = String(conexao.type) !== 'bpmn:SequenceFlow' || /Gateway$/.test(String(origem.type)) ? []
        : (origem.outgoing ?? []).filter((c) => c !== conexao && String(c?.type) === 'bpmn:SequenceFlow');
      /**
       * O FIM DA FILA que já saía daqui: "Abrir → Acrescentar" e o modelo ligava "Abrir → Implementar",
       * desfazia e ligava de novo, oito vezes (corrida 43 de 05/12). O aviso agora diz de onde a seta
       * sai, com o id: o último passo dessa fila, que ainda não leva a lugar nenhum.
       */
      const sequencia = (n) => (n?.outgoing ?? []).filter((f) => String(f?.type) === 'bpmn:SequenceFlow');
      let fimDaFila = irmas[0]?.target;
      for (const vistos = new Set(); fimDaFila && !vistos.has(fimDaFila.id) && sequencia(fimDaFila).length === 1
        && !/Gateway$/.test(String(fimDaFila.type));) { vistos.add(fimDaFila.id); fimDaFila = sequencia(fimDaFila)[0].target; }
      const deOnde = fimDaFila && fimDaFila !== destino && !sequencia(fimDaFila).length && !/EndEvent/.test(String(fimDaFila.type))
        ? ` e ligar do fim dessa fila: conectar(de: "${fimDaFila.id}", para: "${destino.id}")` : '';
      const paralelo = irmas.length
        ? `"${nomeDe(origem) || origem.id}" já saía para ${irmas.map((c) => `"${nomeDe(c.target) || c.target?.id}"`).join(', ')}: `
          + 'com esta seta, as saídas acontecem TODAS, ao mesmo tempo. Se é uma escolha, a seta sai da decisão; '
          + `se foi engano, desfazer${deOnde}`
        : null;
      let juncaoAntes = null;
      try { juncaoAntes = juntarAntes(destino); } catch { /* sem lugar: a decisão junta */ }
      return {
        ligou: { de: resumir(origem), para: resumir(destino) },
        ...(resposta ? { resposta } : {}),
        ...(paralelo ? { paralelo } : {}),
        ...(juncaoAntes ? { juncaoAntes } : {}),
        ...(volta ? { voltaLonga: volta } : {}),
        ...(semResposta ? { semResposta } : {}),
        // `SequenceFlow` ou `MessageFlow`: quem decidiu foi a regra do BPMN dentro do bpmn-js.
        tipoDaLigacao: tipoCurto(conexao.type),
        id: (juncaoAntes && setaEntre(origem, destino) || conexao).id,
        // Com a junção, ligar deixa de ser UM comando: desfazer um so' deixava o desenho pela
        // metade, e o modelo desfez oito vezes atrás do estado de antes (corrida 49 de 06/12).
        comandos: Math.max(1, contarComandos() - comandosAntes),
        tela: tela(destino.id, retratoAntes),
      };
    },

    /**
     * Cria um POOL (participante) — a caixa que representa quem executa o processo.
     *
     * ⚠ O primeiro pool de um diagrama plano REESTRUTURA o desenho: o bpmn-js troca a raiz de
     * `bpmn:Process` para `bpmn:Collaboration` e move todo o conteúdo para dentro do pool novo.
     * É exatamente o que acontece quando o aluno arrasta um pool da paleta, mas é grande o
     * bastante para o resultado DIZER que aconteceu (`virouColaboracao`, `adotou`) — senão o
     * agente narraria "criei um pool" e o aluno veria o diagrama inteiro mudar de lugar sem
     * explicação. Um `Ctrl+Z` desfaz tudo junto (os comandos ficam aninhados num só).
     */
    async criar_pool({ nome } = {}) {
      exigirEdicao();
      const retratoAntes = retrato();
      const poolsAntes = acesso.pools().length;

      const rotulo = typeof nome === 'string' ? nome.trim() : '';
      // Gêmeo de pool: numa corrida do juiz (2026-12-03) o modelo pediu o mesmo pool duas vezes.
      const gemeo = rotulo && acesso.pools().find((p) => chave(nomeDe(p)) === chave(rotulo));
      if (gemeo) {
        throw nomeado(
          ERROS_ESCRITA.JA_EXISTE,
          `já existe o pool "${nomeDe(gemeo)}" [${gemeo.id}] — não criei outro; use este id para as raias dele`,
        );
      }
      let criado;
      try {
        criado = acesso.criarPool({ nome: rotulo });
      } catch (err) {
        if (!/sem_lugar_para_criar/.test(err?.message ?? '')) throw err;
        // A raiz recusou o participante: é o caso do diagrama que não é processo nem colaboração.
        throw nomeado(ERROS_ESCRITA.SEM_LUGAR, 'este diagrama não recebe um pool');
      }

      const confirmado = acesso.porId(criado?.id);
      if (!confirmado) throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'o pool não apareceu no registro');

      // Reserva, como em `criar_elemento`: o nome ja deve ter nascido com o pool.
      if (rotulo && nomeDe(acesso.porId(confirmado.id)) !== rotulo) {
        acesso.renomear({ el: confirmado, nome: rotulo });
      }
      if (rotulo && nomeDe(acesso.porId(confirmado.id)) !== rotulo) {
        throw nomeado(ERROS_ESCRITA.NAO_MUDOU, `o pool nasceu sem o nome "${rotulo}"`);
      }

      return {
        criado: resumir(acesso.porId(confirmado.id)),
        totalDePools: acesso.pools().length,
        poolsAntes,
        // A raiz virar colaboração e o pool adotar o desenho são fatos do DESENHO: saem da leitura,
        // que conta forma e não conexão (o bpmn-js leva as setas junto).
        tela: tela(confirmado.id, retratoAntes),
        fatos: fatos(confirmado.id, retratoAntes),
      };
    },

    /**
     * Cria uma RAIA dentro de um pool — a faixa de quem faz cada parte.
     *
     * Sem `dentroDe`, usa o único pool do diagrama; com mais de um, RECUSA e devolve os nomes,
     * como `criar_elemento` faz. Adivinhar o pool colocaria o papel novo na organização errada.
     *
     * ⚠ Diagrama plano não tem onde pôr raia: a recusa diz isso com o próximo passo no texto
     * (criar um pool primeiro), porque é um fato que o modelo consegue resolver sozinho.
     */
    /** 7.4: a ordem das raias que o aluno aceitou (a sugestão vem do resultado de quem cria). */
    async ordenar_raias({ ordem } = {}) {
      exigirEdicao();
      const pedidas = (Array.isArray(ordem) ? ordem : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => exigirRaia(x.trim()));
      const pool = pedidas[0]?.parent;
      const todas = pool ? acesso.raiasDe(pool) : [];
      if (pedidas.length < 2 || pedidas.some((r) => r.parent !== pool) || new Set(pedidas.map((r) => r.id)).size !== todas.length) {
        throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, `ordem pede TODAS as raias do pool, cada uma uma vez, de cima para baixo${
          todas.length ? `: ${todas.map((r) => `"${nomeDe(r) || r.id}" (${r.id})`).join(', ')}` : ''}`);
      }
      const antes = contarComandos();
      const planos = acesso.ordenarRaias({ pool, ordem: pedidas });
      if (!planos.some((q) => q.dy)) throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'as raias já estão nessa ordem');
      return { ordem: pedidas.map(resumir), andaram: planos.filter((q) => q.dy).length, comandos: Math.max(1, contarComandos() - antes) };
    },

    async criar_raia({ nome, dentroDe, onde } = {}) {
      exigirEdicao();
      const retratoAntes = retrato();
      const lugar = String(onde ?? 'abaixo').toLowerCase();
      if (!['abaixo', 'acima'].includes(lugar)) {
        throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, `onde ${onde} (use: abaixo, acima)`);
      }

      let alvo = dentroDe ? exigirElemento(dentroDe, 'dentroDe') : null;
      if (alvo && !['bpmn:Participant', 'bpmn:Lane'].includes(String(alvo.type))) {
        throw nomeado(ERROS_ESCRITA.SEM_LUGAR, `${alvo.id} não é um pool nem uma raia`);
      }
      if (!alvo) {
        const pools = acesso.pools();
        if (!pools.length) {
          throw nomeado(
            ERROS_ESCRITA.SEM_LUGAR,
            'este diagrama não tem pool; crie um pool primeiro e depois as raias dele',
          );
        }
        if (pools.length > 1) {
          const nomes = pools.map((p) => {
            const r = resumir(p);
            return r.nome ? `"${r.nome}" (${r.id})` : r.id;
          }).join(', ');
          throw nomeado(
            ERROS_ESCRITA.SEM_LUGAR,
            `há mais de um pool — diga em qual com dentroDe: ${nomes}`,
            pools.map(resumir),
          );
        }
        [alvo] = pools;
      }

      const rotulo = typeof nome === 'string' ? nome.trim() : '';
      const raiasAntes = acesso.raiasDe(alvo).length;
      // A MESMA raia pedida de novo (corrida 6 de 04/12: "Claude" duas vezes, uma vazia no desenho).
      const igual = rotulo ? acesso.raiasDe(alvo).find((r) => chave(nomeDe(r)) === chave(rotulo)) : null;
      if (igual) {
        return {
          criada: resumir(igual), em: resumir(alvo), jaExistia: true, raiasAgora: raiasAntes, raiasAntes,
          aviso: `a raia "${nomeDe(igual)}" já existe aqui [${igual.id}]: não criei outra`,
        };
      }
      /**
       * RAIA SEM ÓRFÃ (D5 de `draw-the-process-as-it-was-described`).
       *
       * O primeiro `addLane` num pool sem raias cria DUAS faixas, e o pedido seguinte somava uma
       * terceira: "três raias: Pessoa, Claude e Tech lead" virava quatro, uma sem nome, com o
       * início dentro dela (juiz da descrição livre, 2026-12-03). Então: o primeiro nome vai para
       * a faixa que ADOTOU o conteúdo, e o pedido seguinte nomeia a que sobrou em vez de criar.
       *
       * ponytail: nomear a órfã ignora `onde` — ela já está desenhada onde o bpmn-js a pôs.
       */
      const orfa = rotulo ? acesso.raiasDe(alvo).find((r) => !nomeDe(r)) : null;
      let nova = orfa;
      if (!nova) {
        try {
          nova = acesso.criarRaia({ alvo, onde: lugar });
        } catch (err) {
          if (/nada_mudou/.test(err?.message ?? '')) {
            throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'o bpmn-js não devolveu a raia nova');
          }
          throw err;
        }
      }

      let confirmada = acesso.porId(nova?.id);
      if (!confirmada || String(confirmada.type) !== 'bpmn:Lane') {
        throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'a raia não apareceu no registro');
      }
      if (!orfa && raiasAntes === 0 && rotulo) {
        confirmada = acesso.raiasDe(alvo).find((r) => r !== confirmada && !nomeDe(r)) ?? confirmada;
      }

      if (rotulo) {
        acesso.renomear({ el: confirmada, nome: rotulo });
        if (nomeDe(acesso.porId(confirmada.id)) !== rotulo) {
          throw nomeado(ERROS_ESCRITA.NAO_MUDOU, `a raia nasceu sem o nome "${rotulo}"`);
        }
      }

      return {
        criada: resumir(acesso.porId(confirmada.id)),
        em: resumir(alvo),
        onde: lugar,
        raiasAgora: acesso.raiasDe(alvo).length,
        raiasAntes,
        // As DUAS faixas do primeiro pedido (o `addLane` cria a do que já estava lá) são o
        // desenho mudando: quem conta isso é a leitura.
        tela: tela(confirmada.id, retratoAntes),
        fatos: fatos(confirmada.id, retratoAntes),
      };
    },

    /**
     * MOVE um elemento. O verbo que faltava: até 2026-11-14 o agente conseguia criar e remover,
     * e quando o aluno dizia "tira esse e põe na linha de cima" ele só conseguia a metade
     * destrutiva do pedido (trilha T14).
     *
     * Dois pedidos, um verbo:
     *  - `dentroDe` = o container de destino (raia, pool, subprocesso): "põe na raia do caixa".
     *  - `direcao` + `passos` = deslocamento relativo: "um pouco para a direita".
     *
     * O resultado traz a caixa de antes e a de depois. É isso que separa "mandei mover" de
     * "moveu": `alignElements` e `moveElements` podem não fazer nada, e silêncio virando sucesso
     * é a mentira mais fácil deste instrumento.
     */
    async mover({ id, direcao, passos, dentroDe, entre } = {}) {
      exigirEdicao();
      const retratoAntes = retrato();
      const el = exigirElemento(id);
      const dentro = dentroDe ? exigirElemento(dentroDe, 'dentroDe') : null;

      /**
       * MOVER PARA O MEIO DE UM FLUXO — com o elemento que JÁ EXISTE.
       *
       * ⚠ Sem isto, "põe o conferir estoque entre o início e o select a pizza" só tinha um verbo
       * capaz de entrar num fluxo: `criar_elemento`. O modelo usava esse, e o aluno ficava com
       * duas tarefas iguais (dois gêmeos em 2026-11-15). Aqui ele reposiciona o que existe.
       */
      const nomesEntre = Array.isArray(entre) ? entre.filter((x) => typeof x === 'string' && x.trim()) : [];
      if (entre !== undefined && nomesEntre.length !== 2) {
        throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, 'entre pede exatamente dois ids, na ordem do fluxo');
      }
      if (nomesEntre.length === 2) {
        const anterior = exigirElemento(nomesEntre[0], 'entre[0]');
        const seguinte = exigirElemento(nomesEntre[1], 'entre[1]');
        const fluxo = acesso.fluxoEntre(anterior, seguinte);
        if (!fluxo) {
          throw nomeado(
            ERROS_ESCRITA.SEM_LUGAR,
            `não há fluxo de ${anterior.id} para ${seguinte.id}; ligue os dois antes`,
          );
        }
        let religado;
        try {
          religado = acesso.moverParaOMeio({ el, fluxo });
        } catch (err) {
          if (!/sem_lugar_para_mover/.test(err?.message ?? '')) throw err;
          throw nomeado(ERROS_ESCRITA.SEM_LUGAR, `${el.id} não pode entrar neste fluxo`);
        }
        const { entradas, saidas } = acesso.entradasESaidas(el.id);
        const entrou = entradas.some((c) => c.source?.id === anterior.id)
          && saidas.some((c) => c.target?.id === seguinte.id);
        if (!entrou) throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'o elemento não ficou no meio do caminho');
        return {
          movido: resumir(el),
          inseridoEntre: { de: resumir(anterior), para: resumir(seguinte) },
          religado,
          tela: tela(el.id, retratoAntes),
          fatos: fatos(el.id, retratoAntes),
        };
      }

      if (!dentro && !direcao) {
        throw nomeado(
          ERROS_ESCRITA.TIPO_INVALIDO,
          `diga para onde: direcao (${DIRECOES_MOVER.join(', ')}), dentroDe (id do pool/raia) `
          + 'ou entre (dois ids, para pô-lo no meio do caminho)',
        );
      }

      let r;
      try {
        r = acesso.mover({ el, dentro, direcao, passos });
      } catch (err) {
        const m = err?.message ?? '';
        if (/direcao_invalida/.test(m)) {
          throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, `direcao ${direcao} (use: ${DIRECOES_MOVER.join(', ')})`);
        }
        if (/sem_lugar_para_mover/.test(m)) {
          throw nomeado(
            ERROS_ESCRITA.SEM_LUGAR,
            dentro ? `${dentro.id} não recebe este elemento` : 'o desenho não permite mover para lá',
          );
        }
        // Elemento sem geometria é elemento que não está desenhado (rótulo solto, fluxo sem
        // waypoint): não existe "mover" para ele, e dizer isso é melhor que estourar sem nome.
        if (/sem_geometria/.test(m)) throw nomeado(ERROS_ESCRITA.NAO_ENCONTRADO, `${id} não está desenhado`);
        throw err;
      }

      const { antes, depois } = r ?? {};
      if (!depois || (antes.x === depois.x && antes.y === depois.y)) {
        throw nomeado(ERROS_ESCRITA.NAO_MUDOU, `${id} não saiu do lugar`);
      }
      return {
        movido: resumir(acesso.porId(id)),
        andou: { x: depois.x - antes.x, y: depois.y - antes.y },
        dentroDe: dentro ? resumir(dentro) : null,
        tela: tela(id, retratoAntes),
      };
    },

    /**
     * Alinha dois ou mais elementos na MESMA LINHA ou na mesma coluna.
     *
     * É o conserto do que já está torto — e o pedido literal do aluno quando a cadeia sai em
     * escadinha ("não tá na mesma linha e parece que são duas coisas diferentes"). Quem calcula a
     * altura comum é o `alignElements` do bpmn-js, o mesmo do menu de alinhamento.
     *
     * Já estar alinhado NÃO é erro: `trigger` não faz nada e a leitura de volta confirma que os
     * centros coincidem. Portão que reprova a resposta certa ensina a ignorar portão.
     */
    async alinhar({ ids, eixo } = {}) {
      exigirEdicao();
      const retratoAntes = retrato();
      const lista = Array.isArray(ids) ? ids.filter((x) => typeof x === 'string' && x.trim()) : [];
      if (lista.length < 2) throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, 'alinhar pede pelo menos dois ids');
      const tipo = EIXOS[String(eixo ?? '').toLowerCase()];
      if (!tipo) throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, `eixo ${eixo} (use: ${EIXOS_ALINHAR.join(', ')})`);
      const els = lista.map((x) => exigirElemento(x));

      let r;
      try {
        r = acesso.alinhar({ els, tipo });
      } catch (err) {
        if (/sem_alinhador/.test(err?.message ?? '')) {
          throw nomeado(ERROS_ESCRITA.NAO_EDITAVEL, 'esta página não tem o alinhamento do bpmn-js');
        }
        throw err;
      }

      const meio = (c) => (tipo === 'middle' ? c.y + c.h / 2 : c.x + c.w / 2);
      const centros = (r?.depois ?? []).map((d) => (d.caixa ? Math.round(meio(d.caixa)) : null));
      if (!centros.length || centros.some((v) => v === null)) {
        throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'não consegui medir os elementos depois de alinhar');
      }
      // Um pixel de folga: o bpmn-js arredonda a geometria para a grade.
      if (centros.some((v) => Math.abs(v - centros[0]) > 1)) {
        /**
         * ⚠ "Os elementos seguem fora de linha" é verdade e não ensina nada — e a causa mais
         * comum tem nome: eles estão em RAIAS (ou pools) diferentes, e uma forma não sai da raia
         * dela só porque alguém pediu alinhamento. O dono tentou quatro de uma vez e levou um
         * "me dê dois" do agente, que é o que sobra quando o erro não diz o motivo.
         */
        const faixas = new Set(els.map((e) => e?.parent?.id ?? '?'));
        if (faixas.size > 1) {
          throw nomeado(
            ERROS_ESCRITA.NAO_MUDOU,
            `${els.length} elementos em ${faixas.size} faixas diferentes (raia ou pool): alinhe os `
            + 'que estiverem na MESMA faixa, ou mova um deles antes com a ferramenta mover',
          );
        }
        throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'os elementos seguem fora de linha');
      }
      return {
        alinhados: els.map(resumir),
        eixo,
        em: centros[0],
        // Quantas setas foram redesenhadas junto: é o que separa "alinhou" de "alinhou e ficou bom".
        setasEndireitadas: r?.endireitadas ?? 0,
        separados: r?.separados ?? 0,
        tela: tela(lista[0], retratoAntes),
      };
    },

    /**
     * Troca o TIPO de um elemento sem desmontar o processo em volta.
     *
     * "Isso devia ser um gateway exclusivo" era, até aqui, apagar e recriar — o que levava
     * embora as ligações que o aluno desenhou. O `bpmnReplace` do bpmn-js copia nome e
     * propriedades e RELIGA os fluxos.
     *
     * ⚠ O id MUDA. O resultado devolve o novo, e o modelo precisa usá-lo nos pedidos seguintes.
     */
    async trocar_tipo({ id, tipo } = {}) {
      exigirEdicao();
      const retratoAntes = retrato();
      const el = exigirElemento(id);
      const tipoBpmn = resolverTipo(tipo);
      const de = resumir(el);
      if (el.type === tipoBpmn) {
        throw nomeado(ERROS_ESCRITA.NAO_MUDOU, `${id} já é um ${tipoCurto(tipoBpmn)}`);
      }

      let novo;
      try {
        novo = acesso.trocarTipo({ el, tipo: tipoBpmn });
      } catch (err) {
        if (/sem_substituidor/.test(err?.message ?? '')) {
          throw nomeado(ERROS_ESCRITA.NAO_EDITAVEL, 'esta página não tem a troca de tipo do bpmn-js');
        }
        throw err;
      }

      const confirmado = acesso.porId(novo?.id);
      if (!confirmado || confirmado.type !== tipoBpmn) {
        throw nomeado(ERROS_ESCRITA.NAO_MUDOU, `${id} continua sendo um ${de.tipo}`);
      }
      const { entradas, saidas } = acesso.entradasESaidas(confirmado.id);
      return {
        de,
        para: resumir(confirmado),
        // O id novo é a parte que o modelo PRECISA guardar: o antigo não existe mais.
        idNovo: confirmado.id,
        ligacoesPreservadas: entradas.length + saidas.length,
        tela: tela(confirmado.id, retratoAntes),
      };
    },

    /**
     * DESFAZ o último comando do diagrama — a mesma pilha do `Ctrl+Z` do aluno.
     *
     * Existe porque em voz as mãos dele não estão no teclado: "desfaz isso" é uma frase, não um
     * atalho. E é honesto sobre o alcance: a pilha é UMA, então o último comando pode ter sido
     * dele. O resultado diz o que saiu e o que voltou, para o agente contar em vez de afirmar.
     */
    async desfazer({ quantos } = {}) {
      exigirEdicao();
      const retratoAntes = retrato();
      const idsDe = () => acesso.elementos().filter((e) => e && !e.labelTarget && e.parent).map((e) => e.id);
      const antes = idsDe();

      let r;
      try {
        r = acesso.desfazer({ quantos: quantos ?? 1 });
      } catch (err) {
        const m = err?.message ?? '';
        // Pilha vazia NÃO é falha nossa: é um fato que o agente precisa contar ao aluno.
        if (/nada_para_desfazer/.test(m)) throw nomeado(ERROS_ESCRITA.NAO_MUDOU, 'não há nada para desfazer');
        if (/sem_pilha/.test(m)) throw nomeado(ERROS_ESCRITA.NAO_EDITAVEL, 'esta página não tem histórico de comandos');
        throw err;
      }

      const depois = idsDe();
      return {
        desfeito: true,
        // Quantos comandos voltaram DE FATO. Pedir mais do que a pilha tem nao e erro — e o
        // numero daqui e o que o agente conta ao aluno, em vez do que ele pediu.
        desfeitos: r?.desfeitos ?? 1,
        pedidos: r?.pedidos ?? 1,
        // Mudança de nome, de cor ou de posição não muda id nenhum: as duas listas vêm vazias e
        // isso não é erro. O que prova o desfazer é a pilha ter aceitado (`canUndo` antes).
        sairamDoDiagrama: antes.filter((id) => !depois.includes(id)),
        voltaramAoDiagrama: depois.filter((id) => !antes.includes(id)),
        total: depois.length,
        aindaDaParaDesfazer: r?.aindaDaParaDesfazer ?? null,
        tela: tela(null, retratoAntes),
      };
    },

    /**
     * Pinta elementos para o aluno ACHAR o que está sendo explicado — o gargalo da simulação, os
     * três passos de um caminho, o que ele pediu para revisar.
     *
     * Cor é de uma lista fechada: cor livre vinda do modelo produz fundo ilegível, e quem perde a
     * leitura do próprio diagrama é ele. `nenhuma` limpa.
     */
    async destacar({ ids, cor } = {}) {
      exigirEdicao();
      const retratoAntes = retrato();
      const lista = Array.isArray(ids) ? ids.filter((x) => typeof x === 'string' && x.trim()) : [];
      if (!lista.length) throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, 'destacar pede pelo menos um id');
      const chave = String(cor ?? '').toLowerCase();
      const cores = CORES[chave];
      if (!cores) throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, `cor ${cor} (use: ${CORES_DESTAQUE.join(', ')})`);
      const els = lista.map((x) => exigirElemento(x));

      acesso.destacar({ els, cores });

      // Leitura de volta no DI: é lá que a cor fica, e é de lá que o desenho a lê.
      const esperado = (cores.fill ?? '').toLowerCase();
      const pintados = els.map((el) => ({ id: el.id, ...acesso.corDe(el.id) }));
      const confere = pintados.every((p) => String(p.fundo ?? '').toLowerCase() === esperado);
      if (!confere) throw nomeado(ERROS_ESCRITA.NAO_MUDOU, `a cor não ficou em ${pintados.map((p) => p.id).join(', ')}`);
      return { destacados: els.map(resumir), cor: chave, tela: tela(lista[0], retratoAntes) };
    },

    /**
     * Troca o nome de um elemento. `modeling.updateLabel` — desfazível como qualquer comando.
     *
     * ⚠ Serve para FLUXO também, e esse é o uso que o aluno não imagina estar pedindo: o rótulo
     * da seta que sai de um gateway é a CONDIÇÃO do caminho ("se aprovado", "se faltar item").
     */
    async renomear({ id, nome } = {}) {
      exigirEdicao();
      const retratoAntes = retrato();
      const el = exigirElemento(id);
      const antes = nomeDe(el);
      const novo = typeof nome === 'string' ? nome.trim() : '';
      if (!novo) throw nomeado(ERROS_ESCRITA.TIPO_INVALIDO, 'nome vazio');

      acesso.renomear({ el, nome: novo });

      const depois = nomeDe(acesso.porId(id));
      if (depois !== novo) throw nomeado(ERROS_ESCRITA.NAO_MUDOU, `nome segue "${depois ?? ''}"`);
      return { id, de: antes, para: depois, tela: tela(id, retratoAntes) };
    },

    /**
     * Remove um elemento — **só depois do aluno confirmar na interface** (tarefa 3.4).
     *
     * A confirmação carrega a versão do diagrama. Se o desenho mudou entre o pedido do modelo e
     * o clique, recusa: o `id` de então pode ser outro elemento agora, e apagar o errado por
     * causa de meio segundo de diferença é o pior defeito possível aqui (H14).
     */
    /**
     * COMEÇAR UM PROCESSO DO ZERO — apaga o desenho inteiro, então passa pelo PORTÃO.
     *
     * ⚠ Pedido do dono vendo o produto no ar (2026-11-17): *"eu estou olhando para um processo,
     * mas eu quero fazer um do zero"*. Até aqui a única saída era apagar elemento por elemento —
     * que o agente faz, e gasta um turno por forma.
     *
     * Quem troca o diagrama é a PÁGINA: autosave, trilha e a tira do que está aberto não são do
     * bpmn-js. O agente pede, a página faz, e o resultado volta para ele contar.
     *
     * ⚠ MESMO fluxo de confirmação do `remover`, e pela mesma razão: destrutivo pede resposta do
     * aluno. Nada aqui lê o texto dele — é ordem, nunca palavra-chave (§III).
     */
    async comecar_do_zero() {
      exigirEdicao();
      if (typeof comecarDoZero !== 'function') {
        throw nomeado(ERROS_ESCRITA.NAO_EDITAVEL, 'esta p\u00e1gina n\u00e3o troca o diagrama');
      }
      if (typeof pedirConfirmacao !== 'function') {
        throw nomeado(ERROS_ESCRITA.NAO_EDITAVEL, 'sem confirma\u00e7\u00e3o na interface');
      }
      const retratoAntes = retrato();
      const formasAntes = retratoAntes?.formas ?? null;
      const alvo = { id: 'diagrama', tipo: 'Diagrama', nome: 'o desenho inteiro' };
      const versao = assinaturaDoDiagrama(acesso.elementos());

      const acao = portoes.comecar_do_zero;
      const autorizado = portaoAberto(acao) || await pedirConfirmacao({ acao, alvo, versao });
      if (!autorizado) {
        // Recusa \u00e9 FATO que volta ao modelo: sem isso ele narra a folha limpa como feita.
        return { comecou: false, recusadoPeloAluno: true, formasAntes };
      }

      // `jaConfirmado`: o port\u00e3o J\u00c1 foi a confirma\u00e7\u00e3o, e perguntar de novo na tela cobraria duas
      // vezes a mesma decis\u00e3o do aluno.
      const feito = await comecarDoZero({ jaConfirmado: true });
      const depois = retrato();
      return {
        comecou: Boolean(feito?.feito ?? true),
        formasAntes,
        formasAgora: depois?.formas ?? null,
        // O aluno precisa saber o que aconteceu com o anterior, e a resposta honesta \u00e9 esta.
        oAnteriorSaiu: true,
        tela: tela(null, retratoAntes),
      };
    },

    async remover({ id } = {}) {
      exigirEdicao();
      const retratoAntes = retrato();
      const el = exigirElemento(id);
      const alvo = resumir(el);

      if (typeof pedirConfirmacao !== 'function') {
        // Sem quem perguntar, não remove. Fail-closed vale especialmente para o destrutivo.
        throw nomeado(ERROS_ESCRITA.NAO_EDITAVEL, 'sem confirmação na interface');
      }

      const versao = assinaturaDoDiagrama(acesso.elementos());
      /**
       * O aluno já respondeu FALANDO (ou digitando) depois da pergunta? Então não se pergunta de
       * novo com um botão: ele acabou de responder. Em voz, as mãos dele não estão no teclado, e
       * exigir o clique era quebrar a conversa no único momento em que o agente precisa da pessoa.
       *
       * O diálogo continua para quem não respondeu — e a assinatura do diagrama (H14) é conferida
       * nos dois caminhos, logo abaixo.
       */
      const acao = portoes.remover;
      const autorizado = portaoAberto(acao) || await pedirConfirmacao({ acao, alvo, versao });
      if (!autorizado) {
        // Recusa é FATO que volta ao modelo. Sem isso ele narra a remoção como feita.
        return { removido: false, recusadoPeloAluno: true, alvo };
      }
      if (assinaturaDoDiagrama(acesso.elementos()) !== versao) {
        throw nomeado(ERROS_ESCRITA.DIAGRAMA_MUDOU, `${id} pode não ser mais o mesmo elemento`);
      }

      acesso.remover({ el });

      if (acesso.porId(id)) throw nomeado(ERROS_ESCRITA.NAO_MUDOU, `${id} continua no diagrama`);
      return {
        removido: true,
        alvo,
        total: acesso.elementos().filter((e) => e && !e.labelTarget && e.parent).length,
        tela: tela(null, retratoAntes),
      };
    },
  };

  // ponytail: conta chamadas em curso; o despachante roda uma ferramenta por vez.
  for (const [nome, f] of Object.entries(exec)) {
    exec[nome] = async (...a) => { fundo++; try { return await f(...a); } finally { fundo--; } };
  }
  return exec;
}
