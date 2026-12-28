# Catalogo de RTFs - Laboratorio Hormonal

Exportado em 28/12/2026. 1.385 modelos de laudo.
Colunas (sem cabecalho, separador ;): Descricao, Mnemonico, NomeLaudo, Laudo (RTF do modelo).

Consulta para repetir em cada novo laboratorio na implantacao:

```sql
SELECT pr.Descricao, pr.Mnemonico, pl.Descricao AS NomeLaudo, pl.Laudo
FROM Procedimento pr
JOIN Procedimento_Laudo pl ON pl.Procedimento = pr.ECO_ID
ORDER BY pr.Descricao;
```

Uso: quando um exame aparecer desalinhado, Gustavo envia a imagem do
modelo correto e o padrao e identificado comparando com este catalogo.
Cada laboratorio tem seus proprios RTFs; buscar novamente na implantacao.
