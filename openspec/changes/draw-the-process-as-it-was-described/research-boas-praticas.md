# Boas práticas de BPMN para o tutor: legibilidade, escolha de elementos e sugestões

Pesquisa para o tutor (04/12/2026), base do bloco 7 de `tasks.md`.

## Fontes

Cada regra cita a fonte pelo código entre colchetes. As regras foram escritas com as minhas palavras. Cada fonte tem no máximo uma citação curta.

| Código | Fonte | Como foi lida |
|---|---|---|
| [CAM-L] | Camunda, *Creating readable process models*: https://docs.camunda.io/docs/components/best-practices/modeling/creating-readable-process-models/ | página lida |
| [CAM-N] | Camunda, *Naming BPMN elements*: https://docs.camunda.io/docs/components/best-practices/modeling/naming-bpmn-elements/ | página lida |
| [CAM-H] | Camunda, *Modeling beyond the happy path*: https://docs.camunda.io/docs/components/best-practices/modeling/modeling-beyond-the-happy-path/ | página lida |
| [CAM-ID] | Camunda, *Naming technically relevant IDs*: https://docs.camunda.io/docs/components/best-practices/modeling/naming-technically-relevant-ids/ | página lida |
| [CAM-T] | Camunda, páginas de tipos de tarefa (*Manual tasks*, *Receive tasks*): https://docs.camunda.io/docs/components/modeler/bpmn/manual-tasks/ e https://docs.camunda.io/docs/components/modeler/bpmn/receive-tasks/ | páginas lidas |
| [7PMG] | Mendling, Reijers e van der Aalst, *Seven Process Modeling Guidelines (7PMG)*, Information and Software Technology 52(2), 2010: https://www.vdaalst.com/publications/p574.pdf | PDF lido, inclusive a tabela de prioridade |
| [SIL-R] | Bruce Silver, *BPMN Style Rules* (blog da Trisotech, resumo do *BPMN Method and Style*): https://www.trisotech.com/bpmn-style-rules/ | página lida |
| [SIL-L] | Bruce Silver, *Standardizing BPMN Labels*: https://www.trisotech.com/standardizing-bpmn-labels/ | página lida |
| [FIGL] | Figl e Strembeck, *On the Importance of Flow Direction in Business Process Models*, ICSOFT-EA 2014: https://scitepress.org/Papers/2014/50904/pdf/index.html | artigo lido |
| [LUB] | Lübke, Ahrens e Schneider, *Influence of diagram layout and scrolling on understandability of BPMN processes*, Information Technology and Management 22(2), 2021: https://doi.org/10.1007/s10799-021-00327-7 | **só resumo e citações**: a página da Springer pede login |
| [BUR] | Burattin et al., *Detection and Quantification of Flow Consistency in Business Process Models*, 2016: https://arxiv.org/abs/1602.02992 | resumo lido |
| [OMG] | OMG, *BPMN 2.0.2*: https://www.omg.org/spec/BPMN/2.0.2/ | só para conferir o que cada elemento significa; nenhum texto copiado |
| [IGX] | iGrafx, *Appendix B: BPMN basics*: https://doc.igrafx.com/doc/appendix-b_-bpmn-basics | **secundária**: a página não abriu, só o trecho da busca foi lido |

O *BPMN Quick Guide* (bpmnquickguide.com) não abriu pelas ferramentas: a página só descreve o guia. Por isso ele não serve de fonte para nenhuma regra daqui. O livro *BPMN Method and Style* também não foi lido; as regras do Silver vêm dos dois artigos dele, [SIL-R] e [SIL-L].

---

## 1. Regras de legibilidade (layout)

A coluna "Como o juiz mediria" usa o que o `tools/montar-por-descricao.mjs` já colhe: `formas[].caixa`, `setas[].pontos` (de 6 em 6 px) e `rotulos[].caixa`. Testei um protótipo dessas medidas no desenho salvo em `artifacts/descricao/processo-openspec-infis/colhido.json`. Os números de lá aparecem como **[medido]**.

