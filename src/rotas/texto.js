/**
 * O NOME DA TAREFA LONGE DO ÍCONE DO TIPO. O bpmn-js centra o nome na caixa sem olhar o ícone do
 * canto (usuário, serviço, manual...), e um nome de três linhas começa embaixo dele: "Conferir
 * estado das specs" com o "C" coberto pela pessoa, "Registrar o fechamento" pela engrenagem
 * (corridas 18 a 22 de 04/12). Aqui o desenho é o do bpmn-js; só o texto desce até sair do canto.
 *
 * O nome longo demais para descer ("Lançar no Azure Boards com o link da spec", quatro linhas, corrida
 * 23 de 05/12) é refeito abaixo do ícone, com letra um ponto menor, e dois se ainda não couber.
 * ponytail: nome de cinco linhas ou mais passa da base da caixa (o nome curto é a regra do `NOME_DO_PASSO`).
 */
import inherits from 'inherits-browser';
import BaseRenderer from 'diagram-js/lib/draw/BaseRenderer';

const COM_ICONE = /^bpmn:(User|Service|Manual|Send|Receive|Script|BusinessRule)Task$/;
// O canto do ícone, em px da caixa (o bpmn-js desenha em x 12-15, y 12-18, com uns 20 px).
const CANTO = 30;

export function TextoLongeDoIcone(eventBus, bpmnRenderer, textRenderer) {
  BaseRenderer.call(this, eventBus, 1500);
  this._bpmn = bpmnRenderer;
  this._texto = textRenderer;
}
inherits(TextoLongeDoIcone, BaseRenderer);
TextoLongeDoIcone.$inject = ['eventBus', 'bpmnRenderer', 'textRenderer'];

TextoLongeDoIcone.prototype.canRender = (el) => !el.labelTarget && COM_ICONE.test(el.type);
TextoLongeDoIcone.prototype.getShapePath = function (el) { return this._bpmn.getShapePath(el); };

TextoLongeDoIcone.prototype.drawShape = function (parent, el) {
  const forma = this._bpmn.drawShape(parent, el);
  try {
    const texto = parent.querySelector('text');
    const linhas = [...(texto?.querySelectorAll('tspan') ?? [])].map((t) => ({ x: Number(t.getAttribute('x')), y: Number(t.getAttribute('y')) }));
    const fonte = Number(/font-size:\s*([\d.]+)/.exec(texto?.getAttribute('style') ?? '')?.[1]) || 12;
    // O topo da linha é a base menos a fonte; encosta se começa à esquerda do canto e acima dele.
    const encosta = linhas.filter((l) => l.x < CANTO && l.y - fonte < CANTO);
    if (!encosta.length) return forma;
    const precisa = CANTO - Math.min(...encosta.map((l) => l.y - fonte));
    const cabe = el.height - 4 - (linhas.at(-1).y + 3);
    if (precisa <= cabe) {
      texto.setAttribute('transform', `${texto.getAttribute('transform') ?? ''} translate(0, ${Math.round(precisa)})`.trim());
      return forma;
    }
    const nome = el.businessObject?.name ?? '';
    const fill = /fill:\s*([^;]+)/.exec(texto.getAttribute('style') ?? '')?.[1];
    for (const tam of [fonte - 1, fonte - 2]) {
      const novo = this._texto.createText(nome, {
        box: { width: el.width, height: el.height }, align: 'center-top',
        padding: { top: CANTO + 1, left: 5, right: 5, bottom: 2 }, style: { fontSize: tam, ...(fill ? { fill } : {}) },
      });
      const fundo = Math.max(...[...novo.querySelectorAll('tspan')].map((t) => Number(t.getAttribute('y'))));
      if (fundo + 3 <= el.height - 2 || tam === fonte - 2) {
        novo.setAttribute('class', texto.getAttribute('class') ?? 'djs-label');
        texto.replaceWith(novo);
        break;
      }
    }
  } catch { /* o texto é enfeite: nunca derruba o desenho */ }
  return forma;
};

export default TextoLongeDoIcone;
