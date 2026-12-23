/* Weblaudo 2.0 - registro de acessos ao portal (LGPD).
   Tabela isolada, nao altera o sistema atual. Reversivel:
   DROP TABLE dbo.WebLaudo_Acesso; */
USE [iLabor_Unilab];
GO
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = N'WebLaudo_Acesso')
CREATE TABLE dbo.WebLaudo_Acesso (
    Id            BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    DataHora      DATETIME2   NOT NULL DEFAULT SYSDATETIME(),
    Tipo          VARCHAR(20) NOT NULL,  -- paciente, protocolo, solicitante, convenio
    Identificacao VARCHAR(60) NOT NULL,
    Sucesso       BIT         NOT NULL,
    IP            VARCHAR(45) NULL
);
GO
GRANT SELECT, INSERT ON dbo.WebLaudo_Acesso TO [weblaudo];
GO
