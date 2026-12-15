/**
 * Roda as descrições de `avaliacao/modelos-abertos/descricoes/` num modelo pela PONTE do
 * `montar-por-descricao`, e monta a tabela modelo × métricas.
 *
 * Por que existe (frente "Avaliação de modelos abertos", 14/12/2026): a mesma tarefa, o mesmo
 * prompt e o mesmo juiz para cada modelo, e só o modelo muda. Retoma de onde parou: a sessão do
 * Colab cai, e refazer o que já tem `resultado.json` seria pagar duas vezes.
 *
 * Uso:
 *   node tools/avaliar-modelos.mjs --modelo http://127.0.0.1:8090/v1 --id qwen4 --rotulo qwen4 [--paralelo 2] [--porta 9333] [--extras '<json>'] [--url <site>]
 *   node tools/avaliar-modelos.mjs --tabela     # escreve avaliacao/modelos-abertos/resultado.{md,json}
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const arg = (n, p = null) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : p; };
const PASTA = 'avaliacao/modelos-abertos';
const roteiros = readdirSync(`${PASTA}/descricoes`).filter((f) => f.endsWith('.json')).sort();
const nomeDe = (f) => JSON.parse(readFileSync(`${PASTA}/descricoes/${f}`, 'utf8')).nome;
const saidaDe = (f, rotulo) => `artifacts/descricao/${nomeDe(f)}-${rotulo}/resultado.json`;

// As famílias do juiz: ESTRUTURA é o processo (o que o modelo decide); LEITURA é a geometria, que
// o layout do Tutor faz quase toda. Separadas porque a segunda mede mais o produto que o modelo.
const LEITURA = new Set(['sobreposicao', 'rotulo', 'texto', 'seta', 'rente', 'alinhamento']);

if (argv.includes('--tabela')) {
  const meta = JSON.parse(readFileSync(`${PASTA}/modelos.json`, 'utf8'));
  const linhas = [];
  for (const m of meta) {
    const rs = roteiros.map((f) => saidaDe(f, m.rotulo)).filter(existsSync).map((p) => JSON.parse(readFileSync(p, 'utf8')));
    if (!rs.length) continue;
    const ok = rs.filter((r) => !r.ponte?.erro);
    const chamadas = ok.flatMap((r) => (r.ponte?.chamadas ?? []).filter((c) => c.nome !== 'entregar_resposta'));
    const est = (r) => r.defeitos.filter((d) => !LEITURA.has(d.tipo)).length;
    const seg = ok.filter((r) => r.ponte).map((r) => (r.ponte.ms - (r.ponte.msCota ?? 0)) / 1000).sort((a, b) => a - b);
    const msModelo = ok.reduce((t, r) => t + (r.ponte ? r.ponte.msModelo - (r.ponte.msCota ?? 0) : 0), 0);
    const pct = (a, b) => (b ? Math.round((100 * a) / b) : null);
    linhas.push({
      ...m,
      // A conversa que quebrou (JSON de chamada que o servidor nao le, contexto estourado) conta
      // como falha no total: o aluno teria ficado sem desenho.
      descricoes: `${rs.length}/${roteiros.length}`,
      quebradas: rs.length - ok.length,
      // So' conversou: nenhuma tarefa na tela (o Mistral Small descreve o desenho em vez de chamar a ferramenta).
      naoDesenhou: ok.filter((r) => !r.contagem?.tarefas).length,
      chamadasOk: pct(chamadas.filter((c) => c.ok).length, chamadas.length),
      argumentosInvalidos: chamadas.filter((c) => c.erro === 'argumentos_invalidos').length,
      xmlReabre: pct(ok.filter((r) => r.xmlValido?.ok).length, rs.length),
      semDefeitoDeEstrutura: pct(ok.filter((r) => est(r) === 0).length, rs.length),
      semDefeito: pct(ok.filter((r) => r.defeitos.length === 0).length, rs.length),
      estruturaMedia: +(ok.reduce((t, r) => t + est(r), 0) / (ok.length || 1)).toFixed(1),
      leituraMedia: +(ok.reduce((t, r) => t + r.defeitos.length - est(r), 0) / (ok.length || 1)).toFixed(1),
      segundosMediana: seg.length ? Math.round(seg[Math.floor(seg.length / 2)]) : null,
      tokS: msModelo ? +(ok.reduce((t, r) => t + (r.ponte?.tokens.saida ?? 0), 0) / (msModelo / 1000)).toFixed(1) : null,
      erros: rs.filter((r) => r.ponte?.erro).map((r) => `${r.roteiro.split('/').pop()}: ${r.ponte.erro.slice(0, 80)}`),
    });
  }
  writeFileSync(`${PASTA}/resultado.json`, JSON.stringify({ quando: new Date().toISOString(), roteiros: roteiros.length, linhas }, null, 2));
  const cab = '| Modelo | Onde | Descrições | Quebradas | Não desenhou | Chamadas ok | XML reabre | Sem defeito de estrutura | Defeitos de estrutura (média) | Defeitos de leitura (média) | Sem defeito nenhum | s por descrição (mediana) | tok/s | Unidades |';
  const md = [cab, `|${cab.split('|').slice(1, -1).map(() => '---').join('|')}|`,
    ...linhas.map((l) => `| ${l.nome} | ${l.onde} | ${l.descricoes} | ${l.quebradas} | ${l.naoDesenhou} | ${l.chamadasOk ?? '—'}${l.chamadasOk == null ? '' : '%'} | ${l.xmlReabre}% | **${l.semDefeitoDeEstrutura}%** | ${l.estruturaMedia} | ${l.leituraMedia} | ${l.semDefeito}% | ${l.segundosMediana ?? '—'} | ${l.tokS ?? '—'} | ${l.unidades ?? '—'} |`)];
  // Descrição × modelo: os defeitos de estrutura de cada corrida (— = não rodou; ! = erro do servidor).
  const comLinha = meta.filter((m) => linhas.some((l) => l.rotulo === m.rotulo));
  const celula = (f, rot) => { const p = saidaDe(f, rot); if (!existsSync(p)) return '—'; const r = JSON.parse(readFileSync(p, 'utf8')); return r.ponte?.erro ? '!' : String(r.defeitos.filter((d) => !LEITURA.has(d.tipo)).length); };
  md.push('', '**Defeitos de estrutura por descrição** (0 = o processo saiu certo; a leitura fica de fora)', '',
    `| Descrição | ${comLinha.map((m) => m.rotulo).join(' | ')} |`, `|---|${comLinha.map(() => '---').join('|')}|`,
    ...roteiros.map((f) => `| ${nomeDe(f)} | ${comLinha.map((m) => celula(f, m.rotulo)).join(' | ')} |`));
  writeFileSync(`${PASTA}/resultado.md`, `${md.join('\n')}\n`);
  console.log(md.join('\n'));
  process.exit(0);
}

const modelo = arg('--modelo'); const id = arg('--id'); const rotulo = arg('--rotulo', id);
// `--ao-vivo`: o proprio Tutor, com a sessao ao vivo do Gemini e a chave do .env (a referencia do produto).
const aoVivo = argv.includes('--ao-vivo');
if (!aoVivo && (!modelo || !id)) { console.error('uso: --modelo <url do /v1> --id <modelo> [--rotulo <r>] [--paralelo N] | --ao-vivo --rotulo <r>'); process.exit(2); }
// Refaz o que nao existe e o que parou em erro de PASSAGEM (cota, servidor cheio, queda). O erro que
// o modelo causou (JSON que o servidor nao le, contexto estourado) fica: e' resultado, nao acidente.
const PASSAGEM = /servidor (429|502|503|504)|fetch failed|ECONNRE|a ponte nao rodou/;
const feito = (f) => existsSync(saidaDe(f, rotulo)) && !PASSAGEM.test(JSON.parse(readFileSync(saidaDe(f, rotulo), 'utf8')).ponte?.erro ?? '');
const fila = roteiros.filter((f) => argv.includes('--refazer') || !feito(f));
const paralelo = Number(arg('--paralelo', 1));
console.log(`${rotulo}: ${fila.length} de ${roteiros.length} descrições a rodar, ${paralelo} por vez`);

// O navegador da corrida sai MUDO: o Tutor fala em voz alta na sessao ao vivo, e o som ia para o
// alto-falante do dono durante a rodada (pedido de 14/12). Mudo so' na saida: a sessao recebe o audio igual.
const MUDO = { ...process.env, BPMN_BROWSER_FLAGS: `${process.env.BPMN_BROWSER_FLAGS ?? ''} --mute-audio`.trim() };
let proxima = 0;
async function trabalhador(i) {
  while (proxima < fila.length) {
    const f = fila[proxima++];
    const args = ['tools/montar-por-descricao.mjs', `${PASTA}/descricoes/${f}`, ...(aoVivo ? [] : ['--modelo', modelo, '--id', id]), '--rotulo', rotulo, '--porta', String(Number(arg('--porta', 9333)) + i)];
    for (const n of ['--extras', '--url']) if (arg(n)) args.push(n, arg(n));
    const t0 = Date.now();
    const fim = await new Promise((ok) => { const p = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'], env: MUDO }); let saida = ''; p.stdout.on('data', (d) => { saida += d; }); p.stderr.on('data', (d) => { saida += d; }); p.on('close', (code) => ok({ code, saida })); });
    const linha = /(\d+) defeito\(s\)/.exec(fim.saida)?.[0] ?? `sem resultado (${fim.saida.trim().split('\n').at(-1)?.slice(0, 160)})`;
    console.log(`[${rotulo}] ${f}: ${linha} em ${Math.round((Date.now() - t0) / 1000)} s`);
  }
}
await Promise.all(Array.from({ length: paralelo }, (_, i) => trabalhador(i)));
