// Despacho de ferramenta: autorizar, executar, responder o que REALMENTE aconteceu.
//
// Por que existe (fase F1 do `openspec/roadmap.md`): até 2026-11-12 o caminho era
// `send(buildToolResponse(frame.calls))` — uma resposta `{ok:true}` para toda chamada, enviada
// ANTES de existir qualquer executor. Isso serve para a função de entrega textual, que não tem
// efeito a reportar, e **mente** para qualquer ferramenta de verdade: uma remoção recusada
// responderia sucesso, e o modelo seguiria a conversa achando que apagou algo.
//
// As quatro regras que este módulo garante:
//  1. **Resultado real.** `{ok:true, …}` só depois de concluir; qualquer outro caso é
//     `{ok:false, erro:'<nome>'}` com o nome vindo de um conjunto fechado.
//  2. **Default-deny.** Nome que a política não permite não executa — e nome que ninguém roteou
//     também não. São erros DIFERENTES de propósito: um é política, o outro é catálogo furado.
//  3. **Teto próprio.** Ferramenta que demora demais devolve `tempo_esgotado` em vez de deixar o
//     turno pendurado. O relógio de silêncio do turno é outro, e quem o controla é a sessão.
//  4. **Nada bloqueia o socket.** `despachar` é assíncrono e quem chama não espera dentro do
//     laço de recepção.
//
// ponytail: um dispatcher de ~90 linhas, sem retry, sem backpressure. As N chamadas de um lote
// rodam EM ORDEM, uma depois da outra, e o resultado volta na ordem em que chegou.

import { redact } from '../live/redact.js';

/** Conjunto FECHADO de erros. O modelo precisa de um fato para decidir o próximo passo —
 *  "deu erro" faz ele tentar de novo igual; `elemento_nao_encontrado` faz ele procurar antes. */
export const ERROS = Object.freeze({
  NAO_PERMITIDA: 'ferramenta_nao_permitida',
  NAO_ROTEADA: 'ferramenta_nao_roteada',
  SEM_CONFIRMACAO: 'falta_confirmacao',
  TEMPO: 'tempo_esgotado',
  FALHOU: 'ferramenta_falhou',
  ENCERRADA: 'sessao_encerrada',
});

/** Teto do corpo da resposta. Resultado gigante volta ao modelo como custo do aluno. */
const MAX_CORPO = 4000;

function recortar(valor) {
  if (valor === undefined || valor === null) return null;
  let texto;
  try {
    texto = JSON.stringify(valor);
  } catch {
    return { aviso: 'resultado nao serializavel' };
  }
  if (texto.length <= MAX_CORPO) return valor;
  return { cortado: true, de: texto.length, previa: texto.slice(0, MAX_CORPO) };
}

