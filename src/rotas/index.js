/**
 * O TRAÇADOR DE SETAS do modelador: o do bpmn-js, com desvio quando a rota dele tem defeito (D4).
 *
 * Mora no `layouter`, e não numa arrumação depois, porque o `layouter` roda DENTRO do comando que
 * cria ou mexe na seta: um Ctrl+Z continua tirando tudo de uma vez, e vale igual para o tutor e
 * para quem desenha à mão.
 */
import inherits from 'inherits-browser';
import BpmnLayouter from 'bpmn-js/lib/features/modeling/BpmnLayouter';
import CommandInterceptor from 'diagram-js/lib/command/CommandInterceptor';
import { isHorizontal } from 'bpmn-js/lib/util/DiUtil';
import { getMid } from 'diagram-js/lib/layout/LayoutUtil';
import { cruza, melhorRota, naBorda, temDefeito, trocarPontas } from './rotas.js';
import { TextoLongeDoIcone } from './texto.js';

const RETA = /Task|SubProcess|CallActivity/;
const FLUXO = /Task|Event|Gateway|SubProcess|CallActivity|DataObjectReference|DataStoreReference/;
const caixa = (e) => ({ x: e.x, y: e.y, width: e.width, height: e.height });

function poolDe(el) {
  for (let p = el?.parent; p; p = p.parent) if (p.type === 'bpmn:Participant') return caixa(p);
  return null;
}

const visivel = (e) => e?.labelTarget && !e.hidden && e.width > 0 && String(e.businessObject?.name ?? '').trim();

/** A raia-folha onde está o centro da forma. */
const raiaDe = (tudo, el) => {
  const cx = el.x + el.width / 2; const cy = el.y + el.height / 2;
  return tudo.find((e) => e.type === 'bpmn:Lane' && !(e.children ?? []).some((f) => f.type === 'bpmn:Lane')
    && cx >= e.x && cx <= e.x + e.width && cy >= e.y && cy <= e.y + e.height) ?? null;
};

function contexto(registro, conexao, origem, destino) {
  const tudo = registro.getAll();
  const raia = raiaDe(tudo, origem);
  return {
    raia: raia && raia === raiaDe(tudo, destino) ? caixa(raia) : null,
    origem: caixa(origem),
    destino: caixa(destino),
    pool: poolDe(origem),
    obstaculos: tudo.filter((e) => !e.waypoints && !e.labelTarget && FLUXO.test(e.type)
      && e !== origem && e !== destino).map(caixa),
    rotulos: tudo.filter((e) => visivel(e) && e.labelTarget !== conexao && e.labelTarget !== origem
      && e.labelTarget !== destino).map(caixa),
    rotulosMoveis: [origem.label, destino.label].filter(visivel).map(caixa),
    retas: tudo.filter((e) => !e.waypoints && !e.labelTarget && RETA.test(e.type)).map(caixa),
    setas: tudo.filter((e) => e.waypoints && e !== conexao && e.id !== conexao.id
      && e.type === 'bpmn:SequenceFlow').map((e) => e.waypoints),
  };
}

export function RotaQueDesvia(elementRegistry) {
  BpmnLayouter.call(this, elementRegistry);
}
inherits(RotaQueDesvia, BpmnLayouter);
RotaQueDesvia.$inject = ['elementRegistry'];

