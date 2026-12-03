/* ============================================================
   Contratos: cadastro com resumo das parcelas, ficha do contrato (resumo e parcelas, documento e assinatura),
   modelos de contrato, assinatura padrão da empresa e coleta da assinatura pelo celular (QR Code / link).
   ============================================================ */

const PER_NOME = { Mensal: 'mês', Bimestral: 'bimestre', Trimestral: 'trimestre', Semestral: 'semestre', Anual: 'ano', Quinzenal: 'quinzena', Semanal: 'semana' };
const PER_MESES = { Mensal: 1, Bimestral: 2, Trimestral: 3, Semestral: 6, Anual: 12 };
const EM_VIGOR = ['Ativo', 'Suspenso'];
// Campos que não mudam depois de criado o contrato (o servidor recusa)
const CAMPOS_TRAVADOS = ['pessoa_id', 'data_inicio', 'periodicidade', 'valor_mensal', 'qtd_parcelas', 'primeiro_vencimento', 'taxa_instalacao'];

function somarDiasISO(iso, n) { const [a, m, d] = iso.split('-').map(Number); return isoDate(new Date(a, m - 1, d + n)); }
function somarPeriodoISO(iso, per, n) {
  const meses = PER_MESES[per];
  if (!meses) return somarDiasISO(iso, (per === 'Quinzenal' ? 14 : 7) * n);
  const [a, m, d] = iso.split('-').map(Number);
  const ult = new Date(a, m - 1 + meses * n + 1, 0).getDate();
  return isoDate(new Date(a, m - 1 + meses * n, Math.min(d, ult)));
}
const terminoContrato = c => c.data_encerramento ? fmt.date(c.data_encerramento) : c.prazo_indeterminado ? 'Indeterminado' : (fmt.date(c.data_fim) || '—');

// Fecha junto: chama fn quando o modal sai da tela (pelo X, Esc, clique fora ou close())
function aoFecharModal(m, fn) {
  const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); fn(); } });
  obs.observe(document.body, { childList: true });
}

