# Proposta: alinhamento das referencias pela tabela RTF

## Diagnostico (catalogo Hormonal, 1.385 modelos)
- 862 modelos usam tabela RTF (trowd/cellx/intbl/cell/row).
- 2.819 linhas de tabela com 2 celulas; demais raras (3 a 7 celulas).
- Larguras mais comuns: 1a coluna 4514 ou 5113 de 10188 twips (44% a 50%).
- Exemplo glicemia: linha 1 vazia|VALORES DE REFERENCIA,
  linha 2 RESULTADO|60 a 99, linhas seguintes vazia|lista.
- O conversor atual ignora a tabela: celulas viram texto corrido.

## Proposta
Ensinar o rtf.js a converter tabela RTF em linhas flex:
- trowd/cellx define larguras proporcionais das colunas.
- intbl/cell separa celulas; row fecha a linha.
- Resultado esquerda e referencia direita saem da estrutura,
  sem regra por nome de exame e sem mexer na paginacao.

## Validacao
1. Prototipo offline nos modelos do catalogo (glicemia, TGO, DHEA).
2. Checkpoint antes de aplicar.
3. Um pacote so com rtf.js; testar completo contra modelo de 8 paginas.
4. Se quebrar, voltar ao checkpoint 3.

## Riscos
- Tabelas de 3+ celulas (hemograma etc.): largura proporcional generica.
- Paginacao mede altura das linhas flex; conferir rodapes no teste.
