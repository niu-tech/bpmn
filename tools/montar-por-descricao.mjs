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
  const antesTodos = window.__bpmnAssist.eventos.length;
  ${quadros ? `await window.__bpmnAssist.injetarFala(${JSON.stringify(quadros)});` : `
  // Enviar fica desligado enquanto o tutor pensa: o clique nele nao fazia nada e o turno se perdia
  // (corrida 24 de 05/12: o turno 4 nunca saiu, e o turno 3 fechou com "pensando…").
  for (let i = 0; i < 150 && window.__btn('Enviar').disabled; i++) await new Promise((r) => setTimeout(r, 400));
  if (window.__btn('Enviar').disabled) return { fim: 'Enviar desligado por 60 s: o texto nao saiu', verbos: [], formas: window.__bpmnAssist.desenho.nos.length, fala: '' };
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
    // O fecho e o do APP (\`state.turno-fechado\`), nao o do servidor: o servidor fecha cada volta de
    // ferramenta, e a fala final pode levar 10 s para comecar (corrida 24: o turno 3 fechou cedo).
    const todos = window.__bpmnAssist.eventos.slice(antesTodos).map((e) => e.key);
    const fechou = todos.lastIndexOf('state.turno-fechado') > Math.max(todos.lastIndexOf('tool.executando'), todos.lastIndexOf('tool.concluida'));
    if (fechou && calmo >= 10) { motivo = 'turno fechado'; break; }
    // 60 s, e nao 40: o app reabre a sessao calada aos 45 s e refaz a pergunta. Desistir antes disso
    // mandava o turno seguinte por cima da reabertura (chamados 5 e 6 de 05/12).
    if (calmo >= 150) { motivo = '60 s de silencio sem fecho'; break; }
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

/**
 * A PONTE (frente "Avaliação de modelos abertos", 14/12/2026): o mesmo roteiro, o mesmo prompt e
 * as mesmas ferramentas do modo texto, mas o modelo é OUTRO, atrás de um servidor compatível com a
 * API da OpenAI (o `llama-server`, ou o Gemini pelo endpoint `/openai`). Cada chamada roda no site
 * pelo `__bpmnAssist.ferramenta`, o despacho que a sessão usa; o juiz é o de sempre.
 *
 * `avaliar(js)` roda JS na página; `pedir(corpo)` devolve o JSON de `/chat/completions`. Os dois
 * entram de fora para o autoteste conseguir dirigir o laço sem página e sem modelo.
 *
 * ponytail: sem retry e sem streaming. Erro do servidor encerra o roteiro e vai para o resultado.
 */
export async function conversarPelaPonte({ avaliar, pedir, turnos, teto = 40, extras = {} }) {
  const ponte = await avaliar('return window.__bpmnAssist.ponte();');
  const tools = ponte.funcoes.map((f) => ({ type: 'function', function: { name: f.name, description: f.description, parameters: f.parameters ?? { type: 'object', properties: {} } } }));
  const msgs = [{ role: 'system', content: ponte.systemInstruction }];
  const r = { voltas: 0, chamadas: [], falas: [], tokens: { entrada: 0, saida: 0 }, erro: null, ms: 0, msModelo: 0, msPagina: 0 };
  const t0 = Date.now();
  let seq = 0;
  for (const [i, texto] of turnos.entries()) {
    // O quadro vai DENTRO da pergunta, como no `ask` do produto (e template que exige papéis
    // alternados, como o do Mistral, recusa duas mensagens seguidas do usuário).
    const quadro = i === 0 ? ponte.quadro : (await avaliar('return window.__bpmnAssist.ponte();')).quadro;
    msgs.push({ role: 'user', content: quadro ? `${quadro}\n\n${texto}` : texto });
    for (let volta = 0; volta < teto; volta++) {
      let j;
      const tm = Date.now();
      try { j = await pedir({ messages: msgs, tools, temperature: 0, max_tokens: 4096, ...extras }); }
      catch (e) { r.erro = e?.message ?? String(e); break; }
      finally { r.msModelo += Date.now() - tm; }
      r.voltas++;
      r.tokens.entrada += j.usage?.prompt_tokens ?? 0; r.tokens.saida += j.usage?.completion_tokens ?? 0;
      const m = j.choices?.[0]?.message ?? {};
      const texto = String(m.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
      // Id que falta ou não tem 9 letras e números: o template do Mistral recusa a volta seguinte.
      const calls = (m.tool_calls ?? []).map((c) => ({ ...c, id: /^[a-zA-Z0-9]{9}$/.test(c.id ?? '') ? c.id : `c${String(++seq).padStart(8, '0')}` }));
      msgs.push({ role: 'assistant', content: texto, ...(calls.length ? { tool_calls: calls } : {}) });
      if (texto) r.falas.push(texto);
      if (!calls.length) break;
      let entregou = false;
      for (const c of calls) {
        const nome = c.function?.name;
        let args = null;
        try { args = JSON.parse(c.function?.arguments || '{}'); } catch { /* fica null */ }
        let resposta;
        if (args === null || typeof args !== 'object') resposta = { ok: false, erro: 'argumentos_invalidos' };
        else if (nome === 'entregar_resposta') { r.falas.push(String(args.texto ?? '')); resposta = { ok: true }; entregou = true; }
        else {
          const tp = Date.now();
          resposta = await avaliar(`return await window.__bpmnAssist.ferramenta(${JSON.stringify(nome)}, ${JSON.stringify(args)});`);
          r.msPagina += Date.now() - tp;
        }
        r.chamadas.push({ turno: i + 1, nome, ok: resposta?.ok !== false, erro: resposta?.erro ?? null });
        msgs.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(resposta ?? null) });
      }
      // A entrega fecha a vez, como no produto: o texto é a resposta ao aluno. Ele entra também como
      // fala do assistente: template que exige papéis alternados (o do Mistral) recusa `tool` -> `user`.
      if (entregou) { msgs.push({ role: 'assistant', content: r.falas.at(-1) || '.' }); break; }
    }
    if (r.erro) break;
  }
  r.ms = Date.now() - t0;
  return r;
}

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
      // Linha a linha: o texto inteiro é tão largo quanto a linha mais larga, e o ícone do tipo só
      // encosta nas primeiras.
      linhas: visual ? [...visual.querySelectorAll('text tspan')].map(caixa) : [],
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
    // A LINHA e' o caminho mais comprido do grupo FORA do marcador: o primeiro path e' a ponta da
    // seta (o marcador mora dentro do grupo). Numa seta de 30 px a ponta e' mais comprida que a
    // linha, e a seta de pe' entre duas linhas de tarefas saia "solta" (pobre 12 de 05/12).
    const p = [...document.querySelectorAll('g.djs-connection[data-element-id="' + l.id + '"] path')]
      .filter((x) => !x.closest('marker'))
      .sort((x, y) => y.getTotalLength() - x.getTotalLength())[0];
    if (!p) return { ...l, pontos: [] };
    const m = p.getScreenCTM(); const total = p.getTotalLength(); const pontos = [];
    for (let s = 0; s <= total; s += 6) { const q = p.getPointAtLength(s); pontos.push([Math.round(q.x * m.a + q.y * m.c + m.e), Math.round(q.x * m.b + q.y * m.d + m.f)]); }
    // Os VERTICES exatos: o caminho de clique da seta e' so' M e L (o visivel tem as curvas dos cantos).
    const d = [...document.querySelectorAll('g.djs-connection[data-element-id="' + l.id + '"] path')].map((x) => x.getAttribute('d') || '').find((x) => /^M[^A-KN-Za-z]*$/.test(x.replace(/\\s/g, '')));
    const vertices = d ? [...d.matchAll(/(-?[\\d.]+)[ ,]+(-?[\\d.]+)/g)].map(([, a, b]) => [Math.round(+a * m.a + +b * m.c + m.e), Math.round(+a * m.b + +b * m.d + m.f)]) : null;
    return { ...l, pontos, vertices };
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
export function julgar({ formas, rotulos, setas, mensagens = [] }, esperado = {}) {
  const defeitos = [];
  const nome = (id) => { const f = formas.find((x) => x.id === id); return f ? `${f.nome ?? '(sem nome)'} [${f.tipo}]` : id; };
  const deFluxo = (f) => /Task|Event|Gateway|SubProcess|CallActivity/.test(f.tipo);
  const seq = setas.filter((s) => s.tipo === 'SequenceFlow');
  const nos = formas.filter(deFluxo);

  for (const f of nos) {
    const entra = seq.filter((s) => s.para === f.id); const sai = seq.filter((s) => s.de === f.id);
    if (!entra.length && !/StartEvent|BoundaryEvent/.test(f.tipo)) defeitos.push({ tipo: 'ponta solta', onde: nome(f.id), porque: 'nada chega nele' });
    if (!sai.length && !/EndEvent/.test(f.tipo)) defeitos.push({ tipo: 'ponta solta', onde: nome(f.id), porque: 'nada sai dele' });
    // Tarefa com duas saidas e' paralelo no BPMN: as duas acontecem. O chamado 8 de 05/12 ligou
    // "Rodar pre-validador" a tres passos, ao lado da decisao que ja' escolhia entre eles.
    if (!/Gateway/.test(f.tipo) && sai.length > 1) defeitos.push({ tipo: 'saida', onde: nome(f.id), porque: `sai para ${sai.map((x) => `"${nome(x.para)}"`).join(' e ')} sem decisao: le como tudo ao mesmo tempo` });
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
    // CURTA: 15 px entre duas formas e' so' a ponta da seta, sem linha (corrida 43 de 05/12). Contra o
    // tamanho das pontas, porque a tela muda de zoom: 30% do lado menor da maior delas.
    const tam = (s.vertices ?? []).slice(1).reduce((t, q, i) => t + Math.abs(q[0] - s.vertices[i][0]) + Math.abs(q[1] - s.vertices[i][1]), 0);
    const lado = Math.max(...[porId[s.de], porId[s.para]].map((f) => (f?.contorno ? Math.min(f.contorno.w, f.contorno.h) : 0)));
    if (s.vertices?.length > 1 && lado && tam < 0.3 * lado) defeitos.push({ tipo: 'seta', onde: `${nome(s.de)} -> ${nome(s.para)}`, porque: 'curta: as formas quase se encostam' });
    // A ponta lá DENTRO da tarefa: a seta passava por cima do texto de "Conferir estado" (corrida 25 de 05/12).
    // Contra o CONTORNO visivel e pelos vertices exatos: a caixa colhida leva os 5 px da selecao.
    const fundo = (p, f) => {
      const c = f?.contorno;
      if (!p || !c || !/Task|SubProcess|CallActivity/.test(f.tipo)) return false;
      const F = Math.max(1.5, 0.04 * Math.min(c.w, c.h));
      return p[0] > c.x + F && p[0] < c.x + c.w - F && p[1] > c.y + F && p[1] < c.y + c.h - F;
    };
    const vs = s.vertices?.length > 1 ? s.vertices : s.pontos;
    if (fundo(vs?.[0], porId[s.de]) || fundo(vs?.at(-1), porId[s.para])) {
      defeitos.push({ tipo: 'seta', onde: `${nome(s.de)} -> ${nome(s.para)}`, porque: 'a ponta fica dentro da caixa, por cima do texto' });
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
  const casa = (x, trecho) => {
    if (!x) return false;
    const tem = new Set(palavras(x.nome));
    return palavras(trecho).every((p) => tem.has(p)) || palavras(x.nome).join('').includes(palavras(trecho).join(''));
  };
  const achar = (trecho) => nos.find((x) => casa(x, trecho));
  // O nome que falta e' cobrado UMA vez, venha de raiaDe ou de alcanca: "PVA" so' estava em alcanca,
  // e o chamado 14 sem o pre-validador passou com zero (05/12).
  const faltou = new Set();
  const exigir = (trecho) => { const f = achar(trecho); if (!f && !faltou.has(trecho)) { faltou.add(trecho); defeitos.push({ tipo: 'esperado', onde: `"${trecho}"`, porque: 'nenhum elemento com esse nome' }); } return f; };
  // Quem faz o que: a tarefa cujo nome casa com o trecho tem de estar na raia dita.
  for (const [raia, trechos] of Object.entries(esperado.raiaDe ?? {})) for (const trecho of trechos) {
    // Por PALAVRAS, sem acento: "Abrir OpenSpec" e' "Abrir a OpenSpec no repositorio". O trecho
    // literal dava "nenhum elemento" para um desenho certo (2026-12-03) - mentira do instrumento.
    const f = exigir(trecho);
    if (!f) continue;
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
    const fa = exigir(a); const fb = exigir(b);
    if (!fa || !fb) continue;
    if (depois(fa).has(fb.id) !== deveIr) defeitos.push({ tipo: 'ordem', onde: `${nome(fa.id)} -> ${nome(fb.id)}`, porque: deveIr ? 'nao se chega de um ao outro pelas setas' : 'o caminho passa por um passo de outro caminho' });
  }
  // A RESPOSTA leva ao passo dito. No chamado 4 de 05/12 o "volta para Gerar" foi no "Sim" e o
  // "Nao" seguia de "Ajustar" para "Revisar": toda seta existia e toda ordem fechava, e o processo
  // dizia o contrario da fala. `resposta`: { "<pergunta>": { "<rotulo>": "<primeiro passo>" } }.
  for (const [pergunta, respostas] of Object.entries(esperado.resposta ?? {})) {
    // A PERGUNTA e' quem tem as respostas: na corrida 33 a juncao "Avaliar se e' mudanca nova" vinha
    // antes de "E' uma mudanca nova?" e o juiz cobrava o Sim/Nao dela.
    const g = nos.find((x) => casa(x, pergunta) && seq.some((y) => y.de === x.id && y.nome)) ?? achar(pergunta);
    if (!g) { defeitos.push({ tipo: 'esperado', onde: `"${pergunta}"`, porque: 'nenhum elemento com esse nome' }); continue; }
    for (const [rotulo, trecho] of Object.entries(respostas)) {
      const s = seq.find((x) => x.de === g.id && palavras(x.nome ?? '').join(' ') === palavras(rotulo).join(' '));
      if (!s) { defeitos.push({ tipo: 'resposta', onde: nome(g.id), porque: `nao tem a resposta "${rotulo}"` }); continue; }
      // A juncao nao e' passo: segue por ela ate' o primeiro que e'.
      let id = s.para; const vistos = new Set();
      for (let sai; !vistos.has(id) && /Gateway/.test(porId[id]?.tipo ?? '') && (sai = seq.filter((x) => x.de === id)).length === 1; id = sai[0].para) vistos.add(id);
      // O destino vale pelo nome DELE: com dois passos que casam o trecho, o primeiro nao e' o certo.
      if (!casa(porId[id], trecho)) defeitos.push({ tipo: 'resposta', onde: `${nome(g.id)} -> "${rotulo}"`, porque: `leva a ${nome(id)}, e a fala diz "${trecho}"` });
    }
  }
  // Seta por cima de seta: 6 pontos colados (~36 px) ja' escondem uma das duas.
  for (let i = 0; i < seq.length; i++) for (let j = i + 1; j < seq.length; j++) {
    const b = new Set(seq[j].pontos.map(([x, y]) => `${Math.round(x / 4)},${Math.round(y / 4)}`));
    const colados = seq[i].pontos.filter(([x, y]) => b.has(`${Math.round(x / 4)},${Math.round(y / 4)}`)).length;
    if (colados >= 6) defeitos.push({ tipo: 'seta', onde: `${nome(seq[i].de)} -> ${nome(seq[i].para)}`, porque: `corre por cima de "${nome(seq[j].de)} -> ${nome(seq[j].para)}"` });
  }
  // JUNCAO FALSA: duas setas SEM forma em comum dividindo um trecho, por pouco que seja, leem como
  // uma seta so' que se junta ("Receber -> Cobrar" quando a seta era do prazo, prova ao vivo de
  // 05/12: 10 px). Pelos vertices, porque a amostra de 6 em 6 px nao ve 10 px.
  const dividem = (a, b) => { let t = 0;
    for (let i = 1; i < a.length; i++) for (let k = 1; k < b.length; k++) {
      const [p, q, r, u] = [a[i - 1], a[i], b[k - 1], b[k]];
      for (const e of [0, 1]) { const o = 1 - e; // e = eixo em que o trecho anda
        if (Math.abs(p[o] - q[o]) <= 1 && Math.abs(r[o] - u[o]) <= 1 && Math.abs(p[o] - r[o]) <= 2) {
          t += Math.max(0, Math.min(Math.max(p[e], q[e]), Math.max(r[e], u[e])) - Math.max(Math.min(p[e], q[e]), Math.min(r[e], u[e])));
        }
      }
    }
    return t; };
  // SAIDAS DA MESMA FORMA que se cruzam leem como respostas trocadas: o "Nao" subia e voltava por
  // cima do "Sim", colado no losango (chamado 2 de 05/12). Pelos vertices; entre irmas so'.
  const trechos = (v) => v.slice(1).map((p, i) => [v[i], p]);
  const cortam = ([a, b], [c, d]) => {
    const h1 = a[1] === b[1]; const h2 = c[1] === d[1];
    if (h1 === h2 || (h1 && a[0] === b[0]) || (h2 && c[0] === d[0])) return false;
    const [H, V] = h1 ? [[a, b], [c, d]] : [[c, d], [a, b]];
    const x = V[0][0]; const y = H[0][1];
    return x > Math.min(H[0][0], H[1][0]) + 1 && x < Math.max(H[0][0], H[1][0]) - 1 && y > Math.min(V[0][1], V[1][1]) + 1 && y < Math.max(V[0][1], V[1][1]) - 1;
  };
  for (let i = 0; i < seq.length; i++) for (let j = i + 1; j < seq.length; j++) {
    const [a, b] = [seq[i], seq[j]];
    // A saida que corta a CHEGADA da propria forma deu a volta nela (chamado 9 de 05/12).
    const irmas = a.de === b.de; const [sai, chega] = a.de === b.para ? [a, b] : b.de === a.para ? [b, a] : [];
    if ((!irmas && !sai) || !a.vertices || !b.vertices) continue;
    if (trechos(a.vertices).some((p) => trechos(b.vertices).some((q) => cortam(p, q)))) {
      defeitos.push(irmas ? { tipo: 'seta', onde: `${nome(a.de)} -> ${nome(a.para)}`, porque: `cruza a outra saida, para "${nome(b.para)}"` }
        : { tipo: 'seta', onde: `${nome(sai.de)} -> ${nome(sai.para)}`, porque: `cruza a seta que chega de "${nome(chega.de)}": da' a volta na propria forma` });
    }
  }
  for (let i = 0; i < seq.length; i++) for (let j = i + 1; j < seq.length; j++) {
    const [a, b] = [seq[i], seq[j]];
    if (!a.vertices || !b.vertices || [a.de, a.para].some((id) => id === b.de || id === b.para)) continue;
    const px = dividem(a.vertices, b.vertices);
    if (px > 3) defeitos.push({ tipo: 'seta', onde: `${nome(a.de)} -> ${nome(a.para)}`, porque: `divide ${Math.round(px)} px com "${nome(b.de)} -> ${nome(b.para)}": parece que as duas se juntam` });
  }
  // Seta RENTE a uma caixa: corre pela borda dela e parece fazer parte do contorno. Na corrida 6
  // de 04/12 as duas voltas para "Implementar" corriam pelo topo das caixas e chegavam no mesmo
  // ponto, e a leitura era UMA linha de "Retomar" ate a decisao (o "caminho confuso" do dono).
  for (const s of seq) for (const f of solidas.filter((x) => /Task|SubProcess|CallActivity/.test(x.tipo) && x.contorno)) {
    const c = f.contorno;
    // 5 px do MODELO, na escala da tela (a tarefa tem 100 de largura): 2 px de tela eram 6 no
    // --arquivo e 2 na corrida, e 4 px acima de "Cadastrar" (corrida 23) so' apareciam num dos dois.
    const R = Math.max(2, 5 * c.w / 100);
    const naBorda = s.pontos.filter(([x, y]) => ((Math.abs(y - c.y) <= R || Math.abs(y - c.y - c.h) <= R) && x > c.x + 3 && x < c.x + c.w - 3)
      || ((Math.abs(x - c.x) <= R || Math.abs(x - c.x - c.w) <= R) && y > c.y + 3 && y < c.y + c.h - 3)).length;
    if (naBorda >= 3) defeitos.push({ tipo: 'rente', onde: `${nome(s.de)} -> ${nome(s.para)}`, porque: `corre pela borda de "${nome(f.id)}"` });
  }
  // A mesma raia duas vezes no pool (corrida 6 de 04/12: "Claude" e "Claude", uma vazia).
  const raiasPorNome = new Map();
  for (const l of formas.filter((f) => f.tipo === 'Lane' && f.nome)) raiasPorNome.set(palavras(l.nome).join(' '), (raiasPorNome.get(palavras(l.nome).join(' ')) ?? 0) + 1);
  for (const [n, q] of raiasPorNome) if (q > 1) defeitos.push({ tipo: 'raia', onde: `"${n}"`, porque: `${q} raias com o mesmo nome` });
  // Rotulo cortado pela borda de uma raia, ou com uma seta alheia passando por dentro dele.
  // A raia pelo retangulo VISIVEL: a caixa do grupo leva o contorno de selecao, uns px para fora, e
  // "Faltam informacoes?" cortado pela divisa passava como dentro (chamados 13, 14 e 19 de 05/12).
  const so = formas.filter((f) => f.tipo === 'Lane' && f.caixa);
  for (const r of rotulos) {
    if (so.length && !so.some((l) => contem(l.contorno ?? l.caixa, r.caixa))) defeitos.push({ tipo: 'rotulo', onde: `"${r.texto}"`, porque: 'cortado pela borda de uma raia' });
    for (const s of seq) {
      // A seta da PROPRIA decisao conta: a chegada de "Cadastrar" descia no topo do losango cortando
      // o "nova?" do nome dele, e o juiz dizia zero (corrida 45 de 05/12). So' a resposta e' dona.
      if (s.id === r.dono) continue;
      if (s.pontos.some(([x, y]) => x > r.caixa.x + 2 && x < r.caixa.x + r.caixa.w - 2 && y > r.caixa.y + 2 && y < r.caixa.y + r.caixa.h - 2)) {
        defeitos.push({ tipo: 'rotulo', onde: `"${r.texto}"`, porque: `a seta "${nome(s.de)} -> ${nome(s.para)}" passa por cima` });
      }
    }
  }

  // ---- 7.2: o que um leitor que nao conhece BPMN tropeca (research-boas-praticas.md) ----
  // NOME: evento diz o estado alcancado ("Task recebida"); a decisao, uma pergunta; a tarefa,
  // verbo no infinitivo. O inicio sem nome estava em TODAS as corridas, inclusive as de 0 defeito.
  for (const f of nos.filter((x) => /Event$/.test(x.tipo) && !/Boundary/.test(x.tipo) && !x.nome)) {
    defeitos.push({ tipo: 'nome', onde: nome(f.id), porque: 'evento sem nome: o leitor nao sabe o que comeca ou termina aqui' });
  }
  for (const f of nos.filter((x) => /Gateway/.test(x.tipo) && !/Parallel/.test(x.tipo) && x.nome && seq.filter((s) => s.de === x.id).length >= 2)) {
    if (!/\?\s*$/.test(f.nome)) defeitos.push({ tipo: 'nome', onde: nome(f.id), porque: 'a decisao nao esta escrita como pergunta (sem "?")' });
  }
  for (const f of nos.filter((x) => /Task/.test(x.tipo) && x.nome)) {
    if (!/(ar|er|ir|or)$/.test(palavras(f.nome)[0] ?? '')) defeitos.push({ tipo: 'nome', onde: nome(f.id), porque: 'a tarefa nao comeca com verbo no infinitivo' });
  }
  // TIPO de tarefa pela frase: "sem ninguem pedir" e' servico, e o roteiro diz quais.
  for (const [tipo, trechos] of Object.entries(esperado.tipoDe ?? {})) for (const trecho of trechos) {
    const f = achar(trecho);
    if (f && f.tipo !== tipo) defeitos.push({ tipo: 'tipo', onde: nome(f.id), porque: `e' ${f.tipo}, e a frase pede ${tipo}` });
  }
  // TEXTO no icone do tipo: o canto de cima da caixa (o bpmn-js desenha o icone ali, ~30 px).
  for (const f of nos.filter((x) => /^(User|Service|Manual|Send|Receive|Script|BusinessRule)Task$/.test(x.tipo) && x.contorno)) {
    const c = f.contorno; const canto = { x: c.x, y: c.y, w: c.w * 0.3, h: c.h * 0.375 };
    const linhas = f.linhas?.length ? f.linhas : [f.texto];
    if (linhas.some((l) => l && toca(canto, l, 1))) defeitos.push({ tipo: 'texto', onde: nome(f.id), porque: 'o nome encosta no icone do tipo' });
  }
  // ALINHAMENTO: dois passos ligados na mesma raia, QUASE na mesma altura, leem como linha torta.
  const raiaDoNo = (f) => { if (!f.caixa) return null; const cy = f.caixa.y + f.caixa.h / 2; const cx = f.caixa.x + f.caixa.w / 2;
    return formas.find((l) => l.tipo === 'Lane' && l.caixa && cy >= l.caixa.y && cy <= l.caixa.y + l.caixa.h && cx >= l.caixa.x && cx <= l.caixa.x + l.caixa.w)?.id ?? null; };
  for (const s of seq) {
    const a = formas.find((f) => f.id === s.de); const b = formas.find((f) => f.id === s.para);
    if (!a?.caixa || !b?.caixa || raiaDoNo(a) !== raiaDoNo(b)) continue;
    const dy = Math.abs(a.caixa.y + a.caixa.h / 2 - (b.caixa.y + b.caixa.h / 2));
    if (dy > 2 && dy < 18) defeitos.push({ tipo: 'alinhamento', onde: `${nome(a.id)} -> ${nome(b.id)}`, porque: `quase na mesma linha (${Math.round(dy)} px de diferenca)` });
  }
  // JUNCAO: o paralelo que abre fecha num paralelo; fechar num exclusivo ou numa tarefa nao espera
  // os caminhos (L6 e L7). O primeiro no que todos os ramos alcancam e' a juncao.
  for (const g of nos.filter((x) => /Parallel/.test(x.tipo) && seq.filter((s) => s.de === x.id).length >= 2)) {
    const ramos = seq.filter((s) => s.de === g.id).map((s) => { const v = depois({ id: s.para }); v.add(s.para); return v; });
    const comum = [...ramos[0]].filter((id) => id !== g.id && ramos.every((r) => r.has(id)));
    const dist = (id) => { let d = 0; let nivel = new Set([g.id]); const visto = new Set();
      while (nivel.size && d < 200) { if (nivel.has(id)) return d; for (const n of nivel) visto.add(n); nivel = new Set(seq.filter((s) => nivel.has(s.de) && !visto.has(s.para)).map((s) => s.para)); d++; } return Infinity; };
    const juncao = comum.sort((x, y) => dist(x) - dist(y))[0];
    const j = juncao && formas.find((f) => f.id === juncao);
    if (j && !/Parallel/.test(j.tipo)) defeitos.push({ tipo: 'juncao', onde: nome(g.id), porque: `os caminhos em paralelo se juntam em "${nome(j.id)}", que nao espera todos` });
  }
  // DITO E NAO DESENHADO: o tutor fala de um passo que nao esta no desenho. Na corrida por voz 3
  // ele disse "Adicionei a revisao do Tech Lead" sem criar "Revisar": o aluno acredita no que ouve.
  // Pelo radical do passo esperado (revisar -> "revis") e pelo nome entre aspas com verbo no infinitivo.
  const falas = mensagens.filter((m) => m.role !== 'user').map((m) => String(m.text ?? ''));
  const semAcento = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  for (const trecho of Object.values(esperado.raiaDe ?? {}).flat()) {
    if (achar(trecho)) continue;
    const radical = palavras(trecho)[0]?.slice(0, 5);
    const quem = radical && falas.find((t) => new RegExp(`(^|[^a-z])${radical}`).test(semAcento(t)));
    if (quem) defeitos.push({ tipo: 'dito', onde: `"${trecho}"`, porque: `o tutor disse "${quem.slice(0, 90)}" e o passo nao esta no desenho` });
  }
  for (const t of falas.filter((x) => !/remov|apag|tirei|troquei|renome|desfiz/i.test(x))) {
    for (const [, q] of t.matchAll(/["“]([^"”]{4,80})["”]/g)) {
      if (!/(ar|er|ir|or)$/.test(palavras(q)[0] ?? '') || achar(q)) continue;
      defeitos.push({ tipo: 'dito', onde: `"${q}"`, porque: 'o tutor falou desse passo e ele nao esta no desenho' });
    }
  }

  // SUGESTAO (7.4): o que muda o significado o tutor sugere, no fim; o roteiro diz o que esperar.
  for (const re of esperado.sugere ?? []) {
    if (!falas.some((t) => new RegExp(re, 'i').test(semAcento(t)))) defeitos.push({ tipo: 'sugestao', onde: `/${re}/`, porque: 'o tutor nao sugeriu' });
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
    formas: [f('i', 'StartEvent', 'Pedido recebido', cx(0, 20, 36, 36)), f('a', 'Task', 'Conferir', cx(100, 0)), f('g', 'ExclusiveGateway', 'Ok?', cx(260, 15, 50, 50)),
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
  // A volta de "Corrigir" vai para a copia: com as duas, "Corrigir" teria duas saidas.
  dobrada.setas[4] = s('5', 'b', 'a2'); dobrada.setas.push(s('10', 'a2', 'e'));
  ok(tipos(dobrada) === 'repetida', `tarefa repetida acusou: ${tipos(dobrada)}`);
  // 7.2: inicio sem nome, e o passo que o tutor diz e nao desenhou (corrida por voz 3).
  const semNome = structuredClone(limpo); semNome.formas[0].nome = null;
  ok(tipos(semNome) === 'nome', `inicio sem nome acusou: ${tipos(semNome)}`);
  const falou = { ...structuredClone(limpo), mensagens: [{ role: 'model', text: 'Criei "Arquivar o pedido" no fim.' }] };
  ok(tipos(falou) === 'dito', `passo dito e nao desenhado acusou: ${tipos(falou)}`);
  // Duas setas sem forma em comum dividindo 10 px leem como juncao (05/12); cruzar nao e' dividir.
  const junta = structuredClone(limpo);
  // Cada caminho com o seu inicio: o mesmo inicio com tres saidas seria paralelo (familia `saida`).
  junta.formas.push(f('x1', 'Task', 'Avisar', cx(100, 400)), f('x2', 'Task', 'Arquivar', cx(400, 400)), f('y1', 'Task', 'Medir', cx(250, 250)), f('y2', 'Task', 'Pesar', cx(250, 520)),
    f('i2', 'StartEvent', 'Aviso recebido', cx(0, 420, 36, 36)), f('i3', 'StartEvent', 'Medida pedida', cx(282, 150, 36, 36)));
  junta.setas.push(s('11', 'x1', 'x2'), s('12', 'x2', 'e'), s('13', 'i2', 'x1'), s('14', 'y1', 'y2'), s('15', 'i3', 'y1'), s('16', 'y2', 'e'));
  const v = (id, vs) => { junta.setas.find((x) => x.id === id).vertices = vs; };
  v('11', [[200, 440], [400, 440]]);
  v('14', [[300, 330], [300, 440], [310, 440], [310, 520]]);
  ok(tipos(junta) === 'seta', `setas dividindo 10 px acusou: ${tipos(junta)}`);
  v('14', [[300, 330], [300, 520]]);
  ok(tipos(junta) === '', `setas que so' se cruzam acusou: ${tipos(junta)}`);
  // As duas saidas do MESMO gateway se cruzando: o "Nao" sobe e desce por cima do "Sim" (chamado 2).
  const irmas = structuredClone(limpo);
  irmas.setas[2].vertices = [[310, 40], [600, 40]];
  irmas.setas[3].vertices = [[285, 15], [285, 5], [350, 5], [350, 240], [400, 240]];
  ok(tipos(irmas) === 'seta', `saidas irmas cruzando acusou: ${tipos(irmas)}`);
  irmas.setas[3].vertices = [[285, 65], [285, 240], [400, 240]];
  ok(tipos(irmas) === '', `saidas irmas que nao se cruzam acusou: ${tipos(irmas)}`);
  // A saida que contorna o losango por tras, cortando a seta que chega nele (chamado 9 de 05/12).
  const volta = structuredClone(limpo);
  volta.setas[1].vertices = [[200, 40], [260, 40]];
  volta.setas[3].vertices = [[285, 15], [285, 5], [240, 5], [240, 240], [400, 240]];
  ok(tipos(volta) === 'seta', `saida que corta a chegada da propria forma acusou: ${tipos(volta)}`);
  volta.setas[3].vertices = [[285, 65], [285, 240], [400, 240]];
  ok(tipos(volta) === '', `saida que nao corta a chegada acusou: ${tipos(volta)}`);
  // A RESPOSTA leva ao passo dito: "Sim" e "Nao" trocados fecham toda seta e toda ordem (chamado 4).
  const resposta = { resposta: { 'Ok?': { Sim: 'Fim', 'Não': 'Corrigir' } } };
  const tiposCom = (d, e) => [...new Set(julgar(d, e).defeitos.map((x) => x.tipo))].sort().join(',');
  ok(tiposCom(limpo, resposta) === '', `respostas certas acusou: ${tiposCom(limpo, resposta)}`);
  // O passo que falta so' na ORDEM esperada tambem e' cobrado (chamado 14 sem o PVA).
  ok(tiposCom(limpo, { alcanca: [['Conferir', 'Corrigir']] }) === '', 'ordem certa acusou');
  ok(tiposCom(limpo, { alcanca: [['Conferir', 'Pesar'], ['Pesar', 'Fim']] }) === 'esperado', `passo faltando na ordem acusou: ${tiposCom(limpo, { alcanca: [['Conferir', 'Pesar']] })}`);
  ok(julgar(limpo, { alcanca: [['Conferir', 'Pesar'], ['Pesar', 'Fim']] }).defeitos.length === 1, 'o passo que falta foi cobrado duas vezes');
  const trocadas = structuredClone(limpo); trocadas.setas[2].nome = 'Não'; trocadas.setas[3].nome = 'Sim';
  ok(tiposCom(trocadas, resposta) === 'resposta', `respostas trocadas acusou: ${tiposCom(trocadas, resposta)}`);
  // Um passo ANTES que tambem casa "Ok" e "Fim" nao vira a pergunta nem o destino (corrida 33).
  const xara = structuredClone(limpo); xara.formas[1].nome = 'Ver se o Fim esta Ok';
  ok(tiposCom(xara, resposta) === '', `xara antes da decisao acusou: ${tiposCom(xara, resposta)}`);
  // Tarefa com DUAS saidas, sem decisao: paralelo que ninguem disse (chamado 8).
  const dupla = structuredClone(limpo); dupla.setas.push(s('6', 'a', 'e'));
  ok(tipos(dupla).split(',').includes('saida'), `tarefa com duas saidas acusou: ${tipos(dupla)}`);
  console.log('autoteste ok: o juiz ve gateway sem resposta, enchimento, ponta solta e seta atravessando.');
}

/** A ponte dirigida por um modelo de mentira: chama duas ferramentas (uma com JSON quebrado) e entrega. */
async function autotesteDaPonte() {
  const ok = (cond, msg) => { if (!cond) { console.error(`autoteste da ponte FALHOU: ${msg}`); process.exit(1); } };
  const naPagina = [];
  const avaliar = async (js) => {
    if (js.includes('ponte()')) return { systemInstruction: 'prompt', funcoes: [{ name: 'criar_sequencia', description: 'x', parameters: { type: 'object', properties: {} } }], quadro: 'CONTEXTO' };
    naPagina.push(js); return { ok: true };
  };
  const roteiro = [
    { tool_calls: [{ id: 'abc', function: { name: 'criar_sequencia', arguments: '{"passos":[]}' } }, { id: 'x', function: { name: 'criar_sequencia', arguments: '{quebrado' } }] },
    { tool_calls: [{ function: { name: 'entregar_resposta', arguments: '{"texto":"Pronto: desenhei."}' } }] },
    { content: 'Mudei.' },
  ];
  const vistos = [];
  const pedir = async (corpo) => { vistos.push(structuredClone(corpo.messages)); return { choices: [{ message: roteiro[vistos.length - 1] }], usage: { prompt_tokens: 10, completion_tokens: 5 } }; };
  const r = await conversarPelaPonte({ avaliar, pedir, turnos: ['Desenhe a compra.', 'Agora mude.'] });
  // Papéis alternados no segundo turno: depois do `tool` da entrega vem a fala do assistente, não o usuário.
  ok(vistos[2].slice(-2).map((m) => m.role).join() === 'assistant,user', `papeis no 2o turno: ${vistos[2].map((m) => m.role)}`);
  ok(vistos[0][1].content === 'CONTEXTO\n\nDesenhe a compra.', 'o quadro nao foi junto da pergunta');
  ok(naPagina.length === 1 && naPagina[0].includes('"criar_sequencia"'), 'a ferramenta nao rodou na pagina uma vez so');
  ok(r.chamadas.map((c) => `${c.nome}:${c.ok}`).join() === 'criar_sequencia:true,criar_sequencia:false,entregar_resposta:true', `chamadas: ${JSON.stringify(r.chamadas)}`);
  ok(vistos[1].filter((m) => m.role === 'tool').every((m) => /^[a-zA-Z0-9]{9}$/.test(m.tool_call_id)), 'id de chamada fora do formato de 9 caracteres');
  ok(r.falas.join() === 'Pronto: desenhei.,Mudei.' && r.voltas === 3 && r.tokens.saida === 15, `falas/voltas/tokens: ${JSON.stringify(r)}`);
  console.log('autoteste da ponte ok: quadro junto da pergunta, ferramenta na pagina, JSON quebrado contado, entrega fecha a vez.');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (argv.includes('--autoteste')) { autoteste(); await autotesteDaPonte(); process.exit(0); }
  const arquivo = argv.find((a) => a.endsWith('.json'));
  if (!arquivo) { console.error('uso: node tools/montar-por-descricao.mjs <roteiro.json> [--url <endereco>] [--ver]'); process.exit(2); }
  const roteiro = JSON.parse(readFileSync(arquivo, 'utf8'));
  const bpmn = arg('--arquivo');
  // A PONTE: `--modelo <url do /v1>` `--id <modelo no servidor>` [`--rotulo <pasta>`] [`--extras '<json>'`].
  const ponteUrl = arg('--modelo');
  const idModelo = arg('--id', 'local');
  const doGoogle = /googleapis\.com/.test(ponteUrl ?? '');
  const chave = bpmn || (ponteUrl && !doGoogle) ? null : chaveDoEnv();
  if (!bpmn && !(ponteUrl && !doGoogle) && !chave) { console.error('sem .env com GEMINI_API_KEY: esta prova precisa de sessao viva.'); process.exit(2); }
  // 5.3: `--voz` fala o roteiro (WAVs de `tools/falas-do-roteiro.ps1`) em vez de digitar.
  const voz = !bpmn && !ponteUrl && argv.includes('--voz');
  const pasta = `artifacts/descricao/${roteiro.nome}${bpmn ? '-arquivo' : ponteUrl || arg('--rotulo') ? `-${arg('--rotulo', idModelo).replace(/[^\w.-]+/g, '_')}` : voz ? '-voz' : ''}`;
  // Pensar desligado no llama-server (template do Qwen); o endpoint do Google recusa campo que não conhece.
  const extras = JSON.parse(arg('--extras', doGoogle ? '{}' : '{"chat_template_kwargs":{"enable_thinking":false}}'));
  // A cota gratuita do Gemini e' de 5 pedidos por minuto: o 429 "por minuto" e o 503 esperam o que o
  // servidor manda (ou 30 s) e tentam de novo; a espera fica em `msCota`, fora do tempo do modelo. Cota do DIA para.
  let msCota = 0;
  const pedir = async (corpo) => {
    for (let tentativa = 0; ; tentativa++) {
      const t0 = Date.now();
      const resp = await fetch(`${ponteUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(chave ? { authorization: `Bearer ${chave}` } : {}) },
        body: JSON.stringify({ model: idModelo, ...corpo }),
        signal: AbortSignal.timeout(15 * 60000),
      });
      const texto = await resp.text();
      // 503 ("high demand") tambem espera: e' o servidor cheio, nao o modelo errando.
      const passageiro = resp.status === 503 || (resp.status === 429 && !/PerDay/i.test(texto));
      if (passageiro && tentativa < 12) {
        const ms = (Number(/retry in ([\d.]+)s/.exec(texto)?.[1] ?? 30) + 2) * 1000;
        await new Promise((r) => setTimeout(r, ms)); msCota += Date.now() - t0; continue;
      }
      if (!resp.ok) throw new Error(`servidor ${resp.status}: ${(/"message":\s*"([^"]{0,300})/.exec(texto)?.[1] ?? texto.slice(0, 300))}`);
      return JSON.parse(texto);
    }
  };
  const falas = voz ? roteiro.turnos.map((_, i) => {
    const wav = `artifacts/voz/${roteiro.nome}-${i + 1}.wav`;
    if (!existsSync(wav)) { console.error(`falta ${wav}: rode tools/falas-do-roteiro.ps1 ${arquivo}`); process.exit(2); }
    return [...quadrosDoWav(wav), ...quadrosMudos(3)];
  }) : null;
  mkdirSync(pasta, { recursive: true });

  const r = await dirigir({
    url: arg('--url', 'http://127.0.0.1:8126/'),
    porta: Number(arg('--porta', 0)) || undefined,
    espera: 5000,
    largura: 1600,
    altura: 1000,
    headless: !argv.includes('--ver'),
    mic: wavMudo(`${pasta}/mudo.wav`),
    micEmLaco: true,
    micSemCauda: true,
    shot: `${pasta}/tela.png`,
    passos: bpmn ? [RESTAURAR(readFileSync(bpmn, 'utf8')), COLHER]
      : ponteUrl ? [(avaliar) => conversarPelaPonte({ avaliar, pedir, turnos: roteiro.turnos, extras }), COLHER]
      : [CONECTAR(chave, voz), ...roteiro.turnos.map((t, i) => TURNO(t, falas?.[i] ?? null)),
        // 5.3, decisão do dono (04/12): o nome que a voz ouve errado ("Claude" vira "Cloud") se
        // corrige NA CONVERSA, digitado, como faria quem vê o nome na tela; falado, sairia errado de novo.
        ...(voz && roteiro.correcaoDigitada ? [TURNO(roteiro.correcaoDigitada)] : []), COLHER],
    onPasso: (p, i) => console.log(`passo ${i}: ${p.erro ? `ERRO ${p.erro}` : JSON.stringify(p.valor?.setas ? { colhido: true } : p.valor).slice(0, 700)}`),
  });

  const colhido = r.passos.at(-1)?.valor;
  const conversa = ponteUrl ? (r.passos[0]?.valor ?? { erro: r.passos[0]?.erro ?? 'a ponte nao rodou' }) : null;
  // A fala do modelo de fora nao passa pela conversa da pagina: entra aqui, para o "dito" e o "sugere".
  if (conversa && colhido?.mensagens) colhido.mensagens.push(...(conversa.falas ?? []).map((text) => ({ role: 'model', text })));
  if (!colhido?.formas) { console.error(`a corrida nao chegou ao fim: ${r.passos.find((p) => p.erro)?.erro ?? r.excecoes[0] ?? 'sem desenho'}`); process.exit(2); }
  if (colhido.xml) writeFileSync(`${pasta}/diagrama.bpmn`, colhido.xml);
  if (colhido.svg) {
    writeFileSync(`${pasta}/diagrama.svg`, colhido.svg);
    // O desenho INTEIRO em PNG: a tela mostra só o que coube na janela, e o painel cobre um canto.
    const [, w, h] = /width="(\d+)[^"]*" height="(\d+)/.exec(colhido.svg) ?? [null, 1600, 1000];
    // Piso de 400x300: o diagrama vazio (modelo que so' conversou) vira um SVG de poucos pixels, e o
    // Chrome sem janela trava 180 s na captura de uma janela desse tamanho (prova na L4, 14/12).
    const lado = (v, min, max) => Math.min(Math.max(Number(v) + 20, min), max);
    await dirigir({ url: pathToFileURL(resolve(`${pasta}/diagrama.svg`)).href, espera: 800, largura: lado(w, 400, 6000), altura: lado(h, 300, 4000), shot: `${pasta}/diagrama.png` });
  }
  const { xml: _x, svg: _s, sessao, ...geometria } = colhido;
  writeFileSync(`${pasta}/colhido.json`, JSON.stringify(geometria));
  if (sessao) writeFileSync(`${pasta}/sessao.json`, JSON.stringify(sessao, null, 1));
  const juizo = julgar(colhido, roteiro.esperado);
  // O XML final reabre sem aviso? E' a "validade" da tabela de modelos; sem o bpmn-moddle, fica null.
  const xmlValido = colhido.xml ? await import('bpmn-moddle').then(async ({ default: Moddle }) => {
    try { const { warnings } = await new Moddle().fromXML(colhido.xml); return { ok: true, avisos: warnings.length }; } catch (e) { return { ok: false, erro: String(e.message).slice(0, 200) }; }
  }).catch(() => null) : { ok: false, erro: 'sem xml' };
  const turnos = bpmn || ponteUrl ? [] : r.passos.slice(1, -1).map((p, i) => ({ pedido: roteiro.turnos[i], ...(p.valor ?? { erro: p.erro }) }));
  writeFileSync(`${pasta}/resultado.json`, JSON.stringify({
    quando: new Date().toISOString(), roteiro: arquivo, url: r.url, turnos, ...juizo, xmlValido,
    ...(conversa ? { ponte: { servidor: new URL(ponteUrl).host, modelo: idModelo, extras, ...conversa, msCota } } : {}),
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