| # | Regra | Por quê | Fonte | O juiz mede? Como |
|---|---|---|---|---|
| L1 | **Uma direção só: da esquerda para a direita.** Toda seta de sequência anda para a direita. A exceção é a volta de um laço. | A leitura ocidental vai da esquerda para a direita, e "antes" e "depois" já moram nesse eixo. Leiaute horizontal exige menos esforço do leitor. A consistência da direção é um traço que os leitores enxergam como qualidade. | [CAM-L], [FIGL], [LUB], [BUR] | **Sim.** Família nova, `direcao`: conta a seta cujo destino tem centro x à esquerda da origem. A volta é legítima **só quando sai de um gateway** e leva rótulo; uma seta que volta saindo de uma tarefa é suspeita. **[medido]** 3 setas voltam, e uma delas ("Retomar spec aberta → Receber task…") é um **erro de fluxo** que o juiz de hoje não pega, porque não deixa ponta solta. |
| L2 | **O caminho feliz fica numa linha reta.** O sucesso passa por uma fileira reta, e os desvios e exceções ficam acima ou abaixo dela. | O leitor acha a história principal sem procurar. A Camunda sugere pôr o caminho de sucesso no centro, numa linha reta. | [CAM-L], [CAM-H]; já está em `knowledge/boas-praticas.md` (leitura) | **Em parte.** Com raias, o caminho feliz troca de raia. A regra mensurável é: na mesma raia, passos seguidos do caminho principal têm o **mesmo y de centro**. O caminho principal é o mais longo do início ao fim, sem voltas. |
| L3 | **Alinhamento: o que está "quase" alinhado conta como torto.** Os centros na mesma raia ficam na mesma altura, e os elementos paralelos de um bloco, na mesma coluna. | Diferenças de 3 a 10 px parecem descuido e quebram a linha que o olho segue. | [CAM-L] (simetria); o alinhamento aparece como traço de leiaute em [LUB] | **Sim.** `quase alinhado`: dois centros ligados, na mesma raia, com 1 px < Δy < 15 px. **[medido]** 0, com 1 altura distinta por raia no desenho do tutor. |
| L4 | **Espaçamento regular e tamanho padrão.** O vão entre passos é parecido, as caixas têm o tamanho padrão (tarefa 100×80, gateway 50×50, evento 36×36) e o texto é curto. | Tamanho diferente sugere importância diferente. O nome longo vai para uma anotação, não para uma caixa maior. | [CAM-L] (*symbol size*, *labels over size*) | **Sim.** O vão horizontal entre passos ligados na mesma raia fica entre 30 e ~120 px. Forma com tamanho fora do padrão vira aviso. Nome com mais de ~40 caracteres vira aviso (a família `texto` já pega o que vaza da caixa). |
| L5 | **A seta sai pela direita e entra pela esquerda.** Não se pendura saída no lado esquerdo nem entrada no lado direito. A volta de um laço sai e entra por cima ou por baixo. | Uma seta que sai "para trás" faz o leitor reler a direção. | [CAM-L] | **Sim.** O primeiro ponto da seta fica na borda direita (ou superior ou inferior) da origem, e o último fica na borda esquerda (ou superior ou inferior) do destino. |
| L6 | **Blocos aninhados e simétricos.** Todo gateway que abre tem um par que fecha, do mesmo tipo, e os ramos ficam simétricos em volta da linha do bloco. | É a diretriz que os especialistas puseram em **1º lugar** de efeito na compreensão (G4). Modelo não estruturado tem mais erro e é lido com mais dificuldade. | [7PMG] G4 (tabela 2: 1º lugar), [CAM-L] (*symmetry*) | **Sim.** Para cada abertura, o primeiro nó onde todos os ramos se reencontram é a junção. O tipo dela precisa ser igual ao da abertura (paralelo fechado por exclusivo é defeito). O y da junção ≈ o y da abertura. |
| L7 | **A junção aparece.** Caminhos que se juntam entram num gateway de junção, sem nome. No exclusivo, a junção direta na tarefa é tolerada quando não há bloco natural. No paralelo, a junção é **sempre** explícita. | A junção explícita deixa o leitor leigo ver o fim do bloco. A tarefa com várias entradas eleva o grau dela (G2). | [CAM-L] (*XOR joins*, *implicit joins*), [7PMG] G2 e G4, [CAM-N] (junção sem nome) | **Sim.** `juncao implicita`: tarefa com 2 ou mais entradas de sequência. É **aviso** quando os ramos vêm de exclusivo e **defeito** quando vêm de paralelo. **[medido]** 2 a 3 tarefas com junção implícita, e "Implementar as tarefas da spec" ficou com grau 4. |
| L8 | **Laço: a volta contorna por cima ou por baixo** e sai de um gateway com a resposta escrita ("Não"). | É a única seta que pode ir para a esquerda. Ela não deve cruzar a fileira. | [CAM-L] (cruzamentos e lado das setas); já está em D4 de `openspec/changes/draw-the-process-as-it-was-described/design.md` | **Já mede** (`seta` atravessa caixa ou corre por cima). Falta casar com L1: a volta precisa sair de um gateway. |
| L9 | **Poucos cruzamentos e poucos saltos de raia. A ordem das raias segue as passagens de trabalho.** Raias que trocam muito trabalho ficam vizinhas. | Cruzamento e seta que atravessa várias raias são os maiores ruídos da leitura. A Camunda manda reordenar os participantes para diminuir isso. | [CAM-L] (*crossings*); [IGX] (cruzamento mínimo) | **Sim.** `cruzamento`: interseção de segmentos entre setas que não dividem ponta. `salto de raia`: seta entre raias não vizinhas. **[medido]** 1 cruzamento e **3 saltos** (Pessoa ↔ Tech lead por cima de Claude). As passagens medidas são Claude↔Pessoa 8, Pessoa↔Tech lead 3 e Claude↔Tech lead 1. A ordem **Claude / Pessoa / Tech lead** cai para 1 salto. |
| L10 | **O rótulo fica colado ao dono, e nada passa por cima dele.** A resposta do gateway fica junto da saída, o nome do evento fica embaixo do círculo e o nome da tarefa fica dentro da caixa. | Rótulo solto vira adivinhação: de quem é este "Sim"? | [CAM-L] (rótulos são o essencial) | **Já mede** sobreposição, borda da raia e seta por cima. Falta medir a **distância**: rótulo a mais de ~30 px da forma ou do primeiro trecho da seta dona vira aviso. |
| L11 | **Tamanho do diagrama.** Até ~10 atividades por nível [SIL-R, regra 0005], e decomposição com mais de 50 elementos [7PMG G7]. Quanto mais coisa couber na área visível, melhor. | Modelo grande tem mais erro, e rolar a tela atrapalha a leitura. | [SIL-R], [7PMG] G1 e G7, [LUB] | **Sim.** Conta as atividades por nível (mais de 10 vira aviso, mais de 50 elementos vira defeito) e compara a largura do desenho com a janela de 1600 px no zoom 1. **[medido]** 14 tarefas, acima das 10 do Silver. |
| L12 | **Grau baixo.** Nenhum elemento com mais de ~3 setas no total, somando entradas e saídas. | O grau alto se correlaciona com erro. Os especialistas puseram o G2 em 5º lugar: aplique só nos casos extremos. | [7PMG] G2 | **Sim.** Grau maior que 4 vira aviso. **[medido]** dois elementos com grau 4. |
| L13 | **Pouca cor.** No máximo um tom suave no caminho feliz. | Cada leitor interpreta a cor de um jeito. | [CAM-L] | Não vale medir. O `destacar` do site já não grava cor no arquivo, o que está certo. |
| L14 | **Sequência na horizontal, mensagem na vertical** (entre pools). | Separa o "depois" do "mandou para alguém". | [IGX] (secundária) | **Sim**, quando houver mais de um pool: a maior parte do comprimento de cada `MessageFlow` fica na vertical. Não se aplica ao processo de teste, que tem um pool só. |
| L15 | **Todo nó num caminho contínuo do início ao fim**, sem início nem fim implícitos. | Elemento sem caminho é engano de edição. | [SIL-R], [7PMG] G3 | **Já mede** (`ponta solta`). |