// Envio de arquivo cru (PDF, foto, .docx) para as rotas de contrato
async function enviarBruto(caminho, arq, extraHeaders = {}) {
  const r = await fetch('/api' + caminho, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': arq.type || 'application/octet-stream', ...extraHeaders }, body: arq });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error || (r.status === 413 ? 'Arquivo grande demais (máximo de 3 MB).' : `Erro ${r.status}`));
  return j;
}

// Impressão do documento numa janela própria (só o contrato, com o estilo do documento)
function imprimirContrato(html, titulo = 'Contrato') {
  const w = window.open('', '_blank');
  if (!w) return toast('O navegador bloqueou a janela de impressão.', true);
  w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><link rel="stylesheet" href="${location.origin}/css/contrato.css">
    <style>body{margin:24px;background:#fff}@media print{body{margin:0}}</style></head><body>${html}</body></html>`);
  w.document.close();
  w.onload = () => { w.focus(); w.print(); };
}

/* ---------- Novo contrato ---------- */

abrirCadastro.contratos = id => id ? go(`/contrato/detalhes/${id}`) : novoContrato();

async function novoContrato(defaults = {}) {
  const ent = App.meta.contratos, row = {};
  for (const f of ent.fields) row[f.name] = defaults[f.name] ?? f.def ?? null;
  row.data_inicio = row.data_inicio || todayISO();
  const m = modal({ title: 'Novo contrato', size: 'lg', body: '<div data-form></div><div class="alert alert-info resumo-contrato" data-resumo hidden></div>',
    foot: '<button class="btn btn-outline" data-close>Cancelar</button><button class="btn btn-primary" data-save disabled><i class="fa fa-check"></i> Criar contrato e gerar parcelas</button>' });
  const { form, coletar } = await montarFormulario($('[data-form]', m.el), ent, row);
  const resumo = $('[data-resumo]', m.el), btn = $('[data-save]', m.el);
  const atualizar = () => {
    const ind = form.elements.prazo_indeterminado.checked, per = form.elements.periodicidade.value || 'Mensal';
    const v = Number(form.elements.valor_mensal.value) || 0, ini = form.elements.data_inicio.value, venc1 = form.elements.primeiro_vencimento.value || ini;
    const taxa = Number(form.elements.taxa_instalacao.value) || 0;
    $('[data-campo="qtd_parcelas"]', form).hidden = ind;
    $('[data-campo="data_fim"]', form).hidden = ind;
    const txtTaxa = taxa ? `<br>Taxa de instalação de <b>${fmt.money(taxa)}</b> lançada em contas a receber.` : '';
    if (!ini || !v) { resumo.hidden = true; return; }
    resumo.hidden = false;
    if (ind) {
      const limite = somarDiasISO(todayISO(), 30);
      let n = 1;
      while (n < 520 && somarPeriodoISO(venc1, per, n) <= limite) n++;
      resumo.innerHTML = `<div><b>Prazo indeterminado</b> a partir de ${fmt.date(ini)}: cobrança de <b>${fmt.money(v)}</b> por ${PER_NOME[per]}.
        Agora serão geradas <b>${n}</b> parcela(s) (de ${fmt.date(venc1)} a ${fmt.date(somarPeriodoISO(venc1, per, n - 1))}); as próximas
        são criadas sozinhas, sempre 30 dias à frente, até o contrato ser encerrado.${txtTaxa}</div>`;
      return;
    }
    const n = parseInt(form.elements.qtd_parcelas.value, 10) || 0;
    if (!n) { resumo.hidden = true; return; }
    resumo.innerHTML = `<div>Serão geradas <b>${n}</b> parcela(s) de <b>${fmt.money(v)}</b> por ${PER_NOME[per]} (total <b>${fmt.money(v * n)}</b>),
      de ${fmt.date(venc1)} a ${fmt.date(somarPeriodoISO(venc1, per, n - 1))}. Término previsto: <b>${fmt.date(somarDiasISO(somarPeriodoISO(ini, per, n), -1))}</b>.${txtTaxa}</div>`;
  };
  form.addEventListener('input', atualizar);
  form.addEventListener('change', atualizar);
  atualizar();
  form.addEventListener('submit', e => { e.preventDefault(); btn.click(); });
  btn.disabled = false;
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const data = await coletar();
      if (!(Number(data.valor_mensal) > 0)) throw new Error('Informe o valor por período.');
      if (data.prazo_indeterminado) { delete data.qtd_parcelas; delete data.data_fim; }
      const r = await api('/e/contratos', { method: 'POST', body: data });
      invalidateOptions('contratos');
      m.close(); mostrarExtra(r._extra);
      go(`/contrato/detalhes/${r.id}/documento`);
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
}

/* ---------- Ficha do contrato ---------- */

Pages.contratoFicha = async (el, idTxt, aba = 'resumo') => {
  const id = +idTxt;
  el.innerHTML = '<div class="loading">Carregando contrato...</div>';
  const c = await api(`/contratos/${id}/resumo`);
  const recarregar = () => Pages.contratoFicha(el, idTxt, aba);
  $('[data-title]').textContent = `Contrato ${c.numero || '#' + c.id} — ${c.cliente_nome || ''}`;
  cabecalho([c.servico_nome, c.modalidade, c.status].filter(Boolean).join(' · '), '<a class="btn btn-outline" href="#/contrato/"><i class="fa fa-arrow-left"></i> Contratos</a>');
  const selo = c.assinado_em ? statusLabel('Assinado') : EM_VIGOR.includes(c.status) ? statusLabel('Pendente') : '';
  el.innerHTML = `<div class="tabs" role="tablist">
      <button type="button" class="${aba !== 'documento' ? 'on' : ''}" data-ir="resumo"><i class="fa fa-list"></i> Resumo e parcelas</button>
      <button type="button" class="${aba === 'documento' ? 'on' : ''}" data-ir="documento"><i class="fa fa-file-signature"></i> Contrato e assinatura ${selo}</button></div><div data-corpo></div>`;
  $$('[data-ir]', el).forEach(b => { b.onclick = () => go(`/contrato/detalhes/${id}/${b.dataset.ir}`); });
  const box = $('[data-corpo]', el);
  if (aba === 'documento') return documentoContrato(box, c, recarregar);
  resumoContrato(box, c, recarregar);
};

function resumoContrato(box, c, recarregar) {
  const hoje = todayISO(), vigor = EM_VIGOR.includes(c.status);
  const item = (t, v) => `<div><dt>${esc(t)}</dt><dd>${v || '<span class="text-muted">—</span>'}</dd></div>`;
  box.innerHTML = `${c.parcelas_atrasadas > 0 ? `<div class="alert alert-danger"><i class="fa fa-triangle-exclamation"></i><div class="grow">${c.parcelas_atrasadas} parcela(s) em atraso.</div></div>` : ''}
    <div class="toolbar">
      ${vigor ? '<button class="btn btn-primary" data-editar><i class="fa fa-pen"></i> Editar</button>' : ''}
      ${c.status === 'Ativo' && !c.prazo_indeterminado ? '<button class="btn btn-outline" data-renovar><i class="fa fa-rotate"></i> Renovar</button>' : ''}
      ${vigor ? '<button class="btn btn-outline" data-encerrar><i class="fa fa-flag-checkered"></i> Encerrar / rescindir</button>' : ''}
      ${c.status === 'Ativo' ? '<button class="btn btn-outline" data-acao="suspender"><i class="fa fa-pause"></i> Suspender</button>' : ''}
      ${c.status === 'Suspenso' ? '<button class="btn btn-outline" data-acao="reativar"><i class="fa fa-play"></i> Reativar</button>' : ''}
      <span class="grow"></span>
      <button class="btn btn-red" data-excluir><i class="fa fa-trash"></i> Excluir</button></div>
    ${portlet({ title: 'Dados do contrato', icon: 'fa-file-contract', body: `<dl class="dados">
      ${item('Situação', statusLabel(c.status))}
      ${item('Cliente', `<a href="#/pessoa/detalhes/${c.pessoa_id}">${esc(c.cliente_nome)}</a>${c.cliente_telefone ? '<br><span class="text-muted">' + esc(c.cliente_telefone) + '</span>' : ''}`)}
      ${item('Serviço', esc(c.servico_nome || ''))}
      ${item('Consultor', esc(c.consultor_nome || ''))}
      ${item('Período', `${fmt.date(c.data_inicio)} a ${terminoContrato(c)}${c.prazo_indeterminado && !c.data_encerramento ? '<br><span class="text-muted">Parcelas geradas sozinhas, 30 dias à frente</span>' : ''}`)}
      ${item('Valor', `<b>${fmt.money(c.valor_mensal)}</b> por ${PER_NOME[c.periodicidade] || 'mês'}`)}
      ${item('Parcelas', `${c.qtd_parcelas || 0}${c.prazo_indeterminado ? ' <span class="text-muted">geradas até agora</span>' : ''}`)}
      ${item('Taxa de instalação', c.taxa_instalacao ? fmt.money(c.taxa_instalacao) : '')}
      ${item('Recebido', `<b style="color:#15803d">${fmt.money(c.total_recebido)}</b>`)}
      ${item('Em aberto', fmt.money(c.total_aberto))}
      ${item('Próximo vencimento', fmt.date(c.proximo_vencimento))}
      ${item('Assinatura do cliente', c.assinado_em ? `${statusLabel('Assinado')}<br><span class="text-muted">${fmt.datetime(c.assinado_em)}</span>` : 'Pendente')}
      ${item('Modelo', esc(c.modelo_nome || ''))}
      ${c.observacoes ? `<div class="full"><dt>Observações</dt><dd>${esc(c.observacoes).replace(/\n/g, '<br>')}</dd></div>` : ''}
      ${c.data_encerramento ? `<div class="full"><dt>Encerramento</dt><dd>${fmt.date(c.data_encerramento)}${c.motivo_encerramento ? ' — ' + esc(c.motivo_encerramento) : ''}</dd></div>` : ''}
    </dl>` })}
    ${portlet({ title: 'Parcelas e lançamentos', icon: 'fa-dollar-sign', tools: '<button class="btn btn-sm btn-outline" data-avulsa><i class="fa fa-plus"></i> Cobrança avulsa</button>',
      body: c.parcelas.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Descrição</th><th>Vencimento</th><th class="num">Valor</th><th>Situação</th><th>Pago em</th><th class="num">Valor pago</th><th></th></tr></thead><tbody>
        ${c.parcelas.map(p => `<tr data-p="${p.id}"><td>${esc(p.descricao)}</td><td>${fmt.date(p.vencimento)}</td><td class="num">${fmt.money(p.valor)}</td>
          <td>${statusLabel(p.status === 'Aberto' && String(p.vencimento).slice(0, 10) < hoje ? 'Vencido' : p.status)}</td><td>${fmt.date(p.data_pagamento)}</td><td class="num">${fmt.money(p.valor_pago)}</td>
          <td class="actions">${p.status === 'Aberto' ? '<button class="btn btn-sm btn-green" data-receber>Receber</button>' : ''} <button class="btn btn-sm btn-outline" data-ver-p title="Abrir lançamento" aria-label="Abrir lançamento"><i class="fa fa-pen"></i></button></td></tr>`).join('')}
        </tbody><tfoot><tr><th colspan="2">Total</th><th class="num">${fmt.money(c.parcelas.filter(p => p.status !== 'Cancelado').reduce((s, p) => s + Number(p.valor || 0), 0))}</th><th colspan="2"></th>
          <th class="num">${fmt.money(c.total_recebido)}</th><th></th></tr></tfoot></table></div>` : '<p class="text-muted">Nenhuma parcela gerada.</p>' })}
    ${portlet({ title: `Veículos${c.veiculos_escolhidos ? ' do contrato' : ' do cliente'}`, icon: 'fa-car', body: c.veiculos_lista.length
      ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Placa</th><th>Veículo</th><th>Ano</th><th>Cor</th></tr></thead><tbody>${c.veiculos_lista.map(v => `<tr><td>${esc(v.placa)}</td><td>${esc([v.marca, v.modelo].filter(Boolean).join(' '))}</td><td>${esc(v.ano ?? '')}</td><td>${esc(v.cor ?? '')}</td></tr>`).join('')}</tbody></table></div>`
        + (c.veiculos_escolhidos ? '' : '<p class="text-muted" style="font-size:12px;margin:8px 0 0">Nenhum veículo escolhido no contrato: o documento cita os veículos ativos do cliente.</p>')
      : '<p class="text-muted">Nenhum veículo.</p>' })}`;

  const ligar = (sel, fn) => { const b = $(sel, box); if (b) b.onclick = fn; };
  ligar('[data-editar]', () => editarContrato(c, recarregar));
  ligar('[data-renovar]', () => renovarContrato(c, recarregar));
  ligar('[data-encerrar]', () => encerrarContrato(c, recarregar));
  ligar('[data-acao]', async e => {
    const k = e.currentTarget.dataset.acao;
    if (!await confirmDialog(k === 'suspender' ? 'Suspender este contrato?' : 'Reativar este contrato?')) return;
    try { const r = await api(`/action/contratos/${c.id}/${k}`, { method: 'POST', body: {} }); toast(r.message); recarregar(); } catch (err) { toast(err.message, true); }
  });
  ligar('[data-excluir]', async () => {
    if (!await confirmDialog('Excluir este contrato e todas as suas parcelas? Só é possível se nenhuma parcela tiver sido paga.', { okText: 'Excluir', danger: true })) return;
    try { await api(`/e/contratos/${c.id}`, { method: 'DELETE' }); invalidateOptions('contratos'); toast('Contrato excluído.'); go('/contrato/'); } catch (err) { toast(err.message, true); }
  });
  ligar('[data-avulsa]', () => openForm('contas_receber', null, { contrato_id: c.id, pessoa_id: c.pessoa_id, vencimento: todayISO(), status: 'Aberto', descricao: `Cobrança avulsa — Contrato ${c.numero}` }, recarregar));
  box.addEventListener('click', async e => {
    const tr = e.target.closest('tr[data-p]');
    if (!tr) return;
    const pid = +tr.dataset.p;
    if (e.target.closest('[data-ver-p]')) return openForm('contas_receber', pid, {}, recarregar);
    if (e.target.closest('[data-receber]')) {
      if (!await confirmDialog('Registrar o recebimento desta parcela com a data de hoje?')) return;
      try { const r = await api(`/action/contas_receber/${pid}/baixar`, { method: 'POST', body: {} }); toast(r.message); recarregar(); } catch (err) { toast(err.message, true); }
    }
  });
}

async function editarContrato(c, depois) {
  const ent = App.meta.contratos, row = await api(`/e/contratos/${c.id}`);
  const m = modal({ title: `Editar contrato ${c.numero}`, size: 'lg',
    body: `<div class="alert alert-info"><i class="fa fa-circle-info"></i><div>Cliente, início, cobrança, valor e parcelas não mudam depois de criado o contrato. Para mais parcelas use <b>Renovar</b>; para mudar uma parcela, edite-a na lista de parcelas.</div></div>
      ${c.assinado_em ? '<div class="alert alert-warn"><i class="fa fa-triangle-exclamation"></i><div>Este contrato já foi assinado: o documento assinado não muda com a edição.</div></div>' : ''}<div data-form></div>`,
    foot: '<button class="btn btn-outline" data-close>Cancelar</button><button class="btn btn-primary" data-save><i class="fa fa-check"></i> Salvar</button>' });
  const { form, coletar } = await montarFormulario($('[data-form]', m.el), ent, row, { id: c.id });
  for (const n of CAMPOS_TRAVADOS) if (form.elements[n]) form.elements[n].disabled = true;
  if (form.elements.prazo_indeterminado) form.elements.prazo_indeterminado.disabled = true;
  $('[data-campo="data_fim"]', form).hidden = !!row.prazo_indeterminado;
  const btn = $('[data-save]', m.el);
  form.addEventListener('submit', e => { e.preventDefault(); btn.click(); });
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const data = await coletar();
      for (const n of [...CAMPOS_TRAVADOS, 'prazo_indeterminado']) delete data[n];
      if (row.prazo_indeterminado) delete data.data_fim;
      await api(`/e/contratos/${c.id}`, { method: 'PUT', body: data });
      invalidateOptions('contratos'); toast('Contrato atualizado.'); m.close(); depois();
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
}

function renovarContrato(c, depois) {
  const m = modal({ title: `Renovar contrato ${c.numero}`, size: 'sm', body: `<form class="form-grid" style="grid-template-columns:1fr">
      <div><label class="lb">Quantidade de novas parcelas (${esc(PER_NOME[c.periodicidade] || 'mês')}) <span class="req">*</span></label><input class="input" type="number" name="quantidade" min="1" max="520" value="12"></div>
      <div><label class="lb">Valor por período</label><input class="input" type="number" step="any" name="valor_mensal" value="${esc(c.valor_mensal ?? '')}"></div>
      <div><label class="lb">Primeiro vencimento (opcional)</label><input class="input" type="date" name="primeiro_vencimento"><small class="text-muted">Em branco: um período depois da última parcela</small></div></form>`,
    foot: '<button class="btn btn-outline" data-close>Cancelar</button><button class="btn btn-primary" data-ok><i class="fa fa-rotate"></i> Renovar</button>' });
  const f = $('form', m.el);
  $('[data-ok]', m.el).onclick = async e => {
    e.currentTarget.disabled = true;
    try {
      const r = await api(`/contratos/${c.id}/renovar`, { method: 'POST', body: { quantidade: f.quantidade.value, valor_mensal: f.valor_mensal.value, primeiro_vencimento: f.primeiro_vencimento.value } });
      toast(r.data_fim ? `Contrato renovado até ${fmt.date(r.data_fim)}.` : 'Contrato renovado.'); m.close(); depois();
    } catch (err) { toast(err.message, true); e.target.disabled = false; }
  };
}

function encerrarContrato(c, depois) {
  const m = modal({ title: `Encerrar contrato ${c.numero}`, body: `${c.total_aberto > 0 ? `<div class="alert alert-warn"><i class="fa fa-triangle-exclamation"></i><div>Este contrato tem ${fmt.money(c.total_aberto)} em aberto. As parcelas que vencem até a data do encerramento continuam em aberto para cobrança.</div></div>` : ''}
    <form class="form-grid">
      <div><label class="lb">Tipo</label><select class="input" name="status"><option value="Encerrado">Encerramento normal</option><option value="Rescindido">Rescisão</option></select></div>
      <div><label class="lb">Data do encerramento <span class="req">*</span></label><input class="input" type="date" name="data_encerramento" value="${todayISO()}"></div>
      <div class="full"><label class="check"><input type="checkbox" name="cancelar_parcelas_futuras" checked> Cancelar as parcelas em aberto que vencem depois do encerramento</label></div>
      <div><label class="lb">Multa a cobrar (opcional)</label><input class="input" type="number" step="any" name="valor_multa"><small class="text-muted">Gera uma conta a receber</small></div>
      <div class="full"><label class="lb">Observações do encerramento</label><textarea class="input" name="motivo_encerramento"></textarea></div></form>`,
    foot: '<button class="btn btn-outline" data-close>Cancelar</button><button class="btn btn-red" data-ok><i class="fa fa-flag-checkered"></i> Encerrar contrato</button>' });
  const f = $('form', m.el);
  $('[data-ok]', m.el).onclick = async e => {
    const b = e.currentTarget; b.disabled = true;
    try {
      const r = await api(`/contratos/${c.id}/encerrar`, { method: 'POST', body: { status: f.status.value, data_encerramento: f.data_encerramento.value,
        cancelar_parcelas_futuras: f.cancelar_parcelas_futuras.checked, valor_multa: f.valor_multa.value, motivo_encerramento: f.motivo_encerramento.value } });
      toast(`Contrato ${f.status.value === 'Rescindido' ? 'rescindido' : 'encerrado'}${r.canceladas ? ` (${r.canceladas} parcela(s) cancelada(s))` : ''}.`); m.close(); depois();
    } catch (err) { toast(err.message, true); b.disabled = false; }
  };
}

/* ---------- Aba Contrato e assinatura ---------- */

async function documentoContrato(box, c, recarregar) {
  box.innerHTML = '<div class="loading">Gerando o contrato...</div>';
  const d = await api(`/contratos/${c.id}/documento`);
  const pendente = !d.assinado && EM_VIGOR.includes(c.status);
  const txtCliente = d.importado ? 'Contrato assinado importado em ' + fmt.datetime(d.assinado_em)
    : d.assinado ? 'Assinado pelo celular em ' + fmt.datetime(d.assinado_em) : !EM_VIGOR.includes(c.status) ? `Contrato ${c.status.toLowerCase()}` : 'Aguardando assinatura';
  const empOk = d.assinatura_empresa || d.importado;
  box.innerHTML = portlet({ title: 'Assinaturas', icon: 'fa-signature', body: `
      <div class="status-assinaturas">
        <div class="status-assin ${empOk ? 'ok' : 'falta'}"><span class="ic">${empOk ? '✓' : '!'}</span>
          <div><b>Contratada (empresa)</b><br><span class="text-muted">${d.importado ? 'Assinada no arquivo importado' : d.assinatura_empresa ? 'Assinatura padrão aplicada' : 'Assinatura padrão não cadastrada'}</span>
          ${!empOk ? '<br><a href="#/contrato/assinatura/">Cadastrar assinatura da empresa</a>' : ''}</div></div>
        <div class="status-assin ${d.assinado ? 'ok' : 'falta'}"><span class="ic">${d.assinado ? '✓' : '…'}</span>
          <div><b>Contratante — ${esc(c.cliente_nome)}</b><br><span class="text-muted">${txtCliente}</span></div></div>
      </div>
      <div class="status-acoes" style="margin-top:14px">
        ${pendente ? '<button class="btn btn-primary" data-coletar><i class="fa fa-mobile-screen"></i> Coletar assinatura pelo celular</button>' : ''}
        ${d.importado && d.arquivo_id ? `<a class="btn btn-primary" href="/api/arquivos/${+d.arquivo_id}/conteudo" target="_blank" rel="noopener"><i class="fa fa-file-pdf"></i> Ver contrato assinado</a>` : ''}
        <button class="btn btn-outline" data-pdf><i class="fa fa-download"></i> Baixar PDF${pendente ? ' para assinar' : ''}</button>
        ${pendente ? '<label class="btn btn-outline"><i class="fa fa-paperclip"></i> Importar contrato assinado<input type="file" hidden data-importar accept="application/pdf,.pdf,image/jpeg,image/png,image/webp"></label>' : ''}
        <button class="btn btn-outline" data-imprimir><i class="fa fa-print"></i> Imprimir</button>
        ${pendente ? '<button class="btn btn-outline" data-texto><i class="fa fa-pen-to-square"></i> Editar texto deste contrato</button>' : ''}
        ${d.assinado ? '<button class="btn btn-red" data-remover><i class="fa fa-eraser"></i> Remover assinatura</button>' : ''}
      </div>
      ${pendente ? '<p class="text-muted" style="font-size:12px;margin:10px 0 0">Para assinar à mão ou pelo gov.br: baixe o PDF para assinar, colha as assinaturas e depois use "Importar contrato assinado" (PDF ou foto, até 3 MB).</p>' : ''}
      <p class="text-muted" style="font-size:12px;margin:6px 0 0">Modelo: <b>${esc(c.modelo_nome || 'Padrão')}</b>${d.personalizado ? ' · com texto editado só para este contrato' : ''}</p>` })
    + (d.importado ? '<div class="alert alert-info"><i class="fa fa-circle-info"></i><div>A via válida deste contrato é o arquivo assinado importado. Abaixo, o texto gerado pelo sistema.</div></div>' : '')
    + portlet({ title: 'Documento', icon: 'fa-file-lines', body: `<div class="doc-previa">${d.html}</div>` });

  const ligar = (sel, fn) => { const b = $(sel, box); if (b) b.onclick = fn; };
  ligar('[data-imprimir]', () => imprimirContrato(d.html, `Contrato ${c.numero}`));
  ligar('[data-pdf]', () => baixarPdfContrato(c, { manual: pendente }));
  ligar('[data-texto]', () => editarTextoContrato(c, recarregar));
  ligar('[data-coletar]', async () => {
    const ok = await coletarAssinatura({
      titulo: `Coletar assinatura — contrato ${c.numero}`,
      texto: `Peça para <b>${esc(c.cliente_nome)}</b> apontar a câmera do celular para o QR Code (ou envie o link). O cliente lê o contrato e assina com o dedo.`,
      gerar: () => api(`/contratos/${c.id}/assinatura/link`, { method: 'POST', body: {} }),
      conferir: async () => (await api(`/contratos/${c.id}/assinatura`)).assinado,
      telefone: c.cliente_telefone,
      mensagemWhats: `Olá, ${String(c.cliente_nome || '').split(' ')[0]}! Segue o link para ler e assinar o contrato nº ${c.numero}:`,
    });
    if (ok) recarregar();
  });
  const imp = $('[data-importar]', box);
  if (imp) imp.onchange = async e => {
    const arq = e.target.files[0]; e.target.value = '';
    if (!arq) return;
    if (arq.size > 3 * 1024 * 1024) return toast('Arquivo grande demais (máximo de 3 MB).', true);
    try { await enviarBruto(`/contratos/${c.id}/assinatura/importar`, arq, { 'X-Nome-Arquivo': encodeURIComponent(arq.name) }); toast('Contrato assinado importado.'); recarregar(); }
    catch (err) { toast(err.message, true); }
  };
  ligar('[data-remover]', async () => {
    const msg = d.importado ? 'Remover o contrato assinado importado? O arquivo será apagado e o contrato volta a ficar pendente de assinatura.'
      : 'Remover a assinatura do cliente deste contrato? Será preciso coletar a assinatura de novo.';
    if (!await confirmDialog(msg, { okText: 'Remover', danger: true })) return;
    try { await api(`/contratos/${c.id}/assinatura`, { method: 'DELETE' }); toast('Assinatura removida.'); recarregar(); } catch (err) { toast(err.message, true); }
  });
}

/* ---------- Coleta da assinatura pelo celular ---------- */

/*
  Gera um link de uso único, mostra o QR Code e confere a cada 3 s até a pessoa assinar.
  gerar(): { url, qr, expira_em, minutos }; conferir(): true quando já assinou. Resolve true quando a assinatura chega.
*/
function coletarAssinatura({ titulo, texto, gerar, conferir, telefone, mensagemWhats }) {
  return new Promise(resolve => {
    let assinado = false, timerRelogio = null, link = null;
    const m = modal({ title: titulo, body: '<div data-coleta><p class="text-muted">Gerando o link de assinatura...</p></div>', foot: '<button class="btn btn-outline" data-close>Fechar</button>' });
    const corpo = $('[data-coleta]', m.el);
    const zap = String(telefone || '').replace(/\D/g, ''), numeroZap = zap ? (zap.length <= 11 ? '55' + zap : zap) : '';
    const timerConferir = setInterval(async () => {
      try { if (await conferir()) { assinado = true; toast('Assinatura recebida!'); m.close(); } } catch { /* tenta no próximo ciclo */ }
    }, 3000);
    aoFecharModal(m, () => { clearInterval(timerConferir); clearInterval(timerRelogio); resolve(assinado); });

    async function novoLink() {
      clearInterval(timerRelogio);
      corpo.innerHTML = '<p class="text-muted">Gerando o link de assinatura...</p>';
      try { link = await gerar(); } catch (e) { corpo.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; return; }
      corpo.innerHTML = `<p style="margin-top:0">${texto}</p>
        <div class="coleta-qr"><img src="${esc(link.qr)}" alt="QR Code do link de assinatura" width="240" height="240"></div>
        <p class="coleta-espera"><span class="ponto-pulsando"></span> Aguardando a assinatura no celular… <span class="text-muted" data-relogio></span></p>
        <div class="coleta-link"><input class="input" type="text" readonly value="${esc(link.url)}" aria-label="Link de assinatura"><button type="button" class="btn btn-outline" data-copiar><i class="fa fa-copy"></i> Copiar</button></div>
        <div class="coleta-botoes">
          <button type="button" class="btn btn-green" data-whats><i class="fa-brands fa-whatsapp"></i> Enviar por WhatsApp</button>
          <button type="button" class="btn btn-outline" data-abrir><i class="fa fa-up-right-from-square"></i> Abrir neste aparelho</button>
          <button type="button" class="btn btn-outline" data-novo><i class="fa fa-rotate"></i> Gerar novo link</button></div>
        <p class="text-muted" style="font-size:12px;margin-bottom:0">O link vale por ${link.minutos} minutos e só pode ser usado uma vez. Esta janela fecha sozinha quando a assinatura chegar.</p>`;
      const relogio = $('[data-relogio]', corpo);
      const tic = () => {
        const s = Math.max(0, Math.round((new Date(link.expira_em) - Date.now()) / 1000));
        relogio.textContent = s ? `(expira em ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')})` : '(link expirado — gere um novo)';
      };
      tic(); timerRelogio = setInterval(tic, 1000);
      $('[data-copiar]', corpo).onclick = async () => {
        try { await navigator.clipboard.writeText(link.url); } catch { $('.coleta-link input', corpo).select(); document.execCommand('copy'); }
        toast('Link copiado.');
      };
      $('[data-whats]', corpo).onclick = () => window.open(`https://wa.me/${numeroZap}?text=${encodeURIComponent((mensagemWhats || 'Assine pelo link:') + '\n' + link.url)}`, '_blank', 'noopener');
      $('[data-abrir]', corpo).onclick = () => window.open(link.url, '_blank', 'noopener');
      $('[data-novo]', corpo).onclick = novoLink;
    }
    novoLink();
  });
}

// Desenhar a assinatura na própria tela (mouse, caneta ou dedo). Resolve com o PNG (data URL) ou null.
function desenharAssinatura(titulo = 'Desenhar assinatura') {
  return new Promise(resolve => {
    let imagem = null;
    const m = modal({ title: titulo, size: 'lg', body: '<p class="text-muted" style="margin-top:0">Assine no quadro abaixo com o mouse, a caneta ou o dedo.</p><div data-pad style="height:240px"></div>',
      foot: '<button class="btn btn-outline" data-limpar>Limpar</button><button class="btn btn-primary" data-usar><i class="fa fa-check"></i> Usar esta assinatura</button>' });
    const pad = criarPadAssinatura($('[data-pad]', m.el));
    aoFecharModal(m, () => resolve(imagem));
    $('[data-limpar]', m.el).onclick = () => pad.limpar();
    $('[data-usar]', m.el).onclick = () => { imagem = pad.imagem(); if (!imagem) return toast('Desenhe a assinatura primeiro.', true); m.close(); };
  });
}

/* ---------- Editor de texto (modelo ou contrato) ---------- */

// Mostra os campos que o sistema preenche; os obrigatórios não podem sair do texto. Devolve { texto(), definir(t), faltando() }
function montarEditorTexto(el, { texto, variaveis, obrigatorias, altura = 520 }) {
  const obrig = new Set(obrigatorias.flat());
  el.innerHTML = `<div class="modelo-grid">
      <div><p class="text-muted" style="margin-top:0">Os campos entre <code>{{ }}</code> são preenchidos com os dados do cliente, dos veículos e do contrato.
        Use <code># </code> para o título, <code>## </code> para cada cláusula, <code>{{clausula}}</code> para numerar sozinho e <code>**texto**</code> para negrito.
        Os campos marcados como <span class="label danger">obrigatório</span> não podem ser removidos.</p>
        <textarea class="input modelo-texto" spellcheck="true" style="min-height:${altura}px" aria-label="Texto do contrato">${esc(texto)}</textarea>
        <p class="texto-erro" data-faltando hidden></p></div>
      <div class="modelo-variaveis"><h4>Campos disponíveis</h4>
        <p class="text-muted" style="margin-top:0;font-size:12px">Clique para inserir no texto. Para mostrar um trecho só quando o campo tiver valor, use <code>{{#campo}}...{{/campo}}</code>; só quando estiver vazio, <code>{{^campo}}...{{/campo}}</code>.</p>
        <div class="lista-variaveis">${variaveis.map(([v, d]) => `<button type="button" data-var="${esc(v)}" title="${esc(d)}"><code>{{${esc(v)}}}${obrig.has(v) ? ' <span class="label danger">obrigatório</span>' : ''}</code><span>${esc(d)}</span></button>`).join('')}</div></div>
    </div>`;
  const txt = $('textarea', el), aviso = $('[data-faltando]', el);
  const tem = nome => new RegExp('\\{\\{\\s*' + nome.replace(/\./g, '\\.') + '\\s*\\}\\}').test(txt.value);
  const faltando = () => obrigatorias.filter(g => !g.some(tem)).map(g => g.map(n => `{{${n}}}`).join(' ou '));
  const conferir = () => { const f = faltando(); aviso.hidden = !f.length; aviso.textContent = f.length ? 'Faltam campos obrigatórios: ' + f.join(', ') + '. Coloque de volta antes de salvar.' : ''; };
  txt.addEventListener('input', conferir);
  $$('[data-var]', el).forEach(b => { b.onclick = () => { txt.setRangeText(`{{${b.dataset.var}}}`, txt.selectionStart, txt.selectionEnd, 'end'); txt.focus(); conferir(); }; });
  conferir();
  return { texto: () => txt.value, definir: t => { txt.value = t; conferir(); }, faltando, campo: txt };
}

// Trechos usados para completar os campos obrigatórios que faltam no texto
const TRECHO_OBRIGATORIO = {
  'contrato.numero': 'Contrato nº {{contrato.numero}}.',
  'contrato.data_inicio': 'Início do contrato: {{contrato.data_inicio}}.',
  'contrato.valor': 'Valor: {{contrato.valor}} ({{contrato.valor_extenso}}) por {{contrato.periodo}}.',
  'contratada.nome': '**CONTRATADA:** {{contratada.nome}}.',
  'contratante.nome': '**CONTRATANTE:** {{contratante.nome}}.',
  'contratante.cpf': 'CPF/CNPJ do CONTRATANTE: {{contratante.cpf}}.',
};
function completarObrigatorias(texto, faltando) {
  const linhas = faltando.map(f => f.match(/\{\{([^}]+)\}\}/)[1]).filter(n => TRECHO_OBRIGATORIO[n]).map(n => TRECHO_OBRIGATORIO[n]);
  let t = texto.replace(/\s+$/, '');
  const re = /\{\{\s*assinaturas\s*\}\}/;
  if (linhas.length) {
    const bloco = '## Dados do contrato\n\n' + linhas.join('\n\n');
    t = re.test(t) ? t.replace(re, bloco + '\n\n{{assinaturas}}') : t + '\n\n' + bloco;
  }
  if (!re.test(t)) t += '\n\n{{assinaturas}}';
  return t;
}

function previaDocumento(titulo, html) {
  modal({ title: titulo, size: 'lg', body: `<div class="doc-previa">${html}</div>`, foot: '<button class="btn btn-outline" data-close>Fechar</button>' });
}

async function editarTextoContrato(c, depois) {
  const t = await api(`/contratos/${c.id}/texto`);
  const m = modal({ title: `Editar texto do contrato ${c.numero}`, size: 'lg',
    body: `<p style="margin-top:0">Mude cláusulas só deste contrato (${esc(c.cliente_nome)}). O modelo da empresa e os outros contratos não mudam.
      ${t.personalizado ? statusLabel('Texto próprio') : '<span class="label">Usando o modelo "' + esc(t.modelo_nome) + '"</span>'}</p><div data-editor></div><p class="texto-erro" data-erro></p>`,
    foot: `<button class="btn btn-outline" data-modelo>Voltar ao modelo da empresa</button><button class="btn btn-outline" data-previa><i class="fa fa-eye"></i> Pré-visualizar</button>
      <button class="btn btn-primary" data-salvar><i class="fa fa-check"></i> Salvar texto</button>` });
  const editor = montarEditorTexto($('[data-editor]', m.el), { texto: t.modelo, variaveis: t.variaveis, obrigatorias: t.obrigatorias, altura: 420 });
  const erro = $('[data-erro]', m.el);
  $('[data-modelo]', m.el).onclick = () => { editor.definir(t.da_empresa); toast('Texto do modelo colocado. Clique em Salvar texto para confirmar.'); };
  $('[data-previa]', m.el).onclick = async () => {
    try { previaDocumento(`Pré-visualização — contrato ${c.numero}`, (await api(`/contratos/${c.id}/texto/previa`, { method: 'POST', body: { modelo: editor.texto() } })).html); } catch (e) { toast(e.message, true); }
  };
  $('[data-salvar]', m.el).onclick = async () => {
    erro.textContent = '';
    if (editor.faltando().length) { erro.textContent = 'Coloque de volta os campos obrigatórios antes de salvar.'; return; }
    try { await api(`/contratos/${c.id}/texto`, { method: 'PUT', body: { modelo: editor.texto() } }); toast('Texto do contrato salvo.'); m.close(); depois(); } catch (e) { erro.textContent = e.message; }
  };
}

/* ---------- PDF do contrato ---------- */

let carregandoPdf = null;
function bibliotecaPdf() {
  if (window.html2pdf) return Promise.resolve(window.html2pdf);
  carregandoPdf = carregandoPdf || new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
    s.onload = () => resolve(window.html2pdf);
    s.onerror = () => { carregandoPdf = null; s.remove(); reject(new Error('Não foi possível carregar o gerador de PDF. Verifique a internet e tente de novo.')); };
    document.head.appendChild(s);
  });
  return carregandoPdf;
}

