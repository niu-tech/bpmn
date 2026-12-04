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
import { cruza, melhorRota } from './rotas.js';

const FLUXO = /Task|Event|Gateway|SubProcess|CallActivity|DataObjectReference|DataStoreReference/;
const caixa = (e) => ({ x: e.x, y: e.y, width: e.width, height: e.height });

function poolDe(el) {
  for (let p = el?.parent; p; p = p.parent) if (p.type === 'bpmn:Participant') return caixa(p);
  return null;
}

function contexto(registro, conexao, origem, destino) {
  const tudo = registro.getAll();
  return {
    origem: caixa(origem),
    destino: caixa(destino),
    pool: poolDe(origem),
    obstaculos: tudo.filter((e) => !e.waypoints && !e.labelTarget && FLUXO.test(e.type)
      && e !== origem && e !== destino).map(caixa),
    rotulos: tudo.filter((e) => e.labelTarget && e.labelTarget !== conexao && !e.hidden
      && e.width > 0 && String(e.businessObject?.name ?? '').trim()).map(caixa),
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
  const base = BpmnLayouter.prototype.layoutConnection.call(this, conexao, hints);
  const origem = hints.source || conexao.source;
  const destino = hints.target || conexao.target;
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
inherits(RefazQuemAtravessa, CommandInterceptor);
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
  const livre = (caixa, r, seta) => {
    const perto = { x: caixa.x - 2, y: caixa.y - 2, width: caixa.width + 4, height: caixa.height + 4 };
    return !elementRegistry.getAll().some((e) => {
      if (e === r || e.hidden) return false;
      // A PRÓPRIA seta conta também: na corrida de 04/12 o "Não" ficou na curva dela, que subia
      // por dentro dele. O trecho ao lado do qual o rótulo está fica a FOLGA dele, e não cruza.
      if (e.waypoints) return e.waypoints.slice(1).some((p, i) => cruza(e.waypoints[i], p, perto));
      if (e.labelTarget) return e.width > 0 && toca(perto, e);
      if (!FLUXO.test(e.type)) return false;
      return toca(perto, { x: e.x - 8, y: e.y - 8, width: e.width + 16, height: e.height + 16 });
    });
  };
  const posicionar = (seta) => {
    const r = seta?.label;
    const w = seta?.waypoints;
    if (!r || !w || w.length < 2 || !/Gateway$/.test(seta.source?.type ?? '')) return;
    // Dos dois lados da linha, logo depois do começo do trecho: primeiro o trecho que sai do
    // gateway, depois o seguinte (a seta que dobra cedo não deixa lugar no primeiro).
    const lugaresNo = (a, b) => {
      const sx = Math.sign(b.x - a.x) || 1; const sy = Math.sign(b.y - a.y) || 1;
      return a.x === b.x
        ? [a.x + FOLGA, a.x - FOLGA - r.width].map((x) => ({ x, y: sy > 0 ? a.y + FOLGA : a.y - FOLGA - r.height }))
        : [a.y - FOLGA - r.height, a.y + FOLGA].map((y) => ({ x: sx > 0 ? a.x + FOLGA : a.x - FOLGA - r.width, y }));
    };
    const lugares = [...lugaresNo(w[0], w[1]), ...(w.length > 2 ? lugaresNo(w[1], w[2]) : [])];
    const caixas = lugares.map((p) => ({ ...p, width: r.width, height: r.height }));
    const alvo = caixas.find((c) => livre(c, r, seta)) ?? caixas[0];
    const dx = Math.round(alvo.x - r.x); const dy = Math.round(alvo.y - r.y);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) modeling.moveShape(r, { x: dx, y: dy });
  };
  // Prioridade baixa: depois do LabelBehavior do bpmn-js, que cria e arrasta o rótulo.
  this.postExecuted('element.updateLabel', 500, ({ context }) => posicionar(context?.element));
  this.postExecuted(['connection.layout', 'connection.updateWaypoints'], 500, ({ context }) => posicionar(context?.connection));
}
inherits(RespostaNaSaida, CommandInterceptor);
RespostaNaSaida.$inject = ['eventBus', 'modeling', 'elementRegistry'];

export default {
  __init__: ['refazQuemAtravessa', 'respostaNaSaida'],
  layouter: ['type', RotaQueDesvia],
  refazQuemAtravessa: ['type', RefazQuemAtravessa],
  respostaNaSaida: ['type', RespostaNaSaida],
};
