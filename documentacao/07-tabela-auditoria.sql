/* Weblaudo 2.0 - auditoria propria do portal (impressao/reimpressao).
   Tabela isolada: nao grava em Auditoria/iLaborAuditoria nem usa ECO_ID,
   evitando colisao de ID com o sistema atual. Reversivel:
   DROP TABLE dbo.WebLaudo_Auditoria; */
USE [iLabor_Unilab];
GO
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = N'WebLaudo_Auditoria')
CREATE TABLE dbo.WebLaudo_Auditoria (
    Id                      BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    DataHora                DATETIME2   NOT NULL DEFAULT SYSDATETIME(),
    Protocolo_Procedimento  INT         NOT NULL,
    Acao                    VARCHAR(20) NOT NULL,  -- Impressao ou Reimpressao
    TipoAcesso              VARCHAR(20) NULL,
    Identificacao           VARCHAR(60) NULL,
    IP                      VARCHAR(45) NULL
);
GO
GRANT SELECT, INSERT ON dbo.WebLaudo_Auditoria TO [weblaudo];
GO
