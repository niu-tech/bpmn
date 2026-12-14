#!/bin/bash
# Um modelo na L4: baixa o GGUF, sobe o llama-server (pensar desligado, temperatura 0 vem da
# ponte), roda as 20 descrições pela ponte e empacota o resultado.
# uso: rodar-modelo.sh <rotulo> <repositorio> <arquivo .gguf> <slots>
R=$1; REPO=$2; F=$3; NP=$4
CTX=32768   # por slot, o mesmo de casa: o prompt do Tutor tem ~9,6 mil tokens e a conversa já passou de 34 mil
M=/content/models/$F; L=/content/log; mkdir -p /content/models $L
echo "$(date -Is) $R: baixando" >> $L/progresso.log
[ -f "$M" ] || curl -fsSL -o "$M" "https://huggingface.co/$REPO/resolve/main/$F"

subir() {
  /content/llama.cpp/build/bin/llama-server -m "$M" -ngl 99 -c $((CTX * $1)) -np "$1" -fa on -ctk q8_0 -ctv q8_0 \
    --jinja --reasoning off -a "$R" --host 127.0.0.1 --port 8090 > "$L/$R-server.log" 2>&1 &
  PID=$!
  for _ in $(seq 120); do
    curl -sf localhost:8090/health >/dev/null && return 0
    kill -0 $PID 2>/dev/null || return 1   # morreu: memoria, em geral
    sleep 5
  done
  return 1
}
# Se dois slots nao cabem na placa, cai para um (fica anotado no progresso).
# Se nao cabe na placa: um slot so'; se ainda nao cabe, metade do contexto (fica anotado).
if ! subir "$NP"; then kill $PID 2>/dev/null; NP=1; echo "$(date -Is) $R: caiu para 1 slot" >> $L/progresso.log
  if ! subir 1; then kill $PID 2>/dev/null; CTX=16384; echo "$(date -Is) $R: caiu para 16k de contexto" >> $L/progresso.log; subir 1; fi
fi
echo "ctx=$CTX np=$NP" >> "$L/$R-gpu.txt"
nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader >> "$L/$R-gpu.txt"
echo "$(date -Is) $R: avaliando com $NP slot(s), $(cat $L/$R-gpu.txt)" >> $L/progresso.log

cd /content/bpmn
BPMN_BROWSER=/usr/bin/google-chrome BPMN_BROWSER_FLAGS="--no-sandbox --disable-dev-shm-usage" \
  node tools/avaliar-modelos.mjs --modelo http://127.0.0.1:8090/v1 --id "$R" --rotulo "$R" --paralelo "$NP" \
  --url https://niu-tech.github.io/bpmn/ > "$L/$R-avaliar.log" 2>&1

kill $PID; sleep 3
tar czf "/content/resultado-$R.tgz" artifacts/descricao/*-"$R"/resultado.json artifacts/descricao/*-"$R"/diagrama.png \
  -C $L "$R-avaliar.log" "$R-gpu.txt" "$R-server.log"
rm -f "$M"
echo "$(date -Is) $R: feito" >> $L/progresso.log
touch "/content/feito-$R"