export function createToolDispatcher({
  /** nome -> async (args) => resultado. Ausente = `ferramenta_nao_roteada`. */
  executores = {},
  /** Política do perfil. Default-deny de verdade mora em quem constrói este objeto. */
  permitido = () => false,
  /**
   * O portão que a ferramenta exige (`null` = nenhum), e se o aluno já respondeu.
   *
   * ⚠ Separado da política de propósito: a política diz o que EXISTE para este perfil; o portão
   * diz se o ALUNO autorizou esta ação agora. Default: nenhuma ferramenta exige portão, e quem
   * não declarar o esperador nunca é barrado — o default-deny aqui seria travar o produto inteiro
   * por uma dependência esquecida.
   */
  portaoDe = () => null,
  esperarPortao = async () => true,
  tetoMs = 8000,
  /**
   * Teto DIFERENTE para ferramentas específicas.
   *
   * ⚠ Existe por causa de `remover`: ela espera o CLIQUE do aluno, e oito segundos é menos do
   * que uma pessoa leva para ler "apagar isto?" e decidir. Com o teto geral, a confirmação
   * expirava sozinha e voltava `tempo_esgotado` ao modelo — que leria como falha nossa, quando o
   * aluno ainda estava olhando a tela. O relógio de silêncio do turno fica pausado nesse tempo
   * todo (a sessão cuida disso), então a espera longa aqui não mata o turno.
   */
  tetosPorFerramenta = {},
  clock = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) },
  onEvent,
  /**
   * Avisa a camada de cima que uma ferramenta COMEÇOU e TERMINOU, com entrada e resultado.
   *
   * Existe porque o aluno via a resposta e não via o que foi consultado: a ferramenta rodava
   * invisível e, quando demorava, ele não sabia se o ajudante pensava, travou ou acabou a cota.
   * O diário já registrava `tool.executando`, mas diário é para quem investiga depois — isto é
   * para quem está olhando agora.
   */
  onAtividade,
} = {}) {
  let encerrado = false;
  let emVoo = 0;

  const ev = (kind, detail) => { try { onEvent?.('tool', kind, detail); } catch { /* diário nunca derruba */ } };

  function comTeto(promessa, nome) {
    const teto = Number(tetosPorFerramenta?.[nome]) > 0 ? Number(tetosPorFerramenta[nome]) : tetoMs;
    return new Promise((resolve) => {
      let pronto = false;
      const t = clock.setTimeout(() => {
        if (pronto) return;
        pronto = true;
        ev('tempo-esgotado', nome);
        resolve({ ok: false, erro: ERROS.TEMPO, tetoMs: teto });
      }, teto);

      Promise.resolve(promessa).then(
        (valor) => {
          if (pronto) return;
          pronto = true;
          clock.clearTimeout(t);
          resolve({ ok: true, resultado: recortar(valor) });
        },
        (err) => {
          if (pronto) return;
          pronto = true;
          clock.clearTimeout(t);
          // `redact` porque mensagem de erro é o lugar clássico onde a URL com a chave vaza.
          const motivo = redact(String(err?.message ?? err)).slice(0, 200);
          ev('falhou', `${nome}: ${motivo}`);
          /**
           * Os CANDIDATOS atravessam a recusa (change `close-the-loop-with-the-canvas`).
           *
           * Uma recusa por ambiguidade ("em qual destes dois pools?") é a única em que a próxima
           * decisão não é do modelo nem nossa: é do aluno. Mandá-los em forma permite ao painel
           * desenhar um botão por candidato — e o modelo continua recebendo o texto da recusa,
           * que já nomeava os dois.
           */
          const candidatos = Array.isArray(err?.candidatos) ? err.candidatos.slice(0, 8) : null;
          resolve({ ok: false, erro: ERROS.FALHOU, motivo, ...(candidatos ? { candidatos } : {}) });
        },
      );
    });
  }

  async function uma(call) {
    const nome = call?.name;
    const resposta = await (async () => {
      if (encerrado) { ev('recusada', `${nome}: encerrada`); return { ok: false, erro: ERROS.ENCERRADA }; }
      if (!permitido(nome)) { ev('recusada', `${nome}: politica`); return { ok: false, erro: ERROS.NAO_PERMITIDA }; }
      const executor = executores[nome];
      if (typeof executor !== 'function') { ev('nao-roteada', nome); return { ok: false, erro: ERROS.NAO_ROTEADA }; }
      const portao = portaoDe(nome);
      if (portao && !(await esperarPortao(portao))) {
        // Recusa é RESULTADO, não exceção: o turno segue vivo e o modelo sabe o que fazer.
        ev('sem-confirmacao', `${nome}: ${portao}`);
        return {
          ok: false,
          erro: ERROS.SEM_CONFIRMACAO,
          portao,
          comoProsseguir: 'Pergunte ao aluno, em UMA frase curta, se pode fazer isso, e espere a resposta dele. '
            + 'Não chame esta ferramenta de novo antes de ele responder.',
        };
      }

      ev('executando', nome);
      const entrada = call.args ?? {};
      try { onAtividade?.({ nome, fase: 'inicio', entrada }); } catch { /* tela nunca derruba */ }
      return comTeto(executor(entrada), nome);
    })();
    // ⚠ O FIM tambem e' evento. Sem ele o diario tem o comeco de cada chamada e nada mais,
    // e a pergunta "a espera e nossa ou e' a volta ao modelo?" nao tem como ser medida -- so
    // estimada pelo intervalo entre comecos, que mistura as duas. Com `concluida`, a nossa
    // execucao e' executando->concluida e a espera e' concluida->executando seguinte.
    ev('concluida', nome);
    try { onAtividade?.({ nome, fase: 'fim', entrada: call?.args ?? {}, resultado: resposta }); }
    catch { /* tela nunca derruba */ }
    return { id: call?.id ?? null, name: nome, response: resposta };
  }

  return {
    /** Há ferramenta rodando agora? É o que a sessão usa para pausar o relógio do turno. */
    get ocupado() { return emVoo > 0; },

    /**
     * Despacha N chamadas EM ORDEM e devolve um resultado por chamada, na mesma ordem.
     * Nunca lança: falha vira `{ok:false}` no corpo, porque o modelo precisa de resposta para
     * toda chamada — inclusive as que deram errado.
     *
     * ⚠ Era em paralelo. Nas corridas de 04/12 o modelo mandou `conectar` e `criar_decisao` no
     * mesmo lote, e as duas escreviam no MESMO desenho ao mesmo tempo: a ordem do lote é a ordem
     * em que o modelo pensou o processo, e as ferramentas daqui levam milissegundos.
     */
    async despachar(calls = []) {
      if (!calls.length) return [];
      emVoo++;
      try {
        const respostas = [];
        for (const c of calls) respostas.push(await uma(c));
        return respostas;
      } finally {
        emVoo--;
      }
    },

    /** A sessão fechou: o que ainda chegar é recusado em vez de executar no vazio. */
    encerrar() {
      encerrado = true;
      ev('encerrado');
    },
  };
}
