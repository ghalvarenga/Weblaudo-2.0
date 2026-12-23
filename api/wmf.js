'use strict';
/* Conversor WMF -> SVG minimo, para o grafico do laudo e a assinatura
   do liberador (ambos gravados como metafile no RTF). Cobre os registros
   comuns: linhas, retangulos, elipses, poligonos, texto e bitmap DIB. */
const cor = v => `rgb(${v & 0xff},${(v >> 8) & 0xff},${(v >> 16) & 0xff})`;
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function dibParaDataUri(buf, off) {
  try {
    const headerSize = buf.readUInt32LE(off);
    const bitCount = buf.readUInt16LE(off + 14);
    const colors = bitCount <= 8 ? (1 << bitCount) : 0;
    const fileSize = 14 + (buf.length - off);
    const bmp = Buffer.alloc(fileSize);
    bmp.write('BM', 0);
    bmp.writeUInt32LE(fileSize, 2);
    bmp.writeUInt32LE(14 + headerSize + colors * 4, 10);
    buf.copy(bmp, 14, off);
    return 'data:image/bmp;base64,' + bmp.toString('base64');
  } catch (_) { return null; }
}

function wmfToSvg(buf) {
  let off = 0;
  if (buf.length > 22 && buf.readUInt32LE(0) === 0x9ac6cdd7) off = 22; // placeable
  if (buf.length < off + 18) return null;
  off += 18;
  let winX = 0, winY = 0, winW = 1000, winH = 1000;
  const objetos = [], pilha = [], partes = [];
  let caneta = { cor: '#000', largura: 1, estilo: 0 };
  let pincel = { cor: '#fff', estilo: 1 };
  let fonte = { altura: 12 }, corTexto = '#000', atual = { x: 0, y: 0 };
  const linha = () => caneta.estilo === 5 ? 'stroke="none"' :
    `stroke="${caneta.cor}" stroke-width="${Math.max(1, caneta.largura)}" fill="none"`;
  const forma = () => `${pincel.estilo === 1 ? 'fill="none"' : `fill="${pincel.cor}"`} ` +
    (caneta.estilo === 5 ? 'stroke="none"' : `stroke="${caneta.cor}" stroke-width="${Math.max(1, caneta.largura)}"`);

  while (off + 6 <= buf.length) {
    const tamanho = buf.readUInt32LE(off) * 2;
    const func = buf.readUInt16LE(off + 4);
    if (tamanho < 6 || off + tamanho > buf.length + 2) break;
    const p = off + 6;
    const i16 = n => buf.readInt16LE(p + n * 2);
    if (func === 0x0000) break;
    else if (func === 0x020b) { winY = i16(0); winX = i16(1); }
    else if (func === 0x020c) { winH = i16(0); winW = i16(1); }
    else if (func === 0x02fa) objetos.push({ tipo: 'caneta', estilo: i16(0), largura: Math.abs(i16(1)) || 1, cor: cor(buf.readUInt32LE(p + 6)) });
    else if (func === 0x02fc) objetos.push({ tipo: 'pincel', estilo: i16(0), cor: cor(buf.readUInt32LE(p + 2)) });
    else if (func === 0x02fb) objetos.push({ tipo: 'fonte', altura: Math.abs(i16(0)) || 12 });
    else if (func === 0x012d) {
      const o = objetos[i16(0)];
      if (o) { if (o.tipo === 'caneta') caneta = o; else if (o.tipo === 'pincel') pincel = o; else fonte = o; }
    }
    else if (func === 0x01f0) objetos[i16(0)] = null;
    else if (func === 0x001e) pilha.push({ caneta, pincel, fonte, corTexto, atual: { ...atual } });
    else if (func === 0x0127) { const s = pilha.pop(); if (s) ({ caneta, pincel, fonte, corTexto, atual } = s); }
    else if (func === 0x0209) corTexto = cor(buf.readUInt32LE(p));
    else if (func === 0x0214) atual = { x: i16(1), y: i16(0) }; // MoveTo
    else if (func === 0x0213) { // LineTo
      const destino = { x: i16(1), y: i16(0) };
      partes.push(`<line x1="${atual.x}" y1="${atual.y}" x2="${destino.x}" y2="${destino.y}" ${linha()}/>`);
      atual = destino;
    }
    else if (func === 0x041b || func === 0x0418) { // Rectangle / Ellipse
      const [b, r, t, l] = [i16(0), i16(1), i16(2), i16(3)];
      partes.push(func === 0x041b
        ? `<rect x="${l}" y="${t}" width="${r - l}" height="${b - t}" ${forma()}/>`
        : `<ellipse cx="${(l + r) / 2}" cy="${(t + b) / 2}" rx="${Math.abs(r - l) / 2}" ry="${Math.abs(b - t) / 2}" ${forma()}/>`);
    }
    else if (func === 0x061c) { // RoundRect
      const [b, r, t, l] = [i16(2), i16(3), i16(4), i16(5)];
      partes.push(`<rect x="${l}" y="${t}" width="${r - l}" height="${b - t}" rx="${Math.abs(i16(1)) / 2}" ${forma()}/>`);
    }
    else if (func === 0x0324 || func === 0x0325) { // Polygon / Polyline
      const n = i16(0), pts = [];
      for (let k = 0; k < n; k++) pts.push(`${i16(1 + k * 2)},${i16(2 + k * 2)}`);
      partes.push(func === 0x0324 ? `<polygon points="${pts.join(' ')}" ${forma()}/>`
                                  : `<polyline points="${pts.join(' ')}" ${linha()}/>`);
    }
    else if (func === 0x0521) { // TextOut: count, texto, y, x
      const n = i16(0);
      const texto = buf.toString('latin1', p + 2, p + 2 + n);
      const y = buf.readInt16LE(p + 2 + ((n + 1) & ~1));
      const x = buf.readInt16LE(p + 4 + ((n + 1) & ~1));
      partes.push(`<text x="${x}" y="${y}" font-family="Arial" font-size="${fonte.altura}" fill="${corTexto}">${esc(texto)}</text>`);
    }
    else if (func === 0x0a32) { // ExtTextOut: y, x, count, options, [rect], texto
      const y = i16(0), x = i16(1), n = i16(2), opcoes = i16(3);
      const inicio = p + 8 + ((opcoes & 6) ? 8 : 0);
      const texto = buf.toString('latin1', inicio, inicio + n);
      partes.push(`<text x="${x}" y="${y}" font-family="Arial" font-size="${fonte.altura}" fill="${corTexto}">${esc(texto)}</text>`);
    }
    else if (func === 0x0f43 || func === 0x0940 || func === 0x0b41 || func === 0x0922) {
      // StretchDIBits / DIBBitBlt / StretchBlt: bitmap DIB no fim do registro
      const fim = off + tamanho;
      for (let q = p; q + 16 < fim; q += 2) {
        if (buf.readUInt32LE(q) === 40 && buf.readUInt16LE(q + 12) === 1) {
          const uri = dibParaDataUri(buf.subarray(0, fim), q);
          if (uri) partes.push(`<image href="${uri}" x="${winX}" y="${winY}" width="${winW}" height="${winH}" preserveAspectRatio="none"/>`);
          break;
        }
      }
    }
    off += tamanho;
  }
  if (!partes.length) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${winX} ${winY} ${winW} ${winH}" class="laudo-imagem" role="img">${partes.join('')}</svg>`;
}
module.exports = { wmfToSvg };
