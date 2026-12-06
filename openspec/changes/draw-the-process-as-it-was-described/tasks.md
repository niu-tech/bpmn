# Tarefas — desenhar o processo como ele foi descrito

> Evidência que abriu a change: `proposal.md`. Linha de base: 29 defeitos na corrida de 2026-12-03.

## 1. O instrumento

- [x] 1.1 `tools/montar-por-descricao.mjs`: conversa em turnos por sessão viva, fim de turno pelo
      `ws.turn-complete` depois da última chamada, e o desenho exportado em `.bpmn`, `.svg` e `.png`
- [x] 1.2 O juiz: pontas soltas, decisão, raia por tarefa, enchimento, sobreposição de forma e de
      rótulo, seta que atravessa e seta por cima de seta, e o `esperado` do roteiro
- [x] 1.3 `--arquivo`: julgar um `.bpmn` salvo sem sessão; `--autoteste` no `npm test`
- [x] 1.4 O roteiro `avaliacao/descricoes/processo-openspec-infis.json` e a linha de base medida

## 2. Raia por passo (D2)

- [x] 2.1 `acesso`: criar depois de uma âncora **numa raia** — mesma coluna, y no centro da raia
      (só quando MUDA de raia: dentro da raia dita fica a vaga do bpmn-js, senão o 2º caminho de uma
      decisão nascia em cima do 1º — medido ao vivo; e caixa idêntica passou a contar como vaga tomada)
- [x] 2.2 `raia` em `criar_elemento`, em cada passo de `criar_sequencia` e de `criar_decisao`, e em
      `ramificar`; resolve por id ou por nome; recusa nomeada com as raias que existem
- [x] 2.3 Testes no dublê e portão no navegador: dois passos seguidos em raias diferentes
      (`escrita.mjs` 89 verdes; portão `raia por passo` no `battery.mjs`, sem cota)
- [x] 2.4 Ao vivo: a família "raia" do juiz cai a zero — 11 → 0 na 3ª corrida de 2026-12-03
      (nas duas primeiras, a única sobra era a raia órfã: a 4.2, adiantada). O juiz passou a casar o
      `raiaDe` por palavras: o trecho literal dava "nenhum elemento" para tarefa certa

## 3. Caminho que não cria nada (D3)

- [x] 3.1 `ramificar` com `para`: liga a um elemento existente e rotula, num comando só
- [x] 3.2 `criar_decisao`: caminho com `passos` vazio, `depois` (a junção) e `para` por caminho
- [x] 3.3 Testes: "segue direto" não cria tarefa; "volta para X" liga em X; um desfazer tira a decisão
      (5 no dublê e um portão na bateria; `para` aceita id ou NOME, e o gêmeo de pool agora é recusado)
- [x] 3.4 Ao vivo: a família "enchimento" cai a zero
      (04/12: enchimento 0, gateway 0, rótulo 0, raia 0; 24 → 13 defeitos, 12 de seta = bloco 4)

## 4. A volta contorna, a raia não sobra, o rótulo cabe (D4, D5)

- [x] 4.1 `ligar` com rota por fora quando o destino está atrás ou há forma no caminho
      (o `layouter` do modelador troca a rota do bpmn-js quando ela atravessa caixa, corre junto
      de outra seta ou passa por rótulo: `src/rotas/`. Vale também para o desenho à mão, e o
      Ctrl+Z continua de um passo só. Forma nova por cima de seta refaz a seta)
- [x] 4.2 `criar_raia` num pool sem raias: nomeia as duas do bpmn-js, não soma uma terceira
      (adiantada no bloco 2: era o que faltava para a família "raia" chegar a zero)
- [x] 4.3 Medir o rótulo cortado e consertar pelo menor caminho (altura da raia ou posição)
      (a resposta da decisão fica junto da saída, no primeiro lugar livre; o juiz mede o rótulo
      pelo texto e a forma pelo contorno, sem a área de clique invisível)
