'use strict';
/* WebLaudo novo - API Node.js
   Login das 4 abas, lista de protocolos/exames e geracao do laudo.
   Usuario de banco: weblaudo (leitura + escritas pontuais ja liberadas).
   Todas as consultas parametrizadas. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const os = require('os');
const express = require('express');
const sql = require('mssql');
const { rtfToHtml } = require('./rtf');

// .env simples, sem dependencia extra
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^([^#=]+)=(.*)$/.exec(line.trim());
    if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim();
  }
} catch (_) { /* usa variaveis do ambiente */ }

const PORT = parseInt(process.env.PORT || '3100', 10);
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const poolPromise = new sql.ConnectionPool({
  server: process.env.DB_SERVER || 'localhost',
  database: process.env.DB_DATABASE || 'iLabor_Unilab',
  user: process.env.DB_USER || 'weblaudo',
  password: process.env.DB_PASSWORD || '',
  options: { encrypt: false, trustServerCertificate: true },
  pool: { max: 10, min: 0, idleTimeoutMillis: 30000 }
}).connect();

async function query(text, params) {
  const pool = await poolPromise;
  const req = pool.request();
  for (const [name, value] of Object.entries(params || {})) req.input(name, value);
  return (await req.query(text)).recordset;
}

// Token de sessao assinado (HMAC), validade 2h
function makeToken(payload) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 2 * 3600 * 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + sig;
}
function readToken(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  return payload.exp > Date.now() ? payload : null;
}

function geraHash(senha) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(senha, salt, 64);
  return salt.toString('base64') + ':' + hash.toString('base64');
}
function confereHash(senha, gravado) {
  try {
    const [salt, hash] = gravado.split(':');
    const calculado = crypto.scryptSync(senha, Buffer.from(salt, 'base64'), 64);
    return crypto.timingSafeEqual(calculado, Buffer.from(hash, 'base64'));
  } catch (_) { return false; }
}
async function gravaHash(tipo, identificacao, senha) {
  await query(`MERGE WebLaudo_SenhaHash AS alvo
    USING (SELECT @tipo AS Tipo, @id AS Identificacao) AS fonte
      ON alvo.Tipo = fonte.Tipo AND alvo.Identificacao = fonte.Identificacao
    WHEN MATCHED THEN UPDATE SET Hash = @hash, AtualizadoEm = SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT (Tipo, Identificacao, Hash) VALUES (@tipo, @id, @hash);`,
    { tipo, id: identificacao, hash: geraHash(senha) });
}

// PDF direto: usa o Edge ja instalado no Windows, sem dependencia nova.
// Se falhar, o laudo continua acessivel como pagina imprimivel.
function geraPdf(html) {
  return new Promise(resolve => {
    const base = path.join(os.tmpdir(), 'weblaudo-' + crypto.randomBytes(6).toString('hex'));
    const htmlPath = base + '.html', pdfPath = base + '.pdf';
    fs.writeFile(htmlPath, html, 'utf8', err => {
      if (err) return resolve(null);
      const edge = process.env.EDGE_PATH ||
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
      execFile(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + base + '-perfil', '--no-pdf-header-footer',
        '--print-to-pdf=' + pdfPath, 'file:///' + htmlPath.replace(/\\/g, '/')],
        { timeout: 30000 }, (err2, stdout, stderr) => { if (stderr) console.error('Edge:', stderr.slice(0, 500));
          fs.unlink(htmlPath, () => {});
          if (err2) { console.error('PDF direto falhou:', err2.message); return resolve(null); }
          fs.readFile(pdfPath, (err3, dados) => {
            fs.unlink(pdfPath, () => {});
            resolve(err3 ? null : dados);
          });
        });
    });
  });
}

function registraAcesso(tipo, identificacao, sucesso, ip) {
  query('INSERT INTO WebLaudo_Acesso (Tipo, Identificacao, Sucesso, IP) VALUES (@tipo, @id, @sucesso, @ip)',
    { tipo, id: identificacao, sucesso: sucesso ? 1 : 0, ip: ip || null })
    .catch(e => console.error('registro de acesso:', e.message));
}