---

## 2. Regras de escolha de elemento

### 2a. O que a pessoa diz → elemento BPMN

| O que a pessoa diz (leigo) | Elemento BPMN | Por quê | Fonte |
|---|---|---|---|
| "Começa quando a pessoa **recebe** uma task" | **Evento de início com nome** do gatilho, na forma objeto + particípio: "Task recebida". Se o gatilho é uma mensagem de outro participante, é início **de mensagem**. | O início diz o que dispara o processo. Nome de evento é estado alcançado. | [CAM-L] (rotular o início pelo gatilho), [CAM-N] (estado), [SIL-L] (início de mensagem nomeado pela mensagem) |
| "Todo dia às 9h", "toda segunda", "uma vez por mês" | **Início de tempo**, com o nome da frequência ("Toda segunda, 9h") | Rotular o início de tempo com a frequência é uma das regras do Silver. | [SIL-R], [SIL-L] |
| "…e o processo termina com a mudança documentada" | **Evento de fim com nome do resultado de negócio**: "Mudança documentada" | O fim diz o desfecho. Use o específico ("recusado"), não o vago ("processado"). | [CAM-L], [CAM-N] |
| "Se for recusado, acaba ali" (dois desfechos) | **Dois eventos de fim, com nomes diferentes** ("Pedido aprovado", "Pedido recusado") | Desfechos diferentes são fins diferentes. Dois fins com o mesmo nome devem virar um. | [SIL-R], [SIL-L]; já está em `knowledge/eventos.md` |
| "A pessoa **faz X no sistema / na tela / no repositório / no Azure**" | **Tarefa de usuário** (UserTask) | É trabalho humano apoiado por um sistema. | [CAM-T], [OMG] |
| "O sistema / o robô / o Claude faz X **sozinho, sem ninguém pedir**" | **Tarefa de serviço** (ServiceTask) | É trabalho automático, sem pessoa. | [OMG], [CAM-T] |
| "Assina o papel", "liga para o cliente", "confere a peça na bancada" | **Tarefa manual** (ManualTask) | É trabalho humano **sem** ferramenta nem tela. | [CAM-T] (lida: "requires human interaction but no external tooling") |
| "Manda um e-mail / avisa o cliente / envia o pedido ao fornecedor" | **Tarefa de envio** (SendTask) ou **evento intermediário de mensagem de lançamento**, com **fluxo de mensagem** se o destino é outro pool | Enviar a alguém de fora é mensagem, não sequência. | [OMG], [SIL-R] (fluxo de mensagem nomeado com a mensagem, como substantivo) |
| "Espera a resposta do fornecedor", "quando o pagamento chegar" | **Tarefa de recebimento** (ReceiveTask) ou **evento intermediário de mensagem de captura**. Use o evento quando a espera vem depois de um gateway baseado em eventos. | A tarefa de recebimento e o evento de captura de mensagem esperam do mesmo jeito; só o evento combina com o gateway baseado em eventos. | [CAM-T] (receive task) |
| "Espera 2 dias", "aguarda até sexta" | **Evento intermediário de tempo**, com o nome da espera ("2 dias decorridos") | A espera é um atraso no fluxo, não uma tarefa de "aguardar". | [SIL-R] (rotular eventos intermediários), [OMG] |
| "Se não responder em 3 dias…", "o que vier primeiro" | **Gateway baseado em eventos** (mensagem × tempo, sem nome no losango e com nome nos eventos) **ou** **evento de borda de tempo** numa tarefa de recebimento | É o padrão de espera com prazo. | [CAM-H], [CAM-N]; já está em `knowledge/padroes.md` (prazo) |
| "Se demorar, lembra o responsável, mas ele continua" | **Evento de borda de tempo que não interrompe** (tracejado) | É o lembrete que não cancela a tarefa. | [CAM-H] (escalonamento) |
| "Se…, senão…", "depende", "foi aceita?" | **Gateway exclusivo** com o **nome em forma de pergunta**, cada saída com a **resposta** e, quando couber, uma saída padrão | Um caminho só. A resposta de cada saída é o estado final da atividade anterior. | [CAM-N], [SIL-L], [SIL-R]; já está em `knowledge/gateways.md` |
| "Ao mesmo tempo", "enquanto isso", "em paralelo", "e também, sem esperar" | **Gateway paralelo** que abre e **outro paralelo** que fecha, os dois **sem nome** | Todos os caminhos saem, e a junção espera todos. Gateway paralelo não leva rótulo. | [CAM-N], [SIL-R], [7PMG] G4 |
| "Pode ser A, B ou os dois" | **Gateway inclusivo**, mas **prefira** um paralelo com exclusivos dentro, que é mais fácil de ler | O OR tem semântica ambígua na junção e mais erro. G5 é "evite OR". | [7PMG] G5; [CAM-N] (inclusivo com pergunta ou condição em cada saída) |
| "**Nos dois casos**, depois a pessoa implementa" | **Junção** dos ramos **num ponto só** (gateway exclusivo de junção, ou entrada direta na tarefa). **Nunca** a tarefa repetida. | O passo é um só, e os dois caminhos chegam nele. | [CAM-L] (junção explícita), [7PMG] G4; o juiz já acusa `repetida` |
| "Se não, **volta** para implementar" | **Seta de volta** do gateway até a tarefa que já existe, com rótulo ("Não"). **Não** é tarefa "Voltar". | "Voltar" e "seguir direto" são setas, não trabalho. | já está no juiz (`enchimento`) e no `catalog.js`; [CAM-L] |
| "Repete para cada item", "faz até acabar" (uma tarefa só) | **Marcador de laço ou de múltiplas instâncias** na tarefa, no lugar de gateway mais seta de volta | O marcador gasta menos elementos (G1). | [7PMG] G1; já está em `knowledge/atividades.md` (marcadores) |
| "A qualquer momento o cliente pode cancelar / pedir status" | **Subprocesso de evento** | É o caso que pode acontecer em qualquer ponto do processo. | [CAM-H] |
| "Se der erro no sistema, tenta de novo" | **Não desenhar** a nova tentativa técnica; só o erro **de negócio** que muda o caminho (evento de borda de erro) | Detalhe técnico polui o diagrama de negócio. | [CAM-H], [CAM-L] (evitar modelar retentativas) |
| "Esse passo tem um monte de etapas por dentro" | **Subprocesso recolhido**, com nome objeto + ação substantivada ("Implementação da spec") | Esconde o detalhe sem perder o passo. | [CAM-N] (nome de subprocesso), [7PMG] G7, [SIL-R] (no máximo 10 atividades por nível) |
| "O documento", "a spec", "o PR", "a planilha" | **Objeto de dados**, ligado por associação, **com parcimônia** | Mostra o que entra e sai sem mudar o fluxo. Mostre só o dado mais importante. | [CAM-L] (*data objects sparingly*) |
| "**A base**", "o cadastro", "o banco" (algo que fica guardado e é consultado várias vezes) | **Depósito de dados** (DataStoreReference), ligado às tarefas que leem e gravam | Sistema que só guarda e devolve dado vira depósito, não raia nem pool. | [CAM-L] (*data stores*) |
| "O cliente", "o fornecedor", "o banco" (outra organização) | **Pool fechado** (caixa preta) com **fluxos de mensagem** | Participante de fora não tem o miolo desenhado. | [SIL-R], [CAM-L] (colaboração) |
| "A pessoa do time", "o tech lead", "o financeiro" (papéis da mesma organização) | **Raia** dentro do pool, com o nome do **papel** | Departamentos e papéis viram raias de um pool só. | [SIL-R], [CAM-N] (raia com o nome do papel ou do sistema) |
| "O Claude confere o estado das specs. **O projeto já está na base?**" | **Tarefa que produz a resposta + gateway com a pergunta.** A tarefa só existe se a pessoa **descreveu** esse trabalho. | Para o Silver, a saída do gateway é o estado final da atividade anterior: o gateway não "decide", ele testa. | [SIL-L], [SIL-R]; ver a nuance na seção 4 |