- [x] 4.4 Portões no navegador para os três; ao vivo, "seta" e "rotulo" a zero
      (portão "setas que desviam", que falha sem o traçador e sem a posição da resposta)
- [x] 4.5 Fundo do modelador declarado claro: num navegador em modo escuro o pool aparecia cercado
      de preto (visto pelo dono no navegador do app, 04/12)
- [x] 4.6 Conferir a IMAGEM de cada corrida, não só o número do juiz: o dono viu linha por cima de
      tarefa, linha dentro de gateway e texto sobre texto. O que o olho achar e o juiz não contar
      vira regra do juiz antes de consertar
      (o olho achou a seta dobrada do caminho aberto: `conectar` não duplica seta entre o mesmo
      par. E achou a tarefa em cima da divisa de raia: virou regra do juiz, conserto na 4.7)
- [x] 4.7 O 2º caminho de uma decisão nasce inteiro dentro da raia. Medido: nas 3 corridas de 04/12,
      "Retomar spec" ficou na divisa entre "Pessoa do time" e "Claude". Tentado e desfeito: crescer a
      raia no `shape.create` muda o centro dela no meio do comando, e os passos seguintes (que nascem
      no centro da raia, `noCentroDa`) caem fora do lugar: 9 a 12 defeitos por corrida. Caminho a
      tentar: crescer a raia só no fim da ferramenta, ou abrir a vaga do 2º caminho dentro da raia.
      Feito: a raia cresce ANTES da forma nascer, quando a vaga calculada passa da divisa
      (`caberNaRaia` em `bpmn-api.js`), achando a raia só pela altura. Portão no navegador; 3
      corridas sem nenhuma forma na divisa

## 5. Prompt e prova final (D6)

- [x] 5.0 O roteiro começa como o dono define o processo: a pessoa recebe uma task e pega o
      projeto para trabalhar (04/12)
- [x] 5.1 A linha de domínio sobre "segue direto" e "volta para", com o teto do tier medido; e a
      pergunta da decisão é o gateway, sem tarefa "Avaliar…" antes dela (corrida de 04/12)
      (não coube no prompt estável: 5731 de 5400. Foi para a descrição de `criar_decisao`, que já
      ensinava "segue direto" e "volta para X". A pesquisa corrigiu a regra: a tarefa antes da
      pergunta é certa quando o aluno a descreve; errado é inventá-la)
- [x] 5.1a Achado nas corridas: depois de uma decisão, passo novo é caminho novo — a fila
      `depoisDe: decisão` entrava no meio da resposta "Não" e o "Sim" aberto se perdia. E o
      despacho roda o lote EM ORDEM: `conectar` e `criar_decisao` escreviam juntas no desenho
- [x] 5.2 Três corridas seguidas do roteiro com 0 defeitos (o modelo varia: uma só não prova).
      04/12, com o juiz mais duro (seta solta com folga proporcional, forma na divisa). Antes
      disso, nove consertos achados nas corridas, cada um com teste ou portão: a seta acompanha a
      raia que cresce (causa no bpmn-js: `makeSpace` sem `start`), correr junto custa pelo
      comprimento, a forma solta vai para o meio da raia, "Não → Implementar" volta para o que
      existe, a pergunta vira pergunta, "Tech lead revisa" vira "Revisar", `dentroDe` de raia vale
      como raia, o aviso de passo repetido é por lugar, e a raia abre espaço para o rótulo.
      Fica para a 7.2 o que o olho vê e o juiz não mede: cruzamentos e um passo inventado da
      frase de abertura ("Trabalhar com OpenSpec e documentação")