RotaQueDesvia.prototype.layoutConnection = function (conexao, hints = {}) {
  const origem = hints.source || conexao.source;
  const destino = hints.target || conexao.target;
  /**
   * A PONTA VELHA. O traçador do bpmn-js recomeça das pontas que a seta já tinha (`original`), e
   * uma ponta que ficou fora da forma volta igual: "Cadastrar → Projeto já está na base?" terminava
   * 15 px abaixo do losango, e o ArrumaSetas a refazia a cada comando sem consertar (corrida 30 de
   * 05/12). Ponta fora da caixa da forma recomeça do meio dela.
   */
  const ws = hints.waypoints || conexao.waypoints;
  if (conexao.type === 'bpmn:SequenceFlow' && origem && destino && ws?.length > 1) {
    const doca = (p) => p.original || p;
    if (!hints.connectionStart && !naBorda(doca(ws[0]), origem, false)) hints = { ...hints, connectionStart: getMid(origem) };
    if (!hints.connectionEnd && !naBorda(doca(ws.at(-1)), destino, false)) hints = { ...hints, connectionEnd: getMid(destino) };
  }
  const base = BpmnLayouter.prototype.layoutConnection.call(this, conexao, hints);
  // Só fluxo de sequência entre duas formas.
  // ⚠ `connectionStart/End` NÃO é motivo para ficar com a rota do bpmn-js: é o que o diagram-js
  // passa ao refazer as setas de uma forma que MOVEU, e o tutor move formas para abrir vaga. Pular
  // esse caso deixou "Sim" e "Não" correndo 255 px juntos na corrida de 04/12. Rota limpa não muda.
  if (conexao.type !== 'bpmn:SequenceFlow' || !origem || !destino || origem === destino) return base;
  try {
    return melhorRota(base, contexto(this._elementRegistry, conexao, origem, destino)) ?? base;
  } catch {
    return base; // desvio é melhoria: nunca derruba a ligação
  }
};

/**
 * Forma nova POR CIMA de uma seta que já existia: a seta é refeita no mesmo comando. Sem isto,
 * a seta desenhada antes atravessava a caixa que chegou depois.
 */
export function RefazQuemAtravessa(eventBus, modeling, elementRegistry) {
  CommandInterceptor.call(this, eventBus);
  this.postExecuted('shape.create', ({ context }) => {
    const s = context?.shape;
    if (!s || s.labelTarget || s.waypoints || !FLUXO.test(s.type)) return;
    const c = { x: s.x + 3, y: s.y + 3, width: s.width - 6, height: s.height - 6 };
    for (const seta of elementRegistry.filter((e) => e.type === 'bpmn:SequenceFlow' && e.waypoints)) {
      if (seta.source === s || seta.target === s) continue;
      const ws = seta.waypoints;
      if (ws.slice(1).some((p, i) => cruza(ws[i], p, c))) modeling.layoutConnection(seta);
    }
  });
}
/**
 * NENHUMA SETA COM DEFEITO FICA DEPOIS DE UM COMANDO. A rota é conferida quando nasce, mas fica
 * velha quando o desenho muda em volta: a raia que cresce ESTICA os pontos (`spaceTool`), a forma
 * que chega encosta, o vizinho que anda. Nas corridas 8 e 11 de 04/12 sobraram setas do bpmn-js
 * rentes a caixas que, com a geometria final, tinham rota limpa (custo 27 a 75 contra 321 a 951).
 * Em vez de caçar cada caminho, o fim de cada comando que mexe no desenho refaz o que tem defeito,
 * DENTRO do mesmo comando (um Ctrl+Z). Rota limpa não muda de cara.
 * ponytail: confere todas as setas a cada comando; num diagrama de aula são milissegundos.
 */