### 2b. Convenções de nome

| Elemento | Forma | Exemplo (processo de teste) | Fonte |
|---|---|---|---|
| Tarefa | **Verbo no infinitivo + objeto**, sem verbo genérico ("Tratar", "Processar", "Lidar com") | "Implementar as tarefas da spec", e não "Implementa…" nem "Implementação" | [7PMG] G6, [CAM-N], [SIL-L] |
| Subprocesso | Objeto + ação substantivada | "Implementação da spec" | [CAM-N] |
| Evento (início, intermediário, fim) | **Objeto + particípio** (o estado) | "Task recebida", "Mudança documentada" | [CAM-N] (exemplo deles: *Invoice paid*, não *Invoice processed*) |
| Gateway exclusivo | **Pergunta** terminada em "?" | "Projeto já está na base?" | [CAM-N], [SIL-L] |
| Saídas do exclusivo | **Resposta** ("Sim", "Não", "Nova", "Existente") | — | [CAM-N], [SIL-L] |
| Gateway paralelo, junção, baseado em eventos | **Sem nome**. No baseado em eventos, os **eventos seguintes** levam o nome. | — | [CAM-N], [SIL-L], [SIL-R] |
| Raia | O papel ou o sistema | "Tech lead" | [CAM-N] |
| Pool | O processo ou o participante | "Time INFIS" | [CAM-N] |
| Fluxo de mensagem | Nome da mensagem, como substantivo | "Pedido de revisão" | [SIL-R] |
| Geral | Só a primeira letra maiúscula (fora nome próprio e sigla). Sem jargão técnico. Sigla só com explicação. | "Abrir o PR" é aceitável para esse público | [CAM-N] |
| Ids (só para quem exporta para execução) | Prefixo por tipo (`Task_`, `Gateway_`, `StartEvent_`…) | — | [CAM-ID]; baixa prioridade para o tutor |

