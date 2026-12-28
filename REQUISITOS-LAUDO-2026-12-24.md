# Escopo do laudo WebLaudo 2.0

## Levantamento original (24/12/2026)
1. Rodape impresso em todas as paginas.
2. Agrupar procedimentos na mesma pagina quando: mesmo pr.Setor, mesmo pr.Tubo, mesma pr.Amostra e pr.Compartilha_Folha ativado.
3. Se exame extrapolar pagina: verificar pl.QuebrarFolhaLaudo - pode quebrar em mais de uma folha ou deve imprimir apenas em uma.
4. Rodape travado na parte inferior da pagina (fixo no fim, nao logo apos o conteudo).
5. Agrupamento tambem exige mesmo pp.Liberador.

## Escopo fechado com Gustavo (28/12/2026)
Gustavo envia os resultados gerados e Ze analisa o que esta errado contra este escopo, sem ele precisar indicar os erros.

1. **Rodape**: sempre fixo no fim da pagina, em todas as paginas, sem sobrepor o texto do resultado do laudo. Se o conteudo nao couber, o laudo quebra antes do rodape e continua na pagina seguinte.
2. **Download individual**: cada exame sai isoladamente na pagina, somente o exame do botao clicado, sem agrupar com outros.
3. **Baixar todos**: um unico PDF com todos os exames do protocolo, obedecendo as regras de agrupamento e de quebra de pagina definidas:
   - Agrupar na mesma folha somente exames com mesmo pr.Setor, mesmo pp.Liberador, mesmo pr.Tubo, mesma pr.Amostra e pr.Compartilha_Folha ativado no procedimento.
   - Exames que nao atendem aos criterios saem cada um na sua folha, depois dos agrupados, no mesmo arquivo.
   - pl.QuebrarFolhaLaudo define se o laudo pode quebrar em mais de uma folha ou deve sair em folha unica.
4. **Posteriormente** (fora deste escopo): integracao com API para o paciente enviar o resultado para o proprio WhatsApp pelo portal.

## Checkpoint 28/12/2026 16h17
- Rodapes corretos neste estado (itens 2, 4, 5, 6 + micro fonte Symbol aplicados sobre a v3).
- Pendente 1: exames duplicando no baixar todos (TGO, TGP, Proteinuria 24h).
- Pendente 2: alinhamento das referencias em alguns exames.
- Item 1 (1 linha a menos) descartado: espalhava uma linha por pagina.
- Deduplicacao em JS e alinhamento por casos foram revertidos por afetarem rodape/impressao.

## Checkpoint 2 - 28/12/2026 16h21
- Duplicacoes resolvidas com OUTER APPLY TOP 1 em Procedimento_Laudo.
- Rodapes corretos, impressao automatica ok.
- Pendente: alinhamento das referencias (referencia a direita, resultado a esquerda).

## Checkpoint 3 - 28/12/2026 16h43
- Legenda de status removida do portal (HTML e CSS).
- Botao WhatsApp acima do rodape azul; rodape sempre no fim da pagina.
- Gustavo confirmou: perfeito.
- Pendente: alinhamento das referencias; nova construcao do laudo a pensar.

## Catalogo de RTFs (28/12/2026)
- 1.385 modelos do Hormonal em catalogo-rtfs-hormonal/RTFs_Hormonal.csv
- 862 usam tabela RTF (trowd/cellx) para alinhar referencia; 491 usam tab.
- Em outros laboratorios, buscar os RTFs novamente com a mesma consulta.

## Checkpoint 5 - 28/12/2026 17h36
- Alinhamento das referencias resolvido pela tabela RTF (862 modelos)
  + remocao do float antigo do script de paginacao.
- Gustavo validou todos os exames do protocolo 000012/26.
- Desalinhamento residual existe tambem no laudo antigo: e da
  construcao do laudo no sistema, nao do portal.
