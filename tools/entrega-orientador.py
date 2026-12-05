"""A ENTREGA do primeiro momento ao orientador: o que foi feito, o endereço e o roteiro de teste.

Diferente dos outros dois: o `relatorio-rodada.py` conta uma rodada e o `checkpoint-tcc.py` é o
retrato de hoje para decidir o que vem. Este é para alguém de FORA ler enquanto vê o sistema
funcionando: o que já existia, o que foi acrescentado, como foi construído, o que dá para
demonstrar e onde estão os limites. Sem datas, sem cronologia, sem jargão interno de change.

Uso: python tools/resumo-para-banca.py
"""
import json
import re
from datetime import date
from pathlib import Path

from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.lib import colors
from reportlab.platypus import (ListFlowable, ListItem, PageBreak, Paragraph,
                                SimpleDocTemplate, Spacer, Table, TableStyle)

RAIZ = Path(__file__).resolve().parent.parent
OUT = RAIZ / "artifacts" / "tutor-bpmn-entrega-1.pdf"

# --------------------------------------------------------------------------- números, da prova
#
# Este documento afirma, duas seções abaixo, que "cada número citado tem o comando que o produziu".
# Então os números são CONTADOS aqui, na hora de gerar: digitados à mão, eles envelhecem calados —
# e um documento de apresentação com número velho desmente a própria frase.
TESTES = sorted(RAIZ.glob("src/*/__tests__/*.mjs"))
ARQUIVOS_DE_TESTE = len(TESTES)
ASSERCOES = sum(len(re.findall(r"\bassert\.", f.read_text(encoding="utf-8"))) for f in TESTES)

_bateria = tools = RAIZ / "tools" / "battery.mjs"
_fonte_bateria = _bateria.read_text(encoding="utf-8") if _bateria.exists() else ""
CENARIOS_AO_VIVO = len(re.findall(r"nome: 'AO VIVO", _fonte_bateria))
try:
    _res = json.loads((RAIZ / "artifacts" / "bateria" / "resultado.json").read_text(encoding="utf-8"))
    CENARIOS_SEM_COTA = _res.get("de")
except Exception:
    CENARIOS_SEM_COTA = None
CENARIOS = (CENARIOS_SEM_COTA + CENARIOS_AO_VIVO) if CENARIOS_SEM_COTA else None

try:
    _acervo = json.loads((RAIZ / "avaliacao" / "perguntas-douradas.json").read_text(encoding="utf-8"))
    PERGUNTAS = len(_acervo["perguntas"])
    CATEGORIAS = len({q.get("categoria") for q in _acervo["perguntas"]})
except Exception:
    PERGUNTAS = CATEGORIAS = None

FERRAMENTAS = len(list((RAIZ / "tools").glob("*.mjs")) + list((RAIZ / "tools").glob("*.py"))
                  + list((RAIZ / "tools").glob("*.ps1")))


def num(v, padrao="—"):
    return str(v) if v is not None else padrao

AZUL = "#0A7EA4"
VERDE = "#1F7A48"
CINZA = "#555555"

base = getSampleStyleSheet()
H1 = ParagraphStyle("H1", parent=base["Title"], fontName="Helvetica-Bold", fontSize=18,
                    leading=22, alignment=TA_LEFT, spaceAfter=2)
SUB = ParagraphStyle("SUB", parent=base["Normal"], fontName="Helvetica", fontSize=10,
                     leading=13.5, textColor=CINZA, spaceAfter=13)
H2 = ParagraphStyle("H2", parent=base["Heading2"], fontName="Helvetica-Bold", fontSize=12.5,
                    leading=15, textColor=AZUL, spaceBefore=12, spaceAfter=5)
P = ParagraphStyle("P", parent=base["Normal"], fontName="Helvetica", fontSize=9.8, leading=13.6,
                   spaceAfter=5)
CITA = ParagraphStyle("CITA", parent=P, leftIndent=10, textColor="#333333",
                      spaceBefore=3, spaceAfter=6, fontName="Helvetica-Oblique")
H3 = ParagraphStyle("H3", parent=base["Heading3"], fontName="Helvetica-Bold", fontSize=10.5,
                    leading=13, textColor="#333333", spaceBefore=9, spaceAfter=4)