// manual = linhas em branco (e testemunhas) para assinar à mão ou pelo gov.br
async function baixarPdfContrato(c, { manual = false } = {}) {
  toast('Gerando o PDF do contrato...');
  try {
    const [html2pdf, { html }] = await Promise.all([bibliotecaPdf(), api(`/contratos/${c.id}/documento${manual ? '?modo=manual' : ''}`)]);
    const caixa = document.createElement('div');
    caixa.className = 'pdf-render';
    caixa.innerHTML = html;
    document.body.appendChild(caixa);
    // Largura fixa um pouco menor que a área útil da folha A4: nada fica cortado na direita
    const docEl = caixa.firstElementChild;
    Object.assign(docEl.style, { width: '690px', maxWidth: '690px', margin: '0', boxSizing: 'border-box' });
    const nome = String(c.cliente_nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
    try {
      await html2pdf().set({
        margin: [12, 12, 14, 12],
        filename: `contrato-${String(c.numero || c.id).replace(/[^\w-]+/g, '')}-${nome || 'cliente'}${manual ? '-para-assinar' : ''}.pdf`,
        image: { type: 'jpeg', quality: 0.92 },
        html2canvas: { scale: 2, useCORS: false, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css', 'legacy'], avoid: ['p', 'h2', 'tr', '.assinaturas-eletronicas', '.doc-tabela'] },
      }).from(docEl).save();
    } finally { caixa.remove(); }
  } catch (e) { toast(e.message, true); }
}

/* ---------- Modelos de contrato ---------- */

// Rascunho de modelo novo (importado do .docx, duplicado ou em branco) à espera de ser salvo
let rascunhoModelo = null;

Pages.contratoModelos = async el => {
  const d = await api('/contrato-modelos');
  cabecalho('Um modelo para cada tipo de contrato; no contrato você escolhe qual usar (em branco, vale o padrão).',
    `<button class="btn btn-outline" data-novo><i class="fa fa-plus"></i> Novo modelo</button>
     <label class="btn btn-primary"><i class="fa fa-file-word"></i> Importar modelo (.docx)<input type="file" hidden data-docx accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"></label>`);
  el.innerHTML = portlet({ title: 'Modelos de contrato', icon: 'fa-file-contract', body: `<div class="lista-modelos">${d.modelos.map(m => `
      <div class="item-modelo"><div class="info"><b>${esc(m.nome)}</b> ${m.padrao ? '<span class="label success">Padrão</span>' : ''} ${m.texto_do_sistema ? '<span class="label">Texto do sistema</span>' : ''} ${m.ativo ? '' : statusLabel('Inativo')}
          <br><span class="text-muted">${m.contratos} contrato(s) · ${m.meses || 12} meses de fidelidade · atualizado em ${fmt.datetime(m.updated_at)}</span></div>
        <div class="acoes-modelo"><button class="btn btn-sm btn-outline" data-editar="${m.id}"><i class="fa fa-pen"></i> Editar</button>
          <button class="btn btn-sm btn-outline" data-duplicar="${m.id}"><i class="fa fa-copy"></i> Duplicar</button>
          ${m.padrao ? '' : `<button class="btn btn-sm btn-outline" data-padrao="${m.id}">Tornar padrão</button><button class="btn btn-sm btn-red" data-excluir="${m.id}" aria-label="Excluir modelo"><i class="fa fa-trash"></i></button>`}</div></div>`).join('')}</div>
      <p class="text-muted" data-importando hidden style="margin-bottom:0">Lendo o arquivo Word...</p>` })
    + portlet({ title: 'Cláusulas adicionais e encargos (todos os modelos)', icon: 'fa-scale-balanced', body: `<form data-config>
      <p class="text-muted" style="margin-top:0">As cláusulas adicionais entram onde o modelo tiver <code>{{clausulas_adicionais}}</code> (o texto do sistema já tem). Multa, juros e cidade do foro entram nos campos <code>{{contrato.multa_atraso}}</code>, <code>{{contrato.juros_dia}}</code> e <code>{{contratada.cidade}}</code>.</p>
      <textarea class="input" name="clausulas" rows="5" placeholder="Ex.: O CONTRATANTE autoriza a instalação do equipamento...">${esc(d.config.clausulas)}</textarea>
      <div class="form-grid" style="margin-top:12px">
        <div><label class="lb">Multa por atraso (%)</label><input class="input" type="number" step="any" min="0" max="100" name="multa_atraso" value="${esc(d.config.multa_atraso)}"></div>
        <div><label class="lb">Juros ao dia (%)</label><input class="input" type="number" step="any" min="0" max="10" name="juros_dia" value="${esc(d.config.juros_dia)}"></div>
        <div><label class="lb">Cidade do foro</label><input class="input" name="cidade_foro" maxlength="100" value="${esc(d.config.cidade_foro)}" placeholder="Ex.: Belo Horizonte/MG"></div></div>
      <div class="linha-acoes-modelo"><button class="btn btn-primary"><i class="fa fa-check"></i> Salvar</button></div></form>` });
  const ir = id => go(`/contrato/modelos/editar/${id}`);
  $('[data-novo]').onclick = () => { rascunhoModelo = { nome: '', texto: d.padrao_sistema }; ir('novo'); };
  el.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.editar) ir(b.dataset.editar);
    else if (b.dataset.duplicar) { const m = await api('/contrato-modelos/' + b.dataset.duplicar); rascunhoModelo = { nome: 'Cópia de ' + m.nome, texto: m.texto, meses: m.meses }; ir('novo'); }
    else if (b.dataset.padrao) { try { await api(`/contrato-modelos/${b.dataset.padrao}/padrao`, { method: 'POST', body: {} }); toast('Modelo padrão alterado.'); invalidateOptions('modelos_contrato'); Pages.contratoModelos(el); } catch (err) { toast(err.message, true); } }
    else if (b.dataset.excluir) {
      if (!await confirmDialog('Excluir este modelo? Contratos já assinados não mudam; os outros passam a usar o modelo padrão.', { okText: 'Excluir', danger: true })) return;
      try { await api('/e/modelos_contrato/' + b.dataset.excluir, { method: 'DELETE' }); toast('Modelo excluído.'); invalidateOptions('modelos_contrato'); Pages.contratoModelos(el); } catch (err) { toast(err.message, true); }
    }
  });
  $('[data-config]', el).onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    try { await api('/contrato-config', { method: 'PUT', body: { clausulas: f.clausulas.value, multa_atraso: f.multa_atraso.value, juros_dia: f.juros_dia.value, cidade_foro: f.cidade_foro.value } }); toast('Configuração dos contratos salva.'); }
    catch (err) { toast(err.message, true); }
  };
  $('[data-docx]').onchange = async e => {
    const arq = e.target.files[0]; e.target.value = '';
    if (!arq) return;
    if (arq.size > 3 * 1024 * 1024) return toast('Arquivo grande demais (máximo de 3 MB).', true);
    const aviso = $('[data-importando]', el); aviso.hidden = false;
    try { rascunhoModelo = { ...await enviarBruto('/contrato-modelos/importar', arq), importado: arq.name }; ir('novo'); }
    catch (err) { toast(err.message, true); } finally { aviso.hidden = true; }
  };
};

