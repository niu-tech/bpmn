// Gera openspec/apresentacoes/processo-do-time.html a partir do desenho da corrida 3.
// Uso (na raiz do bpmn): node <este arquivo> artifacts/descricao/corrida-3
import { readFileSync, writeFileSync } from 'node:fs';
const dir = process.argv[2];
const svg = readFileSync(`${dir}/diagrama.svg`, 'utf8').replace(/^[\s\S]*?(<svg)/, '$1');
const bpmn = readFileSync(`${dir}/diagrama.bpmn`, 'utf8');
const id = {};
for (const m of bpmn.matchAll(/<bpmn:\w+ id="([^"]+)"(?: name="([^"]*)")?/g)) if (m[2]) id[m[2]] = m[1];
const saidas = (el) => [...bpmn.matchAll(/<bpmn:sequenceFlow id="([^"]+)"[^>]*sourceRef="([^"]+)"/g)].filter((m) => m[2] === el).map((m) => m[1]);
const ach = (nome) => { const k = Object.keys(id).find((n) => n.startsWith(nome)); if (!k) throw new Error(nome); return id[k]; };

const P = 'Pessoa do time', C = 'Claude', T = 'Tech lead', D = 'Decisão';
const paradas = [
  ['1', P, 'Receber task e pegar projeto', 'O trabalho começa como hoje, pelo item no board. Nada muda para quem pega a task.'],
  ['2', C, 'Conferir estado das specs do projeto', 'Ao começar, o Claude mostra o que está aberto no projeto, os últimos registros e o que ficou pendente. Ninguém pede: acontece.'],
  ['?', D, 'Projeto já está na base', 'Se não está, o Claude cadastra antes de seguir. Se já está, segue direto para a próxima pergunta.', true],
  ['3', C, 'Cadastrar projeto na base', 'Cria a página do projeto. Se ele é anterior às specs, registra o que se sabe dele hoje: é o marco zero, sem documentar o projeto inteiro.'],
  ['?', D, 'Mudança nova', 'Mudança nova começa uma spec. Se não é nova, a pessoa retoma a que já está aberta.', true],
  ['4', P, 'Abrir a OpenSpec', 'A pessoa abre a OpenSpec no repositório do projeto, como já se faz. A norma continua morando no repositório.'],
  ['5', C, 'Acrescentar a spec na base', 'Na mesma conversa, o Claude põe a spec na base com a nota da mudança. A partir daí ela aparece entre as abertas.'],
  ['6', P, 'Retomar a spec', 'A base mostra onde a spec parou: tarefas feitas, registros e pendências.'],
  ['7', P, 'Implementar as tarefas', 'O trabalho de sempre, no repositório do projeto. Os dois caminhos de antes chegam aqui.'],
  ['8', C, 'Registrar o andamento', 'A cada entrega o Claude registra, com a identidade de quem fez. Um registro por entrega, nunca por mensagem. Se o envio falha, fica pendente e ele avisa.'],
  ['?', D, 'Todas as tarefas foram concluídas', 'Se não, volta a implementar. Se sim, segue para validar.', true],
  ['9', P, 'Validar a spec e abrir o PR', 'Verificar é um estado próprio da spec: tarefa marcada não vira aceite. O código e a revisão continuam no PR.'],
  ['10', P, 'Lançar no Azure Boards', 'O lançamento leva o link da spec, e a base guarda o link do item e do PR. Só links: nada é copiado de um lado para o outro.'],
  ['11', T, 'Revisar a entrega', 'Quem aceita revisa. Quem aceita em cada projeto ainda é uma decisão do piloto; aqui, o tech lead.'],
  ['?', D, 'Foi aceita', 'Se não, a pessoa ajusta e a entrega volta para a revisão. Se sim, a spec é arquivada.', true],
  ['12', P, 'Ajustar o que foi pedido', 'O retorno de quem revisou também entra como registro.'],
  ['13', C, 'Arquivar a spec', 'O Claude arquiva a spec e registra o fechamento: ela passa de aberta para feita, e o histórico do projeto fica completo.', false, 'Registrar o fechamento'],
].map(([n, quem, nome, texto, decisao, junto]) => {
  const el = ach(nome);
  const ids = [el, ...(decisao ? saidas(el) : [])];
  if (junto) ids.push(ach(junto), ach('Mudança documentada'));
  if (n === '1') ids.push('StartEvent_1', ...saidas('StartEvent_1'));
  return { n, quem, nome: Object.keys(id).find((k) => id[k] === el), texto, ids };
});

