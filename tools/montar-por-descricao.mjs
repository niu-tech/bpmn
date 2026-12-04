/**
 * Monta um processo a partir de uma DESCRIÇÃO EM TURNOS, como uma pessoa falaria, e JULGA o desenho.
 *
 * Por que existe (dono, 2026-12-03): *"descrever de uma maneira como uma pessoa descreveria, e
 * analisar e fazer as melhorias no fluxo (...) na primeira vez que eu usei, ele não estava
 * utilizando o gateway corretamente, sobrepunha texto"*. O `medir-construcao.mjs` mede TEMPO de um
 * pedido só; este manda a conversa inteira e responde outra pergunta: **o desenho que saiu é o
 * processo que foi descrito, e dá para ler?**
 *
 * O que ele julga, sem olho humano:
 *   - pontas soltas: nó sem entrada (que não é início) ou sem saída (que não é fim);
 *   - decisão: gateway que abre precisa de 2+ saídas, todas com resposta escrita; gateway com uma
 *     entrada e uma saída é enfeite; "Sim"/"Não" na seta que ENTRA é o defeito de 2026-11-17;
 *   - leitura: forma sobre forma, RÓTULO sobre forma e rótulo sobre rótulo (a dívida T13, que o
 *     medidor da bateria não vê), texto que vaza da caixa e seta que atravessa caixa;
 *   - raias: quem ficou em qual raia, e quem ficou fora de todas;
 *   - o `esperado` do roteiro (raias, inícios, fins, decisões, tarefas).
 *
 * ⚠ Gasta UMA sessão Live da chave do dono. A chave sai do `.env` git-ignored e nunca é impressa.
 *
 * Uso:
 *   node tools/montar-por-descricao.mjs avaliacao/descricoes/processo-openspec-infis.json
 *   node tools/montar-por-descricao.mjs <roteiro.json> --url https://niu-tech.github.io/bpmn/ --ver
 *   node tools/montar-por-descricao.mjs <roteiro.json> --arquivo <diagrama.bpmn>   # so' julga: sem sessao, sem cota
 *
 * `--arquivo` existe para afinar o JUIZ sem gastar sessao (o desenho de uma corrida anterior entra
 * pelo "restaurar" do proprio produto) e para julgar um desenho de referencia feito a mao.
 *
 * Saída em `artifacts/descricao/<nome>/`: `resultado.json`, `diagrama.bpmn`, `diagrama.svg`,
 * `diagrama.png`, `tela.png`, `colhido.json` (a geometria crua) e `sessao.json` (o diario, com os
 * argumentos de cada chamada). Sai com código 1 quando há defeito, para servir de portão.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { dirigir } from './drive-page.mjs';
import { quadrosDoWav, quadrosMudos } from './injetar-fala.mjs';

/**
 * MICROFONE MUDO para a conversa digitada. Sem ele o Chromium põe o TOM sintético no microfone
 * que o site abre, o VAD do Gemini ouve o bipe como fala e interrompe o tutor: na corrida de
 * 2026-12-04 foram 3 `ws.interrupted`, o aviso de eco na tela e um turno fechado sem resposta.
 * Era defeito do instrumento, não do site. WAV PCM16 mono 16 kHz, cabeçalho canônico de 44 bytes.
 */