- [x] 5.3 A mesma descrição por VOZ (`tools/injetar-fala.mjs` ou microfone de fixture), julgada pelo mesmo juiz.
      Andamento (04/12): `montar-por-descricao.mjs --voz` com os WAVs de `tools/falas-do-roteiro.ps1`.
      Duas corridas completas: uma com a estrutura inteira e 7 defeitos só de nome; outra com 19,
      com passos soltos. O reconhecimento troca "Claude" por "Cloud" em todas (a `pronuncia` do
      roteiro não bastou). Falta decidir com o dono o que fazer com o nome ouvido errado
      Decidido (dono, 04/12): corrigir na conversa. O roteiro tem `correcaoDigitada`, um turno
      digitado depois das falas ("as raias são Pessoa do time, Claude e Tech lead…"), e nas duas
      corridas seguintes o tutor renomeou "Cloud" para "Claude" sozinho. Elas acharam o defeito
      que sobrava: fila e decisão pedidas SEM `depoisDe` nasciam soltas. Agora o passo sem âncora
      segue de onde o processo parou, e os caminhos que pararam juntam nele.
      Fechada (04/12): mais quatro consertos achados por voz (âncora velha no mesmo lote, `dentroDe`
      de raia com âncora, `dentroDe` dentro do passo, `conectar` da decisão com caminho aberto leva
      a resposta). As três últimas corridas: 0, 1 e 0 defeitos (`artifacts/descricao/voz-2..4`). O 1
      foi o modelo dizer "adicionei a revisão" sem criar o passo: vai para a 7.2.
- [x] 5.4 O desenho aprovado vira o diagrama do processo na proposta da base documental
      Feito (04/12): o desenho da corrida 3 por texto (0 defeitos, nomes como foram ditos) entrou na
      "Visão de processo" do `design.md` da minuta, com `.bpmn`, `.svg` e `.png`, conferido seta por
      seta com a tabela de 13 passos (as 23 setas batem). Diferenças de forma anotadas lá: raia
      "Tech lead" em vez de "Quem aceita", o passo 13 em duas tarefas, início sem nome. A minuta
      segue válida no modo estrito (CLI 1.3.1). A confirmação do tech lead é a tarefa 1.10 dela.
- [x] 5.5 Material de apoio para o dono apresentar ao time: o diagrama aprovado, legível em tela
      cheia, com cada passo explicado. Sem kit, Central nem cofre no material
      Feito (04/12): `openspec/apresentacoes/processo-do-time.html` (gerado por
      `tools/apresentacao-processo-do-time.mjs`), publicado como página privada para o dono
      compartilhar. Percorre as 17 paradas (13 passos e 4 decisões) com setas do teclado, acende a
      parada no desenho e explica cada uma; tela cheia e "ver inteiro". Conferido a 1400 px e no
      celular, claro e escuro.
      REPROVADA pelo dono (04/12): "Sim" e "Não" confusos, o caminho lógico difícil de seguir e a
      interface fraca. Fica para o FIM, depois do bloco 7 e do site corrigido, junto com a
      apresentação da base ao tech lead (frente "Documentação viva INFIS").
      Refeita (05/12) sobre o desenho da corrida 27 (0 defeitos, as 23 setas batem com a tabela da
      minuta): as paradas saem do PRÓPRIO desenho (ordem na tela, raia, setas), não de uma lista à
      mão. Numa decisão, a seta de cada resposta acende na cor dela (Sim verde, Não vermelho) e a
      resposta vira botão que segue por ela; toda parada enquadra também para onde as setas dela
      vão, e assim a volta de "Ajustar" para a revisão aparece; "O caminho inteiro" lista as 20
      paradas com as respostas de cada decisão ("Sim → 9 · Não → 7"). Folha branca, cabeçalho de
      cor sólida, sem caixa de vidro. Conferida a 1400 px e no celular (375 px, sem rolagem
      lateral), claro e escuro; republicada na mesma página privada.

## 6. A skill de representar processo, no kit (pedido do dono, 04/12)

- [x] 6.1 Skill no kit (`kit-de-trabalho`) que recebe a descrição de um fluxo, monta o desenho pelo
      tutor DO SITE e confere com o juiz, corrida após corrida, até sair sem defeito
      Feito (05/12): `representar-processo` no kit (v0.20.0, `testar.ps1` passa). O roteiro do fluxo
      fica no kit, que é privado, e a corrida roda daqui (`tools/montar-por-descricao.mjs <roteiro>`):
      o processo de quem usa não entra neste repositório, que é público
