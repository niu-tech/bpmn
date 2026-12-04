---
sourceId: da-fala-ao-elemento
title: Da fala ao elemento — o que a pessoa diz e como se desenha
group: modelagem
tags: [descrição, fala, escolher elemento, tipo de tarefa, evento de tempo, prazo, paralelo, junção, depósito de dados, nome, nomes, sugestão]
contentMode: curated_card_only
officialUrl: https://docs.camunda.io/docs/components/best-practices/modeling/creating-readable-process-models/
---

<!-- chunk:inicio-e-fim -->
Localizador: Da fala ao elemento › início e fim
Citação: [fonte:da-fala-ao-elemento:inicio-e-fim]

"Começa quando a pessoa recebe uma task" é o evento de início, e o nome dele é o gatilho como um
estado: "Task recebida". "Termina com a mudança documentada" é o evento de fim, com o resultado de
negócio no nome: "Mudança documentada". Dois desfechos diferentes ("aprovado", "recusado") são dois
fins com nomes diferentes. Quando a fala não diz o gatilho, vale perguntar: "Como o processo
começa: alguém pede, chega um e-mail ou tem dia e hora?". "Toda segunda às 9h" é início de tempo,
com a frequência no nome.
<!-- /chunk -->

<!-- chunk:tipo-de-tarefa -->
Localizador: Da fala ao elemento › tipo de tarefa
Citação: [fonte:da-fala-ao-elemento:tipo-de-tarefa]

O tipo da tarefa sai de quem faz e com o quê. A pessoa trabalhando num sistema, numa tela, no
repositório ou no Azure é tarefa de usuário. O sistema ou um agente fazendo sozinho, "sem ninguém
pedir", é tarefa de serviço. Trabalho à mão, sem ferramenta ("assina o papel", "liga para o
cliente"), é tarefa manual. "Manda para o cliente" é envio; "espera a resposta do fornecedor" é
recebimento. Quando a fala não deixa claro, a tarefa simples (sem tipo) está certa e não precisa
de pergunta.
<!-- /chunk -->

<!-- chunk:decisao-e-volta -->
Localizador: Da fala ao elemento › decisão, volta e "segue direto"
Citação: [fonte:da-fala-ao-elemento:decisao-e-volta]

"Se…, senão…", "depende", "foi aceita?" é um gateway exclusivo com a pergunta no nome e a resposta
em cada saída ("Sim", "Não"). A tarefa que produz a resposta vem antes do gateway só quando a
pessoa descreveu esse trabalho ("o Claude confere o estado das specs"); se não descreveu, não se
inventa um "Avaliar…". "Se sim, segue direto" é só a seta até o próximo passo. "Volta para X" é a
seta até o X que já existe. "Ajusta e volta para X" tem um passo no caminho: "Ajustar…", e dele a
seta para X.
<!-- /chunk -->

<!-- chunk:juncao-e-paralelo -->
Localizador: Da fala ao elemento › "nos dois casos", "ao mesmo tempo"
Citação: [fonte:da-fala-ao-elemento:juncao-e-paralelo]

"Nos dois casos, depois…" é uma junção: os caminhos chegam no mesmo passo, que é desenhado uma vez
só. "Ao mesmo tempo", "enquanto isso", "em paralelo" é um gateway paralelo que abre e outro
paralelo que fecha, os dois sem nome: todos os caminhos saem, e a junção espera todos. "Pode ser
A, B ou os dois" é o inclusivo, mas um paralelo com decisões dentro costuma ser mais fácil de ler.
<!-- /chunk -->

<!-- chunk:espera-e-prazo -->
Localizador: Da fala ao elemento › espera e prazo
Citação: [fonte:da-fala-ao-elemento:espera-e-prazo]

"Espera 2 dias" é um evento intermediário de tempo, não uma tarefa "Aguardar". "Se não responder
em 3 dias…" é a espera com prazo: um gateway baseado em eventos (a resposta ou o tempo, o que vier
primeiro) ou um evento de tempo na borda da tarefa. "Se demorar, lembra o responsável, mas ele
continua" é o evento de tempo de borda que não interrompe. Revisão, aprovação e resposta de
alguém quase sempre têm um prazo que a pessoa não disse: vale uma pergunta, depois do desenho.
<!-- /chunk -->

<!-- chunk:dados-e-sistemas -->
Localizador: Da fala ao elemento › documento, base e sistema
Citação: [fonte:da-fala-ao-elemento:dados-e-sistemas]

"A spec", "o PR", "a planilha" podem virar objetos de dados ligados às tarefas, com parcimônia:
só o dado mais importante. "A base", "o cadastro", "o banco", algo guardado e consultado em vários
passos, é um depósito de dados (o cilindro), ligado às tarefas que leem e gravam. Um sistema que
só guarda dado não vira raia. Uma organização de fora ("o fornecedor", "o cliente") é um pool
separado, com fluxos de mensagem; papéis da mesma organização são raias do mesmo pool.
<!-- /chunk -->

<!-- chunk:nomes -->
Localizador: Da fala ao elemento › como nomear
Citação: [fonte:da-fala-ao-elemento:nomes]

Tarefa: verbo no infinitivo e objeto ("Implementar as tarefas da spec"), sem verbo genérico como
"Tratar" ou "Processar", mesmo que a pessoa fale no presente. Subprocesso: objeto e ação
substantivada ("Implementação da spec"). Evento: objeto e particípio, o estado alcançado ("Task
recebida"). Gateway exclusivo: pergunta com "?". Paralelo e junção: sem nome. Raia: o papel ou o
sistema.
<!-- /chunk -->

<!-- chunk:sugerir -->
Localizador: Da fala ao elemento › o que sugerir a quem não conhece BPMN
Citação: [fonte:da-fala-ao-elemento:sugerir]

Quem descreve o processo não precisa saber BPMN. O que é forma (o lugar das caixas, os nomes, o
elemento que a frase já determina) se aplica sem perguntar. O que muda o significado se sugere:
um prazo, uma exceção, a ordem das raias, a base como depósito, juntar passos num subprocesso
quando passam de dez. No máximo uma sugestão por vez, depois do desenho, em palavras do processo
("Tem prazo para essa revisão?") e não da notação, e sem mudar nada se a pessoa não quiser.
<!-- /chunk -->