---

## 3. Aplicar sozinho × sugerir ao usuário

**Princípio.** O tutor aplica **calado** tudo o que é **forma** e não muda o que o processo diz: leiaute, nome no padrão e o elemento que a frase já determina. Ele **sugere** o que **acrescenta ou muda significado**: um prazo, uma exceção, a separação de um passo, a ordem das raias, um dado, um subprocesso. Isso combina com a seção `confirmar` de `src/assistant/agent/sections.js`, que proíbe trocar o tipo ou mover o que o aluno não pediu.

**Como sugerir sem travar quem não conhece BPMN:**

1. **No máximo uma sugestão por turno**, no **fim** do turno, **depois** de desenhar o que a pessoa disse. Nunca no lugar do desenho. [CAM-H] pede para tratar "uma questão de cada vez".
2. **Em linguagem do processo, não da notação.** Pergunte "Tem prazo para o tech lead revisar?", e não "Quer um evento de borda de tempo?". Use o nome BPMN só depois do "sim", em meia frase, para ensinar.
3. **Pergunta de sim ou não, com o padrão de deixar como está.** Se a pessoa ignorar ou disser "depois", nada muda.
4. **Guardar a resposta** com `lembrar` (categoria de decisão de modelagem), para não perguntar de novo.
5. **Exceções só depois do caminho feliz completo**: primeiro o fluxo de ponta a ponta, depois "e se…?" [CAM-H].