export function ArrumaSetas(eventBus, modeling, elementRegistry) {
  CommandInterceptor.call(this, eventBus);
  let arrumando = false;
  /**
   * ⚠ SÓ NO FIM DO COMANDO DE FORA. Rodando depois de cada `shape.move` de dentro, ele via o desenho
   * pela metade: a raia que cresce desce o losango e, só depois, o nome dele. A seta refeita no meio
   * punha o nome junto do losango já descido, e o nome descia mais 40 px por cima da borda da raia
   * (corrida 35 de 05/12). Quem mexe, em qualquer nível, marca; o gancho genérico do comando de fora
   * (nível 1, e ele vem depois do específico) arruma uma vez.
   */
  let nivel = 0;
  let mexeu = false;
  this.preExecute(4000, () => { nivel++; });
  this.postExecuted(['shape.create', 'elements.create', 'connection.create', 'elements.move', 'shape.move',
    'lane.resize', 'lane.add', 'shape.resize', 'spaceTool', 'connection.reconnect', 'shape.replace', 'elements.delete'], 100, () => { mexeu = true; });
  this.postExecuted(100, () => {
    if (nivel !== 1 || !mexeu || arrumando) return;
    mexeu = false;
    arrumando = true;
    // A PONTA SOLTA também: a raia de cima cresceu, as formas desceram 20 px e a seta ficou saindo
    // do ar acima de "Projeto já está na base?" (corrida 18 de 04/12). O custo não vê a ponta.
    try {
      for (const c of elementRegistry.filter((e) => e.type === 'bpmn:SequenceFlow' && e.waypoints)) {
        if (!c.source || !c.target || c.source === c.target) continue;
        try {
          if (!naBorda(c.waypoints[0], c.source, RETA.test(c.source.type)) || !naBorda(c.waypoints.at(-1), c.target, RETA.test(c.target.type))
            || temDefeito(c.waypoints, contexto(elementRegistry, c, c.source, c.target))) modeling.layoutConnection(c);
        } catch { /* arrumar é melhoria: nunca derruba o comando */ }
      }
    } finally {
      arrumando = false;
    }
  });
  this.postExecuted(1, () => { nivel = Math.max(0, nivel - 1); });
  eventBus.on('commandStack.changed', () => { nivel = 0; mexeu = false; });
}
inherits(ArrumaSetas, CommandInterceptor);
ArrumaSetas.$inject = ['eventBus', 'modeling', 'elementRegistry'];

inherits(RefazQuemAtravessa, CommandInterceptor);

/**
 * A saída nova de uma decisão pode tomar a ponta da irmã (`trocarPontas`), no mesmo comando: a
 * volta pelo topo e o "Sim" pela direita, em vez do "Sim" no topo e a volta contornando tudo.
 * Antes do `ArrumaSetas` (100), que só refaz seta com defeito.
 */
export function TrocaDePonta(eventBus, modeling, elementRegistry) {
  CommandInterceptor.call(this, eventBus);
  this.postExecuted('connection.create', 150, ({ context }) => {
    const nova = context?.connection;
    if (!nova?.waypoints || !nova.source || !nova.target || nova.type !== 'bpmn:SequenceFlow') return;
    const saidas = (f) => (/Gateway$/.test(f.type ?? '') ? f.outgoing ?? [] : []);
    // A CHEGADA numa decisão também escolhe junto com as saídas dela: o "Não" que nasceu antes
    // pegou a ponta da esquerda, "Cadastrar", logo ao lado, entrou por baixo, e o "Não" ficou
    // cortando a outra chegada (corrida 41 de 05/12).
    const outras = [...saidas(nova.source), ...saidas(nova.target)];
    for (const irma of outras.filter((c) => c !== nova && c.type === 'bpmn:SequenceFlow' && c.waypoints && c.target)) {
      try {
        const t = trocarPontas({ pontos: nova.waypoints, ctx: contexto(elementRegistry, nova, nova.source, nova.target) },
          { pontos: irma.waypoints, ctx: contexto(elementRegistry, irma, irma.source, irma.target) });
        if (t) { modeling.updateWaypoints(nova, t.nova); modeling.updateWaypoints(irma, t.irma); }
      } catch { /* trocar é melhoria: nunca derruba a ligação */ }
    }
  });
}
inherits(TrocaDePonta, CommandInterceptor);
TrocaDePonta.$inject = ['eventBus', 'modeling', 'elementRegistry'];
RefazQuemAtravessa.$inject = ['eventBus', 'modeling', 'elementRegistry'];

/**
 * A RESPOSTA DA DECISÃO junto da saída dela (4.3). O bpmn-js põe o rótulo no meio da seta, e a
 * seta que troca de raia levava o "Sim" para cima da borda — 3 rótulos cortados no juiz de 04/12.
 * Encostado na saída ele fica na raia do gateway e lê como a resposta daquela pergunta.
 */