- [x] 6.2 Quando o desenho errar por falha da ferramenta, o conserto vai para este repositório (o
      TCC), com teste e portão, como nestes blocos: a skill evolui o projeto ao usá-lo
      Feito (05/12): a regra está no passo a passo da skill, e o primeiro uso (6.3) já a seguiu: as
      saídas irmãs que se cruzavam viraram regra do roteador e família do juiz, com teste
- [x] 6.3 Primeiro uso: o fluxo da skill de chamadas que o dono construiu
      Feito (06/12): o roteiro fica no kit, que é privado, com a resposta de cada decisão. As três
      últimas corridas (rodada 9, 05/12) saíram completas e sem defeito, pelo juiz e pela imagem
      com zoom; o desenho aprovado está no kit ao lado do roteiro (v0.24.1). O que o fluxo achou na
      ferramenta virou conserto aqui, com teste e portão (6.2): saídas irmãs que se cruzavam, a
      chegada que escolhe a ponta junto com as saídas, o nome cortado pela divisa da raia e o passo
      que só estava na ordem. Limite conhecido: num laço de volta, a seta ainda pode cruzar outra

## 7. Legibilidade e escolha dos elementos: o tutor completa quem não conhece BPMN (pedido do dono, 04/12)

> "tá meio confuso, por exemplo, os sim e não e tal. O caminho lógico que tá seguindo e a interface
> também não tá muito boa" · dono, 04/12, sobre o processo do time desenhado (corrida 3, 0 defeitos)
> → a leitura vem primeiro: 7.2 mede e 7.3 conserta as setas que voltam, cruzam e correm longe, e
> os rótulos "Sim"/"Não" longe da saída.

> "a pessoa não vai conhecer o que é BPMN, então ela não sabe a melhor forma de representar isso,
> ou quais elementos que ela vai usar" · "indicar para o usuário já na montagem como ele poderia
> elaborar melhor esses pontos" · dono, 04/12

- [x] 7.1 Pesquisa das boas práticas reconhecidas, cruzada com o acervo `knowledge/`, o prompt e o
      juiz: `research-boas-praticas.md` (15 regras de leitura, 25 frases leigas → elemento, o que o
      tutor faz calado × sugere, top 10). Protótipo das medidas em `tools/medir-legibilidade.mjs`
- [x] 7.2 Juiz: famílias novas, medidas antes do conserto — direção (seta que volta saindo de
      tarefa é erro de fluxo), alinhamento na raia, cruzamento entre setas, salto de raia, junção
      implícita e paralelo fechado por exclusivo, nome (infinitivo, evento sem nome, gateway sem
      "?"), grau e tamanho. O roteiro declara `inicioNomeado` e os tipos de tarefa esperados.
      (começou, 04/12: família «ordem», com `alcanca` e `naoAlcanca` no roteiro — o caminho "Sim"
      passando por "Retomar" saía sem nenhum defeito que falasse dele). Falta: «dito e não
      desenhado» — a fala do tutor nomeia um passo que não existe no desenho (corrida por voz 3).
      Família «saída» (04/12, a queixa do dono): as respostas de uma decisão saindo do MESMO ponto
      do losango. Acusou em TODAS as corridas guardadas (corridas 1 a 3, voz 2 e 4), inclusive as
      de 0 defeito: "Mudança nova?" com as duas pela direita, "Todas as tarefas…?" pelo topo
      Família «rente» (04/12): seta correndo pela borda de uma tarefa. Acusou em todas as corridas
      recentes (3, 6, 7, voz 2 e 4): as duas voltas para "Implementar" pela linha do topo das
      caixas, chegando no mesmo ponto, liam como UMA linha de "Retomar" até a decisão. E «raia»
      ganhou o nome repetido (corrida 6: "Claude" duas vezes, uma vazia) e a forma EM CIMA do nome
      da raia (o início cortado por "Pessoa do time" em todas as corridas, 3 a 15, inclusive as de
      0 defeito; a largura da faixa sai da distância da raia à borda do pool, vale em qualquer zoom)
      Fechado em 05/12 com mais seis: «nome» (evento sem nome, decisão sem "?", tarefa sem verbo no
      infinitivo), «tipo» (`esperado.tipoDe`: "Registrar andamento" é serviço), «texto» também no
      ícone do tipo (pela caixa de cada linha), «alinhamento» (dois passos ligados na mesma raia a
      menos de 18 px de altura), «junção» (paralelo fechado por quem não espera), «dito» (o tutor
      fala de um passo que não está no desenho: pegou "Revisar" na voz 3) e «sugestão»
      (`esperado.sugere`). E a JUNÇÃO FALSA, pela prova ao vivo de 7.5: duas setas sem forma em
      comum dividindo 10 px liam como "Receber → Cobrar"; a amostra de 6 em 6 px não via, e o juiz
      agora colhe os vértices exatos (o caminho de clique da seta) e mede em px. Rejulgadas as
      corridas 20 a 22: nenhuma junção falsa; o texto no ícone (5 e 12 casos) sumiu com 7.3