| Regra | Calado ou sugere | Frase curta de sugestão (quando sugere) |
|---|---|---|
| L1 a L5, L8 e L10 (direção, linha reta, alinhamento, espaçamento, lados das setas, volta contornando, rótulos) | **Calado** | — |
| L6 e L7: junção quando a pessoa diz "nos dois casos" ou "depois, em qualquer caso" | **Calado** | — |
| L6: paralelo fechado por exclusivo (o aluno desenhou à mão) | **Sugere** | "Esses dois caminhos acontecem juntos. Quer que eu feche com o mesmo losango '+', para o processo esperar os dois?" |
| L9: ordem das raias pelas passagens | **Sugere** (a ordem veio do aluno) | "A Pessoa troca trabalho com o Claude e com o Tech lead. Ponho a raia dela no meio, para as setas não pularem raia?" |
| L11: mais de 10 atividades no nível | **Sugere**, no fim | "O desenho ficou com 14 passos. Quer que eu junte 'implementar, registrar, conferir' num bloco só, que abre com um clique?" |
| L12: grau alto | **Calado**, se der para resolver com uma junção; **senão, sugere** | — |
| Nome de tarefa no infinitivo, de evento no particípio, de gateway com "?", saídas com resposta | **Calado** (escreve no padrão a partir da fala) | — |
| Evento de início e de fim **com nome** | **Calado** quando a frase traz o gatilho ou o resultado ("começa quando recebe a task", "termina com a mudança documentada"); **sugere** quando não traz | "Como o processo começa: alguém pede, chega um e-mail ou tem dia e hora?" |
| Tipo de tarefa (user, service, manual) | **Calado** quando a frase é inequívoca ("sem ninguém pedir" → serviço; "no sistema" → usuário; "à mão, no papel" → manual); **senão, Task abstrata**, que é válida, sem perguntar | — (mudar o tipo de uma tarefa que **já existe** passa pelo `confirmar`) |
| Envio ou recebimento de mensagem e pool fechado para quem é de fora | **Calado** quando a pessoa diz "manda para o cliente" ou "o fornecedor responde"; **sugere** criar o pool de fora | "O fornecedor é de outra empresa. Desenho ele como uma caixa à parte, só com as mensagens?" |
| Evento de tempo (espera explícita: "espera 2 dias") | **Calado** | — |
| Evento de tempo ou prazo (espera **sem** prazo dito: revisão, aprovação, resposta) | **Sugere** | "Tem prazo para essa revisão? Se passar, alguém é avisado ou cancela?" |
| Lembrete que não interrompe | **Sugere**, depois do "sim, tem prazo" | "Quando o prazo passa, a revisão continua e só lembram o tech lead, ou ela é cancelada?" |
| "O que vier primeiro" (gateway baseado em eventos) | **Calado** quando a frase já diz "se não responder em X" | — |
| Gateway inclusivo | **Calado** quando a frase diz "um ou mais"; **sugere** a troca se ficar ilegível | "Pode acontecer A, B ou os dois? Se for sempre os dois, fica mais simples em paralelo." |
| Caminho que falta (decisão com uma saída só, ou "se não…" sem destino) | **Sugere** (já é a regra do `criar_decisao`: não inventar a resposta) | "E se não for aceita, o que acontece?" |
| Exceção de negócio (cancelamento, recusa, erro que muda o caminho) | **Sugere**, uma por vez, depois do caminho feliz | "E se o cliente desistir no meio, o processo para?" |
| Nova tentativa técnica, falha de sistema | **Não desenha e não sugere** | — |
| Separar uma tarefa com dois verbos ("Validar a spec **e** abrir o PR") | **Sugere** só se os verbos têm **responsáveis ou resultados diferentes**; senão, deixa (G1: menos elementos) | "'Validar' e 'abrir o PR' podem dar resultados diferentes? Se a validação reprovar, o PR não abre?" |
| Depósito de dados ("a base", repetida) | **Sugere** uma vez | "A 'base' aparece em cinco passos. Desenho ela como um cilindro ligado a esses passos?" |
| Objeto de dados (documento) | **Sugere**, no máximo um ou dois, só os centrais | "Quer mostrar a spec como um documento que entra na implementação?" |
| Subprocesso de evento ("a qualquer momento") | **Sugere** | "Isso pode acontecer em qualquer etapa? Então vira um bloco à parte que vale o processo inteiro." |
| Tarefa "Verificar se…" antes do gateway | **Calado**: cria a tarefa só se a pessoa descreveu o trabalho; senão, só o gateway | — |
| Cor | **Nunca** por conta própria | — |

---

## 4. Lacunas: o que o acervo, o prompt e o juiz não cobrem

### Acervo (`knowledge\`)
O caminho `src/assistant/knowledge/README.md` não existe. A pasta `src/assistant/knowledge/` só tem `acervo.js` e `citacao.js`. O README do acervo é `knowledge/README.md`.

