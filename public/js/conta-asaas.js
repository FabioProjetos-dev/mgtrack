// Financeiro → Banco: vincular o banco a uma conta Asaas (saldo e extrato automáticos). API em src/conta-asaas.js.
// Aberto pelo botão da linha do banco (schema: bancos.actions, tela 'contaAsaas').
Telas.contaAsaas = async (id, recarregar) => {
  let s;
  try { s = await api(`/bancos/${id}/asaas`); } catch (e) { return toast(e.message, true); }
  const m = modal({ title: `Conta Asaas — ${s.nome}`, body: '<div data-corpo></div>' });
  const corpo = $('[data-corpo]', m.el);

  function mostrar() {
    if (!s.vinculada) {
      corpo.innerHTML = `<div class="alert alert-info"><i class="fa fa-circle-info"></i><div>O saldo e o extrato deste banco passam a vir
          <b>direto do Asaas</b>, atualizados sozinhos ao abrir <b>Saldo dos bancos</b> e <b>Extrato</b>. Só lemos os dados: nada é movimentado na sua conta.</div></div>
        <form data-form>
          <ol style="line-height:1.8;padding-left:20px;margin-top:0">
            <li>No Asaas, abra <b>Integrações → Chaves de API</b> e clique em <b>Gerar chave</b>.</li>
            <li>Copie a chave (começa com <code>$aact_prod_</code>) e cole abaixo.</li></ol>
          <label class="lb">Chave de API do Asaas <span class="req">*</span></label>
          <input class="input" type="password" name="chave" autocomplete="off" spellcheck="false" placeholder="$aact_prod_..." required>
          <small class="text-muted">A chave fica guardada cifrada e não aparece de novo. São importados os lançamentos dos últimos 12 meses.
            Contas pagas e transferências lançadas neste banco deixam de somar no saldo dele, porque o dinheiro já aparece no extrato do Asaas.</small>
          <p style="margin-top:16px"><button class="btn btn-primary"><i class="fa fa-link"></i> Vincular</button></p></form>`;
      $('[data-form]', corpo).onsubmit = async e => {
        e.preventDefault();
        const btn = $('button', e.target);
        btn.disabled = true; btn.innerHTML = '<i class="fa fa-spinner fa-spin"></i> Conferindo a chave...';
        try {
          s = await api(`/bancos/${id}/asaas`, { method: 'POST', body: { chave: e.target.chave.value } });
          toast(`Banco vinculado${s.titular ? ` (${s.titular})` : ''}. Saldo no Asaas: ${fmt.money(s.saldo)}`);
          recarregar?.();
          mostrar();
        } catch (err) { toast(err.message, true); btn.disabled = false; btn.innerHTML = '<i class="fa fa-link"></i> Vincular'; }
      };
      return;
    }
    corpo.innerHTML = `
      ${s.sinc_erro ? `<div class="alert alert-danger"><i class="fa fa-triangle-exclamation"></i><div>Última atualização falhou: ${esc(s.sinc_erro)}</div></div>` : ''}
      <table class="tbl"><tbody>
        <tr><th>Titular</th><td>${esc(s.titular || '—')}${s.ambiente === 'sandbox' ? ' <span class="label warning">sandbox</span>' : ''}</td></tr>
        <tr><th>Saldo no Asaas</th><td><b>${s.saldo_real == null ? '—' : fmt.money(s.saldo_real)}</b></td></tr>
        <tr><th>Atualizado em</th><td>${s.saldo_real_em ? esc(fmt.datetime(s.saldo_real_em)) : '—'}</td></tr>
        <tr><th>Extrato importado</th><td>${fmt.number(s.movimentos)} lançamento(s)${s.desde ? ` desde ${fmt.date(s.desde)}` : ''}</td></tr>
      </tbody></table>
      <p class="text-muted" style="margin-top:12px">Veja os lançamentos em <a href="#/relatorio/banco-extrato/">Extrato</a> e o saldo em <a href="#/financeiro/banco/saldos/">Saldo dos bancos</a>.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">
        <button class="btn btn-primary" data-sinc><i class="fa fa-rotate"></i> Atualizar agora</button>
        <button class="btn btn-outline" data-trocar><i class="fa fa-key"></i> Trocar a chave</button>
        <button class="btn btn-red" data-desvincular><i class="fa fa-link-slash"></i> Desvincular</button></div>`;
    $$('a', corpo).forEach(a => a.addEventListener('click', () => m.close()));
    $('[data-sinc]', corpo).onclick = async e => {
      const b = e.currentTarget; b.disabled = true;
      try { s = await api(`/bancos/${id}/asaas/sincronizar`, { method: 'POST' }); toast('Saldo e extrato atualizados.'); recarregar?.(); mostrar(); }
      catch (err) { toast(err.message, true); b.disabled = false; }
    };
    $('[data-trocar]', corpo).onclick = () => { s = { ...s, vinculada: false }; mostrar(); };
    $('[data-desvincular]', corpo).onclick = async () => {
      if (!await confirmDialog('Desvincular este banco do Asaas? O extrato importado é apagado daqui e o banco volta a usar só os lançamentos do sistema, mantendo o saldo de hoje.', { okText: 'Desvincular', danger: true })) return;
      try { s = await api(`/bancos/${id}/asaas`, { method: 'DELETE' }); toast('Banco desvinculado.'); recarregar?.(); mostrar(); }
      catch (err) { toast(err.message, true); }
    };
  }
  mostrar();
};
