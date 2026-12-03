# Desenho — desenhar o processo como ele foi descrito

## D1. O juiz antes do conserto

`tools/montar-por-descricao.mjs` manda a conversa em turnos por uma sessão viva e julga o desenho
na TELA: pontas soltas, decisão (saídas e respostas), raia de cada tarefa contra o `esperado` do
roteiro, enchimento, forma sobre forma, rótulo sobre forma/rótulo/borda de raia, seta que atravessa
caixa e seta por cima de seta. `--arquivo <.bpmn>` julga um desenho salvo sem sessão e sem cota —
é como se afina o juiz e como se julga um desenho de referência feito à mão.

⚠ A primeira versão disse **0 defeitos** para um desenho com 29: media a ponta da seta (o primeiro
`path` do grupo é o marcador) e não sabia quem deveria estar em qual raia. Resposta ausente era
mentira do instrumento. Corrigido e coberto pelo `--autoteste`, que roda no `npm test`.

## D2. Raia por passo: parâmetro `raia`, por id ou por nome

O passo continua nascendo ligado ao anterior, na coluna que o `autoPlace` escolhe; só o **y** muda,
para o centro da raia dita. Sem `raia`, herda a do anterior (o comportamento de hoje). Aceitar o
NOME é de propósito: é o que o aluno fala, e poupa uma busca de id por passo.

Alternativa: o modelo cria solto com `dentroDe` e depois chama `conectar`. Rejeitada: dobra as
chamadas (a medição de 2026-11-17 mostrou que o relógio do aluno é a volta ao modelo) e perde o
posicionamento relativo ao anterior.

## D3. Caminho que não cria nada

- `ramificar` aceita `para` (id de elemento existente) no lugar de `tipo`/`nome`: liga e rotula.
- `criar_decisao` aceita caminho com `passos` vazio e ganha `depois`: os passos que vêm quando os
  caminhos se juntam. Caminho vazio vira uma seta rotulada do gateway direto ao primeiro passo de
  `depois`; caminho com passos termina ligado a ele.
- Cada caminho aceita `para` (id existente) para o laço de volta.

Junção direta na tarefa, sem gateway de junção: é BPMN válido para caminhos exclusivos e é o que o
aluno desenharia. Gateway de junção fica para quando ele pedir.

## D4. A volta contorna

Em `ligar`, quando o destino está à esquerda da origem na mesma fileira, ou há forma no caminho
reto, a ligação recebe pontos que saem por cima da fileira e descem no destino. Dentro da raia
quando couber. O critério de pronto é do juiz: nenhuma seta atravessando caixa, nenhuma por cima de outra.

## D5. Raia sem órfã, rótulo dentro da raia

`criar_raia` num pool sem raias fica com as duas que o bpmn-js cria: nomeia a que adotou o conteúdo
e deixa a outra para a próxima chamada nomear, em vez de somar uma terceira. O rótulo cortado
mede-se primeiro (altura da raia contra rótulo de duas linhas) e conserta-se pelo menor dos dois:
altura mínima da raia ou posição do rótulo.

## D6. O prompt

Uma linha na seção de domínio: *"segue direto" e "volta para X" são setas, nunca tarefas*. Com o
teto do tier estável medido antes e depois, como em `give-gateways-their-second-path` (4.1/4.2).
