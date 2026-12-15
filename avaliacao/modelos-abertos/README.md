# Modelos abertos no Tutor BPMN

Avaliação de modelos de pesos abertos fazendo o trabalho do Tutor: ler uma descrição em pt-BR e
montar o diagrama pelas mesmas 22 ferramentas e o mesmo prompt do site, por uma ponte
OpenAI-compatível (`conversarPelaPonte` em `tools/montar-por-descricao.mjs`). O juiz é o mesmo
`julgar()` do Tutor.

- `descricoes/`: as 20 descrições. **Só para avaliação: nenhuma serve para treinar modelo.** As
  `pet-*` são traduções (feitas pelo Claude) de documentos do PET v1.1 (Bellan et al., 2022;
  licença MIT no card do Hugging Face); as `sint-*` foram escritas pelo Claude; a `repo-20` vem de
  `avaliacao/descricoes/`. Os termos da Anthropic e do Google proíbem treinar modelo com saída
  deles.
- `colab/`: os scripts da VM (L4). Sobe só o que é público: o clone esparso deste repositório,
  o llama.cpp e os pesos baixados do Hugging Face.
- `modelos.json`: nome, onde rodou e unidades do Colab de cada rótulo.
- `resultado.md` / `resultado.json`: a tabela, gerada por `node tools/avaliar-modelos.mjs --tabela`.

Rodar um modelo (servidor OpenAI-compatível já no ar):

```bash
node tools/avaliar-modelos.mjs --modelo http://127.0.0.1:8090/v1 --id <alias> --rotulo <rotulo>
```

A referência é o próprio Tutor, com a sessão ao vivo do Gemini e a chave do `.env` (a cota é a da
sessão ao vivo, e não os 20 pedidos por dia do modelo de texto gratuito). O navegador da corrida
sai mudo:

```bash
node tools/avaliar-modelos.mjs --ao-vivo --rotulo tutor --url https://niu-tech.github.io/bpmn/
```
