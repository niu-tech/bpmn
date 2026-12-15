| Modelo | Onde | Descrições | Quebradas | Não desenhou | Chamadas ok | XML reabre | Sem defeito de estrutura | Defeitos de estrutura (média) | Defeitos de leitura (média) | Sem defeito nenhum | s por descrição (mediana) | tok/s | Unidades |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Tutor BPMN com Gemini ao vivo (referência, não é aberto) | o produto, sessão ao vivo com a chave do dono | 20/20 | 0 | 0 | — | 100% | **25%** | 2.6 | 1.3 | 10% | — | — | 0 |
| Qwen4-35B-A3B (MoE, 3B ativos) | casa, RTX 5070 12 GB | 20/20 | 0 | 1 | 83% | 100% | **20%** | 3.3 | 1.9 | 10% | 32 | 29.4 | 0 |
| Ministral 3 14B | Colab L4 | 20/20 | 0 | 0 | 83% | 100% | **5%** | 5.3 | 1.5 | 5% | 54 | 17.3 | 0.82 |
| Mistral Small 3.2 24B | Colab L4 | 20/20 | 0 | 18 | 76% | 100% | **0%** | 5.3 | 0.1 | 0% | 11 | 11.9 | 0.47 |
| Qwen3.8-27B | Colab L4 | 20/20 | 0 | 0 | 89% | 100% | **15%** | 2.3 | 1.1 | 15% | 102 | 10.9 | 1.23 |
| Gemma 4 31B | Colab L4 | 20/20 | 0 | 0 | 66% | 100% | **10%** | 3.9 | 0.5 | 5% | 66 | 8.5 | 0.93 |
| Qwen3-32B | Colab L4 (1 slot, 16k: 32k não coube) | 20/20 | 2 | 0 | 95% | 90% | **0%** | 4.2 | 1.1 | 0% | 70 | 8.9 | 1.74 |

**Defeitos de estrutura por descrição** (0 = o processo saiu certo; a leitura fica de fora)

| Descrição | tutor | qwen4 | ministral3-14b | mistral-small3.2-24b | qwen3.8-27b | gemma4-31b | qwen3-32b |
|---|---|---|---|---|---|---|---|
| pet-01-bicicletas | 6 | 2 | 7 | 7 | 9 | 7 | ! |
| pet-02-conserto-computador | 0 | 0 | 6 | 3 | 6 | 7 | 2 |
| pet-03-servico-de-quarto | 8 | 9 | 9 | 6 | 3 | 2 | 1 |
| pet-04-processos-do-forum | 1 | 5 | 7 | 3 | 2 | 3 | 2 |
| pet-05-recomendacao-de-sinistro | 2 | 3 | 2 | 4 | 2 | 0 | 3 |
| pet-06-aviso-de-sinistro | 1 | 3 | 4 | 3 | 1 | 5 | 2 |
| pet-07-sinistro-de-carro | 0 | 0 | 0 | 6 | 0 | 1 | 5 |
| pet-08-seguro-de-carro | 2 | 0 | 10 | 11 | 0 | 2 | 5 |
| pet-09-emprestimo | 3 | 3 | 2 | 3 | 1 | 3 | 4 |
| pet-10-ferias | 5 | 3 | 8 | 6 | 1 | 2 | 3 |
| pet-11-pedido-ao-fornecedor | 4 | 6 | 6 | 6 | 4 | 5 | 5 |
| pet-12-venda-de-projeto | 5 | 7 | 8 | 3 | 3 | 6 | 2 |
| pet-13-leads | 0 | 1 | 6 | 5 | 2 | 2 | 8 |
| pet-14-financiamento-imobiliario | 1 | 4 | 7 | 3 | 4 | 4 | 2 |
| pet-15-reembolso-de-despesas | 0 | 4 | 7 | 3 | 2 | 3 | ! |
| repo-20-pedido-de-material-pobre | 2 | 6 | 4 | 9 | 0 | 14 | 7 |
| sint-16-matricula-pobre | 0 | 0 | 1 | 4 | 2 | 0 | 1 |
| sint-17-consulta-na-ubs | 4 | 1 | 2 | 8 | 2 | 7 | 14 |
| sint-18-reembolso-com-nota | 4 | 3 | 9 | 6 | 1 | 1 | 4 |
| sint-19-pizzaria-em-dois-turnos | 4 | 6 | 2 | 6 | 1 | 3 | 6 |
