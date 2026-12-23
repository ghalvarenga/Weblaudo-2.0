/* ============================================================
   Criacao dos usuarios do iLabor / WebLaudo
   - weblaudo : portal de laudos, leitura + escritas pontuais
               (status de impressao e auditoria, validado 23/12/2026)
   - ilabor   : sistema desktop/servico Eco, db_owner permanente
   Execute como sysadmin, no servidor do laboratorio.
   Validado em 23/12/2026: ilabor como db_owner, sem sysadmin,
   funciona inclusive salvando registros.
   ============================================================ */

USE [master];
GO

/* 1) Logins no servidor */
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'weblaudo')
    CREATE LOGIN [weblaudo]
        WITH PASSWORD = N'<<SENHA_WEBLAUDO>>',
             DEFAULT_DATABASE = [iLabor_Unilab],
             CHECK_EXPIRATION = OFF,
             CHECK_POLICY = OFF;
GO

IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'ilabor')
    CREATE LOGIN [ilabor]
        WITH PASSWORD = N'<<SENHA_ILABOR_DOS_CONFIGS>>',
             DEFAULT_DATABASE = [iLabor_Unilab],
             CHECK_EXPIRATION = OFF,
             CHECK_POLICY = OFF;
GO

/* 2) Usuarios dentro do banco do laboratorio */
USE [iLabor_Unilab];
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

/* Escritas pontuais do portal (mapeadas em 23/12/2026 ao gerar
   o PDF do laudo: marca impresso e grava auditoria) */
GRANT UPDATE (Status) ON dbo.Protocolo_Procedimento TO [weblaudo];
GRANT UPDATE ON dbo.ECO_ID TO [weblaudo];
GRANT INSERT ON dbo.Auditoria TO [weblaudo];
GRANT INSERT ON dbo.ECOModelRoot TO [weblaudo];
GRANT INSERT ON dbo.AuditoriaAcao TO [weblaudo];
GRANT INSERT ON dbo.iLaborAuditoria TO [weblaudo];
GRANT INSERT, UPDATE ON dbo.AuditoriaEvento TO [weblaudo];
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
