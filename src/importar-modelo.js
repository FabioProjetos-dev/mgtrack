/* ============================================================
   Importar modelo de contrato (.docx) — copiado do LeandroLoc
   Converte o Word para o formato do modelo (# título, ## cláusulas, **negrito**)
   e troca por campos do sistema o que reconhecer: nomes das partes (contratada e contratante), CPF/CNPJ,
   dados do veículo, valores, datas, lacunas "_____" e a área de assinaturas.
   É uma conversão por regras: o administrador confere antes de salvar.
   ============================================================ */

const { lerParagrafos } = require('./docx')

const ORDINAL = '(?:\\d+\\s*[ªºa°.]?|(?:D[ÉE]CIMA|VIG[ÉE]SIMA|TRIG[ÉE]SIMA)(?:\\s*[-–]?\\s*(?:PRIMEIRA|SEGUNDA|TERCEIRA|QUARTA|QUINTA|SEXTA|S[ÉE]TIMA|OITAVA|NONA))?|PRIMEIRA|SEGUNDA|TERCEIRA|QUARTA|QUINTA|SEXTA|S[ÉE]TIMA|OITAVA|NONA|[IVXL]+)'
const RE_CLAUSULA = new RegExp('^CL[ÁA]USULA\\s+' + ORDINAL + '\\b\\s*[-–—:.]?\\s*', 'i')
const RE_LOCADORA = /CONTRATAD|LOCADOR|PRESTADOR|PROPRIET[ÁA]RI|PROMITENTE[\s-]+VENDEDOR|VENDEDOR/gi
const RE_LOCATARIO = /CONTRATANTE|LOCAT[ÁA]RI|CLIENTE|PROMITENTE[\s-]+COMPRADOR|PROMISS[ÁA]RI|COMPRADOR/gi
// Lacunas para preencher: ______  ......  [NOME]  (___)  XXXX
const LACUNA = '(?:_{3,}|\\.{5,}|…{2,}|\\[[^\\]\\n]{1,60}\\]|\\(\\s*_{2,}\\s*\\)|X{4,})'

const semNegrito = s => s.replace(/\*\*/g, '')
// Texto logo antes da posição, só até o separador anterior: "RG nº ___" não enxerga o "CPF" de antes
function rotuloAntes(t, idx, max = 60) {
  const s = t.slice(Math.max(0, idx - max), idx)
  let corte = Math.max(s.lastIndexOf(','), s.lastIndexOf(';'), s.lastIndexOf('}}') + 1, s.lastIndexOf('. '), s.lastIndexOf('('))
  // Também corta numa data ou lacuna anterior ("início em 10/11/2026 e término em ___")
  const re = /\d{2}\/\d{2}\/\d{4}|_{3,}|\]/g
  let m
  while ((m = re.exec(s))) corte = Math.max(corte, m.index + m[0].length - 1)
  return s.slice(corte + 1).toLowerCase()
}
const proporcaoMaiusculas = s => { const l = s.replace(/[^A-Za-zÀ-ú]/g, ''); return l ? l.replace(/[^A-ZÀ-Ý]/g, '').length / l.length : 0 }

// Parte (contratada/contratante) que está sendo descrita antes da posição idx
function parteAntes(texto, idx, padrao) {
  const trecho = texto.slice(0, idx)
  const ult = re => { let u = -1, m; re.lastIndex = 0; while ((m = re.exec(trecho))) u = m.index; return u }
  const a = ult(RE_LOCADORA), b = ult(RE_LOCATARIO)
  if (a < 0 && b < 0) return padrao
  return a > b ? 'contratada' : 'contratante'
}