const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Processo do time com a base</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&family=Inter:wght@400;600&display=swap" rel="stylesheet">
<style>
/* VOICE work: material para apresentar ao time, sóbrio e exato
   IDEA o mapa do processo impresso numa folha, percorrido parada por parada como num treinamento
   PICTURE o próprio BPMN, grande, com a parada atual acesa em menta e o resto apagado
   COLOUR branco e preto, um campo de menta #b8f5d0 para a parada; à noite, preto com menta como tinta
   TYPE Space Grotesk 700 + Inter
   LAYOUT título no alto, a folha do diagrama na largura toda, embaixo o campo de menta com a parada e a lista; no celular, empilha */
:root{color-scheme:light dark;--bg:light-dark(#fff,#0c0c0c);--ink:light-dark(#111,#f2f2f2);--mut:light-dark(#555,#a8a8a8);--rule:light-dark(#e3e3e3,#2a2a2a);--mint:#b8f5d0;--mintInk:#0b2a18}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
html,body{margin:0}
body{background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,sans-serif;overflow-x:clip}
.band{padding:clamp(20px,3vw,40px) max(4vw,16px)}
h1{font:700 clamp(30px,4vw,46px)/1.05 'Space Grotesk',system-ui,sans-serif;letter-spacing:-.02em;margin:0 0 10px;text-wrap:balance;max-width:22em}
.lede{margin:0;max-width:62em;color:var(--mut)}
.lede b{color:var(--ink);font-weight:600}
.folha{position:relative;background:#fff;border-block:1px solid var(--rule)}
.rolo{overflow-x:auto;overflow-y:hidden;scroll-behavior:smooth;padding:8px 0}
.rolo svg{display:block;height:clamp(260px,56vh,640px);width:auto;max-width:none}
:fullscreen body,:fullscreen{background:var(--bg)}
.folha.toda .rolo svg{width:100%;height:auto}
.ferr{position:absolute;right:max(4vw,16px);top:10px;display:flex;gap:8px}
button{font:600 15px Inter,system-ui,sans-serif;min-height:44px;padding:0 16px;border-radius:8px;border:1px solid #111;background:#fff;color:#111;cursor:pointer}
button:hover{background:#f1f1f1}
button:focus-visible{outline:3px solid #0b8a4a;outline-offset:2px}
.apaga [data-element-id].no{opacity:.22;transition:opacity .25s}
.apaga [data-element-id].on{opacity:1}
#folha .djs-shape.on>.djs-visual>rect,#folha .djs-shape.on>.djs-visual>polygon,#folha .djs-shape.on>.djs-visual>circle{fill:var(--mint)!important;fill-opacity:1!important;stroke:#111!important;stroke-width:3px!important}
#folha .djs-connection.on>.djs-visual>path{stroke:#111!important;stroke-width:3px!important}
.painel{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:0}
.parada{background:var(--mint);color:var(--mintInk);padding:clamp(20px,3vw,36px) max(4vw,16px);display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 20px;align-content:start}
.num{font:700 clamp(48px,7vw,84px)/1 'Space Grotesk',system-ui,sans-serif;grid-row:span 3}
.quem{font-weight:600}
.parada h2{font:700 clamp(22px,2.6vw,30px)/1.15 'Space Grotesk',system-ui,sans-serif;margin:0}
.parada p{margin:6px 0 0;font-size:17px;max-width:36em}
.passa{grid-column:1/-1;display:flex;gap:10px;margin-top:18px;flex-wrap:wrap}
.passa button{border-color:var(--mintInk);background:transparent;color:var(--mintInk)}
.passa button:hover{background:#a3ebbf}
.passa span{align-self:center;font-size:14px}
.lista{padding:clamp(16px,2.4vw,28px) max(4vw,16px);margin:0;list-style:none;columns:2 16em;column-gap:28px}
.lista li{break-inside:avoid}
.lista button{all:unset;cursor:pointer;display:grid;grid-template-columns:2.2em minmax(0,1fr);gap:8px;padding:7px 6px;border-radius:6px;width:100%;box-sizing:border-box}
.lista button:hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}
.lista button:focus-visible{outline:3px solid #0b8a4a}
.lista button[aria-current=true]{background:color-mix(in srgb,var(--mint) 70%,transparent);color:#111}
.lista b{font-family:'Space Grotesk',system-ui,sans-serif;text-align:right}
.lista small{display:block;color:var(--mut);font-size:13px}
.lista button[aria-current=true] small{color:#333}
.nota{padding:14px max(4vw,16px) 28px;color:var(--mut);font-size:14px;border-top:1px solid var(--rule);margin:0}
@media(max-width:600px){.rolo svg{height:300px}}
@media(max-width:760px){.painel{grid-template-columns:minmax(0,1fr)}.ferr{position:static;padding:8px 16px 0;justify-content:flex-end}}
@media(prefers-reduced-motion:reduce){.rolo{scroll-behavior:auto}.apaga [data-element-id].no{transition:none}}
</style></head><body>
<header class="band">
<h1>Como o time trabalha com a base de specs</h1>
<p class="lede">O caminho de uma mudança, do começo do trabalho até a spec arquivada. <b>Os passos do Claude são a documentação passiva:</b> ninguém pede, e eles acontecem. O board e o PR continuam como hoje; a base só troca links com eles.</p>
</header>
<section class="folha apaga" id="folha" aria-label="Diagrama BPMN do processo">
<div class="ferr"><button id="toda" type="button" aria-pressed="false">Ver inteiro</button><button id="cheia" type="button">Tela cheia</button></div>
<div class="rolo" id="rolo">${svg}</div>
</section>
<section class="painel">
<div class="parada" aria-live="polite">
<div class="num" id="num"></div><div class="quem" id="quem"></div><h2 id="nome"></h2><p id="texto"></p>
<div class="passa"><button id="ant" type="button">Anterior</button><button id="prox" type="button">Próximo</button><span id="pos"></span></div>
</div>
<ol class="lista" id="lista"></ol>
</section>
<p class="nota">Proposta para o piloto da base de specs: o processo, quem aceita e o prazo ainda passam pelo aval do tech lead. Use as setas do teclado para andar pelas paradas.</p>
<script>
{
const P=${JSON.stringify(paradas)};
const folha=document.getElementById('folha'),rolo=document.getElementById('rolo'),svg=rolo.querySelector('svg');
const todos=[...svg.querySelectorAll('[data-element-id]')].filter(g=>!/^(Participant|Lane)/.test(g.dataset.elementId));
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
document.getElementById('lista').innerHTML=P.map((p,i)=>'<li><button type="button" data-i="'+i+'"><b>'+esc(p.n)+'</b><span>'+esc(p.nome)+'<small>'+esc(p.quem)+'</small></span></button></li>').join('');
const botoes=[...document.querySelectorAll('#lista button')];
let i=0;
const mostra=(k,rolar=true)=>{
  i=(k+P.length)%P.length;const p=P[i];
  const on=new Set(p.ids.flatMap(x=>[x,x+'_label']));
  for(const g of todos){const ok=on.has(g.dataset.elementId);g.classList.toggle('on',ok);g.classList.toggle('no',!ok)}
  document.getElementById('num').textContent=p.n;
  document.getElementById('quem').textContent=p.quem;
  document.getElementById('nome').textContent=p.n==='?'?p.nome:p.nome;
  document.getElementById('texto').textContent=p.texto;
  document.getElementById('pos').textContent=(i+1)+' de '+P.length;
  botoes.forEach((b,j)=>b.setAttribute('aria-current',j===i));
  const alvo=svg.querySelector('[data-element-id="'+p.ids[0]+'"]');
  if(rolar&&alvo&&!folha.classList.contains('toda')){
    const r=alvo.getBoundingClientRect(),c=rolo.getBoundingClientRect();
    rolo.scrollTo({left:rolo.scrollLeft+r.left-c.left-c.width/2+r.width/2});
  }
};
document.getElementById('ant').onclick=()=>mostra(i-1);
document.getElementById('prox').onclick=()=>mostra(i+1);
botoes.forEach(b=>b.onclick=()=>mostra(+b.dataset.i));
document.addEventListener('keydown',e=>{if(e.target.closest('input,textarea'))return;if(e.key==='ArrowRight'){mostra(i+1);e.preventDefault()}if(e.key==='ArrowLeft'){mostra(i-1);e.preventDefault()}});
const toda=document.getElementById('toda');
toda.onclick=()=>{const v=folha.classList.toggle('toda');toda.setAttribute('aria-pressed',v);toda.textContent=v?'Aproximar':'Ver inteiro';mostra(i)};
document.getElementById('cheia').onclick=()=>{const f=document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.();f?.catch?.(()=>{})};
mostra(0,false);
}
</script>
</body></html>`;
writeFileSync('openspec/apresentacoes/processo-do-time.html', html);
console.log('ok', paradas.length, 'paradas', Math.round(html.length / 1024), 'KB');
