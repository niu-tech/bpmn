# Desenhar o processo como ele foi descrito

> Decisões: `design.md` (D1–D6). Plano: `tasks.md`. Evidência: a corrida ao vivo de 2026-12-03,
> `node tools/montar-por-descricao.mjs avaliacao/descricoes/processo-openspec-infis.json`, contra o
> dev server (`artifacts/descricao/processo-openspec-infis/`).

## Why

O dono descreveu, em fala comum e em quatro turnos, um processo de verdade: o fluxo que o time dele
vai seguir para trabalhar com OpenSpec e documentação. Três raias, quatro decisões, dois laços de
volta. O tutor desenhou — e **a lógica saiu quase certa**: 4 decisões, todas com duas saídas e a
resposta escrita na seta, um início, um fim, nenhuma ponta solta. A change
`give-gateways-their-second-path` segurou.

O que saiu errado é outra coisa, e o juiz novo conta **29 defeitos em quatro famílias**:

| Família | Quantos | O que se vê na tela |
|---|---|---|
| Raia errada | 10 tarefas + 1 raia sem nome | *"o Claude confere"* nasceu na raia da pessoa; *"o tech lead revisa"*, na do Claude |
| Enchimento | 4 tarefas | *"segue direto"* virou as tarefas «Seguir» e «Prosseguir direto»; *"volta para implementar"* virou a tarefa «Voltar para implementar» |
| Volta por cima da ida | 3 setas atravessando caixa, 6 correndo por cima de outra | o laço de retorno é uma linha reta que passa por dentro do gateway e da tarefa do meio |
| Rótulo cortado | 4 | a pergunta do gateway fica em cima da borda da raia |

## A causa, de novo, é a nossa superfície de ferramenta

Lido de `src/assistant/agent/catalog.js`, não deduzido:

1. **Não existe como dizer a raia de um passo encadeado.** `dentroDe` *"só faz sentido sem
   depoisDe"*; `criar_sequencia`, `criar_decisao` e `ramificar` não têm raia por passo. Um passo
   ligado ao anterior herda a raia dele — então quem fala *"a pessoa abre, o Claude registra"* não
   tem como ser obedecido.
2. **Todo caminho de decisão é obrigado a CRIAR um elemento.** `ramificar` exige `tipo`;
   `criar_decisao` exige `passos`. *"Se sim, segue direto"* e *"se não, volta para implementar"*
   são setas para algo que existe (ou que vem logo depois), e o modelo, sem verbo para isso,
   inventa uma tarefa com o nome do movimento.
3. **`ligar` não olha o que está no caminho.** `modeling.connect` entre dois elementos da mesma
   fileira é uma reta; se o destino está para trás, a reta passa por dentro de tudo o que há no meio.
4. **`criar_raia` num pool sem raias herda a raia extra do bpmn-js.** O primeiro `addLane` de um
   pool cria duas raias; nós nomeamos uma e a outra fica sem nome.

## What Changes

- Raia por passo em `criar_elemento`, `criar_sequencia`, `criar_decisao` e `ramificar`.
- Caminho de decisão que **leva a um elemento que já existe**, e decisão que **junta** os caminhos
  no passo seguinte, sem tarefa de enchimento.
- Ligação de volta desenhada **por fora** da fileira.
- `criar_raia` sem raia órfã; rótulo de gateway que cabe na raia.
- O instrumento que mede tudo isso: `tools/montar-por-descricao.mjs` (já entregue no bloco 1).

## Fora desta change

- Layout automático de verdade (*"arruma o desenho"*, dívida T18): aqui cada escrita nasce no
  lugar certo; rearrumar um desenho pronto continua sendo outra frente.
- A descrição por VOZ muda só a entrada: entra como prova no último bloco, sem verbo novo.
