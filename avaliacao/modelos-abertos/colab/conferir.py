# Onde a corrida está: `colab exec -s bpmn -f .../conferir.py`. Só lê.
import glob, os, subprocess
print(open('/content/log/progresso.log').read()[-1500:] if os.path.exists('/content/log/progresso.log') else '(sem progresso)')
for f in sorted(glob.glob('/content/log/*-avaliar.log')):
    print(f.split('/')[-1], '->', (open(f).read().strip().splitlines() or ['(vazio)'])[-1][:160])
print('feitos:', sorted(p.split('feito-')[-1] for p in glob.glob('/content/feito-*')), '| TUDO-FEITO' if os.path.exists('/content/TUDO-FEITO') else '')
print(subprocess.run(['bash', '-lc', 'nvidia-smi --query-gpu=memory.used --format=csv,noheader; tail -2 /content/log/tudo.log'], capture_output=True, text=True).stdout)
