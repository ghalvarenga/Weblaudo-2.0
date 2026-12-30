# Catalogo de RTFs - Unilab
Modelos de laudo do laboratorio Unilab (ambiente de teste onde os
laudos foram validados). Consulta:
SELECT pr.Descricao, pr.Mnemonico, pl.Descricao AS NomeLaudo, pl.Laudo
FROM Procedimento pr
JOIN Procedimento_Laudo pl ON pl.Procedimento = pr.ECO_ID
ORDER BY pr.Descricao;