function converter(buf) {
  const paragrafos = lerParagrafos(buf)
  const trocas = []
  const anotar = (de, para) => { if (trocas.length < 300) trocas.push({ de: String(de).trim().slice(0, 80), para }) }

  /* ---- 1. Estrutura: título, cláusulas e parágrafos ---- */
  const blocos = []
  let titulo = null
  for (let i = 0; i < paragrafos.length; i++) {
    const p = paragrafos[i]
    if (!p.texto) continue
    const plano = semNegrito(p.texto).trim()
    const ehTitulo = /title|t[ií]tulo|ttulo/i.test(p.estilo) || (/heading1|ttulo1/i.test(p.estilo))
    if (!titulo && plano.length < 160 && /CONTRATO/i.test(plano) && (ehTitulo || proporcaoMaiusculas(plano) > 0.7 || p.negrito)) {
      titulo = plano
      blocos.push({ tipo: 'titulo', texto: plano })
      continue
    }
    const curto = plano.length < 130 && !/_{3}/.test(plano)
    const ehSecao = curto && (/heading|ttulo|t[ií]tulo/i.test(p.estilo) || RE_CLAUSULA.test(plano) ||
      (proporcaoMaiusculas(plano) > 0.8 && plano.length < 90 && /[A-Za-zÀ-ú]{3}/.test(plano) && !/[.:]$/.test(plano) && !RE_LOCATARIO.test(plano.replace(/^(LOCAT|LOCAD)\w*\s*$/i, ''))))
    RE_LOCATARIO.lastIndex = 0
    if (ehSecao && !/^(CONTRATAD|CONTRATANTE|LOCADOR|LOCAT|TESTEMUNHA)/i.test(plano)) {
      let h = plano
      if (RE_CLAUSULA.test(h)) {
        const resto = h.replace(RE_CLAUSULA, '').trim()
        anotar(h.slice(0, h.length - resto.length), 'Cláusula {{clausula}}')
        h = 'Cláusula {{clausula}}' + (resto ? ' — ' + resto : '')
      }
      blocos.push({ tipo: 'secao', texto: h })
      continue
    }
    // Linhas de uma mesma tabela ficam juntas num bloco
    const anterior = blocos[blocos.length - 1]
    if (p.tabela && anterior?.tabela) anterior.texto += '\n' + p.texto
    else blocos.push({ tipo: 'par', texto: p.texto, tabela: p.tabela })
  }

  /* ---- 2. Título com o número do contrato ---- */
  if (!titulo) {
    blocos.unshift({ tipo: 'titulo', texto: 'CONTRATO DE PRESTAÇÃO DE SERVIÇOS Nº {{contrato.numero}}' })
    anotar('(sem título)', '# CONTRATO DE PRESTAÇÃO DE SERVIÇOS Nº {{contrato.numero}}')
  } else {
    const b = blocos.find(x => x.tipo === 'titulo')
    const comNumero = b.texto.replace(/\bN\s*[º°o.]\s*(?:\d+|_+|X+|\.{2,})?/i, 'Nº {{contrato.numero}}')
    b.texto = comNumero !== b.texto ? comNumero : b.texto + ' Nº {{contrato.numero}}'
    anotar('título', 'Nº {{contrato.numero}}')
  }

  /* ---- 2b. Área de assinaturas: tira as linhas de assinar do Word e põe a do sistema ---- */
  const ehLinhaAssinatura = s => {
    const p = semNegrito(s).trim()
    return p.length <= 120 && (/^[_.\s-]{4,}$/.test(p) || /^_{4,}/.test(p) || /^(contratad|contratante|locador|locat|testemunha|nome\s*:|cpf\s*:?|rg\s*:?|assinatura|promitente|comprador|vendedor)/i.test(p) ||
      p.split('\n').every(l => /^[_.\s-]{4,}$|^(contratad|contratante|locador|locat|testemunha|nome|cpf|rg)/i.test(l.trim()) || !l.trim()))
  }
  let corte = blocos.length
  while (corte > 1 && blocos[corte - 1].tipo !== 'titulo' && (blocos[corte - 1].tipo === 'par' || /^TESTEMUNHA/i.test(blocos[corte - 1].texto)) && ehLinhaAssinatura(blocos[corte - 1].texto)) corte--
  if (corte < blocos.length) anotar(`${blocos.length - corte} linha(s) de assinatura do Word`, '{{assinaturas}}')
  blocos.splice(corte)
  if (!blocos.some(b => /\{\{\s*assinaturas\s*\}\}/.test(b.texto))) {
    if (corte === blocos.length && !trocas.some(x => x.para === '{{assinaturas}}')) anotar('(final do contrato)', '{{assinaturas}}')
    blocos.push({ tipo: 'par', texto: '{{assinaturas}}' })
  }

  /* ---- 3. Trocas dentro do texto ---- */
  const usados = new Set()
  let parteAtual = null
  for (const b of blocos) {
    if (b.tipo !== 'par') continue
    let t = b.texto
    const parte = idx => parteAntes(t, idx, parteAtual)

    // Nome logo depois de "CONTRATADA:" / "CONTRATANTE:" (ou LOCADORA / LOCATÁRIO)
    t = t.replace(/^((?:\*\*)?\s*(CONTRATAD[AO](?:\(A\))?|CONTRATANTE|LOCADOR[A]?(?:\(A\))?|LOCAT[ÁA]RI[OA](?:\(A\))?|PROMITENTE[\s-]+(?:VENDEDOR|COMPRADOR)[A]?(?:\(A\))?)\s*(?:\*\*)?\s*[:\-–]\s*(?:\*\*)?\s*)([^,;\n{]{2,120}?)(\s*(?:\*\*)?\s*(?:[,;]|$))/i, (m, ini, rot, nome, fim) => {
      const quem = /CONTRATANTE|LOCAT|COMPRADOR/i.test(rot) ? 'contratante' : 'contratada'
      anotar(semNegrito(nome), `{{${quem}.nome}}`)
      return `${ini}{{${quem}.nome}}${fim}`
    })

    // CNPJ e CPF
    t = t.replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, m => { anotar(m, '{{contratada.documento}}'); return '{{contratada.documento}}' })
    t = t.replace(/\b\d{3}\.?\d{3}\.?\d{3}-\d{2}\b|\b\d{3}\.\d{3}\.\d{3}\.?\d{2}\b/g, (m, idx) => {
      const v = parte(idx) === 'contratada' ? '{{contratada.documento}}' : '{{contratante.cpf}}'
      anotar(m, v); return v
    })

    // Valores em R$ (com o valor por extenso entre parênteses, se houver)
    t = t.replace(/R\$\s*(?:\d{1,3}(?:\.\d{3})*|\d+),\d{2}(\s*\([^()\n]{3,160}\))?/g, (m, extenso, idx) => {
      const ctx = t.slice(Math.max(0, idx - 160), idx).toLowerCase()
      let campo = null
      if (/instala[çc][ãa]o|ades[ãa]o/.test(ctx)) campo = 'taxa_instalacao'
      else if (!usados.has('valor') && /semana|semanal|mensal|m[êe]s|anual|di[áa]ri|quinzen|mensalidade|loca[çc][ãa]o|parcela|valor/.test(ctx)) campo = 'valor'
      if (!campo || (campo !== 'valor' && usados.has(campo))) return m
      usados.add(campo)
      const v = `{{contrato.${campo}}}` + (extenso ? ` ({{contrato.${campo}_extenso}})` : '')
      anotar(m, v); return v
    })

    // Veículo
    t = t.replace(/\b[A-Z]{3}-?\d[A-Z0-9]\d{2}\b/g, m => { anotar(m, '{{veiculo.placa}}'); return '{{veiculo.placa}}' })
    t = t.replace(/(renavam\W{0,15})(\d{9,11})/gi, (m, a, v) => { anotar(v, '{{veiculo.renavam}}'); return a + '{{veiculo.renavam}}' })
    t = t.replace(/(chassi\W{0,15})([A-HJ-NPR-Z0-9]{17})/gi, (m, a, v) => { anotar(v, '{{veiculo.chassi}}'); return a + '{{veiculo.chassi}}' })

    if (/\{\{veiculo\.placa\}\}/.test(t)) {
      t = t.replace(/(\bmodelo\s*:?\s+)([A-ZÀ-Ú0-9][^,;\n{]{1,30}?)(?=\s*[,;])/i, (m, a, v) => { anotar(v, '{{veiculo.descricao}}'); return a + '{{veiculo.descricao}}' })
    }

    // Datas dd/mm/aaaa com sentido claro
    t = t.replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, (m, idx) => {
      const ctx = rotuloAntes(t, idx, 70)
      const campo = /in[íi]ci|a partir|vig[êe]ncia|celebrad|retirad/.test(ctx) ? 'data_inicio' : /t[ée]rmino|fim|final|encerr|at[ée]\s*$/.test(ctx) ? 'data_fim' : null
      if (!campo) return m
      anotar(m, `{{contrato.${campo}}}`); return `{{contrato.${campo}}}`
    })

    // Lacunas para preencher, decididas pelo texto logo antes
    t = t.replace(new RegExp(LACUNA, 'g'), (m, idx) => {
      const ctx = (rotuloAntes(t, idx, 50) + ' ' + (m.startsWith('[') ? m : '')).toLowerCase()
      const quem = parte(idx) || 'contratante'
      const regras = [
        [/cnpj/, quem === 'contratante' ? '{{contratante.cpf}}' : '{{contratada.documento}}'],
        [/cpf/, quem === 'contratada' ? '{{contratada.documento}}' : '{{contratante.cpf}}'],
        [/\brg\b|identidade/, '{{contratante.rg}}'],
        [/placa/, '{{veiculo.placa}}'], [/renavam/, '{{veiculo.renavam}}'], [/chassi/, '{{veiculo.chassi}}'],
        [/\bmarca\b|\bmodelo\b/, '{{veiculo.descricao}}'],
        [/r\$\s*$/, /instala[çc][ãa]o|ades[ãa]o/.test(t.slice(Math.max(0, idx - 160), idx).toLowerCase()) ? '{{contrato.taxa_instalacao}}' : '{{contrato.valor}}'],
        [/e-?mail/, `{{${quem}.email}}`],
        [/telefone|celular|fone|whats/, `{{${quem}.telefone}}`],
        [/endere[çc]o|residente|domiciliad|\bsede\b|situad/, `{{${quem}.endereco}}`],
        [/comarca|foro/, '{{contratada.cidade}}'],
        [/in[íi]cio|a partir|vig[êe]ncia/, '{{contrato.data_inicio}}'],
        [/t[ée]rmino|\bfim\b|final/, '{{contrato.data_fim}}'],
        [/contrato\s*n|n[º°o]\s*$/, '{{contrato.numero}}'],
        [/\bnome\b|contratad|contratante|locador|locat[áa]ri|comprador|vendedor/, `{{${quem}.nome}}`]
      ]
      const achou = regras.find(([re]) => re.test(ctx))
      if (!achou) return m
      anotar(m, achou[1]); return achou[1]
    })
    // "(_____)" logo depois de um valor = valor por extenso
    t = t.replace(/\{\{contrato\.(valor|taxa_instalacao)\}\}(\s*)\((?:\s*\{\{[^}]+\}\}\s*|[^()\n]{0,3})\)/g, (m, c, esp) => `{{contrato.${c}}}${esp}({{contrato.${c}_extenso}})`)

    // Atualiza a parte "corrente" para os próximos parágrafos
    const fim = parteAntes(t, t.length, null)
    if (fim) parteAtual = fim
    b.texto = t
  }

  /* ---- 4. Fecho com cidade e data ---- */
  for (const b of blocos) {
    if (b.tipo !== 'par' || b.texto.length > 140) continue
    const m = /^(\*\*)?\s*([^,\n{]{2,60}|_{3,}),\s*(\d{1,2}|_+)\s+de\s+([a-zçA-ZÇ]+|_+)\s+de\s+(\d{4}|_+)\s*\.?\s*(\*\*)?$/.exec(b.texto)
    if (m) { anotar(semNegrito(b.texto), '{{contratada.cidade}}, {{contrato.data_extenso}}.'); b.texto = '{{contratada.cidade}}, {{contrato.data_extenso}}.' }
  }

  const texto = blocos.map(b => b.tipo === 'titulo' ? '# ' + b.texto : b.tipo === 'secao' ? '## ' + b.texto : b.texto).join('\n\n')
  const nome = semNegrito(titulo || 'Contrato importado').replace(/\bN\s*[º°o.].*$/i, '').replace(/[-–—:]+\s*$/, '').trim()
  const nomeBonito = nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase()
  return { texto, trocas, nome: nomeBonito.slice(0, 100) || 'Contrato importado' }
}

module.exports = { converter }
