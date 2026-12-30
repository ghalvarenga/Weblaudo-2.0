'use strict';
const { wmfToSvg } = require('./wmf');
/* Conversor RTF -> HTML simples, suficiente para o laudo gravado em
   Protocolo_Procedimento.Laudo (WPTools): paragrafos, negrito, italico,
   tabelas basicas e campos MERGEFIELD ja resolvidos. */
function rtfToHtml(rtf) {
  if (!rtf) return '';
  // Imagens embutidas (grafico do resultado, assinatura): \pict com hex PNG/JPEG
  const imagens = [];
  rtf = rtf.replace(/\{\\pict[\s\S]*?(?:\}|$)/g, bloco => {
    const hex = bloco.replace(/\\[a-zA-Z]+-?\d* ?/g, '').replace(/[^0-9a-fA-F]/g, '');
    if (hex.length < 200) return '';
    const buf = Buffer.from(hex, 'hex');
    let mime = null;
    if (buf[0] === 0x89 && buf[1] === 0x50) mime = 'image/png';
    else if (buf[0] === 0xff && buf[1] === 0xd8) mime = 'image/jpeg';
    else if (buf[0] === 0x47 && buf[1] === 0x49) mime = 'image/gif';
    if (!mime) {
      const svg = wmfToSvg(buf);
      if (!svg) return '';
      const gw = /\\picwgoal(\d+)/.exec(bloco), gh = /\\pichgoal(\d+)/.exec(bloco);
      imagens.push(gw ? svg.replace('class="laudo-imagem"', `class="laudo-imagem" style="width:${Math.min(520, Math.round(gw[1] / 15))}px;height:${Math.min(90, Math.round((gh ? gh[1] : gw[1]) / 15))}px"`) : svg);
      return '\u0001IMG' + (imagens.length - 1) + '\u0002';
    }
    imagens.push('<img class="laudo-imagem" src="data:' + mime + ';base64,' + buf.toString('base64') + '">');
    return '\u0001IMG' + (imagens.length - 1) + '\u0002';
  });
  const fontes = {};
  for (const m of rtf.matchAll(/\\f(\d+)[^;{}]*?([A-Za-z][A-Za-z ]*);/g)) fontes[m[1]] = m[2].trim();
  const simbolo = { m: 'µ', a: 'α', b: 'β', g: 'γ', d: 'δ', e: 'ε', l: 'λ', p: 'π', s: 'σ', t: 'τ', w: 'ω' };
  let i = 0, out = [], stack = [], bold = false, italic = false, skip = 0, fonte = null, celulas = [], marcador = -1;
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function push(text) {
    if (skip || !text) return;
    if (/symbol/i.test(fontes[fonte] || '')) text = [...text].map(c => simbolo[c] || c).join('');
    out.push(esc(text));
  }
  while (i < rtf.length) {
    const c = rtf[i];
    if (c === '{') { stack.push({ bold, italic, skip, fonte }); i++; continue; }
    if (c === '}') { const s = stack.pop() || {}; bold = s.bold; italic = s.italic; skip = s.skip || 0; fonte = s.fonte; i++; continue; }
    if (c === '\\') {
      const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(i, i + 40));
      if (m) {
        const word = m[1], arg = m[2] ? parseInt(m[2], 10) : null;
        i += m[0].length;
        if (['fonttbl', 'colortbl', 'stylesheet', 'info', 'fldinst', 'wpfldparam', 'generator', 'pict', 'shppict', 'nonshppict'].includes(word)) skip = stack.length + 1;
        else if (word === 'u' && arg !== null) { push(String.fromCharCode(arg < 0 ? arg + 65536 : arg)); if (rtf[i] && !'{} \\\\'.includes(rtf[i])) i++; }
        else if (word === 'par' || word === 'line') { if (!skip) out.push('<br>'); }
        else if (word === 'f' && arg !== null) fonte = String(arg);
        else if (word === 'tab') push('\t');
        else if (word === 'b') { const v = arg !== 0; if (!skip && v !== bold) out.push(v ? '<b>' : '</b>'); bold = v; }
        else if (word === 'i') { const v = arg !== 0; if (!skip && v !== italic) out.push(v ? '<i>' : '</i>'); italic = v; }
        else if (word === 'cell') { if (!skip) out.push('</div><div>'); }
        else if (word === 'row') {
          if (!skip) {
            out.push('</div></div>');
            const total = celulas[celulas.length - 1] || 1;
            let ant = 0;
            const cols = celulas.map(x => { const w = ((x - ant) / total * 100).toFixed(1); ant = x; return w + '%'; }).join(' ');
            if (marcador >= 0) out[marcador] = '<div class="laudo-linha" data-cols="' + cols + '"><div>';
            marcador = -1;
          }
        }
        else if (word === 'trowd') { celulas = []; if (!skip) { marcador = out.length; out.push(''); } }
        else if (word === 'intbl') {
          // Linhas de continuacao do RTF nao repetem \trowd: reutilizam as
          // larguras (\cellx) da linha anterior. Sem abrir a linha aqui, as
          // celulas caem fora do flex e desalinham (ex.: leucograma).
          if (!skip && marcador < 0 && celulas.length) { marcador = out.length; out.push(''); }
        }
        else if (word === 'cellx' && arg) celulas.push(arg);
        continue;
      }
      const hex = /^\\'([0-9a-fA-F]{2})/.exec(rtf.slice(i, i + 4));
      if (hex) { push(String.fromCharCode(parseInt(hex[1], 16))); i += 4; continue; }
      i += 2; continue;
    }
    if (c === '\r' || c === '\n') { i++; continue; }
    let j = i;
    while (j < rtf.length && !'{}\\'.includes(rtf[j])) j++;
    push(rtf.slice(i, j));
    i = j;
  }
  let html = out.join('').replace(/<div>(?:\s|&nbsp;)+/g, '<div>');
  html = html.split('<div class="laudo-linha" data-cols="').map((parte, i) => {
    if (!i) return parte;
    const fimCols = parte.indexOf('">');
    const larguras = parte.slice(0, fimCols).split(' ');
    let resto = parte.slice(fimCols + 2);
    let idx = 0;
    resto = resto.replace(/<div>/g, m => {
      if (idx >= larguras.length) return m;
      const w = larguras[idx++];
      return `<div style="flex:0 0 ${w};width:${w}">`;
    });
    return '<div class="laudo-linha">' + resto;
  }).join('');
  html = html.replace(/(<div style="flex:0 0 [\d.]+%;width:[\d.]+%">)<\/div>(<div style="flex:0 0 [\d.]+%;width:[\d.]+%">)Refer\u00eancia<\/div>/g,
    (m, terceira, quarta) => terceira.replace('">', ';text-align:right">') + 'Refer\u00eancia</div>' + quarta + '</div>');
  html = html.replace(/([^>])<div class="laudo-linha">/g, '$1<br><div class="laudo-linha">');
  html = html.replace(/\(DE ACORDO COM IDADE E SEXO DO PACIENTE\)/g,
    '<span style="font-size:85%">(IDADE E SEXO)</span>');
  html = html.replace(/<b>(<div class="laudo-linha">)/g, '$1');
  html = html.replace(/(\u0001IMG\d+\u0002)\t+/g, '$1\t\t\t\t\t');
  html = html.replace(/\t(<b>VALORES DE REFERÊNCIA<\/b>)/g, '\t\t\t$1');
  html = html.replace(/mm3/g, 'mm\u00b3');
  html = html.replace(/([\d.,]+)\s*-\s*([\d.,]+)%\s{2,}([\d.,]+)\s*-\s+([\d.,]+)\/mm\u00b3/g,
    '<span style="display:inline-block;width:42%">$1 - $2%</span><span style="display:inline-block;width:58%">$3 - $4/mm\u00b3</span>');
  return html.replace(/<div>(?:\s|<\/?b>|<\/?i>)*<\/div><\/div>/g, '</div>').replace(/(<br>\s*){3,}/g, '<br><br>')
    .replace(/\u0001IMG(\d+)\u0002/g, (m, n) => imagens[Number(n)] || '');
}
module.exports = { rtfToHtml };
