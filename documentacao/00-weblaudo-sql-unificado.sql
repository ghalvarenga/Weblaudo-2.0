/* ============================================================
   Weblaudo 2.0 - script SQL unificado
   Todos os comandos de banco do projeto, em ordem de execucao.
   Banco do laboratorio: ilabor (todos os clientes).
   Antes de executar, trocar apenas as senhas marcadas com << >>.
   Novos comandos entram sempre no fim deste arquivo.
   ============================================================ */

/* ---------- 04-usuarios-sql-completo.sql ---------- */
/* ============================================================
   Criacao dos usuarios do iLabor / WebLaudo
   - weblaudo : portal de laudos, leitura + escritas pontuais
               (status de impressao e auditoria, validado 23/12/2026)
   - ilabor   : sistema desktop/servico Eco, db_owner permanente
   Execute como sysadmin, no servidor do laboratorio.
   Validado em 23/12/2026: ilabor como db_owner, sem sysadmin,
   funciona inclusive salvando registros.
   ============================================================ */

/* 0) Remove usuarios/logins existentes, para poder rodar
   o script em qualquer caso (instalacao nova ou repetida).
   Encerra as sessoes abertas desses usuarios antes.
   ATENCAO: se o sistema estiver usando ilabor, ele sera
   desconectado - rodar fora do horario de uso. */
USE [master];
GO
DECLARE @sql NVARCHAR(MAX) = N'';
SELECT @sql += N'KILL ' + CAST(session_id AS NVARCHAR(10)) + N';'
FROM sys.dm_exec_sessions
WHERE login_name IN (N'weblaudo', N'ilabor') AND is_user_process = 1;
EXEC sp_executesql @sql;
GO
USE [ilabor];
GO
IF EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'weblaudo')
    DROP USER [weblaudo];
IF EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'ilabor')
    DROP USER [ilabor];
GO
USE [master];
GO
IF EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'weblaudo')
    DROP LOGIN [weblaudo];
IF EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'ilabor')
    DROP LOGIN [ilabor];
GO

USE [master];
GO

/* 1) Logins no servidor */
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'weblaudo')
    CREATE LOGIN [weblaudo]
        WITH PASSWORD = N'<<SENHA_WEBLAUDO>>',
             DEFAULT_DATABASE = [ilabor],
             CHECK_EXPIRATION = OFF,
             CHECK_POLICY = OFF;
GO

IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'ilabor')
    CREATE LOGIN [ilabor]
        WITH PASSWORD = N'<<SENHA_ILABOR_DOS_CONFIGS>>',
             DEFAULT_DATABASE = [ilabor],
             CHECK_EXPIRATION = OFF,
             CHECK_POLICY = OFF;
GO

/* 2) Usuarios dentro do banco do laboratorio */
USE [ilabor];
GO

IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'weblaudo')
    CREATE USER [weblaudo] FOR LOGIN [weblaudo];
GO

IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'ilabor')
    CREATE USER [ilabor] FOR LOGIN [ilabor];
GO

/* 3) Permissoes
   weblaudo: leitura geral + escritas pontuais abaixo.
             NAO usar DENY geral de banco: ele bloqueia tambem
             as escritas legitimas do portal (impressao/auditoria).
             Sem concessao, nao ha escrita nas demais tabelas.
   ilabor  : dono do banco (evolve), sem sysadmin        */
EXEC sp_addrolemember N'db_datareader', N'weblaudo';
EXEC sp_addrolemember N'db_owner',      N'ilabor';
GO

/* Unica escrita do portal no sistema: marca o exame como impresso.
   Auditoria, hash e acessos ficam nas tabelas proprias abaixo,
   sem gravar nas tabelas do sistema nem alocar ECO_ID. */
GRANT UPDATE (Status) ON dbo.Protocolo_Procedimento TO [weblaudo];
GO

/* 4) Conferencia: weblaudo = db_datareader, ilabor = db_owner */
SELECT dp.name AS usuario, rp.name AS role
FROM sys.database_role_members drm
JOIN sys.database_principals rp ON rp.principal_id = drm.role_principal_id
JOIN sys.database_principals dp ON dp.principal_id = drm.member_principal_id
WHERE dp.name IN (N'weblaudo', N'ilabor')
ORDER BY dp.name;
GO

/* 5) Teste de leitura como cada usuario */
EXECUTE AS USER = 'weblaudo';
SELECT TOP 1 name FROM sys.tables;
REVERT;
GO

EXECUTE AS USER = 'ilabor';
SELECT TOP 1 name FROM sys.tables;
REVERT;
GO

/* 6) Quem ainda esta conectado como sa
   (conferir em horario de uso, depois de migrar portal,
    servico Eco e terminais para os usuarios novos)       */
SELECT login_name, host_name, program_name, COUNT(*) AS sessoes
FROM sys.dm_exec_sessions
WHERE login_name = N'sa' AND is_user_process = 1
GROUP BY login_name, host_name, program_name;
GO

/* ============================================================
   7) ETAPA FINAL - executar SOMENTE depois de validar:
      - portal acessando com weblaudo
      - sistema salvando com ilabor (instalacao principal)
      - consulta do passo 6 sem sessoes do sa
      - senha nova do sa guardada em cofre
      - login sysadmin nomeado de emergencia criado e testado

   ALTER LOGIN [sa] WITH PASSWORD = N'<<SENHA_FORTE_EM_COFRE>>';
   ALTER LOGIN [sa] DISABLE;
   ============================================================ */

/* ---------- 05-tabela-hash-senha.sql ---------- */
/* Weblaudo 2.0 - tabela isolada de hash de senha do portal.
   Nao altera nenhuma tabela do sistema atual. Reversivel:
   DROP TABLE dbo.WebLaudo_SenhaHash; volta tudo ao estado anterior.
   Execute como sysadmin ou db_owner no banco do laboratorio. */
USE [ilabor];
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

/* ---------- 06-tabela-registro-acesso.sql ---------- */
/* Weblaudo 2.0 - registro de acessos ao portal (LGPD).
   Tabela isolada, nao altera o sistema atual. Reversivel:
   DROP TABLE dbo.WebLaudo_Acesso; */
USE [ilabor];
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


/* ---------- 07-tabela-auditoria.sql ---------- */
/* Weblaudo 2.0 - auditoria propria do portal (impressao/reimpressao).
   Tabela isolada: nao grava em Auditoria/iLaborAuditoria nem usa ECO_ID,
   evitando colisao de ID com o sistema atual. Reversivel:
   DROP TABLE dbo.WebLaudo_Auditoria; */
USE [ilabor];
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
