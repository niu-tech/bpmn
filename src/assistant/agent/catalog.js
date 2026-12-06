// Catálogo de ferramentas: o que o modelo pode CHAMAR, declarado num lugar só.
//
// Por que existe: a declaração que vai no `setup` e a política que o despachante consulta têm de
// nascer da mesma lista. Duas listas divergem no primeiro dia — e a divergência aparece como
// `ferramenta_nao_roteada` no meio de uma conversa, que o aluno lê como o agente quebrado.
//
// ⚠ Quem ESCOLHE a ferramenta é o modelo, por function calling. Nunca palavra-chave no nosso
// código decidindo por ele (constituição §III). Aqui só se declara o que existe e para quem.
//
// Cada entrada declara o que a ferramenta FAZ (`escreve`) e onde ela vale (`perfis`); quem lê
// esses campos e decide é `policy.js`. A separação importa: catálogo é o que existe, política é
// o que está ligado NESTA sessão — e só a segunda muda quando o aluno troca de página ou de modo.
//
// ponytail: um array e duas funções. Sem registry, sem decorator, sem plugin.

import { CATEGORIAS } from './memory.js';
import {
  CORES_DESTAQUE, DIRECOES_MOVER, EIXOS_ALINHAR, GATILHOS, TETO_DE_CAMINHOS, TIPOS_CRIAVEIS,
} from '../tools/escrita.js';

/**
 * Tarefa com verbo no INFINITIVO, a convenção do BPMN: na corrida de 04/12 o modelo copiou o
 * presente da fala ("a pessoa implementa" → "Implementa as tarefas") em todas as 14 tarefas.
 */
const NOME_DO_PASSO = 'O rótulo que aparece no desenho. Tarefa: verbo no infinitivo + objeto ("Implementar as '
  + 'tarefas da spec"), mesmo quando o aluno fala no presente ("a pessoa implementa as tarefas"). Evento: o '
  + 'estado alcançado ("Pedido recebido", "Mudança documentada").';

/**
 * 7.3: o TIPO de tarefa pela frase, calado. Nas corridas 20 a 22 de 04/12 a mesma descrição saiu
 * toda como `Task` numa e misturada nas outras ("Registrar andamento", "sem ninguém pedir", foi
 * usuário numa e serviço na outra).
 */
const TIPO_DO_PASSO = 'Tipo BPMN, sem o prefixo bpmn:. Tarefa pela frase: ServiceTask quando um sistema ou '
  + 'agente faz sozinho ("sem ninguém pedir", "automaticamente"); UserTask quando uma pessoa faz num sistema; '
  + 'ManualTask quando é à mão, sem sistema; ReceiveTask quando espera algo chegar (resposta, entrega); Task '
  + 'quando a frase não diz.';

/**
 * A raia de um passo (D2 de `draw-the-process-as-it-was-described`). Uma declaração só, usada nas
 * quatro ferramentas de criação: o juiz da descrição livre contou 11 tarefas na raia de outra
 * pessoa porque o passo encadeado não tinha como dizer onde ficava.
 */
// A resposta escrita na seta, CURTA: "Tem no estoque" cobriu a tarefa ao lado (descrição pobre, 05/12).
const RESPOSTA_NA_SETA = 'A resposta que leva por este caminho, escrita na seta e CURTA: "Sim" e "Não" quando a '
  + 'pergunta é de sim ou não; senão, até duas palavras ("Aprovado", "Acima de mil"). Frase longa cobre a tarefa ao lado.';
// O FIM DITO: "por fim, a saída é registrada" e o desenho parava na tarefa, sem o evento de fim (pobres
// 6 e 10 de 05/12). Só com as palavras do aluno: o aviso que vinha em toda escrita fechou o processo do
// time no meio da descrição (corrida 43).
const FIM_DITO = 'Quando o aluno diz que o processo acaba ("por fim…", "termina com…", "e pronto"), o último '
  + 'passo dito é seguido do EndEvent, com o resultado no nome ("Saída registrada"); sem essas palavras, não feche.';

const RAIA_DO_PASSO = Object.freeze({
  type: 'string',
  description:
    'Nome ou id da raia de QUEM faz este passo (ex.: "Tech lead"). Sem ela, fica na raia do '
    + 'passo anterior.',
});

/** Um passo de caminho ou da junção de `criar_decisao` (D3). */
// O evento que espera, no meio de uma fila, diz o que espera: sem isto o passo não tinha como levar.
const GATILHO_DO_PASSO = Object.freeze({
  type: 'string', enum: Object.keys(GATILHOS),
  description: 'Só para evento: o que o dispara (tempo, mensagem, sinal, erro). Evento que espera (IntermediateCatchEvent) precisa dele.',
});

const PASSO_DA_DECISAO = Object.freeze({
  type: 'object',
  properties: {
    tipo: { type: 'string', enum: [...TIPOS_CRIAVEIS], description: TIPO_DO_PASSO },
    nome: { type: 'string', description: NOME_DO_PASSO },
    raia: RAIA_DO_PASSO,
    gatilho: GATILHO_DO_PASSO,
  },
  required: ['tipo'],
});

