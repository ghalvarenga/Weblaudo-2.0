# WebLaudo 2.0 — Atualizações, melhorias e roteiro de testes

## O que mudou do WebLaudo antigo para o 2.0

### Segurança
- Portal reescrito do zero em JavaScript (HTML/CSS/JS + API Node.js),
  sem o código antigo ASP.NET MVC 3 / DevExpress sem suporte.
- SQL Server nunca exposto à internet; API com consultas parametrizadas
  (proteção contra injeção de SQL).
- Senha conferida só no servidor, nunca devolvida ao navegador.
- Cada acesso enxerga somente os próprios exames (paciente, protocolo,
  solicitante e convênio isolados).
- Usuário de banco restrito: leitura e apenas a alteração de Status
  para Impresso; sem sysadmin, sem uso do usuário sa.
- HTTPS com certificado válido; sessão com expiração e limite de
  tentativas de login.
- Laudo temporário só na memória da API, link aleatório de 5 minutos,
  sem arquivo público no servidor.
- Senha do portal guardada com hash em tabela isolada.
- Aviso de privacidade (LGPD) na tela de login.
- Registro de acessos (sucesso/falha, identificação, IP) e auditoria
  de impressão em tabelas próprias, sem gravar nas tabelas do sistema
  nem alocar IDs do desktop.
- Dependências atualizadas, auditoria de pacotes sem vulnerabilidades.

### Laudos e downloads
- Rodapé fixo no fim de todas as páginas, sem sobrepor o resultado.
- Impressão individual por exame, isolado na página.
- Botão "Baixar todos os laudos": arquivo único, agrupando exames com
  mesmo setor, liberador, tubo, amostra e compartilhamento de folha;
  os demais depois, no mesmo arquivo.
- Quebra de folha conforme QuebrarFolhaLaudo do modelo.
- Referências alinhadas pela tabela do modelo RTF (resultado à
  esquerda, referência à direita), inclusive hemograma completo.
- Datas e horários exatamente como gravados, sem conversão de fuso.
- Caracteres especiais corretos (µg/dl, µIU/ml).
- Gráfico do resultado e assinatura do liberador no laudo.
- Numeração de páginas e linha de coleta/liberação por exame.

### Portal
- Visual moderno com a identidade do laboratório, responsivo
  (computador e celular).
- Quatro abas de acesso mantidas: Paciente, Protocolo, Solicitante
  e Convênio, com filtros por data.
- Botão flutuante de WhatsApp para o telefone do laboratório.
- Rodapé sempre no fim da página, no login e com exames carregados.

### Operação
- API como serviço do Windows (WebLaudoAPI), sobe sozinha com o servidor.
- PDF direto configurável na implantação; padrão é página imprimível.
- Scripts SQL unificados e tutorial de instalação documentados.
- Catálogo dos modelos RTF guardado; em cada laboratório, buscar
  novamente com a consulta registrada.

## O que o cliente deve testar

### Acesso
- [ ] Login nas quatro abas com dados reais de teste.
- [ ] Senha errada: mensagem clara, sem travar o acesso correto depois.
- [ ] Paciente enxerga somente os próprios protocolos/exames.
- [ ] Solicitante e convênio enxergam somente os seus.

### Laudos
- [ ] Laudo curto de uma página: rodapé no fim, assinatura visível.
- [ ] Laudo longo (ex.: teste do pezinho, SDHEA): rodapé em todas
      as páginas, sem cortar conteúdo.
- [ ] Hemograma: eritrograma e leucograma alinhados.
- [ ] Exame com gráfico: gráfico aparece no tamanho certo.
- [ ] Baixar todos: arquivo único, agrupamento correto, sem exame
      duplicado, numeração de páginas conferindo.
- [ ] Imprimir e salvar em PDF pelo navegador.
- [ ] Conferir datas/horários de coleta e liberação contra o sistema.

### Portal
- [ ] Celular e computador: telas sem corte, abas utilizáveis.
- [ ] Botão de WhatsApp abre conversa com o número do laboratório.
- [ ] Filtros por data retornam os protocolos certos.

### Segurança e rotina
- [ ] Link do laudo expira após alguns minutos.
- [ ] Acesso sem login não mostra nenhum exame.
- [ ] Reiniciar o servidor: portal volta sozinho.
- [ ] Impressão pelo portal não interfere no sistema desktop.