- [x] 7.3 (começou: pergunta com "?", nome sem quem faz e no infinitivo) Calado, pelo tutor: eventos de início e fim com nome de estado ("Task recebida"); tipo de
      tarefa pela frase (sem ninguém pedir → serviço; no sistema → usuário; à mão → manual); caminho
      feliz na mesma altura dentro da raia; junção onde os caminhos se encontram.
      Setas (04/12): o roteador isentava "duas saídas do mesmo ponto" como "o desenho normal de uma
      decisão". Agora a saída num ponto já usado (por outra saída ou por uma chegada) custa um
      pouco menos que passar por cima de um rótulo (só vence quando o losango não tem ponta
      livre), e cruzar outra seta tem custo leve, para a ponta nova não trocar um defeito por outro.
      O nome da própria decisão (embaixo do losango) é rótulo MÓVEL: custa menos que a ponta
      repetida e sai para o primeiro canto livre quando uma seta passa por ele. Corridas ao vivo:
      6 com 1 «saída» (o nome segurava "Mudança nova?"), 7 com 0. A corrida 7 teve 7 defeitos de
      ligação do modelo (Revisar ausente, Implementar repetido); a variação já existia (corrida 4: 11)
      Rente (04/12): correr pela borda de uma caixa de lado reto custa como defeito, e a rota do
      bpmn-js que usa a linha do topo das caixas é trocada. Efeito colateral achado pela bateria:
      quem entra no meio de uma seta ia para o ponto do meio da LISTA de dobras, que numa rota em
      L ou Z cai colado no destino; agora entra entre as duas bordas, na linha de quem vem antes.
      Variação do modelo, pelas sessões das corridas 6 e 7, com a ferramenta segurando o que dá:
      raia pedida duas vezes não cria outra; caminho com o passo de antes E `para` nele volta, sem
      repetir, e vale sem `depoisDe`; raia escrita na pergunta ("(Tech lead) Revisão aceita?") vira
      a raia da decisão e o resultado lembra do trabalho de antes; o caminho que "cadastra e segue"
      é DITO quando o caminho aberto liga no passo seguinte (`aindaSoltos`, com a ligação pronta).
      Juntar sozinho não: na corrida por voz 1 o passo novo era o conteúdo do caminho aberto
      Corridas 8 e 9 (4 e 15 defeitos) mostraram mais quatro: a raia que cresce ESTICA as setas
      (o `spaceTool` move os pontos) e uma rota limpa ficava rente: agora a seta com defeito é
      refeita depois do crescimento; "nos dois casos" com `depoisDe` = a decisão abria um caminho
      sem resposta: sem caminho aberto, entra na junção; a volta que pula o processo inteiro
      ("ajusta e volta para a revisão" ligado no primeiro passo, corridas 7 e 9) é dita para
      conferir (`voltaLonga`, mais de 3 passos); a saída nova de uma decisão sem resposta é dita
      com o id da seta (`semResposta`).
      Corridas 10 a 12 (1, 9 e 2): a seta que fica velha não é só a do `spaceTool`; agora o fim de
      todo comando que mexe no desenho refaz a seta com defeito (`ArrumaSetas`, no mesmo Ctrl+Z), e
      o passo sem âncora com caminho aberto nasce DEPOIS da decisão dele (na 11, "É uma mudança
      nova?" nasceu no começo da raia e o "Sim" voltava para trás). Corridas 13 a 15 (0, 8 e 1):
      a 14 fechou a fila com um fim cedo e "Revisar" depois de "Lançar" virou depois do FIM (seta
      saindo de evento de fim, dois `desfazer`, o modelo parado): agora o passo entra ANTES do fim;
      na 15 a decisão pendurada no caminho aberto, sem raia dita, desceu para a raia do tech lead:
      agora fica na raia de quem decidiu. O nome da raia ficou livre: ao criar a raia, a borda
      esquerda do pool recua (o pool nascia com 20 px de folga e a faixa do nome tem 30).
      Corridas 16 e 17 (5 e 1): a vaga que cabe INTEIRA dentro de uma tarefa contava como fundo
      (a regra era para a raia, que não tem filhos), e "É uma mudança nova?" nasceu em cima de
      "Cadastrar": o fundo agora é pelo tipo. E a VOLTA LONGA tinha causa no peso: com `px` a 0,01,
      cruzar uma seta (40) valia 4.000 px de caminho, e "Cadastrar → É uma mudança nova?", com a
      decisão logo acima e três pontas tomadas, dava 2.400 px de volta pelo diagrama (14 e 17).
      A 0,05, cruzar uma seta vale 800 px e a volta fica curta. Corridas 18 e 19 (6 e 0): na 18 o
      modelo pediu `ramificar(Não, para: …)` numa decisão que já tinha "Não" (dois "Não" em "Foi
      aceita?" e em "Todas as tarefas…?", e as voltas a mais ficaram rentes): agora a resposta
      repetida é recusada, dizendo para onde ela já leva e que a volta sai do passo; "Retomar",
      sem raia dita, desceu para a raia do tech lead: sem raia, a vaga fica na raia da âncora
      (vale para todo passo e caminho, e cobre o caso da 15); e a raia que cresceu deixou uma
      seta com a ponta 20 px fora do losango: o fim de cada comando refaz também a ponta solta.
      Fica de variação: um gateway "Avaliar se é uma mudança nova" pedido no `depois`, antes da
      decisão de verdade (junção com nome de decisão)
      Fechado em 05/12: o início e o fim sem nome são ditos a quem cria (`eventoSemNome`, com a
      chamada `renomear` pronta); o tipo de tarefa pela frase está na descrição de `tipo`
      (`TIPO_DO_PASSO`) e o nome de evento como estado em `NOME_DO_PASSO`; o passo novo vai para a
      LINHA da raia (a altura do primeiro passo dela, não o centro, que muda quando a raia cresce:
      corrida 22 tinha passos a 115 e 132); a seta entre passos da mesma raia não passeia por outra
      (`foraDaRaia`); a saída nova de uma decisão pode tomar a ponta da irmã (`trocarPontas`,
      corrida 21); e o nome da tarefa desce até sair do ícone do tipo (`src/rotas/texto.js`)
- [x] 7.4 Sugerido ao aluno, no máximo uma vez por turno e no fim dele, em linguagem do processo e
      com o padrão de deixar como está: ordem das raias pelas passagens, prazo da espera, a base
      como depósito de dados, subprocesso quando passar de 10 passos. A política entra numa frase
      curta do prompt estável (o teto é de 5400) e o resto nas descrições das ferramentas.
      Começou: a decisão que volta direto para o passo de antes devolve `voltaSemPasso`, com a
      chamada que põe o passo que falta ("ajusta e volta para a revisão")
      Fechado em 05/12: `sugestao` no resultado de quem cria, só com o processo FECHADO (um fim,
      nenhuma ponta sem saída, nenhum caminho aberto), uma por vez e cada uma uma vez por conversa:
      o prazo da espera (tarefa de receber sem evento de borda), a ordem das raias (menos setas
      pulando uma raia inteira, com `ordenar_raias` pronta) e o subprocesso acima de 10 tarefas
      (este o aluno faz à mão). O depósito de dados ficou no `criar_elemento` + `conectar`. A
      prova ao vivo achou a sugestão sumindo na fila: `criar_sequencia` chama `criar_elemento` por
      dentro, e a interna a gastava; agora só o resultado de fora a leva
- [x] 7.5 Ferramenta para o que se sugere: gatilho de evento (tempo, mensagem), evento de borda e
      depósito de dados. Sem isso, o "tem prazo?" não tem como ser desenhado
      Fechado em 05/12: `gatilho` (tempo, mensagem, sinal, erro) em todo evento criado; evento de
      borda com `naBordaDe` e `interrompe` (sem interromper, o prazo que só avisa); `ordenar_raias`
      (cada raia com o que está nela, num comando). Provado no bpmn-js de verdade: o XML sai com
      `cancelActivity="false"`, `attachedToRef` e o temporizador. A prova achou o caminho do prazo
      nascendo colado AO LADO da tarefa (o `autoPlace` põe abaixo, e a linha da raia o puxava de
      volta), com a seta do prazo voltando por cima da saída da tarefa: agora ele fica abaixo e a
      raia cresce; e o roteador passou a cobrar qualquer trecho dividido entre setas sem forma em
      comum (eram 12 px de folga para todas)
- [x] 7.6 (começou: `knowledge/da-fala-ao-elemento.md`, 8 trechos) Verbetes novos no acervo, no formato de `knowledge/README.md`: a tradução da fala leiga
      para o elemento, nomes de evento, junção e paralelo, depósito de dados, ordem das raias
      Fechado em 05/12: o trecho `ordem` em `knowledge/pools-e-raias.md`; os outros já estavam em
      `da-fala-ao-elemento.md`
- [x] 7.7 Prova: as corridas do roteiro continuam sem defeito com as famílias novas, e uma descrição
      mais pobre (sem decisões nomeadas, sem papéis) sai legível e com as sugestões certas
      Fechada (06/12), com o critério de parada combinado com o dono: uma rodada curta para provar
      o último conserto, os limites conhecidos escritos aqui e polimento novo só a pedido.
      Rodada 9 (05/12), 7 corridas: 6 sem defeito pelo juiz e pela imagem (3 do fluxo de chamados,
      2 do processo do time, 1 da descrição pobre). A outra pobre não sugeriu o prazo porque a
      espera saiu sem gatilho; o zoom achou ainda a chegada que cortava o nome da decisão. Os dois
      viraram conserto com teste e portão (`f99c783`: junção antes da decisão, espera com gatilho,
      o juiz mede a seta da própria decisão).
      Rodada 10 (06/12), 3 corridas do processo do time: 1 sem defeito, com a junção no lugar. Na
      47, o modelo fechou o processo antes da revisão do tech lead e pediu licença para apagar o
      fim. A 49 desandou num vai e vem de 8 desfazeres: o `conectar` com junção custa 9 comandos e
      não dizia; agora diz, e o portão prova que desfazer esse número volta o desenho inteiro.
      Do começo do bloco ao fim: corridas sem defeito de 36% (04/12) a 46% (05/12) e 7 de 10 nas
      duas últimas rodadas, com um juiz mais exigente a cada dia.
      Limites conhecidos (sem nova rodada):
      (1) num laço de volta, a seta ainda pode cruzar outra;
      (2) o nome de uma resposta pode ficar logo do outro lado da divisa da raia;
      (3) o modelo às vezes fecha o processo antes do que foi dito ou religa um passo no lugar
      errado (perto de 1 em 4 corridas): o desenho mostra, e o aluno corrige conversando.
