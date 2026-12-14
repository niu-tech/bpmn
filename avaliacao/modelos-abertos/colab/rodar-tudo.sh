#!/bin/bash
# Roda os modelos da L4, um depois do outro, e marca /content/feito-<rotulo> a cada um e
# /content/TUDO-FEITO no fim. Dispara com nohup (subprocess.Popen com start_new_session): a sessão do CLI pode
# cair sem levar a corrida junto. Cada modelo é baixado, avaliado nas 20 descrições e apagado.
#
# rotulo | repositorio no Hugging Face | arquivo | slots em paralelo
MODELOS="
ministral3-14b unsloth/Ministral-3-14B-Instruct-2512-GGUF Ministral-3-14B-Instruct-2512-Q4_K_M.gguf 2
mistral-small3.2-24b unsloth/Mistral-Small-3.2-24B-Instruct-2506-GGUF Mistral-Small-3.2-24B-Instruct-2506-Q4_K_M.gguf 2
qwen3.8-27b unsloth/Qwen3.8-27B-GGUF Qwen3.8-27B-UD-Q4_K_M.gguf 2
gemma4-31b unsloth/gemma-4-31B-it-GGUF gemma-4-31B-it-Q4_K_M.gguf 2
qwen3-32b unsloth/Qwen3-32B-GGUF Qwen3-32B-Q4_K_M.gguf 1
"
SO=${1:-}   # opcional: um rotulo so'
cd /content
echo "$MODELOS" | while read -r R REPO F NP; do
  [ -z "$R" ] && continue
  [ -n "$SO" ] && [ "$SO" != "$R" ] && continue
  [ -f "/content/feito-$R" ] && continue
  bash /content/bpmn/avaliacao/modelos-abertos/colab/rodar-modelo.sh "$R" "$REPO" "$F" "$NP"
done
touch /content/TUDO-FEITO
