/* ============================================================
   (Copiado do LeandroLoc) Leitura de arquivo Word (.docx) sem bibliotecas externas
   O .docx é um ZIP; o texto fica em word/document.xml.
   lerParagrafos(buffer) -> [{ texto, estilo, negrito, tabela }]
   ============================================================ */

const zlib = require('zlib')
const { HttpError } = require('./crud')

const MAX_XML = 25 * 1024 * 1024

// Acha e descompacta um arquivo de dentro do ZIP
function arquivoDoZip(buf, nome) {
  let fim = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { fim = i; break }
  }
  if (fim < 0) throw new HttpError(400, 'Arquivo .docx inválido ou corrompido.')
  const total = buf.readUInt16LE(fim + 10)
  let p = buf.readUInt32LE(fim + 16)
  for (let n = 0; n < total && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break
    const metodo = buf.readUInt16LE(p + 10)
    const tamanho = buf.readUInt32LE(p + 20)
    const lenNome = buf.readUInt16LE(p + 28), lenExtra = buf.readUInt16LE(p + 30), lenCom = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const atual = buf.slice(p + 46, p + 46 + lenNome).toString('utf8')
    if (atual === nome) {
      if (buf.readUInt32LE(local) !== 0x04034b50) throw new HttpError(400, 'Arquivo .docx inválido ou corrompido.')
      const ini = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
      const dados = buf.slice(ini, ini + tamanho)
      if (metodo === 0) return dados
      if (metodo === 8) return zlib.inflateRawSync(dados, { maxOutputLength: MAX_XML })
      throw new HttpError(400, 'Este .docx usa uma compactação não suportada. Salve de novo no Word e tente outra vez.')
    }
    p += 46 + lenNome + lenExtra + lenCom
  }
  return null
}

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decodificar = s => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
  return ENTIDADES[e] ?? m
})

function lerParagrafos(buf) {
  if (!buf || buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new HttpError(400, 'Envie um arquivo Word no formato .docx (o formato antigo .doc não é aceito: abra no Word e use "Salvar como" .docx).')
  }
  const xml = arquivoDoZip(buf, 'word/document.xml')
  if (!xml) throw new HttpError(400, 'Não encontramos o texto dentro do .docx.')
  const doc = xml.toString('utf8')
  const corpo = doc.slice(doc.indexOf('<w:body'))
  const paragrafos = []
  // Cada <w:p> é um parágrafo; dentro de tabela marcamos para juntar as células
  const reP = /<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g
  let m
  const tabelas = []
  const reTbl = /<w:tbl>[\s\S]*?<\/w:tbl>/g
  let t
  while ((t = reTbl.exec(corpo))) tabelas.push([t.index, t.index + t[0].length])
  while ((m = reP.exec(corpo))) {
    const p = m[0]
    const estilo = (/<w:pStyle w:val="([^"]+)"/.exec(p) || [])[1] || ''
    let texto = '', todoNegrito = true, temTexto = false
    const reR = /<w:r[ >][\s\S]*?<\/w:r>/g
    let r
    while ((r = reR.exec(p))) {
      const run = r[0]
      const rPr = (/<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run) || [''])[0]
      const negrito = /<w:b\/>|<w:b w:val="(1|true|on)"\/>/.test(rPr)
      let parte = ''
      const reT = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g
      let x
      while ((x = reT.exec(run))) {
        if (x[0].startsWith('<w:tab')) parte += ' '
        else if (x[0].startsWith('<w:br') || x[0].startsWith('<w:cr')) parte += '\n'
        else parte += decodificar(x[1])
      }
      if (!parte) continue
      if (parte.trim()) { temTexto = true; if (!negrito) todoNegrito = false }
      texto += negrito && parte.trim() ? parte.replace(/^(\s*)(.*?)(\s*)$/s, (_, a, b, c) => `${a}**${b}**${c}`) : parte
    }
    texto = texto.replace(/\*\*(\s*)\*\*/g, '$1').replace(/[  ]+/g, ' ').trim()
    const naTabela = tabelas.some(([a, b]) => m.index > a && m.index < b)
    paragrafos.push({ texto, estilo, negrito: temTexto && todoNegrito, tabela: naTabela })
  }
  return paragrafos
}

module.exports = { lerParagrafos }