export function RespostaNaSaida(eventBus, modeling, elementRegistry) {
  CommandInterceptor.call(this, eventBus);
  // 10 px da ponta: o contorno de seleção do gateway passa uns 6 px da caixa, e 6 px de folga
  // deixavam o "Sim" encostado nele (juiz de 04/12).
  const FOLGA = 10;
  const toca = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const livre = (caixa, r, dono = null, comSetas = true) => {
    const perto = { x: caixa.x - 2, y: caixa.y - 2, width: caixa.width + 4, height: caixa.height + 4 };
    return !elementRegistry.getAll().some((e) => {
      if (e === r || e === dono || e.hidden) return false;
      // A PRÓPRIA seta conta também: na corrida de 04/12 o "Não" ficou na curva dela, que subia
      // por dentro dele. O trecho ao lado do qual o rótulo está fica a FOLGA dele, e não cruza.
      if (e.waypoints) return comSetas && e.waypoints.slice(1).some((p, i) => cruza(e.waypoints[i], p, perto));
      if (e.labelTarget) return e.width > 0 && toca(perto, e);
      // A DIVISA entre raias (e a borda do pool) cortava o texto ao meio: "Faltam" de um lado e
      // "informações?" do outro (chamados 13, 14 e 19 de 05/12).
      if (/^bpmn:(Lane|Participant)$/.test(e.type)) {
        return perto.x < e.x + e.width && perto.x + perto.width > e.x
          && [e.y, e.y + e.height].some((y) => perto.y - 1 < y && perto.y + perto.height + 1 > y);
      }
      if (!FLUXO.test(e.type)) return false;
      return toca(perto, { x: e.x - 8, y: e.y - 8, width: e.width + 16, height: e.height + 16 });
    });
  };
  /**
   * O NOME DA DECISÃO fora das setas dela. O bpmn-js põe a pergunta embaixo do losango, e a
   * resposta que sai pela ponta de baixo passava por cima dela; a rota agora pode usar essa ponta
   * (`rotulosMoveis`), e o nome vai para o primeiro canto livre. Nome que ninguém cruza não muda.
   *
   * ⚠ E nome EM CIMA DE FORMA também sai: o bpmn-js (AdaptiveLabelPositioning) leva o nome para o
   * lado sem setas sem olhar o que está lá, e na corrida 33 de 05/12 duas perguntas ficaram por
   * cima da tarefa seguinte. Sem canto livre de tudo, vale um que só uma seta corta: seta sobre o
   * texto ainda se lê; tarefa sobre o texto, não.
   */
  const afastarNome = (g) => {
    const r = g?.label;
    if (!r || !/Gateway$/.test(g.type) || !visivel(r)) return;
    const meu = { x: r.x, y: r.y, width: r.width, height: r.height };
    const setas = [...(g.incoming ?? []), ...(g.outgoing ?? [])].filter((c) => c.waypoints);
    const sobreForma = !livre(meu, r, g, false);
    if (!sobreForma && !setas.some((c) => c.waypoints.slice(1).some((p, i) => cruza(c.waypoints[i], p, meu)))) return;
    const cx = g.x + g.width / 2; const m = 6;
    const lugares = [
      { x: cx - r.width / 2, y: g.y + g.height + m }, { x: cx - r.width / 2, y: g.y - m - r.height },
      { x: g.x - r.width, y: g.y - m - r.height }, { x: g.x + g.width, y: g.y - m - r.height },
      { x: g.x - r.width, y: g.y + g.height + m }, { x: g.x + g.width, y: g.y + g.height + m },
      // Colados ao eixo, ao lado da seta que sai pelo vértice: com a tarefa seguinte a 75 px, os
      // cantos de fora batiam nela (corrida 33).
      { x: cx + 2 * m, y: g.y + g.height + m }, { x: cx - 2 * m - r.width, y: g.y + g.height + m },
      { x: cx + 2 * m, y: g.y - m - r.height }, { x: cx - 2 * m - r.width, y: g.y - m - r.height },
    ].map((p) => ({ ...p, width: r.width, height: r.height }));
    const alvo = lugares.find((c) => livre(c, r, g)) ?? (sobreForma ? lugares.find((c) => livre(c, r, g, false)) : null);
    if (alvo) modeling.moveShape(r, { x: Math.round(alvo.x - r.x), y: Math.round(alvo.y - r.y) });
  };
  const posicionar = (seta) => {
    const r = seta?.label;
    const w = seta?.waypoints;
    if (!r || !w || w.length < 2 || !/Gateway$/.test(seta.source?.type ?? '')) return;
    // Dos dois lados da linha, logo depois do começo do trecho: primeiro o trecho que sai do
    // gateway, depois o seguinte (a seta que dobra cedo não deixa lugar no primeiro).
    // ⚠ E mais adiante no mesmo trecho: a seta que sai pelo vértice de baixo e corre rente à base
    // do losango não deixa lugar livre a 10 px, e a reserva punha o "Não" em cima dele (04/12).
    const lugaresNo = (a, b, d) => {
      const sx = Math.sign(b.x - a.x) || 1; const sy = Math.sign(b.y - a.y) || 1;
      return a.x === b.x
        ? [a.x + FOLGA, a.x - FOLGA - r.width].map((x) => ({ x, y: sy > 0 ? a.y + d : a.y - d - r.height }))
        : [a.y - FOLGA - r.height, a.y + FOLGA].map((y) => ({ x: sx > 0 ? a.x + d : a.x - d - r.width, y }));
    };
    const trecho = (a, b) => [FOLGA, FOLGA + 25, FOLGA + 50]
      .filter((d) => d + 20 < Math.abs(b.x - a.x) + Math.abs(b.y - a.y))
      .flatMap((d) => lugaresNo(a, b, d));
    /**
     * Encostado no FIM do primeiro trecho, quando o nome não cabe depois da folga: "Tem material"
     * (63 px) num vão de 65 px até a tarefa entrava 8 px nela (pobre 8 de 05/12). Até 8 px para trás
     * do vértice, onde o canto do losango é vazio; por isso o próprio losango não conta.
     */
    const noFim = (a, b) => {
      const k = a.x === b.x ? 'y' : 'x';
      const tam = k === 'y' ? r.height : r.width;
      const ini = b[k] > a[k] ? b[k] - FOLGA - tam : b[k] + FOLGA;
      if ((b[k] > a[k] ? a[k] - ini : ini + tam - a[k]) > 8) return [];
      return a.x === b.x
        ? [a.x + FOLGA, a.x - FOLGA - r.width].map((x) => ({ x, y: ini }))
        : [a.y - FOLGA - r.height, a.y + FOLGA].map((y) => ({ x: ini, y }));
    };
    const lugares = [...trecho(w[0], w[1]), ...(w.length > 2 ? trecho(w[1], w[2]) : [])];
    if (!lugares.length) lugares.push(...lugaresNo(w[0], w[1], FOLGA));
    const caixas = lugares.map((p) => ({ ...p, width: r.width, height: r.height }));
    const rentes = noFim(w[0], w[1]).map((p) => ({ ...p, width: r.width, height: r.height }));
    const alvo = caixas.find((c) => livre(c, r)) ?? rentes.find((c) => livre(c, r, seta.source)) ?? caixas[0];
    const dx = Math.round(alvo.x - r.x); const dy = Math.round(alvo.y - r.y);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) modeling.moveShape(r, { x: dx, y: dy });
  };
  // Prioridade baixa: depois do LabelBehavior do bpmn-js, que cria e arrasta o rótulo.
  this.postExecuted('element.updateLabel', 500, ({ context }) => { posicionar(context?.element); afastarNome(context?.element); });
  this.postExecuted(['connection.create', 'connection.layout', 'connection.updateWaypoints'], 500, ({ context }) => {
    posicionar(context?.connection);
    afastarNome(context?.connection?.source);
    afastarNome(context?.connection?.target);
  });
}
inherits(RespostaNaSaida, CommandInterceptor);
RespostaNaSaida.$inject = ['eventBus', 'modeling', 'elementRegistry'];