- `knowledge/boas-praticas.md`: tem nomes, leitura da esquerda para a direita, cruzamentos e granularidade. **Não tem:**
  - o caminho feliz **reto e no centro** (L2);
  - a simetria entre abertura e junção (L6);
  - a junção explícita (L7);
  - o lado de saída e de entrada das setas (L5);
  - a **ordem das raias** pelas passagens (L9);
  - o tamanho padrão dos símbolos e a pouca cor (L4, L13);
  - os limites de tamanho (10 atividades por nível, 50 elementos; L11);
  - os nomes de **evento de início pelo gatilho** e de **fim pelo resultado**;
  - o "não nomear paralelo, junção nem baseado em eventos";
  - a proibição de verbo genérico ("Tratar", "Processar").

  Também não cita fonte nenhuma além do link geral da OMG: as fontes desta pesquisa podem entrar como `officialUrl` de verbetes novos.
- `knowledge/atividades.md`: lista os tipos de tarefa, mas **não dá o critério de escolha** (pessoa com sistema → usuário; sem pessoa → serviço; sem ferramenta → manual) nem a escolha entre tarefa de envio/recebimento e evento.
- `knowledge/eventos.md`: não tem regra de **nome** de evento (particípio, gatilho, frequência no início de tempo), nem "espera = evento de tempo, não tarefa 'Aguardar'".
- `knowledge/gateways.md`: não diz que o paralelo e a junção ficam **sem nome**. Não traz o G5 ("evite OR") como regra com fonte. Não fala da saída que é o **estado final da atividade anterior**.
- `knowledge/artefatos.md`: **não tem depósito de dados**, só objeto de dados, e não tem o "use com parcimônia".
- `knowledge/padroes.md`: tem aprovação com retrabalho e espera com prazo. **Não tem:**
  - "nos dois casos" (junção);
  - "ao mesmo tempo" (paralelo com par);
  - "a qualquer momento" (subprocesso de evento);
  - o lembrete que não interrompe;
  - o "não desenhe nova tentativa técnica".
- Não existe verbete de **tradução da fala leiga para o elemento** (a tabela 2a). É o verbete que o tutor mais consultaria.

### Prompt (`src\assistant\agent\sections.js`)
- A seção `dominio` só **lista o assunto**. Não há nenhuma regra de modelagem nem de leiaute no prompt estável. A linha prometida em D6 de `openspec/changes/draw-the-process-as-it-was-described/design.md` ("segue direto" e "volta para X" são setas) não está em `sections.js`; está nas descrições de `catalog.js`.
- **Não há nada sobre sugerir**: quando, quantas vezes, em que linguagem e o padrão de deixar como está. É o item 3 inteiro.
- **Restrição de orçamento**: o tier estável tem teto de 5400 caracteres (`src/assistant/__tests__/prompt.mjs:295`), com ~60 de folga segundo o comentário em `catalog.js:265`. Logo, as regras desta pesquisa **não cabem no prompt**. Elas devem ir para:
  - as **descrições das ferramentas**, que é o canal que o repositório já escolheu (D7 e o comentário de `criar_decisao`);
  - o **acervo**, via `consultar_norma`;
  - **código determinístico** no leiaute.

  A política de sugestão, sim, precisa de uma frase curta no estável, ou de uma seção nova com teto próprio.

### Catálogo de ferramentas (`src\assistant\agent\catalog.js` e `src\assistant\tools\escrita.js`)
- `NOME_DO_PASSO` ensina só o nome da **tarefa**. Não há orientação para o nome de **evento**. Nas 7 corridas de `artifacts/descricao/`, o **evento de início saiu sem nome todas as vezes**; o fim veio com nome ("Mudança documentada") porque a fala trazia.
- `TIPOS_CRIAVEIS` (`escrita.js:126`) tem `IntermediateCatchEvent` e `IntermediateThrowEvent`, mas **nenhum parâmetro de gatilho** (tempo, mensagem, sinal). Não há `BoundaryEvent` nem marcador de laço ou de múltiplas instâncias. Então o tutor **não consegue desenhar** a sugestão mais valiosa ("tem prazo?"): um evento intermediário sem gatilho é um evento "vazio", e a OMG só admite evento de captura com gatilho.
- Não há verbo para **gateway de junção** (D3 decidiu pela junção implícita) nem descrição que ensine "ao mesmo tempo" → par de paralelos.
- `criar_decisao` ganhou, em mudança ainda não commitada, "não crie antes dele uma tarefa 'Avaliar…'". **Nuance:** no estilo Silver a saída do gateway é o estado final da **atividade anterior** [SIL-L]. Por isso, "o Claude **confere** o estado das specs" antes de "o projeto já está na base?" é **o padrão certo**, e não um enchimento. A regra boa é "não **invente** a tarefa de verificar quando a pessoa não descreveu esse trabalho", e não "nunca ponha uma tarefa antes".
- O `criar_raia` aceita a posição (acima ou abaixo), mas nada orienta a **ordem** das raias pelas passagens.

