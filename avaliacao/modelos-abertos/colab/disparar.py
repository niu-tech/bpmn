# Dispara a corrida dos modelos na VM sem prender o CLI: `colab exec -s bpmn -f .../disparar.py`.
import os, subprocess
os.makedirs('/content/log', exist_ok=True)
subprocess.Popen(['bash', '/content/bpmn/avaliacao/modelos-abertos/colab/rodar-tudo.sh'],
                 stdout=open('/content/log/tudo.log', 'a'), stderr=subprocess.STDOUT, start_new_session=True)
print('disparado')
