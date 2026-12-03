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

- [ ] 2.1 `acesso`: criar depois de uma âncora **numa raia** — mesma coluna, y no centro da raia
- [ ] 2.2 `raia` em `criar_elemento`, em cada passo de `criar_sequencia` e de `criar_decisao`, e em
      `ramificar`; resolve por id ou por nome; recusa nomeada com as raias que existem
- [ ] 2.3 Testes no dublê e portão no navegador: dois passos seguidos em raias diferentes
- [ ] 2.4 Ao vivo: a família "raia" do juiz cai a zero

## 3. Caminho que não cria nada (D3)

- [ ] 3.1 `ramificar` com `para`: liga a um elemento existente e rotula, num comando só
- [ ] 3.2 `criar_decisao`: caminho com `passos` vazio, `depois` (a junção) e `para` por caminho
- [ ] 3.3 Testes: "segue direto" não cria tarefa; "volta para X" liga em X; um desfazer tira a decisão
- [ ] 3.4 Ao vivo: a família "enchimento" cai a zero

## 4. A volta contorna, a raia não sobra, o rótulo cabe (D4, D5)

- [ ] 4.1 `ligar` com rota por fora quando o destino está atrás ou há forma no caminho
- [ ] 4.2 `criar_raia` num pool sem raias: nomeia as duas do bpmn-js, não soma uma terceira
- [ ] 4.3 Medir o rótulo cortado e consertar pelo menor caminho (altura da raia ou posição)
- [ ] 4.4 Portões no navegador para os três; ao vivo, "seta" e "rotulo" a zero

## 5. Prompt e prova final (D6)

- [ ] 5.1 A linha de domínio sobre "segue direto" e "volta para", com o teto do tier medido
- [ ] 5.2 Três corridas seguidas do roteiro com 0 defeitos (o modelo varia: uma só não prova)
- [ ] 5.3 A mesma descrição por VOZ (`tools/injetar-fala.mjs` ou microfone de fixture), julgada pelo mesmo juiz
- [ ] 5.4 O desenho aprovado vira o diagrama do processo na proposta da base documental