export const FERRAMENTAS = Object.freeze([
  {
    nome: 'lembrar',
    // Escreve na MEMÓRIA, não no diagrama do aluno: o viewer pode guardar lembrete sem risco.
    escreve: false,
    // Só o modelo sabe que "responda curto" é preferência e que "meu processo é de atendimento"
    // é fato. Tentar adivinhar isso no código seria classificar intenção por texto — exatamente
    // o que a constituição proíbe.
    declaracao: {
      name: 'lembrar',
      description:
        'Guarda uma informação desta conversa para usar nos próximos turnos. Use quando o aluno '
        + 'disser algo sobre o processo dele, quando vocês fecharem uma decisão de modelagem, ou '
        + 'quando ele pedir um jeito de ser respondido. Não guarde o que já está no diagrama.',
      parameters: {
        type: 'object',
        properties: {
          categoria: {
            type: 'string',
            enum: [...CATEGORIAS],
            description:
              'fato = algo que o aluno declarou sobre o processo ou o contexto dele; '
              + 'decisao = escolha de modelagem fechada na conversa; '
              + 'preferencia = como ele quer que você responda.',
          },
          texto: {
            type: 'string',
            description: 'A informação em uma frase curta, nas palavras do aluno quando possível.',
          },
        },
        required: ['categoria', 'texto'],
      },
    },
  },

  {
    nome: 'consultar_norma',
    escreve: false,
    /**
     * A única ferramenta que NÃO olha o diagrama: ela lê o acervo de BPMN (change
     * `add-bpmn-norm-knowledge-base`). Leitura pura, nos dois perfis — explicar notação é
     * exatamente o que um tutor faz, e o aluno pergunta isso falando tanto quanto escrevendo.
     */
    declaracao: {
      name: 'consultar_norma',
      description:
        'Consulta o ACERVO de BPMN deste site — verbetes autorais sobre a notação, com '
        + 'localizador e chave de citação. Use SEMPRE que a pergunta for sobre o que a notação '
        + 'é ou como ela funciona (eventos, gateways, pools, regras de ligação, boas práticas, '
        + 'simulação) — e não sobre o desenho do aluno. Cada resultado traz contentMode: '
        + 'curated_card_only é material NOSSO, que você cita como "pelo meu material", nunca como '
        + 'texto da norma da OMG. Ao usar um trecho, escreva a marca [fonte:verbete:trecho] na '
        + 'resposta: o aplicativo confere essas marcas. Sem acerto, o resultado diz quantos '
        + 'verbetes o acervo tem — responda "não está no meu acervo de N verbetes", e nunca que a '
        + 'norma não trata do assunto.',
      parameters: {
        type: 'object',
        properties: {
          termo: {
            type: 'string',
            description: 'O que procurar, nas palavras do aluno (ex.: "gateway exclusivo", "ligar pools").',
          },
          max: { type: 'number', description: 'Quantos trechos no máximo (1 a 5; o padrão é 3).' },
        },
        required: ['termo'],
      },
    },
  },

  {
    nome: 'descrever_diagrama',
    escreve: false,
    // Leitura pura. Nasceu no GATE 4.3 — é com ela que se mediu que uma sessão de VOZ chama
    // ferramenta e continua falando.
    declaracao: {
      name: 'descrever_diagrama',
      description:
        'Devolve o estado atual do diagrama aberto: contagem por tipo, raias e pools, e o '
        + 'elemento selecionado. Use quando precisar conferir o diagrama antes de responder.',
      parameters: { type: 'object', properties: {} },
    },
  },

  {
    nome: 'buscar_elemento',
    escreve: false,
    // ⚠ É a ferramenta que varre o REGISTRO INTEIRO. A lista que chega no contexto é amostra
    // com teto, e dela não se conclui ausência (design H13) — daqui, sim. A descrição diz isso
    // ao modelo, porque é a diferença que decide quando ele precisa chamar.
    declaracao: {
      name: 'buscar_elemento',
      description:
        'Procura elementos no diagrama INTEIRO por parte do nome e/ou por tipo, ignorando acento '
        + 'e maiúsculas. Use antes de afirmar que algo não existe: a lista de elementos que você '
        + 'recebe no contexto é só uma amostra, e esta busca varre tudo.',
      parameters: {
        type: 'object',
        properties: {
          termo: { type: 'string', description: 'Pedaço do nome do elemento, como o aluno falou.' },
          tipo: {
            type: 'string',
            description: 'Tipo BPMN, por exemplo Task, StartEvent, ExclusiveGateway, SequenceFlow.',
          },
        },
      },
    },
  },

  {
    nome: 'detalhar_elemento',
    escreve: false,
    declaracao: {
      name: 'detalhar_elemento',
      description:
        'Mostra um elemento pelo id: tipo, nome, onde ele está e quais fluxos entram e saem '
        + 'dele. Use para explicar o que o aluno selecionou ou o que a busca encontrou.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string', description: 'O id do elemento, como veio da busca ou do contexto.' } },
        required: ['id'],
      },
    },
  },

  {
    nome: 'resumir_simulacao',
    escreve: false,
    // ⚠ LÊ a última corrida; não dispara simulação (design T5). Uma corrida em lote leva
    // segundos e repinta a tela inteira — efeito grande demais para sair de uma frase ambígua.
    declaracao: {
      name: 'resumir_simulacao',
      description:
        'Resume a ÚLTIMA simulação em lote que o aluno rodou: replicações, throughput médio, '
        + 'WIP médio e a tarefa com maior espera (o gargalo). Você não dispara simulação — se '
        + 'não houver corrida, diga que ele precisa rodar uma. O resultado avisa quando o '
        + 'diagrama mudou depois da corrida; nesse caso, diga que a métrica é do desenho anterior.',
      parameters: { type: 'object', properties: {} },
    },
  },

  // ---------------------------------------------------------------- escrita (F7, só modelador)
  // ⚠ As quatro nascem `escreve: true`, e é esse campo — não um nome especial — que faz a
  // política esconder todas numa página que só lê. A regra já existia desde a F5, esperando a
  // primeira ferramenta que escrevesse.

  {
    nome: 'criar_elemento',
    escreve: true,
    declaracao: {
      name: 'criar_elemento',
      description:
        'Cria um elemento no diagrama do aluno. Passe depoisDe com o id de um elemento que já '
        + 'existe sempre que der: assim o novo nasce posicionado E já ligado ao anterior, que é '
        + 'o que o aluno quer quando diz "uma tarefa depois do início". Sem depoisDe o elemento '
        + 'segue de onde o processo parou (o passo sem saída; vários juntam nele, e o resultado '
        + 'diz em seguiuDe e juntou). Num diagrama sem ponta solta ele nasce solto, e aí precisa '
        + 'de um lugar: num diagrama com mais de um pool a '
        + 'ferramenta recusa com sem_lugar e devolve os nomes — pergunte ao aluno em qual e '
        + 'repita com dentroDe. Para pôr o elemento NO MEIO de uma sequência que já existe, use '
        + 'entre com os dois ids: depoisDe num elemento que já tem sucessor cria um RAMO '
        + 'paralelo, desenhado abaixo da linha, e o resultado avisa isso em avisoDeRamo. '
        + 'O resultado diz o id criado e se a ligação foi feita. Evento com gatilho ("toda segunda", '
        + '"quando a mensagem chegar") leva gatilho; o prazo de uma tarefa ("se não chegar em 3 dias") é '
        + 'BoundaryEvent com naBordaDe. Base ou sistema que vários passos leem e gravam é DataStoreReference, '
        + 'solto, ligado aos passos com conectar.',
      parameters: {
        type: 'object',
        properties: {
          tipo: {
            type: 'string',
            enum: [...TIPOS_CRIAVEIS],
            description: TIPO_DO_PASSO,
          },
          nome: { type: 'string', description: NOME_DO_PASSO },
          raia: RAIA_DO_PASSO,
          depoisDe: {
            type: 'string',
            description: 'Id do elemento que vem ANTES. Use o id do contexto ou da busca.',
          },
          dentroDe: {
            type: 'string',
            description:
              'Id do pool, da raia ou do subprocesso que vai receber o elemento solto. Só faz '
              + 'sentido sem depoisDe. Use quando a ferramenta pedir, ou quando o aluno disser '
              + 'onde quer.',
          },
          entre: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Dois ids, na ordem do fluxo: o elemento novo entra NO MEIO da ligação que vai do '
              + 'primeiro para o segundo, e o diagrama fica anterior -> novo -> seguinte. Use '
              + 'quando o aluno disser que esqueceu um passo no meio do processo. Se não houver '
              + 'fluxo entre os dois, o erro é sem_lugar.',
          },
          /**
           * ⚠ O handler aceita `comoRamo` desde 2026-11-15 e a declaração **nunca o expôs** —
           * medido na sessão do dono em 2026-11-17. Sem ele, pedir uma segunda saída cai em
           * `depoisDe`, que ENCADEIA, e o modelo não tinha como abrir caminho nenhum.
           */
          gatilho: {
            type: 'string',
            enum: Object.keys(GATILHOS),
            description: 'Só para evento: o que o dispara. tempo (hora, prazo), mensagem (algo chega ou sai), sinal, erro.',
          },
          naBordaDe: {
            type: 'string',
            description: 'Id da tarefa em cuja borda nasce um BoundaryEvent: o prazo ("se não chegar em 3 dias") ou o lembrete dela.',
          },
          interrompe: {
            type: 'boolean',
            description: 'Só com naBordaDe. false = o evento não cancela a tarefa (o lembrete que não para o trabalho). O padrão é true.',
          },
          comoRamo: {
            type: 'boolean',
            description:
              'Para o elemento nascer como uma SEGUNDA saída de depoisDe, em vez de entrar no '
              + 'meio da sequência que já existe. Sem isto, depoisDe num elemento que já tem '
              + 'saída encadeia — que é o que o aluno quer quando diz "a próxima etapa". Para '
              + 'caminho de DECISÃO, prefira ramificar: ela já rotula a seta.',
          },
        },
        required: ['tipo'],
      },
    },
  },

  {
    nome: 'criar_sequencia',
    escreve: true,
    /**
     * ⚠ O ENSINO MORA AQUI, e não no prompt estável (D7 da change
     * `one-call-for-a-whole-sequence`). O tier estável tem 60 caracteres de folga em 5400, e
     * subir o teto para caber a própria adição é como um orçamento vira ficção (§IX). Descrição
     * de ferramenta é o canal certo para "como se usa este verbo": é o que o modelo lê no momento
     * de escolher a chamada, e `ramificar` provou ao vivo (2026-11-17) que ela basta — foi
     * escolhido duas vezes, sem uma linha de prompt.
     */
    declaracao: {
      name: 'criar_sequencia',
      description:
        'Desenha uma FILA de passos encadeados numa única chamada: cada passo nasce ligado ao '
        + 'anterior. Use sempre que o aluno descrever dois ou mais passos em sequência ("o pedido '
        + 'chega, o comprador confere o estoque, depois cota com tres fornecedores") — é muito '
        + 'mais rápido para ele do que uma chamada por elemento, e você não precisa de nenhum id '
        + 'intermediário. Passe depoisDe para a fila continuar de um elemento que já existe, ou '
        + 'dentroDe para ela começar dentro de um pool ou raia. Para UM elemento só, ou para '
        + 'inserir no meio de um fluxo, use criar_elemento; para um caminho de decisão, que leva '
        + 'rótulo na seta, use ramificar. O resultado diz o id de cada passo criado, quantos '
        + 'desfazeres a fila custou e, se algum passo falhar, qual parou e por quê — os passos '
        + 'anteriores ficam desenhados.',
      parameters: {
        type: 'object',
        properties: {
          passos: {
            type: 'array',
            description:
              'Os passos na ORDEM do fluxo. No máximo 12 por chamada; se o processo for maior, '
              + 'faça outra chamada começando no último elemento criado. ' + FIM_DITO,
            items: {
              type: 'object',
              properties: {
                tipo: {
                  type: 'string',
                  enum: [...TIPOS_CRIAVEIS],
                  description: TIPO_DO_PASSO,
                },
                nome: { type: 'string', description: NOME_DO_PASSO },
                raia: RAIA_DO_PASSO,
                gatilho: GATILHO_DO_PASSO,
              },
              required: ['tipo'],
            },
          },
          depoisDe: {
            type: 'string',
            description: 'Id do elemento de onde a fila continua. Use o id do contexto ou da busca. '
              + 'Sem ele, a fila segue de onde o processo parou.',
          },
          dentroDe: {
            type: 'string',
            description:
              'Id do pool, da raia ou do subprocesso que recebe o primeiro passo. Só faz sentido '
              + 'sem depoisDe.',
          },
        },
        required: ['passos'],
      },
    },
  },

  {
    nome: 'ramificar',
    escreve: true,
    /**
     * ⚠ Esta ferramenta existe porque abrir o segundo caminho de um gateway era IMPOSSÍVEL
     * (sessão do dono, 2026-11-17). E ela leva o rótulo junto de propósito: rotular depois
     * exigiria o id da ligação, que é a única informação do desenho que o aluno nunca diz — e
     * que morre a cada desfazer.
     */
    declaracao: {
      name: 'ramificar',
      description:
        'Abre UM caminho de uma decis\u00e3o: cria o elemento, liga ao gateway e escreve o R\u00d3TULO na '
        + 'seta, tudo numa chamada. Chame uma vez por caminho \u2014 "Sim" e "N\u00e3o" s\u00e3o duas chamadas. '
        + 'O r\u00f3tulo \u00e9 a resposta que leva por ali (Sim, N\u00e3o, "acima de R$ 1.000"). O resultado diz '
        + 'quantos caminhos a decis\u00e3o tem agora e quantos t\u00eam r\u00f3tulo: decis\u00e3o com um caminho s\u00f3 '
        + 'est\u00e1 pela metade. S\u00f3 funciona em gateway; para uma segunda sa\u00edda em outro elemento, use '
        + 'criar_elemento com comoRamo. Caminho que vai a um passo que JÁ EXISTE ("se sim, segue '
        + 'para X"; "se não, volta para X"): passe para, sem tipo, e nada é criado. Passo NOVO que '
        + 'depois segue para um que já existe ("se faltar, manda as perguntas e volta para a triagem"): '
        + 'passe nome e para, e o passo nasce no caminho já ligado a para.',
      parameters: {
        type: 'object',
        properties: {
          decisao: { type: 'string', description: 'Id do gateway de onde o caminho sai.' },
          para: {
            type: 'string',
            description: 'Id ou nome de um elemento que já existe. Sem nome: o caminho só liga a ele, sem criar nada. Com nome: o passo novo segue para ele.',
          },
          tipo: {
            type: 'string',
            enum: [...TIPOS_CRIAVEIS],
            description: 'Tipo BPMN do elemento que abre o caminho, sem o prefixo bpmn:.',
          },
          nome: { type: 'string', description: NOME_DO_PASSO },
          raia: RAIA_DO_PASSO,
          rotulo: {
            type: 'string',
            description: RESPOSTA_NA_SETA,
          },
        },
        required: ['decisao', 'rotulo'],
      },
    },
  },

  {
    nome: 'criar_decisao',
    escreve: true,
    /**
     * ⚠ Terceira vez que o ensino vai para a DECLARAÇÃO e não para o prompt estável, e pela mesma
     * razão: o estável custa em todo turno da sessão e é imutável depois do `setup` (§IX). Aqui a
     * fronteira dos quatro verbos de criação cabe na descrição, que é o que o modelo lê no momento
     * de escolher a chamada.
     */
    declaracao: {
      name: 'criar_decisao',
      description:
        'Desenha uma DECISÃO inteira numa chamada: o gateway com a pergunta, cada caminho já com o '
        + 'RÓTULO na seta, e os passos que vêm depois de cada caminho. Use quando o aluno descrever '
        + 'a decisão e os caminhos de um jato ("e aí, se tiver componentes, monta a base e entrega; '
        + 'se não, gera o resultado e entrega ao cliente"). O rótulo de cada caminho é a resposta '
        + 'que leva por ali e é OBRIGATÓRIO — se o aluno não disse, pergunte em vez de inventar. '
        + 'Para um caminho a mais numa decisão que já existe, use ramificar; para passos em '
        + 'sequência sem decisão, criar_sequencia; para um elemento só, criar_elemento. O resultado '
        + 'diz quantos caminhos a decisão tem e quantos têm rótulo, quantos desfazeres ela custou '
        + 'e, se algum caminho falhar, qual parou e por quê — o que já entrou fica desenhado. '
        + 'Caminho que não tem passo próprio NÃO ganha tarefa inventada: "se sim, segue direto" é '
        + 'caminho com passos vazio — com os passos seguintes em depois, se o aluno já os disse; se '
        + 'ainda não disse, o caminho fica ABERTO e liga sozinho no próximo passo que você criar '
        + '(a decisão seguinte, por exemplo). Caminho com passos que também segue ("cadastra e '
        + 'segue") termina solto: ligue o fim dele com conectar no passo seguinte (o resultado avisa em '
        + 'aindaSoltos). "Se não, volta para X" é '
        + 'caminho com para: "X" (o nome serve). O que o aluno diz ANTES de voltar continua sendo '
        + 'passo: "se não, ajusta e volta para X" é passos [Ajustar] com para: "X".',
      parameters: {
        type: 'object',
        properties: {
          pergunta: {
            type: 'string',
            // 5.1: nas corridas de 04/12 o modelo inventou "Avaliar se é mudança nova" antes da pergunta.
            // A tarefa antes do gateway é boa prática quando o aluno a DESCREVE (Silver): só não inventar.
            description: 'O rótulo do gateway, do jeito que o aluno pergunta ("Componentes suficientes?"); obrigatória, menos no paralelo. '
              // Chamados 13 a 17 de 05/12: com "Conferir…" como o exemplo de tarefa inventada, o modelo
              // apagava "confere por um segundo caminho", que o aluno DISSE, em 5 de 6 corridas.
              + 'A pergunta É o gateway: não invente uma tarefa antes dele ("Avaliar se…"). Mas o trabalho que o aluno '
              + 'DISSE antes de perguntar é passo, mesmo com o nome parecido: "confere por um segundo caminho. A '
              + 'conferência passou?" é o passo "Conferir por um segundo caminho" e, depois, a pergunta. '
              // Corrida 7 de 04/12: "(Tech lead) Revisão aceita?" sem o passo "Revisar a entrega".
              + 'Quem decide não entra na pergunta (vai em raia), e o trabalho dele antes de decidir é passo: '
              + '"o tech lead revisa a entrega. Foi aceita?" é o passo "Revisar a entrega" na raia dele e, depois, a pergunta.',
          },
          raia: RAIA_DO_PASSO,
          depoisDe: {
            type: 'string',
            description: 'Id do elemento de onde a decisão sai. Sem ele, a decisão segue de onde o processo parou.',
          },
          tipo: {
            type: 'string',
            enum: ['ExclusiveGateway', 'ParallelGateway', 'InclusiveGateway', 'EventBasedGateway'],
            description:
              'Tipo do gateway. O padrão é ExclusiveGateway, que é o "se… senão" do aluno: UM '
              + 'caminho. Paralelo abre TODOS ao mesmo tempo; inclusivo, um ou mais.',
          },
          caminhos: {
            type: 'array',
            description: `Os caminhos da decisão, no máximo ${TETO_DE_CAMINHOS} por chamada.`,
            items: {
              type: 'object',
              properties: {
                rotulo: {
                  type: 'string',
                  description: RESPOSTA_NA_SETA,
                },
                passos: {
                  type: 'array',
                  description:
                    'Os passos SÓ deste caminho, na ordem; o primeiro é o que a seta liga. Vazio '
                    + 'quando o caminho segue direto: para depois, para o elemento de para, ou, sem '
                    + 'nenhum dos dois, para o próximo passo que você criar.',
                  items: PASSO_DA_DECISAO,
                },
                para: {
                  type: 'string',
                  description:
                    'Id ou nome de um elemento que já existe onde o caminho termina (a volta de um '
                    + 'laço: "volta para Revisar"). Com passos, o último liga nele; sem passos, a seta vai direto. '
                    // 2 de 3 corridas de 04/12 desenharam "Não → Revisar" sem o "Ajustar" dito.
                    + 'Trabalho dito antes de voltar ("ajusta e volta para X") é passo: passos [Ajustar…] e para: X.',
                },
              },
              required: ['rotulo'],
            },
          },
          depois: {
            type: 'array',
            description:
              'Os passos de quando os caminhos se JUNTAM, na ordem. Cada caminho sem para termina '
              + 'ligado ao primeiro deles; não repita estes passos dentro dos caminhos. ' + FIM_DITO,
            items: PASSO_DA_DECISAO,
          },
        },
        required: ['caminhos'],
      },
    },
  },

  {
    nome: 'criar_pool',
    escreve: true,
    // ⚠ A declaração AVISA que o primeiro pool reestrutura o diagrama. Sem isso o modelo narra
    // "criei um pool" e o aluno vê o desenho inteiro mudar de lugar sem explicação.
    declaracao: {
      name: 'criar_pool',
      description:
        'Cria um pool (participante) — a caixa que representa QUEM executa o processo: uma '
        + 'empresa, um setor, um sistema. Use quando o aluno falar de mais de um lado do '
        + 'processo ("o cliente faz isso, a loja faz aquilo"). ATENÇÃO: num diagrama que ainda '
        + 'não tem pool, o primeiro pool muda o diagrama para colaboração e passa a CONTER tudo '
        + 'o que já estava desenhado — o resultado diz isso em virouColaboracao e adotou, e você '
        + 'deve contar ao aluno. Um Ctrl+Z desfaz tudo junto. Para as faixas de dentro do pool, '
        + 'use criar_raia.',
      parameters: {
        type: 'object',
        properties: {
          nome: { type: 'string', description: 'O nome de quem o pool representa.' },
        },
      },
    },
  },

  {
    nome: 'ordenar_raias',
    escreve: true,
    declaracao: {
      name: 'ordenar_raias',
      description:
        'Muda a ordem das raias de um pool, de cima para baixo, levando junto o que está em cada uma; '
        + 'as setas se refazem. Use quando o aluno aceitar a ordem sugerida (o resultado de quem cria '
        + 'traz a sugestão com a chamada pronta) ou pedir outra ordem.',
      parameters: {
        type: 'object',
        properties: {
          ordem: {
            type: 'array',
            items: { type: 'string' },
            description: 'Todas as raias do pool, nome ou id, cada uma uma vez, de cima para baixo.',
          },
        },
        required: ['ordem'],
      },
    },
  },

  {
    nome: 'criar_raia',
    escreve: true,
    declaracao: {
      name: 'criar_raia',
      description:
        'Cria uma raia (faixa) dentro de um pool — o papel de quem faz cada parte do processo '
        + '("uma raia para o entregador"). Sem dentroDe usa o único pool do diagrama; se houver '
        + 'mais de um, a ferramenta recusa com sem_lugar e devolve os nomes: pergunte em qual. '
        + 'Num diagrama SEM pool a resposta é sem_lugar dizendo para criar um pool primeiro. '
        + 'ATENÇÃO: o primeiro pedido de raia num pool cria DUAS faixas — a do conteúdo que já '
        + 'estava lá e a nova (o resultado traz criouAFaixaDoQueJaExistia); avise o aluno, '
        + 'porque ele vê duas aparecerem e pediu uma.',
      parameters: {
        type: 'object',
        properties: {
          nome: { type: 'string', description: 'O nome do papel, como o aluno falou.' },
          dentroDe: {
            type: 'string',
            description: 'Id do pool que recebe a raia, ou de uma raia existente para pôr a nova ao lado dela.',
          },
          onde: {
            type: 'string',
            enum: ['abaixo', 'acima'],
            description: 'Onde a faixa nova entra em relação ao alvo. O padrão é abaixo.',
          },
        },
      },
    },
  },

  {
    nome: 'mover',
    escreve: true,
    // ⚠ Sem pixel na declaração de propósito: o modelo não recebe coordenada nenhuma no contexto
    // (a projeção manda id, tipo e nome), então pedir x/y a ele seria pedir palpite. As duas
    // formas que ele PODE saber são "para onde" (direção) e "para dentro de quê" (container).
    declaracao: {
      name: 'mover',
      description:
        'Muda um elemento de lugar no desenho. Use dentroDe com o id de um pool ou raia para '
        + 'mudar o elemento de faixa ("põe na raia do caixa", "joga para a linha de cima" quando '
        + 'a linha é uma raia). Use direcao com passos para um ajuste relativo ("um pouco para a '
        + 'direita"). O resultado diz quanto ele andou; se não saiu do lugar, o erro é '
        + 'nada_mudou. Para deixar vários elementos na mesma linha, prefira alinhar.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Id do elemento a mover.' },
          entre: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Dois ids, na ordem do fluxo: leva um elemento que JÁ EXISTE para o meio do caminho '
              + 'entre eles (A→elemento→B), fechando o buraco que ele deixa. Use isto quando o '
              + 'aluno pedir para REPOSICIONAR algo que já está no desenho — criar outro no lugar '
              + 'deixa o processo dele com duas cópias.',
          },
          dentroDe: {
            type: 'string',
            description: 'Id do pool, raia ou subprocesso de destino. O elemento vai para o meio dessa faixa.',
          },
          direcao: {
            type: 'string',
            enum: [...DIRECOES_MOVER],
            description: 'Para onde mover, quando o pedido é um ajuste relativo.',
          },
          passos: {
            type: 'integer',
            description: 'Quantos passos de 80 px, de 1 a 5. O padrão é 1.',
          },
        },
        required: ['id'],
      },
    },
  },

  {
    nome: 'alinhar',
    escreve: true,
    declaracao: {
      name: 'alinhar',
      description:
        'Deixa dois ou mais elementos na mesma linha (eixo linha) ou na mesma coluna (eixo '
        + 'coluna). É o que o aluno pede quando a sequência saiu em escadinha e ele diz que "não '
        + 'está na mesma linha" ou que "parecem coisas diferentes". Passe os ids na ordem que '
        + 'quiser: a altura comum é calculada pelo bpmn-js. Se eles continuarem fora de linha, o '
        + 'erro é nada_mudou.',
      parameters: {
        type: 'object',
        properties: {
          ids: {
            type: 'array',
            items: { type: 'string' },
            description: 'Dois ids ou mais.',
          },
          eixo: {
            type: 'string',
            enum: [...EIXOS_ALINHAR],
            description: 'linha = mesma altura (um ao lado do outro); coluna = mesma vertical.',
          },
        },
        required: ['ids', 'eixo'],
      },
    },
  },

  {
    nome: 'trocar_tipo',
    escreve: true,
    // ⚠ Existe para NÃO apagar e recriar: o caminho ingênuo levava embora as ligações que o
    // aluno desenhou. Aqui o bpmn-js copia o nome e religa os fluxos.
    declaracao: {
      name: 'trocar_tipo',
      description:
        'Troca o tipo de um elemento que já existe, mantendo o nome e as ligações. Use quando o '
        + 'aluno disser que um elemento é outra coisa ("isso aí é uma decisão", "essa tarefa é '
        + 'do usuário", "esse evento é de mensagem"). ATENÇÃO: o elemento ganha um id NOVO, que '
        + 'vem em idNovo — use esse id nos próximos pedidos. Se já for daquele tipo, o erro é '
        + 'nada_mudou.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Id do elemento de hoje.' },
          tipo: {
            type: 'string',
            enum: [...TIPOS_CRIAVEIS],
            description: 'O tipo BPMN novo, sem o prefixo bpmn:.',
          },
        },
        required: ['id', 'tipo'],
      },
    },
  },

  {
    nome: 'conectar',
    escreve: true,
    // ⚠ A declaração NÃO pede o tipo da ligação, e isso é de propósito: quem decide entre fluxo
    // de sequência e fluxo de mensagem é a regra do BPMN dentro do bpmn-js. O resultado DIZ qual
    // nasceu — é daí que sai a explicação certa quando os dois estão em pools diferentes.
    declaracao: {
      name: 'conectar',
      description:
        'Liga dois elementos do diagrama pelos ids. Você não escolhe o tipo da ligação: dentro '
        + 'do mesmo processo nasce um fluxo de sequência, entre pools diferentes nasce um fluxo '
        + 'de mensagem. O resultado diz qual dos dois foi criado — conte isso ao aluno. Se a '
        + 'ligação não for permitida, o erro é conexao_invalida.',
      parameters: {
        type: 'object',
        properties: {
          de: { type: 'string', description: 'Id do elemento de origem.' },
          para: { type: 'string', description: 'Id do elemento de destino.' },
        },
        required: ['de', 'para'],
      },
    },
  },

  {
    nome: 'desfazer',
    escreve: true,
    // ⚠ A pilha é UMA — a mesma do Ctrl+Z do aluno. A declaração diz isso para o modelo não
    // prometer que desfaz "só o que ele fez": o último comando pode ter sido do aluno.
    declaracao: {
      name: 'desfazer',
      description:
        'Desfaz as últimas mudanças no diagrama, como o Ctrl+Z do aluno — e é a MESMA pilha, então '
        + 'o que volta atrás pode ser uma ação dele. Use quando ele disser que não gostou do que '
        + 'acabou de sair ("desfaz isso", "volta"). Desfez mais de uma coisa neste turno e ele '
        + 'quer tudo de volta? passe quantos — e o número certo vem do campo comandos que a '
        + 'escrita devolveu (criar um elemento no meio de um fluxo custa mais de um Ctrl+Z, '
        + 'porque abre espaço e redesenha setas). O resultado diz quantos voltaram DE FATO '
        + '(desfeitos) e quais elementos saíram e voltaram; conte isso em vez de só dizer que '
        + 'desfez. Escreveu mais de 10 comandos de uma vez (uma fila longa de criar_sequencia)? '
        + 'o resultado traz aindaDaParaDesfazer — chame de novo com o que ainda falta do SEU '
        + 'total, nunca além dele. Sem nada para desfazer, o erro é nada_mudou.',
      parameters: {
        type: 'object',
        properties: {
          quantos: {
            type: 'integer',
            description:
              'Quantos comandos desfazer de uma vez (1 a 10; padrão 1). A pilha é a mesma do '
              + 'aluno: não peça mais do que VOCÊ escreveu, ou você apaga o trabalho dele.',
          },
        },
      },
    },
  },

  {
    nome: 'destacar',
    escreve: true,
    declaracao: {
      name: 'destacar',
      description:
        'Pinta elementos do diagrama para o aluno achar na tela o que você está explicando: o '
        + 'gargalo da simulação, os passos de um caminho, o que ele pediu para revisar. A cor é '
        + 'de uma lista fechada; nenhuma limpa a cor. Prefira destacar a descrever a posição com '
        + 'palavras quando o diagrama é grande.',
      parameters: {
        type: 'object',
        properties: {
          ids: {
            type: 'array',
            items: { type: 'string' },
            description: 'Um id ou mais.',
          },
          cor: {
            type: 'string',
            enum: [...CORES_DESTAQUE],
            description: 'A cor do destaque, ou nenhuma para limpar.',
          },
        },
        required: ['ids', 'cor'],
      },
    },
  },

  {
    nome: 'renomear',
    escreve: true,
    declaracao: {
      name: 'renomear',
      description:
        'Troca o rótulo de um elemento do diagrama. Serve para FLUXO também: o rótulo da seta '
        + 'que sai de um gateway é a condição do caminho ("se aprovado", "se faltar item") — '
        + 'quando o aluno descrever a condição de um ramo, nomeie a seta. O resultado traz o '
        + 'nome de antes e o de agora. Id que não existe devolve elemento_nao_encontrado.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Id do elemento.' },
          nome: { type: 'string', description: 'O novo rótulo.' },
        },
        required: ['id', 'nome'],
      },
    },
  },

  {
    nome: 'comecar_do_zero',
    escreve: true,
    /**
     * ⚠ Apaga o desenho INTEIRO — o portão do aluno vale aqui ainda mais que no `remover`, e
     * pela mesma mecânica: recusada até ele responder DEPOIS da pergunta.
     */
    exigeConfirmacao: 'comecar_do_zero',
    declaracao: {
      name: 'comecar_do_zero',
      description:
        'Troca o diagrama por uma folha limpa, com um evento de in\u00edcio. Use S\u00d3 quando o aluno '
        + 'pedir para LIMPAR a tela: apagar tudo, jogar fora o que est\u00e1 desenhado, recome\u00e7ar do nada. '
        + 'ATEN\u00c7\u00c3O: descrever um processo novo N\u00c3O \u00e9 pedido de limpar. O desenho aceita mais de um '
        + 'processo, ent\u00e3o \"quero desenhar o processo X\" \u00e9 para DESENHAR X junto do que j\u00e1 existe. '
        + 'O aluno CONFIRMA antes: n\u00e3o diga que limpou antes de receber o resultado, e se ele '
        + 'recusar o resultado traz recusadoPeloAluno: true. O desenho anterior N\u00c3O fica guardado '
        + '\u2014 se ele quiser manter, diga que d\u00e1 para baixar o arquivo antes, pelo bot\u00e3o "Do zero" '
        + 'da tela, que oferece baixar.',
      parameters: { type: 'object', properties: {} },
    },
  },

  {
    nome: 'remover',
    escreve: true,
    /**
     * ⚠ Exige CONFIRMAÇÃO do aluno, e o portão é da página (change `spoken-confirmation-gates`):
     * a ação fica recusada até ele falar ou digitar DEPOIS de a pergunta ter sido feita. Não é o
     * modelo que conta — ele pode afirmar que o aluno concordou e isso não abre nada.
     */
    exigeConfirmacao: 'remover',
    // ⚠ Destrutiva, e o aluno CONFIRMA na tela antes de executar. A declaração avisa o modelo
    // disso para ele não narrar a remoção antes de ter o resultado — recusa do aluno é uma
    // resposta legítima e comum, não falha.
    declaracao: {
      name: 'remover',
      description:
        'Apaga um elemento do diagrama. O aluno CONFIRMA na tela antes de a remoção acontecer: '
        + 'não diga que removeu antes de receber o resultado. Se ele recusar, o resultado traz '
        + 'recusadoPeloAluno: true — avise que nada foi apagado. Se o diagrama mudar entre o '
        + 'pedido e o clique, o erro é diagrama_mudou e você deve procurar o elemento de novo.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string', description: 'Id do elemento a apagar.' } },
        required: ['id'],
      },
    },
  },
]);

