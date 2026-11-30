/* ============================================================
   Conferência do "Pix copia e cola" (BR Code, padrão EMV do Banco Central)
   Antes de mostrar um QR Code ao cliente, o servidor confere:
   - estrutura e código verificador (CRC16) do código;
   - que é um Pix (br.gov.bcb.pix), em reais (986), no Brasil;
   - o valor (quando vem no código) igual ao da cobrança;
   - o nome do recebedor igual ao da sua conta Asaas.
   A imagem do QR Code é gerada aqui, a partir do código conferido,
   então a imagem e o copia e cola são sempre o mesmo Pix.
   ============================================================ */

const QRCode = require('qrcode')

// CRC16-CCITT (polinômio 0x1021, inicial 0xFFFF), exigido pelo BR Code
function crc16(texto) {
  let crc = 0xffff
  for (const byte of Buffer.from(texto, 'utf8')) {
    crc ^= byte << 8
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

// Lê os campos ID(2) + tamanho(2) + valor
function lerCampos(texto) {
  const campos = {}
  let i = 0
  while (i < texto.length) {
    const id = texto.slice(i, i + 2)
    const tam = Number(texto.slice(i + 2, i + 4))
    if (!/^\d{2}$/.test(id) || !Number.isInteger(tam) || i + 4 + tam > texto.length) return null
    campos[id] = texto.slice(i + 4, i + 4 + tam)
    i += 4 + tam
  }
  return campos
}

// Nome como aparece no BR Code (maiúsculo, sem acento, sem símbolos)
function normalizarNome(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
}

/*
  Confere o código. Devolve { recebedor, cidade, valor } ou lança erro com o motivo.
  valorEsperado: valor da cobrança (confere se o código trouxer valor fixo).
*/
function conferirPayload(payload, valorEsperado) {
  const p = String(payload || '')
  if (p.length < 50 || p.length > 512 || !/^[\x20-\x7e]+$/.test(p)) throw new Error('código Pix com formato inválido')
  if (!/6304[0-9A-F]{4}$/.test(p)) throw new Error('código Pix sem código verificador')
  if (crc16(p.slice(0, -4)) !== p.slice(-4)) throw new Error('código verificador do Pix não confere')
  const c = lerCampos(p)
  if (!c) throw new Error('estrutura do código Pix inválida')
  if (c['00'] !== '01') throw new Error('versão do código Pix inválida')
  const conta = c['26'] && lerCampos(c['26'])
  if (!conta || String(conta['00'] || '').toLowerCase() !== 'br.gov.bcb.pix') throw new Error('o código não é um Pix')
  if (!conta['01'] && !conta['25']) throw new Error('código Pix sem chave ou endereço de cobrança')
  if (c['53'] !== '986') throw new Error('moeda do Pix não é real')
  if (c['58'] !== 'BR') throw new Error('país do Pix inválido')
  if (!c['59']) throw new Error('código Pix sem nome do recebedor')
  if (c['54'] !== undefined && valorEsperado !== undefined) {
    if (Math.abs(Number(c['54']) - Number(valorEsperado)) > 0.001) throw new Error(`valor do Pix (${c['54']}) diferente da cobrança (${valorEsperado})`)
  }
  return { recebedor: c['59'].trim(), cidade: (c['60'] || '').trim(), valor: c['54'] !== undefined ? Number(c['54']) : null }
}

// Compara o recebedor do código com o nome esperado (o BR Code limita o nome a 25 caracteres)
function mesmoRecebedor(a, b) {
  const x = normalizarNome(a), y = normalizarNome(b)
  if (!x || !y) return false
  return x === y || (x.length >= 10 && y.startsWith(x)) || (y.length >= 10 && x.startsWith(y))
}

// Gera a imagem PNG (base64) do QR Code a partir do código já conferido
async function imagemQr(payload) {
  const url = await QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 2, width: 320 })
  return url.replace(/^data:image\/png;base64,/, '')
}

module.exports = { crc16, lerCampos, conferirPayload, mesmoRecebedor, normalizarNome, imagemQr }
