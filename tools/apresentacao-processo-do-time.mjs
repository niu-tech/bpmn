// Gera openspec/apresentacoes/processo-do-time.html a partir de um desenho do tutor (diagrama.svg + .bpmn).
// Uso (na raiz do bpmn): node tools/apresentacao-processo-do-time.mjs artifacts/descricao/corrida-N
//
// 5.5 refeita (05/12). A primeira foi reprovada pelo dono: "Sim" e "Não" confusos, o caminho difícil de
// seguir e a interface fraca. Agora as paradas saem do PRÓPRIO desenho (ordem na tela, raia, respostas),
// a tela aproxima cada parada, e numa decisão cada resposta é um botão com a cor da sua seta.
import { readFileSync, writeFileSync } from 'node:fs';

const dir = process.argv[2];
if (!dir) { console.error('uso: node tools/apresentacao-processo-do-time.mjs <pasta da corrida>'); process.exit(2); }
// O time usa OpenSpec, Spec Kit ou outra estrutura (dono, 07/12): na página, "spec". O x da linha vem do
// desenho, centrado para o texto antigo; o novo, mais curto, desloca meia diferença (~5,7 px por letra).
const RENOMEAR = [['Abrir OpenSpec ', 'Abrir a spec '], ['Abrir OpenSpec no', 'Abrir a spec no']];
let svg = readFileSync(`${dir}/diagrama.svg`, 'utf8').replace(/^[\s\S]*?(<svg)/, '$1');
let xml = readFileSync(`${dir}/diagrama.bpmn`, 'utf8');
for (const [de, para] of RENOMEAR) {
  svg = svg.replace(new RegExp(`x="([\\d.]+)"([^>]*)>${de}<`), (_, x, resto) => `x="${(+x + (de.length - para.length) * 2.85).toFixed(2)}"${resto}>${para}<`);
  xml = xml.replaceAll(`name="${de}`, `name="${para}`);
}

