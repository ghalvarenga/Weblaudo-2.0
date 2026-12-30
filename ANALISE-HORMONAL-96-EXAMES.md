# Análise do baixar todos — Hormonal, protocolo de 96 exames (89 páginas)

Gerado pelo WebLaudo 2.0 em homologação. Análise visual das 89 páginas
(triagem completa + ampliação das suspeitas) e medição de posições.
Sem dados pessoais do paciente neste relatório.

## Resumo

O padrão do Hormonal está saindo bem no geral: resultado à esquerda,
"VALORES DE REFERÊNCIA" à direita na mesma linha, faixa de referência
abaixo, gráfico de últimos resultados, rodapé fixo no fim de todas as
páginas e assinatura à direita. Nenhuma página em branco, nenhum exame
duplicado, nenhum rodapé ausente ou fora do fim, nenhum texto cortado
na margem direita. Os problemas se concentram em paginação e em
modelos específicos, listados abaixo por impacto.

## 1. Título/resultado cortado no rodapé, conteúdo na página seguinte
**Impacto alto — confirmado, várias ocorrências.**
A última linha do corpo encosta no rodapé (folga de 1 a 7pt) e o exame
começa numa página e continua na outra, às vezes com o título cortado:
- Pág. 2: "ANTICORPOS ANTI-HBS" cortado no rodapé, conteúdo na pág. 3
- Pág. 25: "GLOBULINA LIGADORA DE HORMÔNIOS SEXUAIS - SHBG" no rodapé
- Pág. 31: "APO LIPOPROTEÍNA A1" no rodapé
- Pág. 50: "Notas:" órfão no rodapé
- Pág. 76: TGO começa no rodapé, "PACIENTE)" cortado
- Pág. 77: "Ultimos resultados:" órfão no rodapé
- Pág. 80: Vitamina B-12 começa no rodapé, "PACIENTE)" cortado
- Pág. 85: "Nota 4..." cortada no rodapé
É a linha cortada já conhecida da paginação. Correção deve ser na
paginação (não deixar título órfão), sem o limiar de -22 já descartado.

## 2. Cabeçalho de referência quebrando: "PACIENTE)" sozinho na linha
**Impacto médio — muito frequente.**
"VALORES DE REFERÊNCIA (DE ACORDO COM IDADE E SEXO DO PACIENTE)" não
cabe na coluna da direita e quebra, deixando "PACIENTE)" sozinho na
linha seguinte, desalinhado da faixa de referência. Visível nas págs.
50, 52, 57, 76, 80, 85, 86 e em boa parte dos exames hormonais.
Correção: fonte menor no cabeçalho ou coluna de referência mais larga
nesses modelos, validando contra os casos do Unilab.

## 3. Unidade quebrando na vertical, uma letra por linha
**Impacto médio — 1 ocorrência confirmada.**
- Pág. 2 (Alfa Feto Proteína, tabela de referência em gestantes):
  "UI/ml" sai na vertical, uma letra por linha, na primeira coluna.
Coluna estreita demais no modelo. Não se repetiu nas outras 88 páginas.

## 4. Páginas quase vazias por quebra de agrupamento
**Impacto médio — 6 páginas.**
Págs. 28, 30, 34, 43, 68 e 75 têm só um exame curto no topo e o resto
da página vazio (folga de 255 a 372pt até o rodapé). É o agrupamento
fechando o bloco e o próximo exame começando em folha nova. Não é erro
de conteúdo, mas infla o documento (89 páginas para 96 exames).

## 5. Gráfico de últimos resultados com rótulos sobrepostos
**Impacto baixo — frequente nos exames com histórico.**
O gráfico sai, mas datas/valores do eixo se sobrepõem quando há muitos
pontos (págs. 1, 9, 14, 18, 23, 51, 59, 77, 79, 81, 85, 87). Nenhum
gráfico deformado ou ausente; é legibilidade do rótulo.

## 6. Hemograma do Hormonal: alinhado, com ressalva menor
**Impacto baixo — 1 página (60).**
Eritrograma, leucograma e plaquetograma alinhados em colunas, hífens
das faixas alinhados, mm³ correto. Ressalva: os cabeçalhos "%" e "mm³"
do leucograma saem empilhados e pequenos acima das colunas de
resultado, diferente do layout definido no Unilab.

## 7. Modelos com colunas próprias emboladas
**Impacto baixo — casos pontuais.**
- Pág. 40 (Eletroforese de Proteínas): tabela de 5 colunas apertada,
  valores encostados uns nos outros
- Pág. 46-48 (Espermograma): colunas resultado/referência próximas,
  mas legíveis
- Pág. 62-63 e 69 (tabelas de referência por idade): colunas densas,
  alinhadas, leitura difícil pelo tamanho
- Pág. 72 (Perfil Lipídico): referências na mesma linha do resultado,
  sem coluna própria; "Vide tabela" deslocado

## O que está correto (não mexer)
- Rodapé fixo no fim de todas as 89 páginas, assinatura à direita
- Nenhuma página em branco, nenhum exame duplicado
- Resultado à esquerda e referência à direita no padrão hormonal
- Datas/horários de coleta e liberação, numeração de páginas
- Casos validados do Unilab não foram afetados por esta análise

## Ordem sugerida de correção, item a item
1. Paginação: título órfão/cortado no rodapé (item 1)
2. Cabeçalho "VALORES DE REFERÊNCIA..." quebrando (item 2)
3. Unidade na vertical da tabela de gestantes (item 3)
4. Cabeçalho %/mm³ do hemograma hormonal (item 6)
5. Páginas quase vazias do agrupamento (item 4), se valer o esforço

## Fechamento 29/12/2026 tarde
- Baixar todos 96 exames: 76 páginas (era 89).
- Eletroforese: gráfico/legenda; regra removida após inflar Perfil Lipídico (4 págs), voltou a 2.
- Espermograma fechado deixando cabeçalho órfão (decisão Gustavo).
- Referência alinhada sob VALORES (página 1 ok; CA15-3/Amilase ajustados).
- Início de exame novo só com 80px livres (marcador inicio-exame), aprovado por Gustavo.