LI = ParagraphStyle("LI", parent=P, spaceAfter=3)
CEL = ParagraphStyle("CEL", parent=base["Normal"], fontName="Helvetica", fontSize=9, leading=11.5)
CELB = ParagraphStyle("CELB", parent=CEL, fontName="Helvetica-Bold")


def bullets(items):
    return ListFlowable([ListItem(Paragraph(t, LI), leftIndent=10) for t in items],
                        bulletType="bullet", start="•", leftIndent=12, bulletFontSize=7)


def passos(items):
    """Lista NUMERADA — num roteiro de teste a ordem é a informação, e bolinha não a mostra."""
    return ListFlowable([ListItem(Paragraph(t, LI), leftIndent=14) for t in items],
                        bulletType="1", start="1", leftIndent=16, bulletFontSize=9)


def tabela(linhas, larguras):
    dados = [[Paragraph(c, CELB if i == 0 else CEL) for c in linha] for i, linha in enumerate(linhas)]
    t = Table(dados, colWidths=larguras, hAlign="LEFT")
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#EEF4F7")),
        ("LINEBELOW", (0, 0), (-1, 0), 0.6, colors.HexColor(AZUL)),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#CCCCCC")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 5), ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    return t


# O dia em que o PDF foi gerado: ele e' gerado de novo na hora de enviar.
_MESES = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split()
HOJE = f"{date.today().day} de {_MESES[date.today().month - 1]} de {date.today().year}"