const texto = (s) => String(s ?? '').replace(/&#10;/g, ' ').replace(/&#34;|&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attr = (tag, a) => { const m = new RegExp(`\\s${a}="([^"]*)"`).exec(tag); return m ? texto(m[1]) : null; };
const nos = new Map();
for (const [tag, tipo] of xml.matchAll(/<bpmn:(\w+(?:Task|Event|Gateway)|task)\s[^>]*>/g)) nos.set(attr(tag, 'id'), { id: attr(tag, 'id'), tipo, nome: attr(tag, 'name') ?? '' });
const setas = [...xml.matchAll(/<bpmn:sequenceFlow\s[^>]*>/g)].map(([t]) => ({ id: attr(t, 'id'), nome: attr(t, 'name') ?? '', de: attr(t, 'sourceRef'), para: attr(t, 'targetRef') }));
const caixa = {};
for (const [, el, x, y, w, h] of xml.matchAll(/bpmnElement="([^"]+)"[^>]*>\s*<dc:Bounds x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)) caixa[el] = { x: +x, y: +y, w: +w, h: +h };
const raias = [...xml.matchAll(/<bpmn:lane\s([^>]*)>([\s\S]*?)<\/bpmn:lane>/g)].map(([, a, corpo]) => ({ nome: attr(` ${a}`, 'name'), nos: [...corpo.matchAll(/<bpmn:flowNodeRef>([^<]+)</g)].map((m) => m[1]), y: 0 }));
for (const r of raias) r.y = Math.min(...r.nos.map((id) => caixa[id]?.y ?? Infinity));
raias.sort((a, b) => a.y - b.y);
const raiaDe = (id) => raias.find((r) => r.nos.includes(id))?.nome ?? '';

// O que cada parada quer dizer ao time. Pelo começo do nome: o desenho muda de corrida para corrida.
const TEXTOS = [
  [/recebida/i, 'A task chega pelo board, como hoje. É daqui que o caminho parte.'],
  [/^receber task/i, 'O trabalho começa como hoje, pelo item no board. Nada muda para quem pega a task.'],
  [/^conferir estado/i, 'Ao começar, o Claude mostra o que está aberto no projeto, os últimos registros e o que ficou pendente. Ninguém pede: acontece.'],
  [/^(o )?projeto j[aá] est[aá]/i, 'A base precisa conhecer o projeto antes da primeira spec.'],
  [/^cadastrar projeto/i, 'Cria a página do projeto. Se ele é anterior às specs, registra o que se sabe dele hoje: é o marco zero, sem documentar o projeto inteiro.'],
  [/mudan[cç]a nova/i, 'Mudança nova começa uma spec; se não é nova, a spec já existe e é só retomar.'],
  [/^abrir (a )?(open ?)?spec/i, 'A pessoa abre a spec no repositório do projeto, como já se faz: OpenSpec, Spec Kit ou a estrutura que o projeto usa. A spec continua morando no repositório.'],
  [/^acrescentar/i, 'Na mesma conversa, o Claude põe a spec na base com a nota da mudança. A partir daí ela aparece entre as abertas.'],
  [/^retomar/i, 'A base mostra onde a spec parou: tarefas feitas, registros e pendências.'],
  [/^implementar/i, 'O trabalho de sempre, no repositório do projeto. Os dois caminhos de antes chegam aqui.'],
  [/^registrar (o )?andamento/i, 'A cada entrega o Claude registra, com a identidade de quem fez. Um registro por entrega, nunca por mensagem. Se o envio falha, fica pendente e ele avisa.'],
  [/^todas as tarefas/i, 'Enquanto falta tarefa, o trabalho volta para a implementação.'],
  [/^validar/i, 'Verificar é um estado próprio da spec: tarefa marcada não vira aceite. O código e a revisão continuam no PR.'],
  [/^lan[cç]ar/i, 'O lançamento leva o link da spec, e a base guarda o link do item e do PR. Só links: nada é copiado de um lado para o outro.'],
  [/^revisar/i, 'Quem aceita revisa: aqui, o tech lead. O que ele decide entra na base como registro.'],
  [/^foi aceita/i, 'A revisão decide se a entrega fecha ou volta.'],
  [/^ajustar/i, 'O retorno de quem revisou também entra como registro, e a entrega volta para a revisão.'],
  [/^arquivar/i, 'O Claude arquiva a spec: ela passa de aberta para feita.'],
  [/^registrar (o )?fechamento/i, 'O fechamento entra na base, e o histórico do projeto fica completo.'],
  [/documentad/i, 'A mudança termina documentada: spec arquivada, registros na base e os links do item e do PR.'],
];
const explicar = (nome) => TEXTOS.find(([re]) => re.test(nome))?.[1] ?? '';

const sai = (id) => setas.filter((s) => s.de === id);
const decide = (n) => /Gateway/i.test(n.tipo) && sai(n.id).length >= 2;
const paradas = [...nos.values()].filter((n) => caixa[n.id] && (/task|Event$/i.test(n.tipo) || decide(n)) && !/boundary/i.test(n.tipo))
  .sort((a, b) => caixa[a.id].x - caixa[b.id].x || caixa[a.id].y - caixa[b.id].y);
let conta = 0;
const P = paradas.map((n) => {
  const tipo = /startevent/i.test(n.tipo) ? 'inicio' : /endevent/i.test(n.tipo) ? 'fim' : decide(n) ? 'decisao' : 'passo';
  return { id: n.id, tipo, n: tipo === 'passo' ? String(++conta) : tipo === 'decisao' ? '?' : '', nome: n.nome || (tipo === 'inicio' ? 'Início' : 'Fim'), quem: raiaDe(n.id), texto: explicar(n.nome), caixa: caixa[n.id] };
});
const indice = (id) => { // a parada onde uma seta chega: segue por junções sem nome até achar uma
  for (let k = 0, at = id; k < 10; k++) { const i = P.findIndex((p) => p.id === at); if (i >= 0) return i; at = sai(at)[0]?.para; } return -1;
};
for (const p of P) {
  p.setas = sai(p.id).map((s) => s.id);
  p.vai = sai(p.id).map((s) => indice(s.para)).filter((k) => k >= 0);
  if (p.tipo === 'decisao') p.respostas = sai(p.id).map((s) => ({ seta: s.id, rotulo: s.nome || 'Segue', para: indice(s.para), cor: /^sim\b/i.test(s.nome) ? 'sim' : /^n[aã]o\b/i.test(s.nome) ? 'nao' : 'outra' }));
}
const quem = raias.map((r) => r.nome);
const [, vx, vy, vw, vh] = /viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg) ?? [];