/**
 * ⚠ A SETA ACOMPANHA A FORMA quando a raia cresce ou some. O bpmn-js 18 (`lane.resize` sem dividir
 * e `lane.delete`) chama `makeSpace` SEM o `start`, e no SpaceToolHandler `ponto.y > undefined` é
 * falso: as formas descem e as setas ENTRE elas ficam no lugar antigo, soltas no ar (corrida por
 * voz de 04/12). O `start` sai da borda do que se move, 1 px antes dela.
 * ponytail: ponto entre o `spacePos` do bpmn-js e essa borda (até 10 px) não se move.
 */
export function SetaAcompanhaRaia(eventBus) {
  CommandInterceptor.call(this, eventBus);
  this.preExecute('spaceTool', 2000, ({ context }) => {
    if (context.start != null) return;
    const formas = (context.movingShapes ?? []).filter((e) => !e.waypoints && !e.labelTarget);
    if (!formas.length) return;
    const d = context.direction;
    context.start = d === 's' ? Math.min(...formas.map((e) => e.y)) - 1
      : d === 'n' ? Math.max(...formas.map((e) => e.y + e.height)) + 1
        : d === 'e' ? Math.min(...formas.map((e) => e.x)) - 1
          : Math.max(...formas.map((e) => e.x + e.width)) + 1;
  });
}
inherits(SetaAcompanhaRaia, CommandInterceptor);
SetaAcompanhaRaia.$inject = ['eventBus'];