/**
 * AS AÇÕES QUE PEDEM CONFIRMAÇÃO, derivadas do próprio catálogo.
 *
 * ⚠ Existe para as ferramentas não citarem o próprio nome como string. A varredura do guardrail
 * recusa dois nomes de ferramenta como literal no mesmo arquivo — e com razão: dois literais são
 * uma tabela de roteamento esperando para acontecer. Aqui o nome é **declaração**; lá ele passa a
 * ser acesso de propriedade (`portoes.remover`), que diz a mesma coisa sem abrir a porta.
 *
 * E tem um ganho de verdade: o nome do portão passa a ter UMA fonte. Antes ele existia duas
 * vezes — no `exigeConfirmacao` daqui e na chamada da ferramenta — e nada impedia de divergirem.
 */
export const ACOES_COM_PORTAO = Object.freeze(Object.fromEntries(
  FERRAMENTAS.filter((f) => f.exigeConfirmacao).map((f) => [f.nome, f.exigeConfirmacao]),
));

/** A ferramenta mexe no DESENHO? O selo e a mensagem de construção perguntam isto. */
export function escreveNoDesenho(nome) {
  return Boolean(FERRAMENTAS.find((f) => f.nome === nome)?.escreve);
}

/** Existe no catálogo? É só isso — se vale AQUI é pergunta da política (`policy.js`). */
export function declarada(nome) {
  return FERRAMENTAS.some((f) => f.nome === nome);
}

/**
 * O portão que esta ferramenta exige, ou `null`.
 *
 * Fica no catálogo porque é declaração — "esta ação precisa do aluno" —, não decisão de execução.
 * Quem decide se o portão está aberto é a página; quem recusa antes do executor é o despachante.
 */
export function portaoDaFerramenta(nome) {
  return FERRAMENTAS.find((f) => f.nome === nome)?.exigeConfirmacao ?? null;
}