Pages.contratoModeloEditor = async (el, id) => {
  const base = await api('/contrato-modelos');
  let m;
  if (id === 'novo') {
    if (!rascunhoModelo) return go('/contrato/modelos/');
    m = { id: null, nome: rascunhoModelo.nome, texto: rascunhoModelo.texto, meses: rascunhoModelo.meses || 12 };
  } else m = await api('/contrato-modelos/' + id);
  $('[data-title]').textContent = m.id ? `Modelo: ${m.nome}` : 'Novo modelo de contrato';
  cabecalho('', '<a class="btn btn-outline" href="#/contrato/modelos/"><i class="fa fa-arrow-left"></i> Modelos</a>');
  const imp = id === 'novo' ? rascunhoModelo : null, trocas = imp?.trocas || [];
  el.innerHTML = (imp?.importado ? `<div class="portlet destaque-importado"><div class="portlet-body">
      <h3 style="margin:0 0 6px">Modelo importado de "${esc(imp.importado)}"</h3>
      <p style="margin-top:0">O sistema leu o contrato e trocou <b>${trocas.length}</b> trecho(s) pelos campos que ele preenche sozinho.
        <b>Confira o texto abaixo</b> antes de salvar: nomes, documentos e valores que eram de um contrato específico devem virar campos.</p>
      ${trocas.length ? `<details><summary>Ver o que foi trocado</summary><table class="tabela-trocas"><tr><th>No Word</th><th>Virou</th></tr>
        ${trocas.map(t => `<tr><td>${esc(t.de)}</td><td><code>${esc(t.para)}</code></td></tr>`).join('')}</table></details>` : ''}</div></div>` : '')
    + portlet({ title: 'Texto do modelo', icon: 'fa-file-lines', body: `
      <div class="form-grid" style="max-width:640px;margin-bottom:14px">
        <div><label class="lb" for="modelo-nome">Nome do modelo <span class="req">*</span></label><input class="input" id="modelo-nome" maxlength="100" value="${esc(m.nome)}" placeholder="Ex.: Rastreamento em comodato"></div>
        <div><label class="lb" for="modelo-meses">Meses de fidelidade</label><input class="input" id="modelo-meses" type="number" min="1" max="120" value="${esc(m.meses || 12)}"></div></div>
      <div data-editor></div>
      <div class="linha-acoes-modelo">
        <button class="btn btn-primary" data-salvar><i class="fa fa-check"></i> Salvar modelo</button>
        <button class="btn btn-outline" data-previa><i class="fa fa-eye"></i> Pré-visualizar</button>
        <button class="btn btn-outline" data-completar hidden><i class="fa fa-plus"></i> Completar campos obrigatórios</button>
        <button class="btn btn-outline" data-sistema>Usar texto padrão do sistema</button>
        <span class="texto-erro" data-erro></span></div>` });
  const editor = montarEditorTexto($('[data-editor]', el), { texto: m.texto, variaveis: base.variaveis, obrigatorias: base.obrigatorias });
  const erro = $('[data-erro]', el), btnCompletar = $('[data-completar]', el);
  const atualizar = () => { btnCompletar.hidden = !editor.faltando().length; };
  editor.campo.addEventListener('input', atualizar); atualizar();
  btnCompletar.onclick = () => { editor.definir(completarObrigatorias(editor.texto(), editor.faltando())); atualizar(); toast('Campos obrigatórios colocados no fim do texto (seção "Dados do contrato"). Ajuste o lugar se quiser.'); };
  $('[data-sistema]', el).onclick = async () => {
    if (!await confirmDialog('Trocar o texto pelo modelo padrão do sistema? O texto atual deste modelo será perdido.', { okText: 'Trocar' })) return;
    editor.definir(base.padrao_sistema); atualizar();
  };
  $('[data-previa]', el).onclick = async () => {
    try { previaDocumento('Pré-visualização (dados de exemplo)', (await api('/contrato-modelos/previa', { method: 'POST', body: { modelo: editor.texto() } })).html); } catch (e) { toast(e.message, true); }
  };
  $('[data-salvar]', el).onclick = async () => {
    erro.textContent = '';
    if (editor.faltando().length) { erro.textContent = 'Faltam campos obrigatórios. Use "Completar campos obrigatórios" ou coloque-os no texto.'; return; }
    const dados = { nome: $('#modelo-nome', el).value, meses: $('#modelo-meses', el).value, texto: editor.texto() };
    try {
      if (m.id) await api('/contrato-modelos/' + m.id, { method: 'PUT', body: dados });
      else await api('/contrato-modelos', { method: 'POST', body: dados });
      rascunhoModelo = null; invalidateOptions('modelos_contrato'); toast('Modelo salvo.'); go('/contrato/modelos/');
    } catch (e) { erro.textContent = e.message; }
  };
};