function wavMudo(caminho, segundos = 2) {
  const dados = 16000 * 2 * segundos;
  const b = Buffer.alloc(44 + dados);
  b.write('RIFF', 0); b.writeUInt32LE(36 + dados, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(dados, 40);
  writeFileSync(caminho, b);
  return caminho;
}

const argv = process.argv.slice(2);
const arg = (nome, padrao = null) => { const i = argv.indexOf(nome); return i >= 0 ? argv[i + 1] : padrao; };

function chaveDoEnv() {
  if (!existsSync('.env')) return null;
  const m = /^\s*(?:GEMINI_API_KEY|GOOGLE_API_KEY)\s*=\s*(.+?)\s*$/m.exec(readFileSync('.env', 'utf8'));
  return m ? m[1].replace(/^["']|["']$/g, '') : null;
}

const CONECTAR = (chave, voz = false) => `
  window.__btn = (txt) => [...document.querySelectorAll('.bpmn-assist__panel button')].find((b) => b.textContent.trim() === txt);
  document.querySelector('.bpmn-assist__toggle').click();
  document.querySelector('#bpmn-assist-key').value = ${JSON.stringify(chave)};
  const c = document.querySelector('#bpmn-assist-consent');
  c.checked = true; c.dispatchEvent(new Event('change'));
  for (let i = 0; i < 40 && !window.__btn('Começar'); i++) await new Promise((r) => setTimeout(r, 250));
  window.__btn('Começar').click();
  const estado = () => document.querySelector('.bpmn-assist__status').textContent;
  for (let i = 0; i < 40 && estado() !== 'pronto'; i++) await new Promise((r) => setTimeout(r, 500));
  // Por VOZ a fala entra injetada (5.3), e o microfone falso desligado não fala por cima dela.
  // A porta da voz é o botão do microfone ("Falar com o …"): ele leva a sessão ao modo voz.
  ${voz ? `document.querySelector('.bpmn-assist__panel button[aria-label^="Falar com"]')?.click();
  for (let i = 0; i < 40 && !(window.__bpmnAssist.estado.modo === 'voz' && estado() === 'pronto'); i++) await new Promise((r) => setTimeout(r, 500));
  // ⚠ Espera o microfone ABRIR antes de fechar: com a sessão já pronta, o fechar rodava antes de
  // ele abrir, e ele abria depois, mandando o silêncio do microfone falso no meio da fala injetada
  // (turno 1 sem resposta, CDP sem resposta em 180 s, 2 corridas de 04/12).
  for (let i = 0; i < 40 && !window.__bpmnAssist.estado.micOn; i++) await new Promise((r) => setTimeout(r, 250));
  for (let i = 0; i < 20 && window.__bpmnAssist.estado.micOn; i++) { await window.__bpmnAssist.pararMicrofone(); await new Promise((r) => setTimeout(r, 250)); }` : ''}
  return { ok: estado() === 'pronto', estado: estado(), modo: window.__bpmnAssist.estado.modo };`;

/**
 * Um turno: manda o texto e espera o modelo FECHAR o turno depois da última ferramenta.
 *
 * ⚠ "6 s sem ferramenta" (o critério do `medir-construcao`) não serve aqui: entre dois turnos de
 * uma conversa, o silêncio de uma volta longa ao modelo seria lido como fim, e a fala seguinte
 * entraria por cima do desenho ainda em andamento. O fim é o `ws.turn-complete` DEPOIS da última
 * chamada, mais 4 s de calma.
 */
const TURNO = (texto, quadros = null) => `
  const util = (e) => /^(ws|tool|out)\\./.test(e.key);
  const antes = window.__bpmnAssist.eventos.filter(util).length;
  ${quadros ? `await window.__bpmnAssist.injetarFala(${JSON.stringify(quadros)});` : `
  const ta = document.querySelector('.bpmn-assist__composer textarea');
  ta.value = ${JSON.stringify(texto)};
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  window.__btn('Enviar').click();`}
  let ultimo = antes, calmo = 0, motivo = 'teto de 4 min';
  for (let i = 0; i < 600; i++) {
    await new Promise((r) => setTimeout(r, 400));
    const novos = window.__bpmnAssist.eventos.filter(util).slice(antes).map((e) => e.key);
    if (antes + novos.length !== ultimo) { ultimo = antes + novos.length; calmo = 0; continue; }
    calmo++;
    const fechou = novos.lastIndexOf('ws.turn-complete') > Math.max(novos.lastIndexOf('tool.executando'), novos.lastIndexOf('tool.concluida'));
    if (fechou && calmo >= 10) { motivo = 'turno fechado'; break; }
    if (calmo >= 100) { motivo = '40 s de silencio sem fecho'; break; }
  }
  // E a FALA terminar de tocar: o turno fecha no servidor com segundos de audio ainda na fila, e
  // o texto seguinte cortava o tutor no meio (3 ws.interrupted na corrida de 2026-12-04).
  // \`som.buffer\` vem a cada ~3 s com o que falta tocar; espera um que diga zero (teto de 40 s).
  const tocando = () => { const s = window.__bpmnAssist.eventos.filter((e) => e.key === 'som.buffer').at(-1); return s && !/ms=0\\b/.test(String(s.detail)); };
  for (let i = 0; i < 100 && tocando(); i++) await new Promise((r) => setTimeout(r, 400));
  const ev = window.__bpmnAssist.eventos.filter(util).slice(antes);
  return {
    fim: motivo,
    verbos: ev.filter((e) => e.key === 'tool.executando').map((e) => e.detail ?? null),
    formas: window.__bpmnAssist.desenho.nos.length,
    fala: ([...document.querySelectorAll('.bpmn-assist__msg')].filter((m) => !m.className.includes('tool')).at(-1)?.textContent ?? '').slice(0, 500),
  };`;

/** O desenho como o aluno o vê: caixas na TELA (ver `MEDIR_SOBREPOSICAO` da bateria), rótulos, texto e setas. */
const COLHER = `
  const caixa = (n) => { if (!n) return null; const r = n.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; };
  const g = (id) => document.querySelector('g.djs-shape[data-element-id="' + id + '"]');
  const d = window.__bpmnAssist.desenho;
  const formas = d.nos.map((n) => {
    const no = g(n.id);
    const hit = no && no.querySelector('.djs-hit');
    const visual = no && no.querySelector('.djs-visual');
    return {
      ...n,
      caixa: caixa(no),
      conteiner: !!hit && /djs-hit-no-move|djs-hit-stroke/.test(hit.getAttribute('class') || ''),
      // O texto DENTRO da caixa, medido contra o contorno dela: é como "vazou" vira número.
      contorno: caixa(visual && visual.querySelector('rect, circle, polygon')),
      texto: caixa(visual && visual.querySelector('text')),
    };
  });
  const rotulos = [...document.querySelectorAll('g.djs-shape[data-element-id$="_label"]')].map((n) => ({
    id: n.getAttribute('data-element-id'),
    dono: n.getAttribute('data-element-id').replace(/_label$/, ''),
    texto: (n.textContent || '').trim(),
    // O TEXTO, não o grupo: o grupo leva a área de clique e o contorno de seleção, que ninguém vê,
    // e fazia um "Sim" a 10 px do gateway contar como "por cima" dele (04/12).
    caixa: caixa(n.querySelector('text') ?? n),
  })).filter((r) => r.texto && r.caixa && r.caixa.w && r.caixa.h);
  // Pontos de cada seta, em coordenada de tela, de 6 em 6 px.
  const setas = d.ligacoes.map((l) => {
    // A LINHA e' o caminho mais comprido do grupo: o primeiro path e' a ponta da seta (o marcador
    // mora dentro do grupo), e medir a ponta fez todas as setas terem os mesmos 6 pontos.
    const p = [...document.querySelectorAll('g.djs-connection[data-element-id="' + l.id + '"] path')]
      .sort((x, y) => y.getTotalLength() - x.getTotalLength())[0];
    if (!p) return { ...l, pontos: [] };
    const m = p.getScreenCTM(); const total = p.getTotalLength(); const pontos = [];
    for (let s = 0; s <= total; s += 6) { const q = p.getPointAtLength(s); pontos.push([Math.round(q.x * m.a + q.y * m.c + m.e), Math.round(q.x * m.b + q.y * m.d + m.f)]); }
    return { ...l, pontos };
  });
  // O arquivo, pelos botões do próprio produto: o download vira blob, e o blob é lido aqui.
  let pego = null; const orig = URL.createObjectURL;
  URL.createObjectURL = (b) => { pego = b; return orig.call(URL, b); };
  const baixar = async (sel) => { pego = null; document.querySelector(sel)?.click(); for (let i = 0; i < 20 && !pego; i++) await new Promise((r) => setTimeout(r, 150)); return pego ? await pego.text() : null; };
  const xml = await baixar('#bz-save-bpmn');
  const svg = await baixar('#bz-save-svg');
  URL.createObjectURL = orig;
  return { formas, rotulos, setas, xml, svg, sessao: window.__bpmnAssist.capturar?.() ?? null, mensagens: window.__bpmnAssist.mensagens.map((m) => ({ role: m.role, turn: m.turn, text: String(m.text ?? '').slice(0, 600) })) };`;

/** Poe um .bpmn salvo na tela pelo "restaurar" do produto. `alert` calado: no headless ele trava a pagina. */
const RESTAURAR = (xml) => `
  window.alert = () => {}; window.confirm = () => true;
  localStorage.setItem('bpmn.autosave.xml', ${JSON.stringify(xml)});
  document.querySelector('#bz-restore-local').click();
  await new Promise((r) => setTimeout(r, 1500));
  return { formas: window.__bpmnAssist.desenho.nos.length };`;

const toca = (a, b, folga = 2) => a.x + a.w - folga > b.x && b.x + b.w - folga > a.x && a.y + a.h - folga > b.y && b.y + b.h - folga > a.y;
const contem = (fora, dentro) => dentro.x >= fora.x && dentro.y >= fora.y && dentro.x + dentro.w <= fora.x + fora.w && dentro.y + dentro.h <= fora.y + fora.h;
const palavras = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** O julgamento. Puro: recebe o que a página colheu e devolve os defeitos, cada um com o porquê. */
export function julgar({ formas, rotulos, setas }, esperado = {}) {
  const defeitos = [];
  const nome = (id) => { const f = formas.find((x) => x.id === id); return f ? `${f.nome ?? '(sem nome)'} [${f.tipo}]` : id; };
  const deFluxo = (f) => /Task|Event|Gateway|SubProcess|CallActivity/.test(f.tipo);
  const seq = setas.filter((s) => s.tipo === 'SequenceFlow');
  const nos = formas.filter(deFluxo);

  for (const f of nos) {
    const entra = seq.filter((s) => s.para === f.id); const sai = seq.filter((s) => s.de === f.id);
    if (!entra.length && !/StartEvent|BoundaryEvent/.test(f.tipo)) defeitos.push({ tipo: 'ponta solta', onde: nome(f.id), porque: 'nada chega nele' });
    if (!sai.length && !/EndEvent/.test(f.tipo)) defeitos.push({ tipo: 'ponta solta', onde: nome(f.id), porque: 'nada sai dele' });
    if (!/Gateway/.test(f.tipo)) continue;
    if (entra.length <= 1 && sai.length <= 1) defeitos.push({ tipo: 'gateway', onde: nome(f.id), porque: `uma entrada e ${sai.length} saida: nao decide nem junta nada` });
    if (sai.length >= 2 && !/Parallel/.test(f.tipo)) {
      if (!f.nome) defeitos.push({ tipo: 'gateway', onde: nome(f.id), porque: 'abre caminhos e nao tem a pergunta escrita' });
      for (const s of sai.filter((x) => !x.nome)) defeitos.push({ tipo: 'gateway', onde: nome(f.id), porque: `a saida para "${nome(s.para)}" nao tem resposta escrita` });
      // Vinda de OUTRO gateway é a resposta dele ("já está na base? —Sim→ é nova?"): certo (04/12).
      for (const s of entra.filter((x) => /^(sim|n[aã]o)$/i.test(x.nome ?? '') && !/Gateway/.test(formas.find((f) => f.id === x.de)?.tipo ?? ''))) defeitos.push({ tipo: 'gateway', onde: nome(f.id), porque: `"${s.nome}" esta na seta que ENTRA, vinda de "${nome(s.de)}"` });
    }
  }

  const solidas = formas.filter((f) => f.caixa && f.caixa.w && f.caixa.h && !f.conteiner && !/Participant|Lane/.test(f.tipo));
  for (let i = 0; i < solidas.length; i++) for (let j = i + 1; j < solidas.length; j++) {
    if (toca(solidas[i].caixa, solidas[j].caixa)) defeitos.push({ tipo: 'sobreposicao', onde: nome(solidas[i].id), porque: `por cima de "${nome(solidas[j].id)}"` });
  }
  for (const r of rotulos) {
    for (const f of solidas) if (f.id !== r.dono && toca(r.caixa, f.contorno ?? f.caixa)) defeitos.push({ tipo: 'rotulo', onde: `"${r.texto}"`, porque: `por cima de "${nome(f.id)}"` });
    for (const o of rotulos) if (o.id > r.id && toca(r.caixa, o.caixa)) defeitos.push({ tipo: 'rotulo', onde: `"${r.texto}"`, porque: `por cima do rotulo "${o.texto}"` });
  }
  for (const f of solidas.filter((x) => /Task|SubProcess|CallActivity/.test(x.tipo) && x.texto && x.contorno)) {
    if (!contem({ x: f.contorno.x - 2, y: f.contorno.y - 2, w: f.contorno.w + 4, h: f.contorno.h + 4 }, f.texto)) defeitos.push({ tipo: 'texto', onde: nome(f.id), porque: 'o nome vaza da caixa' });
  }
  // SETA SOLTA: a ponta não encosta na forma (04/12: a raia cresceu, as formas desceram e as setas
  // entre elas ficaram no lugar antigo — o olho viu, e o juiz não contava). A ponta certa fica NA
  // borda; a folga é proporcional à forma porque a tela muda de zoom (o gateway tem 65 px numa
  // corrida e 21 px no --arquivo). Com 8 px fixos, a ponta 15 px acima do gateway passava.
  const porId = Object.fromEntries(formas.map((f) => [f.id, f]));
  const encosta = (p, f) => {
    if (!f?.caixa) return false;
    const F = Math.max(1.5, 0.06 * Math.min(f.caixa.w, f.caixa.h));
    return p[0] >= f.caixa.x - F && p[0] <= f.caixa.x + f.caixa.w + F && p[1] >= f.caixa.y - F && p[1] <= f.caixa.y + f.caixa.h + F;
  };
  for (const s of seq) {
    if (s.pontos?.length > 1 && (!encosta(s.pontos[0], porId[s.de]) || !encosta(s.pontos.at(-1), porId[s.para]))) {
      defeitos.push({ tipo: 'seta', onde: `${nome(s.de)} -> ${nome(s.para)}`, porque: 'solta: a ponta não encosta na forma' });
    }
  }
  for (const s of seq) for (const f of solidas) {
    if (f.id === s.de || f.id === s.para) continue;
    const c = f.caixa; const folga = 6;
    if (s.pontos.some(([x, y]) => x > c.x + folga && x < c.x + c.w - folga && y > c.y + folga && y < c.y + c.h - folga)) {
      defeitos.push({ tipo: 'seta', onde: `${nome(s.de)} -> ${nome(s.para)}`, porque: `atravessa "${nome(f.id)}"` });
    }
  }

  // Raia de cada nó: a menor raia (ou pool) que contém o centro dele.
  const raias = formas.filter((f) => /Lane|Participant/.test(f.tipo) && f.caixa);
  const porRaia = {};
  for (const f of nos.filter((x) => x.caixa)) {
    const cx = f.caixa.x + f.caixa.w / 2; const cy = f.caixa.y + f.caixa.h / 2;
    const dona = raias.filter((r) => cx >= r.caixa.x && cx <= r.caixa.x + r.caixa.w && cy >= r.caixa.y && cy <= r.caixa.y + r.caixa.h)
      .sort((a, b) => a.caixa.w * a.caixa.h - b.caixa.w * b.caixa.h)[0];
    (porRaia[dona ? (dona.nome ?? dona.tipo) : '(fora de qualquer raia)'] ??= []).push(f.nome ?? f.tipo);
    // A forma inteira dentro da raia: em cima da divisa, o leitor não sabe de quem é (04/12).
    const c = f.contorno ?? f.caixa;
    if (dona?.tipo === 'Lane' && !contem({ x: dona.caixa.x - 1, y: dona.caixa.y - 1, w: dona.caixa.w + 2, h: dona.caixa.h + 2 }, c)) {
      defeitos.push({ tipo: 'raia', onde: nome(f.id), porque: `passa da divisa da raia "${dona.nome}"` });
    }
  }
  // EM CIMA DO NOME DA RAIA: o pool nasce com 20 px de folga e a faixa do nome (30 px no modelo) cai
  // em cima do que estava na borda ("Pessoa do time" cortando o início em todas as corridas de 04/12).
  // A largura da faixa na tela é a distância da raia à borda do pool, então vale em qualquer zoom.
  for (const l of formas.filter((f) => f.tipo === 'Lane' && f.caixa)) {
    const p = raias.find((q) => q.tipo === 'Participant' && contem(q.caixa, l.caixa));
    if (!p) continue;
    const faixa = { x: l.caixa.x, y: l.caixa.y, w: l.caixa.x - p.caixa.x, h: l.caixa.h };
    for (const f of solidas) if (toca(faixa, f.contorno ?? f.caixa)) defeitos.push({ tipo: 'raia', onde: nome(f.id), porque: `em cima do nome da raia "${l.nome}"` });
  }
  if (porRaia['(fora de qualquer raia)'] && raias.length) defeitos.push({ tipo: 'raia', onde: porRaia['(fora de qualquer raia)'].join(', '), porque: 'fora de todas as raias' });

  // Raia sem nome ou vazia: sobra de uma criacao, e o leitor nao sabe de quem ela e'.
  for (const r of formas.filter((f) => f.tipo === 'Lane')) {
    if (!r.nome) defeitos.push({ tipo: 'raia', onde: '(raia sem nome)', porque: 'existe uma raia sem nome no pool' });
    else if (!porRaia[r.nome]) defeitos.push({ tipo: 'raia', onde: r.nome, porque: 'ficou vazia' });
  }
  // As respostas de uma decisao saindo do MESMO ponto do losango: os rotulos se amontoam e nao se
  // sabe qual "Sim" e' de qual seta ("os sim e nao" confusos, dono, 04/12, na corrida 3 de 0 defeitos).
  for (const g of nos.filter((f) => /Gateway/.test(f.tipo))) {
    const sai = seq.filter((s) => s.de === g.id && s.pontos?.length);
    for (let i = 0; i < sai.length; i++) for (let j = i + 1; j < sai.length; j++) {
      const [a] = sai[i].pontos; const [b] = sai[j].pontos;
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 4) defeitos.push({ tipo: 'saida', onde: nome(g.id), porque: `"${sai[i].nome ?? nome(sai[i].para)}" e "${sai[j].nome ?? nome(sai[j].para)}" saem do mesmo ponto do losango` });
    }
  }
  // "Segue direto" e "volta para X" sao SETA, nao trabalho: tarefa com esse nome e' enchimento.
  for (const f of nos.filter((x) => /Task/.test(x.tipo) && /^(seguir|segue|prosseguir|continuar|voltar|retornar|ir para)\b/i.test(x.nome ?? ''))) {
    defeitos.push({ tipo: 'enchimento', onde: nome(f.id), porque: 'e\' um passo de fluxo desenhado como tarefa' });
  }
  // A MESMA tarefa duas vezes: o caminho que devia JUNTAR num passo virou duas copias dele
  // ("nos dois casos", 04/12). Contar so' tarefas escondia isto num "veio 16".
  const vistas = new Map();
  for (const f of nos.filter((x) => /Task/.test(x.tipo) && x.nome)) {
    const k = palavras(f.nome).join(' ');
    if (vistas.has(k)) defeitos.push({ tipo: 'repetida', onde: nome(f.id), porque: `o mesmo passo ja' existe: "${vistas.get(k)}"` });
    else vistas.set(k, f.nome);
  }
  // Por palavras, sem acento; e "open spec" e' "OpenSpec" (a voz separa o que se escreve junto).
  const achar = (trecho) => nos.find((x) => {
    const tem = new Set(palavras(x.nome));
    return palavras(trecho).every((p) => tem.has(p)) || palavras(x.nome).join('').includes(palavras(trecho).join(''));
  });
  // Quem faz o que: a tarefa cujo nome casa com o trecho tem de estar na raia dita.
  for (const [raia, trechos] of Object.entries(esperado.raiaDe ?? {})) for (const trecho of trechos) {
    // Por PALAVRAS, sem acento: "Abrir OpenSpec" e' "Abrir a OpenSpec no repositorio". O trecho
    // literal dava "nenhum elemento" para um desenho certo (2026-12-03) - mentira do instrumento.
    const f = achar(trecho);
    if (!f) { defeitos.push({ tipo: 'esperado', onde: `"${trecho}"`, porque: 'nenhum elemento com esse nome' }); continue; }
    const onde = Object.entries(porRaia).find(([, quem]) => quem.includes(f.nome))?.[0];
    if (!(onde ?? '').toLowerCase().includes(raia.toLowerCase())) defeitos.push({ tipo: 'raia', onde: nome(f.id), porque: `esta em "${onde}", e quem faz e' "${raia}"` });
  }
  // A ORDEM do processo: "B vem depois de A" (alcanca) e "B nunca vem depois de A" (naoAlcanca).
  // Sem isto, o caminho "Sim" passando por "Retomar" (corrida por voz 2, 04/12) saiu com 3 defeitos
  // que nao falavam dele: todo passo tinha entrada, saida e raia certa, e o processo estava errado.
  const depois = (de) => { const vistos = new Set(); const fila = seq.filter((s) => s.de === de.id).map((s) => s.para);
    while (fila.length) { const id = fila.shift(); if (vistos.has(id)) continue; vistos.add(id); fila.push(...seq.filter((s) => s.de === id).map((s) => s.para)); }
    return vistos; };
  for (const [chave, deveIr] of [['alcanca', true], ['naoAlcanca', false]]) for (const [a, b] of esperado[chave] ?? []) {
    const fa = achar(a); const fb = achar(b);
    if (!fa || !fb) continue; // o nome que falta ja' e' defeito do raiaDe
    if (depois(fa).has(fb.id) !== deveIr) defeitos.push({ tipo: 'ordem', onde: `${nome(fa.id)} -> ${nome(fb.id)}`, porque: deveIr ? 'nao se chega de um ao outro pelas setas' : 'o caminho passa por um passo de outro caminho' });
  }
  // Seta por cima de seta: 6 pontos colados (~36 px) ja' escondem uma das duas.
  for (let i = 0; i < seq.length; i++) for (let j = i + 1; j < seq.length; j++) {
    const b = new Set(seq[j].pontos.map(([x, y]) => `${Math.round(x / 4)},${Math.round(y / 4)}`));
    const colados = seq[i].pontos.filter(([x, y]) => b.has(`${Math.round(x / 4)},${Math.round(y / 4)}`)).length;
    if (colados >= 6) defeitos.push({ tipo: 'seta', onde: `${nome(seq[i].de)} -> ${nome(seq[i].para)}`, porque: `corre por cima de "${nome(seq[j].de)} -> ${nome(seq[j].para)}"` });
  }
  // Seta RENTE a uma caixa: corre pela borda dela e parece fazer parte do contorno. Na corrida 6
  // de 04/12 as duas voltas para "Implementar" corriam pelo topo das caixas e chegavam no mesmo
  // ponto, e a leitura era UMA linha de "Retomar" ate a decisao (o "caminho confuso" do dono).
  for (const s of seq) for (const f of solidas.filter((x) => /Task|SubProcess|CallActivity/.test(x.tipo) && x.contorno)) {
    const c = f.contorno;
    const naBorda = s.pontos.filter(([x, y]) => ((Math.abs(y - c.y) <= 2 || Math.abs(y - c.y - c.h) <= 2) && x > c.x + 3 && x < c.x + c.w - 3)
      || ((Math.abs(x - c.x) <= 2 || Math.abs(x - c.x - c.w) <= 2) && y > c.y + 3 && y < c.y + c.h - 3)).length;
    if (naBorda >= 3) defeitos.push({ tipo: 'rente', onde: `${nome(s.de)} -> ${nome(s.para)}`, porque: `corre pela borda de "${nome(f.id)}"` });
  }
  // A mesma raia duas vezes no pool (corrida 6 de 04/12: "Claude" e "Claude", uma vazia).
  const raiasPorNome = new Map();
  for (const l of formas.filter((f) => f.tipo === 'Lane' && f.nome)) raiasPorNome.set(palavras(l.nome).join(' '), (raiasPorNome.get(palavras(l.nome).join(' ')) ?? 0) + 1);
  for (const [n, q] of raiasPorNome) if (q > 1) defeitos.push({ tipo: 'raia', onde: `"${n}"`, porque: `${q} raias com o mesmo nome` });
  // Rotulo cortado pela borda de uma raia, ou com uma seta alheia passando por dentro dele.
  const so = formas.filter((f) => f.tipo === 'Lane' && f.caixa);
  for (const r of rotulos) {
    if (so.length && !so.some((l) => contem(l.caixa, r.caixa))) defeitos.push({ tipo: 'rotulo', onde: `"${r.texto}"`, porque: 'cortado pela borda de uma raia' });
    for (const s of seq) {
      if (s.id === r.dono || s.de === r.dono || s.para === r.dono) continue;
      if (s.pontos.some(([x, y]) => x > r.caixa.x + 2 && x < r.caixa.x + r.caixa.w - 2 && y > r.caixa.y + 2 && y < r.caixa.y + r.caixa.h - 2)) {
        defeitos.push({ tipo: 'rotulo', onde: `"${r.texto}"`, porque: `a seta "${nome(s.de)} -> ${nome(s.para)}" passa por cima` });
      }
    }
  }

  const conta = (re) => nos.filter((f) => re.test(f.tipo)).length;
  const decisoes = nos.filter((f) => /Gateway/.test(f.tipo) && seq.filter((s) => s.de === f.id).length >= 2).length;
  const contagem = { inicios: conta(/StartEvent/), fins: conta(/EndEvent/), tarefas: conta(/Task/), gateways: conta(/Gateway/), decisoes, raias: formas.filter((f) => f.tipo === 'Lane').length };
  for (const r of esperado.raias ?? []) if (!formas.some((f) => /Lane|Participant/.test(f.tipo) && (f.nome ?? '').toLowerCase().includes(r.toLowerCase()))) defeitos.push({ tipo: 'esperado', onde: `raia "${r}"`, porque: 'nao existe no desenho' });
  for (const k of ['inicios', 'fins', 'decisoes']) if (esperado[k] != null && contagem[k] !== esperado[k]) defeitos.push({ tipo: 'esperado', onde: k, porque: `esperado ${esperado[k]}, veio ${contagem[k]}` });
  if (esperado.tarefasMax != null && contagem.tarefas > esperado.tarefasMax) defeitos.push({ tipo: 'esperado', onde: 'tarefas', porque: `esperado no maximo ${esperado.tarefasMax}, veio ${contagem.tarefas}` });
  if (esperado.tarefasMin != null && contagem.tarefas < esperado.tarefasMin) defeitos.push({ tipo: 'esperado', onde: 'tarefas', porque: `esperado ao menos ${esperado.tarefasMin}, veio ${contagem.tarefas}` });

  return { contagem, porRaia, defeitos };
}

/** O juiz julgando dois desenhos de mentira: um limpo e um com os defeitos que ele existe para ver. */
function autoteste() {
  const cx = (x, y, w = 100, h = 80) => ({ x, y, w, h });
  const f = (id, tipo, nome, caixa) => ({ id, tipo, nome, caixa, conteiner: false, contorno: null, texto: null });
  const s = (id, de, para, nome = null, pontos = []) => ({ id, tipo: 'SequenceFlow', de, para, nome, pontos });
  const limpo = {
    formas: [f('i', 'StartEvent', null, cx(0, 20, 36, 36)), f('a', 'Task', 'Conferir', cx(100, 0)), f('g', 'ExclusiveGateway', 'Ok?', cx(260, 15, 50, 50)),
      f('b', 'Task', 'Corrigir', cx(400, 200)), f('e', 'EndEvent', 'Fim', cx(600, 20, 36, 36))],
    rotulos: [],
    setas: [s('1', 'i', 'a'), s('2', 'a', 'g'), s('3', 'g', 'e', 'Sim'), s('4', 'g', 'b', 'Não'), s('5', 'b', 'a')],
  };
  const tipos = (d) => [...new Set(julgar(d).defeitos.map((x) => x.tipo))].sort().join(',');
  const ok = (cond, msg) => { if (!cond) { console.error(`autoteste FALHOU: ${msg}`); process.exit(1); } };
  ok(tipos(limpo) === '', `desenho limpo acusou: ${tipos(limpo)}`);
  const sujo = structuredClone(limpo);
  sujo.setas[3].nome = null;                                      // decisao sem resposta escrita
  sujo.setas[4].pontos = [[450, 240], [300, 40], [150, 40]];      // a volta passa por dentro do gateway
  sujo.formas.push(f('x', 'Task', 'Seguir direto', cx(800, 0)));  // enchimento, e solto
  ok(tipos(sujo) === 'enchimento,gateway,ponta solta,seta', `desenho sujo acusou: ${tipos(sujo)}`);
  // "Sim" que ENTRA numa decisão vindo de OUTRA decisão é a resposta dela, não defeito (04/12).
  const encadeada = structuredClone(limpo);
  encadeada.formas.push(f('g2', 'ExclusiveGateway', 'Nova?', cx(500, 15, 50, 50)), f('c', 'Task', 'Abrir', cx(650, 100)));
  encadeada.setas[2] = s('3', 'g', 'g2', 'Sim');
  encadeada.setas.push(s('6', 'g2', 'e', 'Sim'), s('7', 'g2', 'c', 'Não'), s('8', 'c', 'e'));
  ok(tipos(encadeada) === '', `decisao encadeada acusou: ${tipos(encadeada)}`);
  const naTarefa = structuredClone(limpo);
  naTarefa.setas[1].nome = 'Sim';                                 // "Sim" saindo de uma TAREFA para a decisao
  ok(tipos(naTarefa) === 'gateway', `Sim na seta que entra vinda de tarefa acusou: ${tipos(naTarefa)}`);
  // Rótulo DENTRO do desenho do gateway continua defeito; a 10 px dele, não (medido no contorno).
  const rotulado = (y) => ({ ...structuredClone(limpo), rotulos: [{ id: '3_label', dono: '3', texto: 'Sim', caixa: cx(280, y, 20, 14) }] });
  const comContorno = (d) => { d.formas.find((x) => x.id === 'g').contorno = cx(260, 15, 50, 50); return d; };
  ok(tipos(comContorno(rotulado(30))) === 'rotulo', 'rotulo por cima do gateway nao foi acusado');
  const encostado = comContorno(rotulado(30)); encostado.rotulos[0].caixa = cx(320, 0, 20, 14);
  ok(tipos(encostado) === '', `rotulo a 10 px do gateway acusou: ${tipos(encostado)}`);
  const dobrada = structuredClone(limpo);
  dobrada.formas.push(f('a2', 'Task', 'conferir', cx(100, 300)));
  dobrada.setas.push(s('9', 'b', 'a2'), s('10', 'a2', 'e'));
  ok(tipos(dobrada) === 'repetida', `tarefa repetida acusou: ${tipos(dobrada)}`);
  console.log('autoteste ok: o juiz ve gateway sem resposta, enchimento, ponta solta e seta atravessando.');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (argv.includes('--autoteste')) { autoteste(); process.exit(0); }
  const arquivo = argv.find((a) => a.endsWith('.json'));
  if (!arquivo) { console.error('uso: node tools/montar-por-descricao.mjs <roteiro.json> [--url <endereco>] [--ver]'); process.exit(2); }
  const roteiro = JSON.parse(readFileSync(arquivo, 'utf8'));
  const bpmn = arg('--arquivo');
  const chave = bpmn ? null : chaveDoEnv();
  if (!bpmn && !chave) { console.error('sem .env com GEMINI_API_KEY: esta prova precisa de sessao viva.'); process.exit(2); }
  // 5.3: `--voz` fala o roteiro (WAVs de `tools/falas-do-roteiro.ps1`) em vez de digitar.
  const voz = !bpmn && argv.includes('--voz');
  const pasta = `artifacts/descricao/${roteiro.nome}${bpmn ? '-arquivo' : voz ? '-voz' : ''}`;
  const falas = voz ? roteiro.turnos.map((_, i) => {
    const wav = `artifacts/voz/${roteiro.nome}-${i + 1}.wav`;
    if (!existsSync(wav)) { console.error(`falta ${wav}: rode tools/falas-do-roteiro.ps1 ${arquivo}`); process.exit(2); }
    return [...quadrosDoWav(wav), ...quadrosMudos(3)];
  }) : null;
  mkdirSync(pasta, { recursive: true });

  const r = await dirigir({
    url: arg('--url', 'http://127.0.0.1:8126/'),
    espera: 5000,
    largura: 1600,
    altura: 1000,
    headless: !argv.includes('--ver'),
    mic: wavMudo(`${pasta}/mudo.wav`),
    micEmLaco: true,
    micSemCauda: true,
    shot: `${pasta}/tela.png`,
    passos: bpmn ? [RESTAURAR(readFileSync(bpmn, 'utf8')), COLHER]
      : [CONECTAR(chave, voz), ...roteiro.turnos.map((t, i) => TURNO(t, falas?.[i] ?? null)),
        // 5.3, decisão do dono (04/12): o nome que a voz ouve errado ("Claude" vira "Cloud") se
        // corrige NA CONVERSA, digitado, como faria quem vê o nome na tela; falado, sairia errado de novo.
        ...(voz && roteiro.correcaoDigitada ? [TURNO(roteiro.correcaoDigitada)] : []), COLHER],
    onPasso: (p, i) => console.log(`passo ${i}: ${p.erro ? `ERRO ${p.erro}` : JSON.stringify(p.valor?.setas ? { colhido: true } : p.valor).slice(0, 700)}`),
  });

  const colhido = r.passos.at(-1)?.valor;
  if (!colhido?.formas) { console.error(`a corrida nao chegou ao fim: ${r.passos.find((p) => p.erro)?.erro ?? r.excecoes[0] ?? 'sem desenho'}`); process.exit(2); }
  if (colhido.xml) writeFileSync(`${pasta}/diagrama.bpmn`, colhido.xml);
  if (colhido.svg) {
    writeFileSync(`${pasta}/diagrama.svg`, colhido.svg);
    // O desenho INTEIRO em PNG: a tela mostra só o que coube na janela, e o painel cobre um canto.
    const [, w, h] = /width="(\d+)[^"]*" height="(\d+)/.exec(colhido.svg) ?? [null, 1600, 1000];
    await dirigir({ url: pathToFileURL(resolve(`${pasta}/diagrama.svg`)).href, espera: 800, largura: Math.min(Number(w) + 20, 6000), altura: Math.min(Number(h) + 20, 4000), shot: `${pasta}/diagrama.png` });
  }
  const { xml: _x, svg: _s, sessao, ...geometria } = colhido;
  writeFileSync(`${pasta}/colhido.json`, JSON.stringify(geometria));
  if (sessao) writeFileSync(`${pasta}/sessao.json`, JSON.stringify(sessao, null, 1));
  const juizo = julgar(colhido, roteiro.esperado);
  const turnos = bpmn ? [] : r.passos.slice(1, -1).map((p, i) => ({ pedido: roteiro.turnos[i], ...(p.valor ?? { erro: p.erro }) }));
  writeFileSync(`${pasta}/resultado.json`, JSON.stringify({
    quando: new Date().toISOString(), roteiro: arquivo, url: r.url, turnos, ...juizo,
    nos: colhido.formas.map(({ id, tipo, nome }) => ({ id, tipo, nome })),
    ligacoes: colhido.setas.map(({ id, tipo, de, para, nome }) => ({ id, tipo, de, para, nome })),
    mensagens: colhido.mensagens, console: r.console, excecoes: r.excecoes,
  }, null, 2));

  console.log(`\n${JSON.stringify(juizo.contagem)}`);
  for (const [raia, quem] of Object.entries(juizo.porRaia)) console.log(`  ${raia}: ${quem.join(' | ')}`);
  console.log(`\n${juizo.defeitos.length} defeito(s):`);
  for (const d of juizo.defeitos) console.log(`  [${d.tipo}] ${d.onde}: ${d.porque}`);
  console.log(`\nprova em ${pasta}/`);
  process.exit(juizo.defeitos.length ? 1 : 0);
}
