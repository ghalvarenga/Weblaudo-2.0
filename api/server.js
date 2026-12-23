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
  if (req.query.todos !== '1') extra += " AND pp.Status IN ('Liberado', 'Impresso')";
  try {
    const rows = await query(`
      SELECT DISTINCT pt.ECO_ID AS id, pt.Numero_Protocolo AS protocolo,
             pa.Nome AS paciente, pt.Data_Entrada AS dataEntrada
      FROM Protocolo pt
      JOIN Protocolo_Procedimento pp ON pp.Protocolo = pt.ECO_ID
      JOIN Paciente pa ON pa.ECO_ID = pt.Paciente
      LEFT JOIN Convenio_Plano cp ON cp.ECO_ID = pp.Convenio_Plano
      LEFT JOIN Convenio cv ON cv.ECO_ID = cp.Convenio
      WHERE ${s.where} ${extra}
      ORDER BY pt.Data_Entrada DESC`, params);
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
             pp.Hora_Coleta AS horaColeta, us.Nome AS liberador,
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
      LEFT JOIN Usuario us ON us.ECO_ID = pp.Liberador
      LEFT JOIN Unidade un ON un.ECO_ID = pt.Unidade
      WHERE pp.ECO_ID = @exameId AND ${s.where}`,
      { ...s.params, exameId: parseInt(req.params.id, 10) });
    if (!rows.length) return res.status(404).json({ erro: 'Exame não encontrado.' });
    const r = rows[0];
    if (!['Liberado', 'Impresso'].includes(r.status)) {
      return res.status(409).json({ erro: 'Exame ainda não liberado.' });
    }
    await marcarImpresso(r.id, r.status);
    // LGPD: laudo nao vai para arquivo publico. Fica em memoria, atras de
    // token assinado de curta duracao, servido so para quem gerou.
    const chave = crypto.randomBytes(24).toString('base64url');
    const item = { html: paginaLaudo(r), expira: Date.now() + 5 * 60 * 1000 };
    laudosTemporarios.set(chave, item);
    if (process.env.LAUDO_PDF === '1') item.pdf = await geraPdf(item.html).catch(() => null);
    res.json({ url: '/api/laudos/' + chave });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro interno.' }); }
});

const AUDIT_USUARIO_WEBLAUDO = 46687566;
const AUDIT_EVENTO_STATUS = 46683076;

async function marcarImpresso(exameId, statusAtual) {
  const pool = await poolPromise;
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const req = new sql.Request(tx);
    req.input('id', exameId);
    await req.query("UPDATE Protocolo_Procedimento SET Status = 'Impresso' WHERE ECO_ID = @id AND Status = 'Liberado'");
    // Auditoria no mesmo padrao do portal atual: reserva 2 IDs na ECO_ID,
    // grava Auditoria + AuditoriaAcao + iLaborAuditoria + ECOModelRoot.
    const alloc = await req.query(
      'UPDATE ECO_ID SET BOLD_ID = BOLD_ID + 2 OUTPUT INSERTED.BOLD_ID AS ultimo');
    const ultimo = alloc.recordset[0].ultimo;
    const idAuditoria = ultimo - 1, idAcao = ultimo;
    req.input('idAuditoria', idAuditoria);
    req.input('idAcao', idAcao);
    req.input('usuario', AUDIT_USUARIO_WEBLAUDO);
    req.input('evento', AUDIT_EVENTO_STATUS);
    req.input('novoValor', statusAtual === 'Impresso' ? 'Reimpressão' : 'Impressão');
    await req.query(`INSERT INTO Auditoria (ECO_ID, ECO_TYPE, Data, Usuario)
                     VALUES (@idAuditoria, 52, GETDATE(), @usuario)`);
    await req.query(`INSERT INTO AuditoriaAcao (ECO_ID, ECO_TYPE, Campo, Motivo, OldID, NewID, NewValue, OldValue, Auditoria, AuditoriaEvento, ID, Formulario, Objeto)
                     VALUES (@idAcao, 36, 'Status', '', '', '', @novoValor, '', @idAuditoria, @evento, '', '', '')`);
    await req.query(`INSERT INTO iLaborAuditoria (ECO_ID, ECO_TYPE, Protocolo_Procedimento)
                     VALUES (@idAcao, 36, @id)`);
    await req.query(`INSERT INTO ECOModelRoot (ECO_ID, ECO_TYPE) VALUES (@idAuditoria, 52);
                     INSERT INTO ECOModelRoot (ECO_ID, ECO_TYPE) VALUES (@idAcao, 36)`);
    await tx.commit();
  } catch (e) { await tx.rollback(); throw e; }
}

const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmtData = v => v ? new Date(v).toLocaleDateString('pt-BR') : '';

function paginaLaudo(r) {
  const agora = new Date();
  const sexo = /Feminino/.test(r.sexo || '') ? 'Feminino' : /Masculino/.test(r.sexo || '') ? 'Masculino' : (r.sexo || '');
  const tipoIdade = /Bebe/.test(r.sexo || '') ? 'Meses' : /^RN/.test(r.sexo || '') ? 'Dias' : 'Anos';
  const coleta = r.horaColeta ? new Date(r.horaColeta) : null;
  const coletaTxt = coleta ? coleta.toLocaleDateString('pt-BR') + ' ' +
    coleta.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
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
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Laudo ${esc(r.protocolo)} - Laboratório Hormonal</title>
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
.corpo{font-family:"Courier New",monospace;font-size:14px;padding:14px 0;white-space:pre-wrap;tab-size:8}
.laudo-imagem{max-width:100%;display:block;margin:10px 0}
.assinatura .laudo-imagem{margin:4px auto;max-height:80px}
.rodape{margin-top:60px;border-top:1.5px solid #000;padding-top:8px;display:flex;gap:24px;align-items:flex-start}
.rodape .qualidade img{width:300px}
.rodape .assinatura{margin-left:auto;text-align:center;font-weight:700}
.aviso{border-top:1.5px solid #000;border-bottom:1.5px solid #000;margin-top:28px;padding:5px;text-align:center;font-weight:700;font-size:11.5px}
</style></head><body>
<header class="cabecalho">
  <img src="/assets/laudo-logo.jpg" alt="Laboratório Hormonal">
  <div class="enderecos"><b>Matriz:</b> Nizo Jayme de Gusmão, nº 369 - Rio Verde - Goiás<br>
  <b>Unidade 1:</b> Av. 22 Qd 43 Lt 06, Bairro Popular - Rio Verde - Goiás<br>
  <b>Unidade 2:</b> Rua Gercino D'avila, 190 - Centro - Stº Antônio da Barra - Goiás</div>
  <div class="fones"><b>Fone:</b> (64) 3602-7300<br><b>Fone:</b> (64) 3612-1453<br><b>Fone:</b> (64) 99998-1478</div>
</header>
<div class="linha-convenio"><span>Convênio.: ${esc(r.convenio || '')}</span><span>${fmtData(r.dataEntrada)}</span></div>
<div class="dados">
  <div class="protocolo">Protocolo:<br><b>${esc(r.protocolo)}</b><br>Página: 1 de 1</div>
  Paciente:&nbsp;&nbsp;<b>${esc(r.paciente)}</b><br>
  Idade:&nbsp;&nbsp;<b>${esc(r.idade ?? '')} ${tipoIdade}</b>&nbsp;&nbsp;&nbsp;&nbsp;${fmtData(r.nascimento)}&nbsp;&nbsp;&nbsp;&nbsp;<b>${esc(sexo)}</b><br>
  CPF: ${esc(r.cpf || '')}&nbsp;&nbsp;&nbsp;&nbsp;RG: ${esc(r.rg || '')}<br>
  Unidade:&nbsp;&nbsp;${esc(r.unidade || '')}<br>
  <b>Solicitante:</b>${esc(r.medico || '')}<br>
  ${coletaTxt ? `<b>[DATA HORA COLETA: ${coletaTxt}]</b>` : ''}&nbsp;&nbsp;&nbsp;&nbsp;<b>Data Liberação: ${fmtData(r.dataLiberacao)}</b>
</div>
<div class="corpo">${rtfToHtml(r.laudo)}</div>
<footer class="rodape">
  <div class="qualidade">Emitido em: ${agora.toLocaleDateString('pt-BR')} ${agora.toLocaleTimeString('pt-BR')}<br>
  <img src="/assets/laudo-qualidade.gif" alt="Programas de controle de qualidade"><br>
  <b>ACESSO DE LAUDOS PELA INTERNET:<br>www.laboratoriohormonal.com.br</b></div>
  <div class="assinatura">Liberado e assinado<br>eletronicamente em ${fmtData(r.dataLiberacao)}<br>por:<br>${assinatura}</div>
</footer>
<div class="aviso">Estes resultados não são conclusivos. São exames complementares e, como tal, deverão ser avaliados pelo médico assistente para correlação com a clínica e decisão diagnóstica e/ou terapêutica.</div>
<script>window.addEventListener('load',function(){setTimeout(function(){window.print()},300)});<\/script>
</body></html>`;
}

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