/* ---------- Assinatura padrão da empresa ---------- */

Pages.contratoAssinaturaEmpresa = async el => {
  const a = await api('/contrato-assinatura-empresa');
  el.innerHTML = portlet({ title: 'Assinatura padrão da empresa', icon: 'fa-signature', body: `<div style="max-width:820px">
      <p class="text-muted" style="margin-top:0">A empresa assina uma vez e essa assinatura entra sozinha em <b>todos os contratos</b>, no campo CONTRATADA.
        O cliente (contratante) assina cada contrato pelo celular, no botão <b>Coletar assinatura pelo celular</b> da aba "Contrato e assinatura".</p>
      <div class="assin-atual">${a ? `<img src="${esc(a.imagem)}" alt="Assinatura da empresa">` : '<span class="text-muted">Nenhuma assinatura cadastrada ainda.</span>'}</div>
      ${a ? `<p class="text-muted" style="font-size:12px">${a.nome ? 'Responsável: <b>' + esc(a.nome) + '</b> · ' : ''}${a.em ? 'Salva em ' + fmt.datetime(a.em) : ''}</p>` : ''}
      <div style="max-width:420px;margin:14px 0"><label class="lb" for="assin-nome">Nome de quem assina pela empresa</label>
        <input class="input" type="text" id="assin-nome" value="${esc(a?.nome || App.user?.nome || '')}" maxlength="150"></div>
      <div class="coleta-botoes" style="justify-content:flex-start">
        <button class="btn btn-primary" data-celular><i class="fa fa-mobile-screen"></i> Assinar pelo celular</button>
        <button class="btn btn-outline" data-desenhar><i class="fa fa-pen-nib"></i> Desenhar aqui</button>
        <label class="btn btn-outline"><i class="fa fa-image"></i> Enviar imagem<input type="file" accept="image/png,image/jpeg,image/webp" hidden data-arquivo></label>
        ${a ? '<button class="btn btn-red" data-remover><i class="fa fa-trash"></i> Remover assinatura</button>' : ''}</div>
      <p class="text-muted" style="font-size:12px;margin-bottom:0">Para enviar imagem: assine numa folha branca com caneta escura e tire uma foto. O fundo branco é removido sozinho.</p></div>` });
  const nome = () => $('#assin-nome', el).value.trim();
  const recarregar = () => Pages.contratoAssinaturaEmpresa(el);
  const salvar = async imagem => {
    try { await api('/contrato-assinatura-empresa', { method: 'PUT', body: { imagem, nome: nome() } }); toast('Assinatura da empresa salva. Ela será usada em todos os contratos.'); recarregar(); }
    catch (e) { toast(e.message, true); }
  };
  $('[data-desenhar]', el).onclick = async () => { const img = await desenharAssinatura('Assinatura da empresa'); if (img) await salvar(img); };
  $('[data-arquivo]', el).onchange = async e => {
    const arq = e.target.files[0]; e.target.value = '';
    if (!arq) return;
    try {
      const img = await imagemParaAssinatura(arq);
      const m = modal({ title: 'Conferir assinatura', body: `<p class="text-muted" style="margin-top:0">Assim a assinatura vai aparecer no contrato:</p><div class="assin-atual"><img src="${esc(img)}" alt="Prévia da assinatura"></div>`,
        foot: '<button class="btn btn-outline" data-close>Cancelar</button><button class="btn btn-primary" data-usar><i class="fa fa-check"></i> Usar esta assinatura</button>' });
      $('[data-usar]', m.el).onclick = () => { m.close(); salvar(img); };
    } catch (err) { toast(err.message, true); }
  };
  $('[data-celular]', el).onclick = async () => {
    const antes = a?.em || null;
    const ok = await coletarAssinatura({
      titulo: 'Assinatura da empresa pelo celular',
      texto: 'Aponte a câmera do celular para o QR Code, ou envie o link, e assine com o dedo.',
      gerar: () => api('/contrato-assinatura-empresa/link', { method: 'POST', body: { nome: nome() } }),
      conferir: async () => { const d = await api('/contrato-assinatura-empresa'); return !!d && d.em !== antes; },
      mensagemWhats: 'Assinatura padrão da empresa para os contratos:',
    });
    if (ok) recarregar();
  };
  const rem = $('[data-remover]', el);
  if (rem) rem.onclick = async () => {
    if (!await confirmDialog('Remover a assinatura padrão da empresa? Os contratos já assinados pelo cliente mantêm a assinatura que tinham.', { okText: 'Remover', danger: true })) return;
    try { await api('/contrato-assinatura-empresa', { method: 'DELETE' }); toast('Assinatura removida.'); recarregar(); } catch (e) { toast(e.message, true); }
  };
};
