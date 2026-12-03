# bpmn-diagram-tools — o processo como foi descrito

## ADDED Requirements

### Requirement: O passo nasce na raia de quem o faz

As ferramentas que criam passos encadeados SHALL aceitar a raia de cada passo, por id ou por nome,
e o passo SHALL nascer ligado ao anterior e dentro da raia dita.

#### Scenario: Dois passos seguidos em raias diferentes
- **WHEN** o agente cria uma fila em que o primeiro passo é da raia *"Pessoa"* e o segundo da raia *"Claude"*
- **THEN** os dois nascem ligados, cada um dentro da sua raia, e a ligação atravessa a borda entre elas

#### Scenario: Raia que não existe
- **WHEN** o agente pede um passo numa raia cujo nome não casa com nenhuma
- **THEN** a ferramenta recusa com erro nomeado e devolve os nomes das raias que existem

### Requirement: Um caminho de decisão pode levar a um elemento que já existe

Um caminho de decisão SHALL poder terminar num elemento existente ou no passo que segue a decisão,
sem criar elemento novo.

#### Scenario: "Se sim, segue direto"
- **WHEN** o agente desenha uma decisão em que um caminho não tem passos e há um passo depois dela
- **THEN** esse caminho é uma seta rotulada do gateway ao passo seguinte, e nenhuma tarefa é criada para ele

#### Scenario: "Se não, volta para implementar"
- **WHEN** o agente abre um caminho apontando para uma tarefa que já existe
- **THEN** a seta nasce rotulada e ligada a essa tarefa, e nenhuma tarefa nova aparece

### Requirement: A ligação de volta não passa por dentro de ninguém

Uma ligação SHALL contornar as formas que estão entre a origem e o destino.

#### Scenario: Laço de retorno na mesma fileira
- **WHEN** o agente liga um elemento a outro que está antes dele na mesma fileira, com formas no meio
- **THEN** a seta sai por fora da fileira, não atravessa nenhuma forma e não corre por cima de outra seta

### Requirement: Pool com raias não fica com raia sem nome

Criar as raias de um pool SHALL resultar em exatamente as raias pedidas, todas com nome.

#### Scenario: Três raias num pool novo
- **WHEN** o agente cria um pool e três raias
- **THEN** o pool tem três raias, as três com o nome pedido

### Requirement: A descrição livre de um processo é um portão

O repositório SHALL ter uma prova que manda uma descrição em turnos ao tutor e julga o desenho.

#### Scenario: O processo de três raias e quatro decisões
- **WHEN** a descrição `processo-openspec-infis` é mandada ao tutor numa sessão viva
- **THEN** o juiz não acusa defeito de raia, enchimento, seta ou rótulo, e as contagens casam com o esperado