const laudosTemporarios = new Map();
setInterval(() => {
  const agora = Date.now();
  for (const [chave, item] of laudosTemporarios) if (item.expira < agora) laudosTemporarios.delete(chave);
}, 60 * 1000).unref();

const app = express();
app.set('trust proxy', true); // IP real atras do proxy do IIS
app.use(express.json({ limit: '64kb' }));
app.disable('x-powered-by');

// Limite simples de tentativas de login por IP
const attempts = new Map();
function rateLimit(req, res, next) {
  const now = Date.now(), list = (attempts.get(req.ip) || []).filter(t => now - t < 10 * 60 * 1000);
  if (list.length >= 20) return res.status(429).json({ erro: 'Muitas tentativas. Aguarde alguns minutos.' });
  list.push(now); attempts.set(req.ip, list); next();
}

const LOGINS = {
  paciente:   { sql: 'SELECT ECO_ID AS id, Nome AS nome FROM Paciente WHERE Id_Paciente = @id AND SenhaWeb = @senha', sqlSemSenha: 'SELECT ECO_ID AS id, Nome AS nome FROM Paciente WHERE Id_Paciente = @id' },
  protocolo:  { sql: 'SELECT pt.ECO_ID AS id, pa.Nome AS nome FROM Protocolo pt JOIN Paciente pa ON pa.ECO_ID = pt.Paciente WHERE pt.Numero_Protocolo = @id AND pt.SenhaWeb = @senha', sqlSemSenha: 'SELECT pt.ECO_ID AS id, pa.Nome AS nome FROM Protocolo pt JOIN Paciente pa ON pa.ECO_ID = pt.Paciente WHERE pt.Numero_Protocolo = @id' },
  solicitante:{ sql: 'SELECT ECO_ID AS id, Nome AS nome FROM Medico WHERE LoginWeb = @id AND SenhaWeb = @senha', sqlSemSenha: 'SELECT ECO_ID AS id, Nome AS nome FROM Medico WHERE LoginWeb = @id' },
  convenio:   { sql: 'SELECT ECO_ID AS id, Nome AS nome FROM Convenio WHERE Codigo = @id AND SenhaWeb = @senha', sqlSemSenha: 'SELECT ECO_ID AS id, Nome AS nome FROM Convenio WHERE Codigo = @id' }
};