const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Processo do time com a base</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&family=Inter:wght@400;600&display=swap" rel="stylesheet">
<style>
/* VOICE work: material para o time ver junto, numa reunião, sem saber BPMN
   IDEA a folha de datasheet de um processo: o desenho exato, percorrido parada por parada
   PICTURE o próprio BPMN, aproximado na parada atual; numa decisão, as setas de cada resposta acesas na cor dela
   COLOUR faixa cobalto #1240e0, folha branca, zonas #eef2ff; Sim em verde #0a7d3b, Não em vermelho #c92a2a
   TYPE Space Grotesk 700 + Inter
   LAYOUT faixa do título, o desenho na largura toda, embaixo a parada (esquerda) e o caminho inteiro (direita); no celular, empilha */
:root{color-scheme:light dark;--bg:light-dark(#fff,#0a0d18);--ink:light-dark(#0d0f14,#eef0f6);--mut:light-dark(#4a5060,#a9afc0);--zona:light-dark(#eef2ff,#151b33);--rule:light-dark(#dfe3ee,#262d46);--cob:#1240e0;--sim:#0a7d3b;--nao:#c92a2a}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
html,body{margin:0}
body{background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,sans-serif;overflow-x:clip}
.faixa{background:var(--cob);color:#fff;padding:18px max(4vw,16px);display:flex;flex-wrap:wrap;gap:12px 28px;align-items:end;justify-content:space-between}
h1{font:700 clamp(26px,3.4vw,40px)/1.05 'Space Grotesk',system-ui,sans-serif;letter-spacing:-.02em;margin:0;max-width:20em}
.faixa p{margin:6px 0 0;max-width:46em;color:#dbe3ff}
.ferr{display:flex;gap:8px;flex-wrap:wrap}
button{font:600 15px Inter,system-ui,sans-serif;min-height:44px;padding:0 16px;border-radius:8px;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer}
button:focus-visible{outline:3px solid #ffb703;outline-offset:2px}
.faixa button:hover{background:#2b56ec}
.folha{background:#fff;border-bottom:1px solid var(--rule);height:clamp(300px,52vh,560px);position:relative}
.folha svg{position:absolute;inset:0;width:100%;height:100%}
.folha [data-element-id]{transition:opacity .25s}
.folha .apagado{opacity:.2}
.folha .aceso>.djs-visual>rect,.folha .aceso>.djs-visual>polygon,.folha .aceso>.djs-visual>circle{stroke:var(--cob)!important;stroke-width:4px!important;fill:#e3eaff!important}
.folha .sim>.djs-visual>path{stroke:var(--sim)!important;stroke-width:4px!important}
.folha .nao>.djs-visual>path{stroke:var(--nao)!important;stroke-width:4px!important}
.folha .outra>.djs-visual>path,.folha .segue>.djs-visual>path{stroke:var(--cob)!important;stroke-width:3px!important}
.folha .sim>.djs-visual text{fill:var(--sim)!important;font-weight:700}
.folha .nao>.djs-visual text{fill:var(--nao)!important;font-weight:700}
.painel{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);border-bottom:1px solid var(--rule)}
.parada{background:var(--zona);padding:clamp(20px,3vw,34px) max(4vw,16px)}
.topo{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap}
.num{font:700 clamp(44px,6vw,72px)/1 'Space Grotesk',system-ui,sans-serif;color:var(--cob)}
.chip{display:inline-flex;align-items:center;gap:8px;font-weight:600;font-size:15px}
.chip i{width:12px;height:12px;border-radius:3px;display:inline-block}
.parada h2{font:700 clamp(22px,2.6vw,30px)/1.15 'Space Grotesk',system-ui,sans-serif;margin:8px 0 0}
.parada p{margin:8px 0 0;font-size:17px;max-width:36em}
.respostas{display:grid;gap:10px;margin-top:18px}
.resp{display:grid;grid-template-columns:auto minmax(0,1fr);gap:12px;align-items:center;text-align:left;min-height:56px;padding:8px 16px;border-width:2px;background:var(--bg)}
.resp b{font:700 20px 'Space Grotesk',system-ui,sans-serif}
.resp.sim{border-color:var(--sim)}.resp.sim b{color:var(--sim)}
.resp.nao{border-color:var(--nao)}.resp.nao b{color:var(--nao)}
.resp.outra{border-color:var(--cob)}.resp.outra b{color:var(--cob)}
.resp:hover{background:var(--zona)}
.passa{display:flex;gap:10px;margin-top:22px;flex-wrap:wrap;align-items:center}
.passa span{color:var(--mut);font-size:14px}
.caminho{padding:clamp(16px,2.4vw,28px) max(4vw,16px);margin:0;list-style:none}
.caminho h3{font:700 18px 'Space Grotesk',system-ui,sans-serif;margin:0 0 8px}
.caminho ol{list-style:none;margin:0;padding:0;columns:2 15em;column-gap:24px}
.caminho li{break-inside:avoid;padding:2px 0}
.ir{all:unset;cursor:pointer;display:grid;grid-template-columns:2em minmax(0,1fr);gap:8px;padding:5px 6px;border-radius:6px;width:100%;box-sizing:border-box}
.ir:hover{background:var(--zona)}
.ir:focus-visible{outline:3px solid var(--cob)}
.ir[aria-current=true]{background:var(--cob);color:#fff}
.ir b{font-family:'Space Grotesk',system-ui,sans-serif;text-align:right;color:var(--cob)}
.ir[aria-current=true] b{color:#fff}
.ir small{display:block;font-size:13px;color:var(--mut)}
.ir[aria-current=true] small{color:#dbe3ff}
.mini{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:13px;margin:2px 0 4px 2.6em}
.mini .sim{color:var(--sim);font-weight:600}.mini .nao{color:var(--nao);font-weight:600}.mini .outra{color:var(--cob);font-weight:600}
.nota{padding:14px max(4vw,16px) 28px;color:var(--mut);font-size:14px;margin:0}
.dot{width:10px;height:10px;border-radius:3px;display:inline-block;margin-right:7px;vertical-align:1px}
.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
/* Tela grande: tudo numa tela só, que termina logo abaixo de "Anterior" e "Próximo" (dono, 07/12). O painel tem
   a altura da parada mais alta (medida no script), o desenho fica com o resto, e o caminho cabe em três colunas. */
@media(min-width:761px) and (min-height:540px){
  body{height:100dvh;display:flex;flex-direction:column;overflow:hidden}
  .faixa{flex:none;padding-block:14px}
  .folha{flex:1 1 0;height:auto;min-height:180px}
  .painel{flex:none;grid-template-columns:minmax(0,1fr) minmax(0,1.35fr);border-bottom:0}
  .parada{padding-block:18px 16px;overflow:auto}
  .num{font-size:clamp(40px,4.4vw,60px)}
  .respostas{grid-template-columns:repeat(auto-fit,minmax(13em,1fr));margin-top:14px}
  .passa{margin-top:16px}
  .caminho{padding-block:16px;overflow:auto;position:relative}
  .caminho ol{columns:3 13em;column-gap:16px}
  .ir{padding:3px 6px;font-size:14px;line-height:1.35}
  .mini{margin-top:0;font-size:12px}
  .nota{display:none}
}
/* Tela baixa (projetor de 720 linhas): título e textos menores, para sobrar altura para o desenho. */
@media(min-width:761px) and (min-height:540px) and (max-height:820px){
  .faixa{padding-block:10px}
  h1{font-size:clamp(24px,2.6vw,30px)}
  .faixa p{font-size:14px;line-height:1.4;margin-top:4px}
  .num{font-size:38px}
  .parada{padding-block:12px}
  .parada h2{font-size:22px;margin-top:4px}
  .parada p{font-size:15px;margin-top:4px}
  .resp{min-height:44px;padding-block:4px}
  .passa{margin-top:12px}
  .caminho{padding-block:12px}
  .caminho h3{margin-bottom:4px}
  .ir{font-size:13px;padding-block:2px}
}
@media(max-width:760px){.painel{grid-template-columns:minmax(0,1fr)}.folha{height:clamp(220px,62vw,420px)}}
@media(prefers-reduced-motion:reduce){.folha [data-element-id]{transition:none}}
</style></head><body>
<header class="faixa">
<div><h1>Como o time trabalha com a base de specs</h1>
<p>O caminho de uma mudança, do começo do trabalho até a spec arquivada. Os passos do Claude são a documentação passiva: ninguém pede, e eles acontecem.</p></div>
<div class="ferr"><button id="toda" type="button" aria-pressed="false">Ver inteiro</button><button id="cheia" type="button">Tela cheia</button></div>
</header>
<section class="folha" id="folha" aria-label="Diagrama BPMN do processo">${svg}</section>
<section class="painel" id="painel">
<div class="parada" aria-live="polite"><div id="dentro">
<div class="topo"><span class="num" id="num"></span><span class="chip" id="quem"></span></div>
<h2 id="nome"></h2><p id="texto"></p>
<div class="respostas" id="respostas"></div>
<div class="passa"><button id="ant" type="button">Anterior</button><button id="prox" type="button">Próximo</button><span id="pos"></span></div>
</div></div>
<nav class="caminho" aria-label="Todas as paradas"><h3>O caminho inteiro</h3><ol id="lista"></ol></nav>
</section>
<p class="nota">Proposta da base de specs do time. As setas do teclado andam pelas paradas; numa decisão, escolha a resposta para seguir por ela.</p>
<script>
{
const P=${JSON.stringify(P)};
const QUEM=${JSON.stringify(quem)};
const CORES=['#1240e0','#b4440f','#0f766e','#7a2fb8','#5c6b00'];
const TODO=[${+vx},${+vy},${+vw},${+vh}];
const folha=document.getElementById('folha'),svg=folha.querySelector('svg');
svg.removeAttribute('width');svg.removeAttribute('height');svg.setAttribute('preserveAspectRatio','xMidYMid meet');
const gs=[...svg.querySelectorAll('[data-element-id]')].filter(g=>!/^(Participant|Lane|Collaboration)/.test(g.dataset.elementId));
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const cor=q=>CORES[Math.max(0,QUEM.indexOf(q))%CORES.length];
const chip=q=>q?'<i style="background:'+cor(q)+'"></i>'+esc(q):'';
// Quem faz vira a cor da raia (a mesma do chip da parada): a linha cabe em uma altura só.
document.getElementById('lista').innerHTML=P.map((p,i)=>'<li><button class="ir" type="button" data-i="'+i+'" title="'+esc(p.quem)+'"><b>'+esc(p.n||'·')+'</b><span><i class="dot" style="background:'+cor(p.quem)+'"></i>'+esc(p.nome)+'<span class="vh">, '+esc(p.quem)+'</span></span></button>'
  +(p.respostas?'<div class="mini">'+p.respostas.map(r=>'<span class="'+r.cor+'">'+esc(r.rotulo)+' → '+esc(r.para>=0?(P[r.para].tipo==='passo'?P[r.para].n:P[r.para].nome):'?')+'</span>').join('')+'</div>':'')+'</li>').join('');
const irs=[...document.querySelectorAll('.ir')];
let i=0,todo=false,vb=TODO.slice(),anim=0;
// A janela: a parada e para onde as setas dela vão (a volta de "Ajustar" para a revisão aparece), com folga.
const janela=p=>{
  const cs=[p.caixa,...p.vai.map(k=>P[k].caixa)];
  const x0=Math.min(...cs.map(c=>c.x))-120,x1=Math.max(...cs.map(c=>c.x+c.w))+120;
  const y0=Math.min(...cs.map(c=>c.y))-60,y1=Math.max(...cs.map(c=>c.y+c.h))+60;
  const a=folha.clientWidth/Math.max(1,folha.clientHeight);
  let w=Math.max(x1-x0,(y1-y0)*a,560),h=w/a;
  if(w>TODO[2]){w=TODO[2];h=w/a}
  const x=Math.max(TODO[0],Math.min((x0+x1)/2-w/2,TODO[0]+TODO[2]-w));
  const y=h>=TODO[3]?TODO[1]+(TODO[3]-h)/2:Math.max(TODO[1],Math.min((y0+y1)/2-h/2,TODO[1]+TODO[3]-h));
  return [x,y,w,h];
};
const ir=(alvo)=>{
  cancelAnimationFrame(anim);
  const de=vb.slice(),t0=performance.now(),dur=matchMedia('(prefers-reduced-motion: reduce)').matches?0:380;
  const passo=t=>{const k=dur?Math.min(1,(t-t0)/dur):1,e=1-(1-k)**3;vb=de.map((v,j)=>v+(alvo[j]-v)*e);svg.setAttribute('viewBox',vb.join(' '));if(k<1)anim=requestAnimationFrame(passo)};
  anim=requestAnimationFrame(passo);
};
// O texto da parada, sem mexer no desenho: serve à tela e à medida do painel.
const preenche=p=>{
  document.getElementById('num').textContent=p.n||(p.tipo==='inicio'?'Início':'Fim');
  document.getElementById('quem').innerHTML=chip(p.quem);
  document.getElementById('nome').textContent=p.nome;
  document.getElementById('texto').textContent=p.texto;
  document.getElementById('respostas').innerHTML=(p.respostas??[]).map(r=>'<button type="button" class="resp '+r.cor+'" data-para="'+r.para+'"><b>'+esc(r.rotulo)+'</b><span>'+esc(r.para>=0?(P[r.para].tipo==='passo'?P[r.para].n+'. ':'')+P[r.para].nome:'')+'</span></button>').join('');
};
// Tela grande: o painel fica com a altura da parada mais alta, para "Anterior" e "Próximo" não pularem e o
// desenho não mudar de tamanho de uma parada para outra.
const painel=document.getElementById('painel'),dentro=document.getElementById('dentro');
const mede=()=>{
  if(getComputedStyle(document.body).display!=='flex'){painel.style.height='';return}
  const ps=getComputedStyle(dentro.parentElement);let alto=0;
  for(const p of P){preenche(p);alto=Math.max(alto,dentro.offsetHeight)}
  painel.style.height=Math.ceil(alto+parseFloat(ps.paddingTop)+parseFloat(ps.paddingBottom))+'px';
};
const mostra=k=>{
  i=(k+P.length)%P.length;const p=P[i];
  const on=new Set([p.id,p.id+'_label']),tom={};
  for(const s of p.setas){on.add(s);on.add(s+'_label')}
  for(const k of p.vai)on.add(P[k].id);
  for(const r of p.respostas??[]){tom[r.seta]=tom[r.seta+'_label']=r.cor;if(r.para>=0){on.add(P[r.para].id)}}
  for(const g of gs){const id=g.dataset.elementId;g.classList.remove('aceso','apagado','sim','nao','outra','segue');
    if(!on.has(id)){g.classList.add('apagado');continue}
    if(id===p.id)g.classList.add('aceso');else if(tom[id])g.classList.add(tom[id]);else if(p.setas.includes(id.replace(/_label$/,'')))g.classList.add('segue')}
  preenche(p);
  document.querySelectorAll('.resp').forEach(b=>b.onclick=()=>+b.dataset.para>=0&&mostra(+b.dataset.para));
  document.getElementById('pos').textContent='Parada '+(i+1)+' de '+P.length;
  irs.forEach((b,j)=>b.setAttribute('aria-current',j===i));
  if(getComputedStyle(document.body).display==='flex')irs[i].scrollIntoView({block:'nearest',inline:'nearest'}); // tela baixa: a lista rola por dentro
  ir(todo?TODO:janela(p));
};
document.getElementById('ant').onclick=()=>mostra(i-1);
document.getElementById('prox').onclick=()=>mostra(i+1);
irs.forEach(b=>b.onclick=()=>mostra(+b.dataset.i));
document.addEventListener('keydown',e=>{if(e.key==='ArrowRight'){mostra(i+1);e.preventDefault()}if(e.key==='ArrowLeft'){mostra(i-1);e.preventDefault()}});
const toda=document.getElementById('toda');
toda.onclick=()=>{todo=!todo;toda.setAttribute('aria-pressed',todo);toda.textContent=todo?'Aproximar':'Ver inteiro';mostra(i)};
document.getElementById('cheia').onclick=()=>{const f=document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.();f?.catch?.(()=>{})};
const ro=new ResizeObserver(()=>{cancelAnimationFrame(anim);vb=todo?TODO.slice():janela(P[i]);svg.setAttribute('viewBox',vb.join(' '))});
ro.observe(folha);
let largura=0;
new ResizeObserver(()=>{if(painel.clientWidth!==largura){largura=painel.clientWidth;mede();mostra(i)}}).observe(painel);
document.fonts?.ready.then(()=>{mede();mostra(i)});
mostra(0);
}
</script>
</body></html>`;
writeFileSync('openspec/apresentacoes/processo-do-time.html', html);
console.log('ok', P.length, 'paradas', P.filter((p) => p.respostas).length, 'decisoes', P.filter((p) => !p.texto).map((p) => p.nome), Math.round(html.length / 1024), 'KB');
