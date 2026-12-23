/* Weblaudo 2.0 - tabela isolada de hash de senha do portal.
   Nao altera nenhuma tabela do sistema atual. Reversivel:
   DROP TABLE dbo.WebLaudo_SenhaHash; volta tudo ao estado anterior.
   Execute como sysadmin ou db_owner no banco do laboratorio. */
USE [iLabor_Unilab];
GO
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = N'WebLaudo_SenhaHash')
CREATE TABLE dbo.WebLaudo_SenhaHash (
    Tipo          VARCHAR(20)  NOT NULL,  -- paciente, protocolo, solicitante, convenio
    Identificacao VARCHAR(60)  NOT NULL,
    Hash          VARCHAR(255) NOT NULL,  -- scrypt: salt:hash em base64
    AtualizadoEm  DATETIME2    NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT PK_WebLaudo_SenhaHash PRIMARY KEY (Tipo, Identificacao)
);
GO
GRANT SELECT, INSERT, UPDATE ON dbo.WebLaudo_SenhaHash TO [weblaudo];
GO