app.post('/api/login', rateLimit, async (req, res) => {
  const { tipo, identificacao, senha } = req.body || {};
  const cfg = LOGINS[tipo];
  if (!cfg || !identificacao || !senha) return res.status(400).json({ erro: 'Informe identificação e senha.' });
  try {
    const idTxt = String(identificacao).trim();
    // Se ja existe hash gravado, confere nele; senao, confere na SenhaWeb
    // atual e grava o hash para os proximos acessos.
    const gravado = await query(
      'SELECT Hash FROM WebLaudo_SenhaHash WHERE Tipo = @tipo AND Identificacao = @id',
      { tipo, id: idTxt }).catch(() => []);
    let rows;
    if (gravado.length && confereHash(String(senha), gravado[0].Hash)) {
      rows = await query(cfg.sqlSemSenha, { id: idTxt });
    } else {
      rows = await query(cfg.sql, { id: idTxt, senha: String(senha) });
      if (rows.length) await gravaHash(tipo, idTxt, String(senha)).catch(e => console.error(e));
    }
    registraAcesso(tipo, idTxt, rows.length > 0, req.ip);
    if (!rows.length) return res.status(401).json({ erro: 'Identificação ou senha inválidos.' });
    res.json({ token: makeToken({ tipo, id: rows[0].id }), nome: rows[0].nome, tipo });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro interno.' }); }
});

function auth(req, res, next) {
  const payload = readToken((req.headers.authorization || '').replace(/^Bearer /, ''));
  if (!payload) return res.status(401).json({ erro: 'Sessão expirada. Faça login novamente.' });
  req.session = payload; next();
}

// Filtro de protocolos conforme o tipo de acesso
function scope(session) {
  switch (session.tipo) {
    case 'paciente': return { where: 'pt.Paciente = @scopeId', params: { scopeId: session.id } };
    case 'protocolo': return { where: 'pt.ECO_ID = @scopeId', params: { scopeId: session.id } };
    case 'solicitante': return { where: 'pt.Medico = @scopeId', params: { scopeId: session.id } };
    case 'convenio': return { where: 'cv.ECO_ID = @scopeId', params: { scopeId: session.id } };
    default: return { where: '1 = 0', params: {} };
  }
}

app.get('/api/protocolos', auth, async (req, res) => {
  const s = scope(req.session);
  const params = { ...s.params };
  let extra = '';
  if (req.query.inicio) { extra += ' AND pt.Data_Entrada >= @inicio'; params.inicio = req.query.inicio; }
  if (req.query.fim) { extra += ' AND pt.Data_Entrada < DATEADD(day, 1, @fim)'; params.fim = req.query.fim; }
  const like = v => '%' + String(v).trim().replace(/[\\%_[]/g, '\\$&') + '%';
  if (req.query.protocolo) { extra += " AND pt.Numero_Protocolo LIKE @protocolo ESCAPE '\\'"; params.protocolo = like(req.query.protocolo); }
  const buscaPaciente = req.query.paciente && ['solicitante', 'convenio'].includes(req.session.tipo);
  if (buscaPaciente) {
    extra += " AND pa.Nome LIKE @paciente ESCAPE '\\'"; params.paciente = like(req.query.paciente);
  }
  // Paciente vê todos os protocolos dele, inclusive sem exame pronto.
  // Solicitante e convênio, sem busca por paciente/protocolo, só veem
  // protocolos com pelo menos um exame pronto; a busca por paciente ou
  // por protocolo também traz os com todos os exames em processamento.
  if (['solicitante', 'convenio'].includes(req.session.tipo) && !req.query.protocolo && !buscaPaciente) {
    extra += ` AND EXISTS (SELECT 1 FROM Protocolo_Procedimento pp2
                WHERE pp2.Protocolo = pt.ECO_ID
                  AND pp2.Status IN ('Liberado', 'Impresso', 'Entregue'))`;
  }
  // Sem filtro, solicitante e convênio veem os 10 últimos; paciente vê
  // todos. Com qualquer filtro preenchido, sem limite de quantidade.
  const filtrado = Boolean(req.query.protocolo || buscaPaciente || req.query.inicio || req.query.fim);
  const limite = (filtrado || req.session.tipo === 'paciente') ? '' : 'TOP (10) ';
  try {
    const rows = await query(`
      SELECT DISTINCT ${limite}pt.ECO_ID AS id, pt.Numero_Protocolo AS protocolo,
             pa.Nome AS paciente, pt.Data_Entrada AS dataEntrada
      FROM Protocolo pt
      JOIN Protocolo_Procedimento pp ON pp.Protocolo = pt.ECO_ID
      JOIN Paciente pa ON pa.ECO_ID = pt.Paciente
      LEFT JOIN Convenio_Plano cp ON cp.ECO_ID = pp.Convenio_Plano
      LEFT JOIN Convenio cv ON cv.ECO_ID = cp.Convenio
      WHERE ${s.where} ${extra}
      ORDER BY pt.Data_Entrada DESC, pt.ECO_ID DESC`, params);
    res.json(rows);
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro interno.' }); }
});

app.get('/api/protocolos/:id/exames', auth, async (req, res) => {
  const s = scope(req.session);
  try {
    const rows = await query(`
      SELECT pp.ECO_ID AS id, pr.Descricao AS exame, pp.Status AS status,
             pp.Data_Liberacao AS dataLiberacao
      FROM Protocolo pt
      JOIN Protocolo_Procedimento pp ON pp.Protocolo = pt.ECO_ID
      JOIN Paciente pa ON pa.ECO_ID = pt.Paciente
      LEFT JOIN Convenio_Plano cp ON cp.ECO_ID = pp.Convenio_Plano
      LEFT JOIN Convenio cv ON cv.ECO_ID = cp.Convenio
      JOIN Procedimento pr ON pr.ECO_ID = pp.Procedimento
      WHERE pt.ECO_ID = @protocoloId AND ${s.where}
        AND (pp.Visivel IS NULL OR pp.Visivel = 1)
      ORDER BY pr.Descricao`, { ...s.params, protocoloId: parseInt(req.params.id, 10) });
    res.json(rows);
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro interno.' }); }
});

// Gera o laudo em HTML a partir do RTF gravado e marca Impresso + auditoria
app.post('/api/exames/:id/laudo', auth, async (req, res) => {
  const s = scope(req.session);
  try {
    const rows = await query(`
      SELECT pp.ECO_ID AS id, pp.Laudo AS laudo, pp.Status AS status,
             pr.Descricao AS exame, pt.Numero_Protocolo AS protocolo,
             pa.Nome AS paciente, pa.Data_Nascimento AS nascimento,
             pa.Sexo AS sexo, pa.CPF AS cpf, pa.RG AS rg, pt.Idade AS idade,
             pt.Data_Entrada AS dataEntrada, md.Nome AS medico,
             cv.Nome AS convenio, pp.Data_Liberacao AS dataLiberacao,
             pp.Hora_Coleta AS horaColeta, us.Nome AS liberador, pt.ECO_ID AS protocoloId,
             pr.Setor AS setor, pr.Tubo AS tubo, pr.Amostra AS amostra,
             pr.Compartilha_Folha AS compartilhaFolha, pp.Liberador AS liberadorId, pl.QuebrarFolhaLaudo AS quebrarFolha,
             (SELECT TOP 1 cfg.Layout FROM UsuarioUsuariosConfigurationConfigurations ucfg
              JOIN Configuration cfg ON cfg.ECO_ID = ucfg.Configurations AND cfg.Tipo = 'ASSINATURA'
              WHERE ucfg.Usuarios = pp.Liberador) AS assinatura,
             un.Nome AS unidade
      FROM Protocolo pt
      JOIN Protocolo_Procedimento pp ON pp.Protocolo = pt.ECO_ID
      JOIN Paciente pa ON pa.ECO_ID = pt.Paciente
      LEFT JOIN Medico md ON md.ECO_ID = pt.Medico
      LEFT JOIN Convenio_Plano cp ON cp.ECO_ID = pp.Convenio_Plano
      LEFT JOIN Convenio cv ON cv.ECO_ID = cp.Convenio
      JOIN Procedimento pr ON pr.ECO_ID = pp.Procedimento
      OUTER APPLY (SELECT TOP 1 QuebrarFolhaLaudo FROM Procedimento_Laudo
                   WHERE Procedimento = pr.ECO_ID) pl
      LEFT JOIN Usuario us ON us.ECO_ID = pp.Liberador
      LEFT JOIN Unidade un ON un.ECO_ID = pt.Unidade
      WHERE pp.ECO_ID = @exameId AND ${s.where}`,
      { ...s.params, exameId: parseInt(req.params.id, 10) });
    if (!rows.length) return res.status(404).json({ erro: 'Exame não encontrado.' });
    const r = rows[0];
    if (!['Liberado', 'Impresso'].includes(r.status)) {
      return res.status(409).json({ erro: 'Exame ainda não liberado.' });
    }
    const exames = [r];
    for (const ex of exames) await marcarImpresso(ex.id, ex.status, req.session, req.ip);
    // LGPD: laudo nao vai para arquivo publico. Fica em memoria, atras de
    // token assinado de curta duracao, servido so para quem gerou.
    const chave = crypto.randomBytes(24).toString('base64url');
    const item = { html: paginaLaudo(r, exames), expira: Date.now() + 5 * 60 * 1000 };
    laudosTemporarios.set(chave, item);
    if (process.env.LAUDO_PDF === '1') item.pdf = await geraPdf(item.html).catch(() => null);
    res.json({ url: '/api/laudos/' + chave });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro interno.' }); }
});

// Auditoria propria do portal: tabela isolada, sem ECO_ID, para nao
// colidir com a alocacao de IDs do sistema atual. No sistema, so o
// Status do procedimento e alterado.
async function marcarImpresso(exameId, statusAtual, sessao, ip) {
  await query("UPDATE Protocolo_Procedimento SET Status = 'Impresso' WHERE ECO_ID = @id AND Status = 'Liberado'",
    { id: exameId });
  await query(`INSERT INTO WebLaudo_Auditoria (Protocolo_Procedimento, Acao, TipoAcesso, Identificacao, IP)
               VALUES (@id, @acao, @tipo, @identificacao, @ip)`,
    { id: exameId,
      acao: statusAtual === 'Impresso' ? 'Reimpressão' : 'Impressão',
      tipo: sessao ? sessao.tipo : null,
      identificacao: sessao ? String(sessao.id || '') : null,
      ip: ip || null })
    .catch(e => console.error('auditoria:', e.message));
}

const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmtData = v => v ? new Date(v).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '';
const fmtDataHora = v => v ? new Date(v).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) + ' ' +
  new Date(v).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) : '';

function blocoLaudo(r, exames) {
  exames = exames && exames.length ? exames : [r];
  const podeQuebrar = exames.length > 1 || exames.every(e => e.quebrarFolha !== false && e.quebrarFolha !== 0);
  const agora = new Date();
  const sexo = /Feminino/.test(r.sexo || '') ? 'Feminino' : /Masculino/.test(r.sexo || '') ? 'Masculino' : (r.sexo || '');
  const tipoIdade = /Bebe/.test(r.sexo || '') ? 'Meses' : /^RN/.test(r.sexo || '') ? 'Dias' : 'Anos';
  const coleta = r.horaColeta ? new Date(r.horaColeta) : null;
  const coletaTxt = coleta ? coleta.toLocaleDateString('pt-BR', { timeZone: 'UTC' }) + ' ' +
    coleta.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) : '';
  let assinatura = '';
  if (r.assinatura) {
    const bruto = String(r.assinatura).trim();
    if (bruto.startsWith('{\\rtf')) assinatura = rtfToHtml(bruto);
    else if (/^[A-Za-z0-9+/=\s]{200,}$/.test(bruto)) {
      const buf = Buffer.from(bruto.replace(/\s/g, ''), 'base64');
      const mime = buf[0] === 0x89 ? 'image/png' : buf[0] === 0xff ? 'image/jpeg' : null;
      if (mime) assinatura = '<img class="laudo-imagem" src="data:' + mime + ';base64,' + buf.toString('base64') + '">';
    }
  }
  return `<section class="laudo" data-pode-quebrar="${podeQuebrar ? '1' : '0'}">
<header class="cabecalho">
  <img src="/assets/laudo-logo.jpg" alt="Laboratório Hormonal">
  <div class="enderecos"><b>Matriz:</b> Nizo Jayme de Gusmão, nº 369 - Rio Verde - Goiás<br>
  <b>Unidade 1:</b> Av. 22 Qd 43 Lt 06, Bairro Popular - Rio Verde - Goiás<br>
  <b>Unidade 2:</b> Rua Gercino D'avila, 190 - Centro - Stº Antônio da Barra - Goiás</div>
  <div class="fones"><b>Fone:</b> (64) 3602-7300<br><b>Fone:</b> (64) 3612-1453<br><b>Fone:</b> (64) 99998-1478</div>
</header>
<div class="linha-convenio"><span>Convênio.: ${esc(r.convenio || '')}</span><span>${fmtData(r.dataEntrada)}</span></div>
<div class="dados">
  <div class="protocolo">Protocolo:<br><b>${esc(r.protocolo)}</b><br><span class="pagina-num"></span></div>
  Paciente:&nbsp;&nbsp;<b>${esc(r.paciente)}</b><br>
  Idade:&nbsp;&nbsp;<b>${esc(r.idade ?? '')} ${tipoIdade}</b>&nbsp;&nbsp;&nbsp;&nbsp;${fmtData(r.nascimento)}&nbsp;&nbsp;&nbsp;&nbsp;<b>${esc(sexo)}</b><br>
  CPF: ${esc(r.cpf || '')}&nbsp;&nbsp;&nbsp;&nbsp;RG: ${esc(r.rg || '')}<br>
  Unidade:&nbsp;&nbsp;${esc(r.unidade || '')}<br>
  <b>Solicitante:</b>${esc(r.medico || '')}<br>
  ${coletaTxt ? `<b>[DATA HORA COLETA: ${coletaTxt}]</b>` : ''}&nbsp;&nbsp;&nbsp;&nbsp;<b>Data Liberação: ${fmtData(r.dataLiberacao)}</b>
</div>
<div class="corpo">${exames.map((e, i) => '<span class="inicio-exame"></span>' + rtfToHtml(e.laudo) +
  (i < exames.length - 1
    ? `<br><br><span class="coleta-liberacao">[DATA HORA COLETA: ${fmtDataHora(e.horaColeta)}]&nbsp;&nbsp;&nbsp;&nbsp;Data Liberação: ${fmtDataHora(e.dataLiberacao)}</span><br>`
    : '')).join('<hr class="separador-exame">')}</div>
<footer class="rodape">
  <div class="qualidade">Emitido em: ${agora.toLocaleDateString('pt-BR')} ${agora.toLocaleTimeString('pt-BR')}<br>
  <img src="/assets/laudo-qualidade.gif" alt="Programas de controle de qualidade"></div>
  <div class="assinatura">Liberado e assinado<br>eletronicamente em ${fmtData(r.dataLiberacao)}<br>por:<br>${assinatura}</div>
</footer>
<div class="aviso">Estes resultados não são conclusivos. São exames complementares e, como tal, deverão ser avaliados pelo médico assistente para correlação com a clínica e decisão diagnóstica e/ou terapêutica.</div>
</section>`;
}

// Documento unico (um exame ou todos agrupados): uma so pagina HTML,
// um so script de paginacao e uma so tela de impressao/PDF.
function paginaLaudo(r, exames) {
  return documentoLaudos([{ r, exames: exames && exames.length ? exames : [r] }]);
}

function documentoLaudos(blocos) {
  const unico = blocos.length === 1 && blocos[0].exames && blocos[0].exames.length === 1;
  const titulo = unico ? blocos[0].r.exame + ' - ' + blocos[0].r.protocolo
    : (blocos[0] ? blocos[0].r.protocolo : '');
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Laudo ${esc(titulo)} - Laboratório Hormonal</title>
<style>
@page{size:A4;margin:12mm}
body{font-family:Arial,sans-serif;color:#000;margin:0;font-size:13px}
.cabecalho{display:flex;align-items:flex-start;gap:18px}
.cabecalho img{width:190px}
.enderecos{flex:1;text-align:center;font-size:11.5px;line-height:1.5;padding-top:8px}
.fones{font-size:11.5px;line-height:1.5;padding-top:8px;white-space:nowrap}
.linha-convenio{display:flex;justify-content:space-between;border-bottom:1.5px solid #000;padding:6px 0 3px;font-weight:700}
.dados{position:relative;padding:8px 0;line-height:1.65;border-bottom:1.5px solid #000}
.dados .protocolo{position:absolute;right:0;top:8px;text-align:right}
.dados .protocolo b{font-size:17px}
.corpo{font-family:"Courier New",monospace;font-size:12px;line-height:1.45;padding:14px 0;white-space:pre-wrap;overflow-wrap:anywhere;tab-size:6}
.laudo-imagem{max-width:100%;max-height:110px;display:block;margin:6px 0}
.corpo .laudo-linha{white-space:normal;width:100%;font-size:11.5px;display:flex;margin:0;padding:0}
.corpo .laudo-linha>div{flex:1 1 0}
.corpo .laudo-linha>div{min-width:52px;text-align:left}
.corpo .laudo-linha>div{white-space:pre-wrap;overflow-wrap:normal;word-break:normal}
.corpo b{display:contents}
.corpo .laudo-linha>div{font-size:12.5px}
.assinatura .laudo-imagem{margin:4px auto;max-height:80px}
.rodape{border-top:1.5px solid #000;padding-top:8px;display:grid;grid-template-columns:minmax(0,1fr) 240px;gap:24px;align-items:start}
.rodape .qualidade{min-width:0}.rodape .qualidade img{width:280px;max-width:100%}
.rodape .assinatura{text-align:center;font-weight:700}
.separador-exame{border:none;border-top:1px dashed #999;margin:18px 0}
.folha-pagina{display:flex;flex-direction:column;height:272mm;overflow:hidden;page-break-after:always;break-after:page}
.folha-pagina:last-child{page-break-after:auto;break-after:auto}
.folha-pagina .corpo{flex:1 1 auto;min-height:0;overflow:hidden}
.folha-pagina .rodape{margin-top:auto}
.aviso{border-top:1.5px solid #000;border-bottom:1.5px solid #000;margin-top:14px;padding:5px;text-align:center;font-weight:700;font-size:11.5px}
</style></head><body>
${blocos.map(b => blocoLaudo(b.r, b.exames)).join('\n')}
<script>window.addEventListener('load',function(){
  // Pagina cada bloco medindo a altura real: o rodape fica fixo no fim
  // de TODAS as folhas e o texto nunca passa por baixo dele.
  var blocos=[].slice.call(document.querySelectorAll('.laudo'));
  var folhas=[];
  function novaFolha(laudo){
    var folha=document.createElement('section'); folha.className='folha-pagina';
    ['.cabecalho','.linha-convenio','.dados'].forEach(function(sel){
      folha.appendChild(laudo.querySelector(sel).cloneNode(true));
    });
    var corpo=document.createElement('div'); corpo.className='corpo';
    corpo.style.overflow='visible'; folha.style.overflow='visible';
    folha.appendChild(corpo);
    folha.appendChild(laudo.querySelector('.rodape').cloneNode(true));
    folha.appendChild(laudo.querySelector('.aviso').cloneNode(true));
    document.body.appendChild(folha);
    folhas.push(folha);
    return corpo;
  }
  blocos.forEach(function(laudo){
    var podeQuebrar=laudo.getAttribute('data-pode-quebrar')==='1';
    var linhas=laudo.querySelector('.corpo').innerHTML.split(/<br\\s*\\/?>/i);
    laudo.style.display='none';
    var corpo=novaFolha(laudo);
    linhas.forEach(function(linha){
      var antes=corpo.innerHTML;
      corpo.innerHTML=antes+(antes?'<br>':'')+linha;
      var folha=corpo.parentNode;
      var inicio=linha.indexOf('inicio-exame')>=0;
      if(podeQuebrar && antes && (corpo.scrollHeight>corpo.clientHeight+1 || (inicio && corpo.scrollHeight>corpo.clientHeight-80))){
        corpo.innerHTML=antes;
        corpo=novaFolha(laudo);
        corpo.innerHTML=linha;
      }
    });
    if(!podeQuebrar){
      // Folha unica: reduz a fonte ate caber, sem quebrar a pagina.
      var folha=corpo.parentNode, tamanho=13;
      while(corpo.scrollHeight>corpo.clientHeight+1 && tamanho>7){
        tamanho-=0.5; corpo.style.fontSize=tamanho+'px';
      }
    }
  });
  folhas.forEach(function(f){f.style.overflow='hidden';f.querySelector('.corpo').style.overflow='hidden'});
  blocos.forEach(function(laudo){laudo.remove()});
  folhas.forEach(function(folha,i){
    var num=folha.querySelector('.pagina-num');
    if(num) num.textContent='Página: '+(i+1)+' de '+folhas.length;
  });
  setTimeout(function(){window.print()},1500)});<\/script>
</body></html>`;
}

// Baixar todos: agrupa os que compartilham folha (mesmo Setor, Tubo,
// Amostra, Liberador e Compartilha_Folha), depois os demais, num arquivo so.
app.post('/api/protocolos/:id/laudos-todos', auth, async (req, res) => {
  const s = scope(req.session);
  try {
    const rows = await query(`
      SELECT pp.ECO_ID AS id, pp.Laudo AS laudo, pp.Status AS status,
             pr.Descricao AS exame, pt.Numero_Protocolo AS protocolo,
             pa.Nome AS paciente, pa.Data_Nascimento AS nascimento,
             pa.Sexo AS sexo, pa.CPF AS cpf, pa.RG AS rg, pt.Idade AS idade,
             pt.Data_Entrada AS dataEntrada, md.Nome AS medico,
             cv.Nome AS convenio, pp.Data_Liberacao AS dataLiberacao,
             pp.Hora_Coleta AS horaColeta, pp.Liberador AS liberadorId,
             pr.Setor AS setor, pr.Tubo AS tubo, pr.Amostra AS amostra,
             pr.Compartilha_Folha AS compartilhaFolha,
             pl.QuebrarFolhaLaudo AS quebrarFolha,
             (SELECT TOP 1 cfg.Layout FROM UsuarioUsuariosConfigurationConfigurations ucfg
              JOIN Configuration cfg ON cfg.ECO_ID = ucfg.Configurations AND cfg.Tipo = 'ASSINATURA'
              WHERE ucfg.Usuarios = pp.Liberador) AS assinatura,
             un.Nome AS unidade
      FROM Protocolo pt
      JOIN Protocolo_Procedimento pp ON pp.Protocolo = pt.ECO_ID
      JOIN Paciente pa ON pa.ECO_ID = pt.Paciente
      LEFT JOIN Medico md ON md.ECO_ID = pt.Medico
      LEFT JOIN Convenio_Plano cp ON cp.ECO_ID = pp.Convenio_Plano
      LEFT JOIN Convenio cv ON cv.ECO_ID = cp.Convenio
      JOIN Procedimento pr ON pr.ECO_ID = pp.Procedimento
      OUTER APPLY (SELECT TOP 1 QuebrarFolhaLaudo FROM Procedimento_Laudo
                   WHERE Procedimento = pr.ECO_ID) pl
      LEFT JOIN Unidade un ON un.ECO_ID = pt.Unidade
      WHERE pt.ECO_ID = @protocoloId AND ${s.where}
        AND pp.Status IN ('Liberado','Impresso')
        AND (pp.Visivel IS NULL OR pp.Visivel = 1)
      ORDER BY pr.Descricao`,
      { ...s.params, protocoloId: parseInt(req.params.id, 10) });
    if (!rows.length) return res.status(404).json({ erro: 'Nenhum exame liberado.' });
    const grupos = [], usados = new Set();
    for (const r of rows) {
      if (usados.has(r.id)) continue;
      if (r.compartilhaFolha) {
        const grupo = rows.filter(x => x.compartilhaFolha &&
          String(x.setor ?? '') === String(r.setor ?? '') &&
          String(x.tubo ?? '') === String(r.tubo ?? '') &&
          String(x.amostra ?? '') === String(r.amostra ?? '') &&
          String(x.liberadorId ?? '') === String(r.liberadorId ?? ''));
        grupo.forEach(x => usados.add(x.id));
        grupos.push(grupo);
      } else { usados.add(r.id); grupos.push([r]); }
    }
    // Preenche a folha com o proximo grupo quando o liberador e o mesmo:
    // a assinatura do rodape vale para todos os exames da pagina.
    const blocos = [];
    for (const g of grupos) {
      const ultimo = blocos[blocos.length - 1];
      if (ultimo && String(ultimo[0].liberadorId ?? '') === String(g[0].liberadorId ?? '')) ultimo.push(...g);
      else blocos.push([...g]);
    }
    for (const r of rows) await marcarImpresso(r.id, r.status, req.session, req.ip);
    const html = documentoLaudos(blocos.map(g => ({ r: g[0], exames: g })));
    const chave = crypto.randomBytes(24).toString('base64url');
    const item = { html, expira: Date.now() + 5 * 60 * 1000 };
    laudosTemporarios.set(chave, item);
    if (process.env.LAUDO_PDF === '1') item.pdf = await geraPdf(item.html).catch(() => null);
    res.json({ url: '/api/laudos/' + chave });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro interno.' }); }
});

app.get('/api/laudos/:chave', (req, res) => {
  const item = laudosTemporarios.get(req.params.chave);
  if (!item || item.expira < Date.now()) {
    laudosTemporarios.delete(req.params.chave);
    return res.status(410).send('Laudo expirado. Gere novamente pelo portal.');
  }
  res.set('Cache-Control', 'no-store');
  if (item.pdf) {
    res.type('application/pdf');
    res.set('Content-Disposition', 'inline; filename="laudo.pdf"');
    return res.send(item.pdf);
  }
  res.type('html').send(item.html);
});

app.get('/api/saude', (req, res) => res.json({ ok: true }));
app.listen(PORT, () => console.log('WebLaudo API na porta ' + PORT));
