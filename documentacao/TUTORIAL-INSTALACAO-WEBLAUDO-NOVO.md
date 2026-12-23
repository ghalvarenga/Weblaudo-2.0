# Tutorial de instalação — WebLaudo novo

Portal de resultados em HTML/CSS/JavaScript + API Node.js, com o IIS como
porta de entrada. Este tutorial reproduz a instalação validada em
23/12/2026, com os dois portais em paralelo: atual na porta 8443 e novo
na 8444, mesmo certificado.

## Visão geral

- `public/` — tela nova, servida pelo IIS como site estático. O
  `web.config` repassa `/api/*` para a API local.
- `api/` — serviço Node.js (Express + mssql): login das quatro abas
  (Paciente, Protocolo, Solicitante, Convênio), lista de protocolos e
  exames, geração do laudo a partir do RTF gravado no banco, marcação
  de Impresso e auditoria.
- Banco: SQL Server `iLabor_Unilab`, usuário restrito `weblaudo`
  (leitura + escritas pontuais de impressão/auditoria). O SQL Server
  nunca é exposto à internet.

## Pré-requisitos

- Windows Server com IIS e o portal atual funcionando (para paralelo).
- Acesso ao SQL Server e ao usuário `weblaudo` já criado com as
  permissões validadas (script `04-usuarios-sql-completo.sql` do
  projeto anterior).
- Certificado HTTPS válido para o endereço (ex.:
  `weblaudo.ghalvarenga.com`, emitido via win-acme com validação DNS).
- Pasta de laudos fora do site (ex.: `D:\iLabor.NET\Laudos`).

## Passo 1 — Instalar o Node.js

Baixe e instale o Node.js LTS (nodejs.org) no servidor, com as opções
padrão. Confira no PowerShell:

```
node --version
npm --version
```

## Passo 2 — Copiar o projeto e configurar a API

1. Extraia o projeto em `D:\iLabor.NET\Weblaudo-novo\`
   (pastas `api\`, `public\`, `documentacao\`).
2. Na pasta `api`, copie `.env.example` para `.env` e preencha:

```
PORT=3100
DB_SERVER=localhost
DB_DATABASE=iLabor_Unilab
DB_USER=weblaudo
DB_PASSWORD=<senha do usuário weblaudo>
LAUDOS_DIR=D:\iLabor.NET\Laudos
SESSION_SECRET=<valor longo e aleatório>
```

3. Instale as dependências:

```
cd D:\iLabor.NET\Weblaudo-novo\api
npm install
```

## Passo 3 — Testar a API

```
node server.js
```

Deve aparecer `WebLaudo API na porta 3100`. No navegador do servidor,
abra `http://localhost:3100/api/saude` — resposta esperada:
`{"ok":true}`. Pare com Ctrl+C ao terminar o teste.

## Passo 4 — Registrar a API como serviço do Windows (NSSM)

1. Baixe o NSSM (nssm.cc), extraia e, no PowerShell como administrador:

```
cd caminho\do\nssm\win64
.\nssm.exe install WebLaudoAPI
```

2. Na janela: **Path** = `C:\Program Files\nodejs\node.exe`;
   **Startup directory** = `D:\iLabor.NET\Weblaudo-novo\api`;
   **Arguments** = `server.js`.
3. Instale e inicie:

```
.\nssm.exe start WebLaudoAPI
```

Assim a API sobe sozinha quando o servidor reinicia.

## Passo 5 — Proxy no IIS (ARR + URL Rewrite)

1. Instale **Application Request Routing (ARR) 3.0** e **URL Rewrite
   2.1** (instaladores da Microsoft ou Web Platform Installer).
2. No Gerenciador do IIS, clique no servidor (raiz) e abra
   **Application Request Routing Cache**.
3. À direita, **Server Proxy Settings** → marque **Enable proxy** →
   **Aplicar**.

É esse proxy que leva as chamadas `/api/*` do site para
`http://localhost:3100`.

## Passo 6 — Publicar o front no IIS

1. Botão direito em **Sites** → **Adicionar Site**.
2. Nome: `weblaudo-novo`. Caminho físico:
   `D:\iLabor.NET\Weblaudo-novo\public`.
3. Binding **https**, porta **8444** (paralelo ao atual na 8443),
   host `weblaudo.ghalvarenga.com`, mesmo certificado do site atual.
4. No site novo, botão direito → **Adicionar Diretório Virtual**:
   alias `Laudos`, caminho `D:\iLabor.NET\Laudos`.
5. Libere a porta: roteador externa **8444/TCP → IP interno do
   servidor:8444** e regra de entrada TCP 8444 no Firewall do Windows.

A porta 80 pode ficar fechada: a renovação do certificado é por
validação DNS manual, sem HTTP.

## Passo 7 — Validação

1. Abra `https://weblaudo.ghalvarenga.com:8444` de fora da rede.
2. Teste o login nas quatro abas e a geração do laudo em cada uma.
3. Confira a auditoria após gerar um laudo:

```sql
SELECT TOP 5 a.ECO_ID, a.Data, u.Nome AS Usuario,
       ac.Campo, ac.NewValue, ia.Protocolo_Procedimento
FROM Auditoria a
JOIN Usuario u ON u.ECO_ID = a.Usuario
JOIN AuditoriaAcao ac ON ac.Auditoria = a.ECO_ID
JOIN iLaborAuditoria ia ON ia.ECO_ID = ac.ECO_ID
ORDER BY a.ECO_ID DESC;
```

A primeira linha deve ser a do teste, usuário `WebLaudo`, campo
`Status`, valor `Impressão` ou `Reimpressão`.

## Modelo do laudo

- `api/server.js`, função `paginaLaudo`: layout da página (cabeçalho,
  bloco do paciente, rodapé, assinatura, aviso).
- `api/rtf.js`: conversão do RTF do exame para HTML.
- `api/wmf.js`: conversão do gráfico e da assinatura (WMF) para SVG.

## Problemas comuns

- **Erro interno ao gerar laudo**: pare o serviço e rode
  `node server.js` no PowerShell para ver o erro real no console.
  Causas já vistas: coluna de auditoria sem valor (corrigido no
  código) e permissão faltante do usuário `weblaudo`.
- **Login não responde**: API parada ou proxy do ARR desabilitado.
  Teste `http://localhost:3100/api/saude` no servidor.
- **Laudo 404**: diretório virtual `/Laudos` ausente no site ou
  `LAUDOS_DIR` apontando para pasta diferente.
- **Certificado**: emitido com validação DNS manual, não renova
  sozinho; refaça o TXT na Hostinger antes do vencimento (90 dias).

## Virada para produção (quando decidir)

Trocar o caminho físico do site da 8443 para
`D:\iLabor.NET\Weblaudo-novo\public`, manter o diretório virtual
`/Laudos`, validar e só então desligar o portal antigo. Endereço sem
porta exige liberação das portas 80/443 pelo provedor ou túnel
(ex.: Cloudflare), idealmente em subdomínio do cliente.