### Juiz (`tools\montar-por-descricao.mjs`)
As famílias de hoje são ponta solta, gateway, sobreposição, rótulo, texto, seta, raia, enchimento, repetida e esperado. **Não medem:**
- **direção** (L1): o protótipo achou uma volta "Retomar spec aberta → Receber task…" que é **erro de fluxo** e passou como limpa;
- **alinhamento e linha reta** (L2, L3);
- **cruzamento** entre setas: hoje só se mede seta sobre caixa e seta colada em seta;
- **salto de raia e ordem das raias** (L9);
- **junção implícita, paralelo fechado por exclusivo e simetria** (L6, L7);
- **grau** (L12) e **tamanho** (L11);
- **nomes**: tarefa no infinitivo (a corrida 4, toda no presente, "Recebe task…", só foi pega de tabela pelo `esperado`), evento sem nome, gateway sem "?", nome em paralelo ou junção;
- **tipo** de tarefa.

O `esperado` do roteiro (`avaliacao/descricoes/processo-openspec-infis.json`) não declara `inicioNomeado`, `tipos` (por exemplo, as tarefas do Claude como ServiceTask) nem `ordemRaias`.

O protótipo das medidas está em `tools/medir-legibilidade.mjs`. São cerca de 40 linhas sobre o `colhido.json`, e as funções valem para virar famílias do `julgar()`.

---

## 5. Top 10 priorizado (para um processo como o de teste)

Ordenado pelo efeito na leitura e na correção do desenho do `processo-openspec-infis` (3 raias, 4 decisões, 2 laços). A ordem usa a prioridade dos especialistas do [7PMG] (estrutura primeiro) e o que as medições mostraram.

1. **Direção única e caminho feliz em linha reta (L1 + L2 + L3).** Toda seta vai para a direita, e só a volta de um gateway com rótulo vai para trás. Na raia, os passos seguidos ficam na mesma altura. *É o maior ganho de leitura, e a métrica de direção ainda pega erro de fluxo (a seta que volta saindo de uma tarefa).* Calado. [CAM-L], [FIGL], [LUB], [BUR]
2. **Estrutura em blocos: toda abertura tem a sua junção, do mesmo tipo (L6 + L7).** "Nos dois casos" vira uma junção num ponto só, antes de "Implementar as tarefas da spec", e nunca uma tarefa repetida. O paralelo sempre fecha com paralelo. *É o G4, a diretriz nº 1 dos especialistas.* Calado. [7PMG] G4, [CAM-L]
3. **Eventos de início e fim com nome de estado.** "Task recebida" e "Mudança documentada". *O início saiu sem nome nas 7 corridas, e a fala do teste já trazia o gatilho.* Calado. [CAM-L], [CAM-N], [SIL-L]
4. **Nomes no padrão.** Tarefa com verbo no infinitivo + objeto, gateway com pergunta e "?", saída com resposta, paralelo e junção sem nome. *A corrida 4 saiu toda no presente.* Calado. [7PMG] G6, [CAM-N], [SIL-L]
5. **Laço que contorna e sai do gateway (L8 + L5).** "Todas concluídas? — Não" e "Foi aceita? — Não" voltam por cima da fileira, saindo e entrando por cima ou por baixo, sem cruzar nada. Calado. [CAM-L]
6. **Ordem das raias pelas passagens (L9).** Claude / Pessoa / Tech lead leva os saltos de raia de 3 para 1 [medido]. Sugere, porque a ordem foi dita pelo usuário. [CAM-L]
7. **Rótulo colado ao dono e livre (L10).** Já é medido. Falta a distância máxima até a saída. Calado. [CAM-L]
8. **Tipo de tarefa pela frase.** O Claude "sem ninguém pedir" vira ServiceTask. A Pessoa no repositório e no Azure vira UserTask. A revisão do Tech lead vira UserTask. Calado quando é inequívoco. [CAM-T], [OMG]
9. **Tamanho e granularidade (L11 + L12).** São 14 tarefas, acima das 10 por nível do Silver. Sugere, **no fim**, juntar "Implementar → Registrar andamento → Todas concluídas?" num subprocesso "Implementação da spec". Sugere também, uma vez, mostrar "a base" como **depósito de dados**: ela aparece em 5 passos. [SIL-R], [7PMG] G1/G7, [CAM-L]
10. **Além do caminho feliz, uma exceção por vez.** Depois do desenho completo, uma pergunta: "Tem prazo para o tech lead revisar?". Com o "sim", vem um evento de borda de tempo, que só lembra e não interrompe. *Hoje depende de uma ferramenta que ainda não existe: gatilho de evento e evento de borda.* Sugere. [CAM-H]
