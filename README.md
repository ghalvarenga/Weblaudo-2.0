# WebLaudo novo

Portal de resultados refeito do zero em HTML/CSS/JavaScript + API Node.js,
mantendo o IIS como porta de entrada. Baseado no projeto final do WebLaudo
(identidade Laboratório Hormonal, usuário SQL `weblaudo`, pasta virtual `/Laudos`).

## Estrutura

- `public/` — tela nova (HTML/CSS/JS), servida pelo IIS como site estático.
  O `web.config` faz proxy de `/api/*` para o Node em `localhost:3100`
  (requer os módulos ARR e URL Rewrite no IIS, com proxy habilitado).
- `api/` — serviço Node.js (Express + mssql). Login das 4 abas
  (Paciente, Protocolo, Solicitante, Convênio), lista de protocolos e
  exames, geração do laudo a partir do RTF gravado em
  `Protocolo_Procedimento.Laudo`, marcação de Impresso.

## Instalação no servidor de teste

1. Instalar Node.js LTS no servidor.
2. Copiar `api/` para o servidor, criar `.env` a partir de `.env.example`
   (senha do usuário `weblaudo`, pasta de laudos, segredo de sessão).
3. Na pasta `api/`: `npm install` e registrar como serviço do Windows
   (ex.: NSSM) rodando `node server.js`.
4. No IIS: instalar ARR + URL Rewrite, habilitar proxy
   (Application Request Routing Cache > Server Proxy Settings > Enable proxy).
5. Apontar um site/aplicação de teste para `public/`, mantendo a pasta
   virtual `/Laudos` -> `D:\iLabor.NET\Laudos`.
6. Testar login das 4 abas, filtros, lista de exames e laudo lado a lado
   com o portal atual antes de virar o endereço oficial.

## Observações

- Todas as consultas são parametrizadas; a senha é conferida no servidor
  e nunca volta para o navegador.
- O laudo gerado é uma página HTML imprimível em `/Laudos/tmpXXXX.html`
  (o navegador oferece salvar como PDF). Se for exigido PDF direto,
  trocar a escrita do HTML por conversão no servidor.
- Auditoria: a marcação de Impresso está implementada; a gravação nas
  tabelas de auditoria (Auditoria, AuditoriaAcao, iLaborAuditoria,
  AuditoriaEvento, ECOModelRoot, ECO_ID) deve ser ligada após validar
  os campos obrigatórios com o comportamento atual.