/**
 * O NOME DA RAIA FICA LIVRE. O pool nasce com 20 px de folga em volta do conteúdo, e o `addLane` põe
 * a faixa do nome (30 px) por cima do que estava na borda: "Pessoa do time" cortava o círculo de
 * início em todas as corridas de 04/12. A borda esquerda do pool recua (e as raias com ela), sem
 * mexer em forma nem seta. Vale para a raia do tutor e para a do botão do bpmn-js.
 * ponytail: só raia deitada, a que o tutor cria; de pé, a faixa é em cima.
 */
export function NomeDaRaiaLivre(eventBus, modeling) {
  CommandInterceptor.call(this, eventBus);
  this.postExecuted('lane.add', 100, ({ context }) => {
    const raia = context.newLane;
    let pool = raia?.parent;
    while (pool && pool.type !== 'bpmn:Participant') pool = pool.parent;
    if (!pool || !isHorizontal(raia)) return;
    const formas = (pool.children ?? []).filter((e) => (e.labelTarget ? e.labelTarget.businessObject?.name : !e.waypoints && e.type !== 'bpmn:Lane'));
    if (!formas.length) return;
    const recuo = raia.x + 30 + 20 - Math.min(...formas.map((e) => e.x));
    if (recuo > 0) modeling.resizeLane(pool, { x: pool.x - recuo, y: pool.y, width: pool.width + recuo, height: pool.height });
  });
}
inherits(NomeDaRaiaLivre, CommandInterceptor);
NomeDaRaiaLivre.$inject = ['eventBus', 'modeling'];

export default {
  __init__: ['refazQuemAtravessa', 'trocaDePonta', 'arrumaSetas', 'respostaNaSaida', 'setaAcompanhaRaia', 'nomeDaRaiaLivre', 'textoLongeDoIcone'],
  layouter: ['type', RotaQueDesvia],
  refazQuemAtravessa: ['type', RefazQuemAtravessa],
  trocaDePonta: ['type', TrocaDePonta],
  arrumaSetas: ['type', ArrumaSetas],
  respostaNaSaida: ['type', RespostaNaSaida],
  setaAcompanhaRaia: ['type', SetaAcompanhaRaia],
  nomeDaRaiaLivre: ['type', NomeDaRaiaLivre],
  textoLongeDoIcone: ['type', TextoLongeDoIcone],
};
