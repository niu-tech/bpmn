# Prepara a VM do Colab para a avaliação de modelos abertos. Roda com:
#   colab exec -s bpmn -f avaliacao/modelos-abertos/colab/preparar.py
#
# O que sobe para a VM é só o que é público: o repositório niu-tech/bpmn num clone ESPARSO
# (tools/ e avaliacao/modelos-abertos/; a pasta avaliacao/descricoes/ não vem), o Node, o Chrome,
# o llama.cpp e os pesos dos modelos, baixados lá do Hugging Face. Nada do cofre, nada da INFIS.
import subprocess

def sh(cmd):
    print('$', cmd[:140], flush=True)
    subprocess.run(['bash', '-lc', cmd], check=True)

sh('nvidia-smi --query-gpu=name,memory.total --format=csv,noheader; df -h /content | tail -1; nproc')
sh('cd /content && curl -fsSL https://nodejs.org/dist/v22.12.0/node-v22.12.0-linux-x64.tar.xz | tar -xJ'
   ' && ln -sf /content/node-v22.12.0-linux-x64/bin/node /usr/local/bin/node'
   ' && ln -sf /content/node-v22.12.0-linux-x64/bin/npm /usr/local/bin/npm && node --version')
sh('cd /content && curl -fsSLO https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb'
   ' && apt-get -qq update >/dev/null && apt-get -qq install -y ./google-chrome-stable_current_amd64.deb >/dev/null && google-chrome --version')
sh('cd /content && rm -rf bpmn && git clone -q --filter=blob:none --sparse https://github.com/niu-tech/bpmn'
   ' && cd bpmn && git sparse-checkout set tools avaliacao/modelos-abertos && git log --oneline -1 && ls avaliacao')
# O bpmn-moddle confere se o XML final reabre; em /content/node_modules o Node o acha subindo de /content/bpmn.
sh('cd /content && npm i -s --no-audit --no-fund bpmn-moddle@9 >/dev/null && ls node_modules | grep -c moddle')
sh('cd /content && rm -rf llama.cpp && git clone -q --depth 1 https://github.com/ggml-org/llama.cpp && cd llama.cpp'
   ' && cmake -B build -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=89 -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF >/dev/null'
   ' && cmake --build build --target llama-server -j $(nproc) >/dev/null && ./build/bin/llama-server --version 2>&1 | tail -2')
print('PRONTO', flush=True)