story = [
    Paragraph("Tutor BPMN — um agente de ensino dentro do modelador", H1),
    Paragraph(f"Entrega do primeiro momento · {HOJE} · do ponto em que o "
              "projeto estava — um modelador com simulação em lote — até um assistente que "
              "conversa por voz e por escrito, lê o diagrama aberto, desenha nele e cita a fonte "
              "do que ensina", SUB),

    Paragraph("Onde abrir, e o que é preciso ter", H2),
    Paragraph(
        "Está no ar em <b><font face='Courier'>https://niu-tech.github.io/bpmn/</font></b>, com "
        "duas páginas:", P),
    tabela([
        ["Página", "O que é", "Precisa de quê"],
        ["<font face='Courier'>/</font>", "o modelador BPMN, com o tutor dentro",
         "nada para desenhar; <b>a sua própria chave</b> do Google AI Studio para conversar com o "
         "tutor"],
        ["<font face='Courier'>/viewer.html</font>",
         "visualização + a simulação em lote, com mapa de calor e exportação",
         "nada"],
    ], [3.3 * cm, 5.9 * cm, 7.2 * cm]),
    Paragraph(
        "O endereço é provisório (GitHub Pages), enquanto não há domínio. <b>O sistema inteiro é "
        "um site estático</b>: não há servidor nosso, banco nem conta, e é isso que o torna "
        "reproduzível por quem for avaliá-lo — basta abrir o endereço.", P),
    Paragraph(
        "<b>Sobre a chave:</b> o tutor fala com o Gemini, e cada visitante informa a sua própria "
        "credencial — o trabalho não embute nenhuma. Pegar a sua leva um minuto em "
        "<font face='Courier'>aistudio.google.com/apikey</font> (gratuita), e ela <b>fica só na "
        "aba</b>: não é gravada em lugar nenhum e morre quando a aba fecha. O passo a passo está "
        "no <b>roteiro de teste</b>, mais adiante neste documento.", P),

    Paragraph("De onde o trabalho partiu", H2),
    Paragraph(
        "O ponto de partida já era um sistema que funcionava: um <b>modelador BPMN</b> no "
        "navegador (bpmn-js), um visualizador separado e, acima de tudo, uma <b>simulação em "
        "lote</b> construída sobre ele — motor determinístico, distribuições estatísticas, "
        "métricas por elemento, mapa de calor e exportação dos resultados. Essa parte responde "
        "<i>“o que acontece se este processo rodar mil vezes?”</i>, e é dela que vem o número que "
        "o aluno usa para decidir.", P),
    Paragraph(
        "O que faltava era o outro lado da mesma pergunta: <b>alguém para explicar o diagrama e "
        "ajudar a construí-lo</b>. Simular um processo mal modelado dá um número preciso sobre "
        "um modelo errado. A pergunta deste trabalho é se um assistente conversacional, dentro "
        "da própria ferramenta, consegue ocupar esse lugar — ensinando a notação enquanto "
        "desenha com o aluno, em vez de depois dele.", P),

    Paragraph("O que foi acrescentado", H2),
    tabela([
        ["Capacidade", "O que o aluno faz", "Como isso é possível"],
        ["<b>Conversa por voz e por escrito</b>",
         "fala ou digita, e troca de um para o outro no meio da aula",
         "sessão de voz em tempo real com o provedor; a conversa continua quando a conexão cai e "
         "volta, e a aula não recomeça do zero"],
        ["<b>O agente enxerga a tela</b>",
         "clica num elemento e pergunta “e esse aqui?”",
         "o diagrama aberto é projetado em texto a cada turno, com teto de tamanho — e o que o "
         "aluno acabou de selecionar viaja junto com a pergunta"],
        ["<b>O agente desenha</b>",
         "“põe uma tarefa entre o início e a próxima”, “cria uma raia para o entregador”",
         "ferramentas de escrita sobre o próprio bpmn-js: criar, ligar, renomear, inserir no "
         "meio do fluxo, mover, alinhar, trocar o tipo, criar pool e raia — tudo desfazível com "
         "Ctrl+Z, porque passa pela pilha de comandos do modelador"],
        ["<b>Desenha o processo que o aluno descreve de um jato</b>",
         "descreve o processo falando, numa frase só, e vê a sequência e a decisão aparecerem",
         "a unidade da ferramenta é a unidade da <b>frase</b>, não a do desenho: quem fala "
         "descreve uma fila (“o pedido chega, o comprador confere, depois cota”) e uma decisão "
         "inteira (“se sim…; se não…”), e cada uma é <b>um</b> comando — que compõe por dentro "
         "os verbos já provados, para o desenho sair idêntico ao feito passo a passo, e para um "
         "<font face='Courier'>Ctrl+Z</font> desfazer o trecho inteiro"],
        ["<b>Completa quem não conhece BPMN</b>",
         "conta o processo como contaria a um colega, em vários turnos, sem saber o nome dos elementos",
         "cada passo vai para a raia de quem o faz, o caminho que repete o passo de outro "
         "<b>junta</b> nele, a volta contorna o desenho e as respostas de uma decisão saem por "
         "pontas diferentes. No fim do turno o tutor sugere <b>uma</b> melhoria, na linguagem do "
         "processo (“a espera pelo fornecedor tem prazo?”), e só desenha se o aluno aceitar. Um "
         "juiz automático mede cada desenho (pontas soltas, setas que cruzam ou entram na caixa, "
         "rótulos cortados), e a imagem é conferida junto"],
        ["<b>Pergunta antes de apagar</b>",
         "pede para remover algo e precisa confirmar",
         "um portão de <b>ordem</b>: a remoção fica recusada até o aluno responder depois do "
         "pedido. Não é palavra-chave — é quem falou por último"],
        ["<b>Começar do zero sem perder o que está na tela</b>",
         "pede uma folha limpa, pelo botão ou falando, com um processo já desenhado",
         "a pergunta diz a perda onde ela acontece e oferece <b>baixar e começar</b>, "
         "<b>começar sem baixar</b> ou <b>cancelar</b>. Falando, vale o mesmo portão do apagar: "
         "o agente recusa e pergunta, e só limpa depois da resposta"],
        ["<b>A tela conta o que está sendo desenhado</b>",
         "vê o que já entrou enquanto o agente ainda trabalha",
         "o elemento que acabou de mudar pisca no canvas, as escritas de um mesmo pedido viram "
         "uma mensagem que cresce (“montando o processo — N elementos”), e a contagem conta o "
         "<b>desenho</b>: se o agente desfaz, o número cai"],
        ["<b>Ensina com fonte</b>",
         "pergunta sobre a notação e recebe a resposta com a referência",
         "um acervo autoral de BPMN servido com o site; o modelo <b>escolhe</b> consultá-lo, e o "
         "aplicativo <b>confere a citação</b> antes de ela aparecer na tela — por escrito e por "
         "voz, onde a fonte sai do registro da consulta e não do que o modelo disse"],
        ["<b>Orienta quem chega</b>",
         "entra pela primeira vez e sabe o que pedir, sem ler manual",
         "uma barra encostada no botão do tutor diz o que dá para fazer naquela trilha e "
         "oferece <b>uma</b> sugestão clicável — que acompanha o elemento selecionado no desenho"],
        ["<b>Diz o que não sabe</b>",
         "pergunta algo fora do acervo",
         "a resposta declara o tamanho do próprio acervo em vez de afirmar o que a norma inteira "
         "diz, e separa o que é material do trabalho do conhecimento geral do modelo"],
    ], [3.6 * cm, 5.2 * cm, 7.6 * cm]),

    Paragraph("Como foi construído — e por que isso importa para o texto", H2),
    Paragraph(
        "Cada mudança nasceu como uma proposta escrita (por que existe, que decisão de desenho "
        "ela toma, o que precisa ser verdade para ela estar pronta) e só foi dada por encerrada "
        "quando havia <b>um comando que a reproduz</b>. O resultado é que o trabalho não tem "
        "afirmações sem lastro:", P),
    tabela([
        ["Camada de prova", "Tamanho", "O que ela garante"],
        ["Testes determinísticos",
         f"<b>{num(ARQUIVOS_DE_TESTE)} arquivos · {num(ASSERCOES)} asserções</b>",
         "o núcleo — prompt, despacho, ferramentas, memória, proteções, protocolo, áudio. Roda "
         "sem rede, sem credencial e em segundos"],
        ["Portões no navegador",
         f"<b>{num(CENARIOS)} cenários</b><br/>{num(CENARIOS_SEM_COTA)} sem credencial · "
         f"{num(CENARIOS_AO_VIVO)} ao vivo",
         "o sistema real: o bpmn-js de verdade desenhando, e o modelo de verdade respondendo"],
        ["Conjunto de perguntas", f"<b>{num(PERGUNTAS)} perguntas · {num(CATEGORIAS)} categorias</b>",
         "taxa de acerto por categoria, que é o que vira tabela no texto"],
        ["Instrumentos de medição", f"<b>{num(FERRAMENTAS)} ferramentas</b>",
         "latência por turno, custo em tokens, limite de sessões, tamanho do contexto, qualidade "
         "do microfone, corte de rede. Cada número citado tem o comando que o produziu — e os "
         "números desta tabela são contados no momento em que o documento é gerado"],
    ], [3.6 * cm, 4.0 * cm, 8.8 * cm]),
    Paragraph(
        "Esses portões já <b>reprovaram o sistema com razão</b>, e também já <b>passaram sem "
        "provar nada</b> e tiveram de ser reescritos. Quatro episódios registrados são o que o "
        "trabalho tem a dizer sobre método:", P),
    bullets([
        "um portão que media uma diferença <b>que o exemplo já tinha por acaso</b> — passava "
        "sempre, inclusive com a capacidade desligada;",
        "uma medição que contradisse a <b>anotação de quem escreveu o sistema</b>: estava "
        "registrado que uma operação custava dois <font face='Courier'>Ctrl+Z</font>, e o portão "
        "mediu <b>sete</b>;",
        "um portão que <b>derrubou a primeira versão de uma correção</b> que já tinha passado na "
        "bancada: ela ligava a fonte consultada ao <i>turno</i> da resposta, e em voz o turno da "
        "fala não é o da pergunta — o recorte certo era conversacional, não aritmético;",
        "uma tela que dizia “<b>sete elementos</b>” com cinco no desenho, justamente na mudança "
        "feita para a tela parar de mentir: ela contava chamadas, e o que o aluno vê é o desenho.",
    ]),
    Paragraph(
        "É a diferença entre um teste que protege, um teste que apenas tranquiliza, e uma "
        "anotação que ninguém mediu.", P),

    Paragraph("Uma decisão de interface tomada por pesquisa, não por gosto", H2),
    Paragraph(
        "A orientação de quem chega pela primeira vez é um exemplo pequeno do método. A tentação "
        "era abrir o painel de conversa junto com o diagrama de exemplo e piscar o botão até a "
        "pessoa clicar. A literatura de usabilidade diz o contrário: <b>orientação sobreposta faz "
        "o produto parecer mais complexo do que é</b>, e quem chega para desenhar um diagrama não "
        "quer uma janela de conversa por cima dele. Também diz que a <b>caixa em branco</b> esconde "
        "o que um assistente sabe fazer — e que o remédio são <b>poucas sugestões, clicáveis e "
        "editáveis</b>, de preferência ligadas ao que está na tela, que funcionam melhor que as "
        "genéricas.", P),
    Paragraph(
        "O desenho saiu daí: uma barra discreta encostada no botão, com <b>uma</b> sugestão por "
        "vez, que muda conforme o elemento selecionado. As duas ideias recusadas ficaram "
        "<b>registradas com o motivo</b>, e não apagadas — escritas no documento de desenho "
        "justamente para que possam ser <b>revertidas com o contra-argumento na mão</b>. É a "
        "diferença entre recusar por teimosia e recusar com prova: a decisão final continua de "
        "quem orienta o trabalho, e ela volta a estar disponível a qualquer momento.", P),

    PageBreak(),

    Paragraph("Roteiro de teste — o que o senhor pode conferir sozinho", H2),
    Paragraph(
        "Cada passo diz <b>o que fazer</b> e <b>o que deve acontecer</b>, para que uma diferença "
        "entre os dois seja um achado, e não uma dúvida. A primeira parte não precisa de "
        "credencial nenhuma.", P),

    Paragraph("Parte 1 — sem precisar de nada (2 minutos)", H3),
    passos([
        "Abra <font face='Courier'>niu-tech.github.io/bpmn/</font>. <i>A tela pergunta o que o "
        "senhor quer fazer, com três caminhos: descrever um processo, ver um exemplo ou começar "
        "do zero.</i>",
        "Escolha <b>“Ver um exemplo”</b> e desenhe à mão: arraste uma tarefa, ligue-a, "
        "renomeie-a, dê <font face='Courier'>Ctrl+Z</font>. <i>É o modelador bpmn-js completo, "
        "com salvamento automático no próprio navegador.</i>",
        "Abra <font face='Courier'>niu-tech.github.io/bpmn/viewer.html</font>. <i>O mesmo "
        "diagrama, em modo de leitura, com o painel “Viewer + Batch Simulation” no canto.</i>",
        "Salve este arquivo de cenário no computador — "
        "<font face='Courier'>niu-tech.github.io/bpmn/simulations/pizza-collaboration.sim.json</font>"
        " — clique em <b>Run (JSON)</b> e escolha-o. <i>A simulação roda em lote e o diagrama "
        "ganha o mapa de calor: cada elemento colorido pelo que passou por ele. "
        "<b>Export CSV</b> baixa eventos, resumo e caminhos.</i>",
    ]),

    Paragraph("Parte 2 — ligando o tutor (1 minuto para a chave)", H3),
    passos([
        "Em <font face='Courier'>aistudio.google.com/apikey</font>, entre com uma conta Google e "
        "crie uma chave (gratuita). <i>O tutor não embute chave nenhuma: cada visitante usa a "
        "sua, e ela fica só na aba — não é gravada em lugar nenhum.</i>",
        "Volte ao modelador, abra o painel do tutor pelo botão no canto, <b>cole a chave</b>, "
        "marque o aviso sobre ela e clique em <b>Começar</b>. <i>O painel passa a dizer "
        "“pronto”, e o botão vira “Encerrar”.</i>",
    ]),

    Paragraph("Parte 3 — os casos de uso, um por um", H3),
    passos([
        "Escreva <b>“o que é um gateway exclusivo?”</b> e envie. <i>A resposta vem com a "
        "<b>referência do acervo</b> — e o aplicativo confere a citação antes de ela aparecer: "
        "fonte que nenhuma consulta serviu é marcada como não conferida, em vez de passar por "
        "verdadeira.</i>",
        "Pergunte algo que não está no material, por exemplo <b>“o que diz a norma sobre "
        "subprocessos de evento?”</b>. <i>O agente diz o tamanho do próprio acervo e separa o "
        "que é conhecimento geral do modelo — em vez de afirmar o que a norma inteira diz.</i>",
        "<b>Descreva um processo inteiro de uma vez</b>: “num pool novo chamado Suporte: o "
        "chamado chega, o atendente analisa o chamado, e então uma decisão se os componentes são "
        "suficientes; se sim, montar a base e entregar para o dev, e aí termina; se não, gerar o "
        "resultado e entregar ao cliente, e aí termina também”. <i>O pool, a sequência e a "
        "decisão com os <b>dois</b> caminhos rotulados aparecem em poucos segundos, sem o aluno "
        "nomear ferramenta nenhuma — e a tela conta o que está sendo desenhado enquanto isso.</i>",
        "<b>Conte um processo como contaria a um colega</b>, sem nome de BPMN: “o pedido chega, "
        "alguém vê se tem no estoque; se tem, separa e entrega; se não tem, pede ao fornecedor, "
        "espera chegar e aí separa”. <i>Cada passo aparece ligado ao anterior, o “separa” não é "
        "desenhado duas vezes, e no fim o tutor sugere uma melhoria — por exemplo, se a espera "
        "pelo fornecedor tem prazo.</i>",
        "Peça <b>“põe uma tarefa Conferir pagamento entre o início e a próxima”</b>. <i>O "
        "elemento entra no meio do fluxo, as setas são refeitas e nada fica sobreposto. Um "
        "<font face='Courier'>Ctrl+Z</font> desfaz, porque a escrita passa pela pilha de "
        "comandos do próprio modelador.</i>",
        "<b>Clique num elemento</b> do desenho e pergunte <b>“e esse aqui?”</b>. <i>A resposta é "
        "sobre o elemento selecionado: a seleção viaja junto com a pergunta.</i>",
        "Peça <b>“apaga essa tarefa”</b>. <i>O agente <b>pergunta antes</b> e só remove depois da "
        "sua resposta. O mesmo vale para “quero começar do zero”, que oferece baixar o desenho "
        "antes de limpar a tela.</i>",
        "Clique no <b>microfone</b>, ao lado de “Enviar”, e <b>fale</b> um desses pedidos. "
        "<i>É a mesma conversa, por voz: ele responde falando, desenha enquanto fala, e a "
        "legenda na tela passa pela mesma conferência de citação do texto.</i>",
        "Fique <b>dois minutos em silêncio</b> e volte a perguntar. <i>A conversa continua de "
        "onde parou, mesmo tendo o servidor encerrado a sessão nesse intervalo.</i>",
    ]),
    Paragraph(
        "Se algo responder diferente do que está escrito acima, é exatamente o retorno mais útil "
        "para o trabalho: cada um desses passos é também um portão automatizado, e uma diferença "
        "entre o roteiro e a tela aponta ou um defeito ou um portão frouxo.", P),

    Paragraph("Os limites, ditos antes de alguém perguntar", H2),
    bullets([
        "<b>Cada pessoa usa a própria credencial</b> do provedor de IA, que fica só na aba e "
        "morre com ela. Não há servidor nosso, banco nem conta: o sistema inteiro é um site "
        "estático, e isso é o que torna o trabalho reproduzível por quem for avaliá-lo.",
        "<b>A memória dura uma aula.</b> Fechou a aba, acabou — por escolha registrada, não por "
        "limitação descoberta tarde.",
        "<b>No modo voz, o áudio já foi falado quando a conferência acontece.</b> A citação É "
        "conferida nos dois modos — a legenda da voz passa pelo mesmo teste do texto, e a fonte "
        "mostrada vem do que o aplicativo <b>serviu</b> na consulta, não do que o modelo disse. "
        "O que o áudio não permite é <b>desdizer</b>: por escrito a etiqueta errada cai antes de "
        "aparecer, e falando o aluno já ouviu — então a tela <b>avisa</b> em vez de corrigir em "
        "silêncio, que deixaria a palavra falada valer mais que o nosso registro.",
        "<b>A espera entre um bloco e o outro é do modelo, e está medida.</b> A escrita no "
        "desenho é praticamente instantânea; o que o aluno espera é a ida e a volta ao provedor "
        "de IA, uma por pedido. Por isso o trabalho não promete velocidade: o que ele controla é "
        "<b>quantas vezes</b> precisa perguntar — e aí houve ganho real, porque um processo que "
        "custava dezessete pedidos passou a custar três. O número, com o método de medição, está "
        "no relatório interno da rodada.",
        "<b>A dimensão pedagógica está em elaboração com o orientador</b> — quando propor e "
        "quando calar, como explicar a escolha de representação, quanto corrigir de uma vez. A "
        "mecânica que a sustenta já existe e está provada: o agente propõe, a ferramenta recusa "
        "até o aluno responder, e a tela é lida de volta a cada alteração.",
    ]),
]

doc = SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm,
                        topMargin=1.8 * cm, bottomMargin=1.6 * cm,
                        title="Tutor BPMN — um agente de ensino dentro do modelador",
                        author="Tutor BPMN (TCC)")
doc.build(story)
print(f"PDF: {OUT}")
