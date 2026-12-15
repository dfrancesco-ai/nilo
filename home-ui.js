(() => {
  let banksExpanded = true;
  const { bankMark: bankImage, money: value } = financial;
  const eye = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 12s3-5 9-5 9 5 9 5"/><circle cx="12" cy="12" r="3"/></svg>';
  function greeting(){
    const hour=Number(new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
    return hour<12?'Bom dia':hour<18?'Boa tarde':'Boa noite';
  }
  function bankPicker() {
    const banks = financial.banks();
    const bankFilter = financial.institution;
    const selected = banks.filter(bank => bankFilter === 'all' || bank.id === bankFilter);
    return `<button class="p-bank-picker" data-p-picker type="button" aria-expanded="false"
        aria-controls="p-bank-menu" aria-label="Filtrar bancos: ${bankFilter === 'all' ? 'Todos os bancos' : escapeText(selected[0]?.name)}">
        <span class="p-mini-banks" aria-hidden="true">${selected.slice(0,3).map(bank => bankImage(bank.id)).join('')}<span>⌄</span></span>
      </button>
      <div class="p-bank-menu" id="p-bank-menu" role="group" aria-label="Selecione um banco" hidden>
        <button class="p-bank-option p-all-banks" data-p-select-bank="all" type="button" aria-pressed="${bankFilter === 'all'}">
          <span class="p-menu-all-icon" aria-hidden="true">${ic('bank')}</span><span>Todos os bancos</span><span class="p-bank-check" aria-hidden="true">${bankFilter === 'all' ? '✓' : ''}</span>
        </button>
        ${banks.map(bank => `<button class="p-bank-option" data-p-select-bank="${escapeText(bank.id)}" type="button" aria-pressed="${bankFilter === bank.id}">
          ${bankImage(bank.id)}<span>${escapeText(bank.name)}</span><span class="p-bank-check" aria-hidden="true">${bankFilter === bank.id ? '✓' : ''}</span>
        </button>`).join('')}
        <a class="p-bank-manage" href="#configuracoes">Gerenciar contas</a>
      </div>`;
  }

  function cashFlow() {
    const { incomeCents: incoming, expenseCents: outgoing, netCents: net } = financial.summary();
    const scale = Math.max(incoming, outgoing, 1);
    const bar = (amount, type) => `<div class="p-flow-track" aria-hidden="true"><span class="${type}" style="width:${financial.hidden ? 0 : amount / scale * 100}%"></span></div>`;
    return `<section class="p-account-card p-flow-card">
      <a class="p-card-title" href="#movs"><span>Fluxo de caixa nas contas · este mês</span><span aria-hidden="true">›</span></a>
      <div class="p-flow-line"><strong>Entrada</strong><span class="${financial.hidden ? '' : 'pos'}">${value(incoming)}</span></div>
      ${bar(incoming, 'p-flow-in')}
      <div class="p-flow-line"><strong>Saída</strong><span class="${financial.hidden ? '' : 'neg'}">${value(-outgoing)}</span></div>
      ${bar(outgoing, 'p-flow-out')}
      <div class="p-flow-net"><strong>Fluxo de caixa</strong><span class="${financial.hidden || net === 0 ? '' : net < 0 ? 'neg' : 'pos'}">${value(net)}</span></div>
    </section>`;
  }

  function categories() {
    const totals = financial.categories();
    const total = [...totals.values()].reduce((sum,n)=>sum+n,0);
    const colors = ['#8b919d', '#20c569', '#e9b968'];
    return `<section class="p-account-card p-category-card">
      <a href="#analise">Gastos confirmados · este mês <span aria-hidden="true">›</span></a>
      <strong class="p-total">${financial.amount(-total)}</strong>
      <div class="p-category-distribution" aria-hidden="true">${financial.hidden || total === 0 ? '' : [...totals.values()].map((amount, index) =>
        `<span style="flex:${amount};background:${colors[index % colors.length]}"></span>`).join('')}</div>
      <p class="p-category-count">${financial.hidden ? "Valores ocultos" : totals.size ? totals.size + (totals.size === 1 ? ' categoria' : ' categorias') : 'Sem gastos neste mês'}</p>
    </section>`;
  }

  function accounts() {
    const accounts = financial.accounts();
    const visible = accounts.map(account => {
      const bank = financial.bank(account.institutionId);
      const unique = accounts.filter(a => a.institutionId === account.institutionId).length === 1;
      return { id: account.institutionId, balance: account.balanceCents,
        name: escapeText((unique && bank?.name) || account.displayName || 'Conta'),
        color: /^#[a-f0-9]{6}$/i.test(bank?.brandColor) ? bank.brandColor : '#8b919d' };
    });
    const withBalance = visible.filter(bank => financial.hidden || bank.balance !== 0);
    const zeroBalance = visible.filter(bank => !financial.hidden && bank.balance === 0);
    const total = visible.length ? financial.summary().balanceCents : null;
    const magnitude = visible.reduce((sum, bank) => sum + Math.abs(bank.balance || 0), 0);
    const distributionLabel = financial.hidden ? 'Valores ocultos' : magnitude === 0 ? 'Nenhum saldo para distribuir' :
      'Participação pelo valor absoluto dos saldos: ' + visible.filter(bank=>bank.balance!=null).map(bank =>
        bank.name + ' ' + (Math.abs(bank.balance) / magnitude * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%'
      ).join(', ');
    const segments = financial.hidden || magnitude === 0 ? '' : visible.filter(bank => bank.balance != null && bank.balance !== 0).map(bank =>
      `<span style="flex:${Math.abs(bank.balance)};background:${bank.color}"></span>`).join('');
    return `<section class="p-account-card p-balance-card">
      <button class="p-card-title p-banks-toggle" data-p-banks-toggle type="button"
        aria-expanded="${banksExpanded}" aria-controls="p-banks-collapse"
        aria-label="${banksExpanded ? 'Recolher bancos' : 'Expandir bancos'}">
        <span>Saldo em contas${visible.some(b=>b.balance==null)?' · parcial':''}</span><span class="p-chevron" aria-hidden="true">›</span>
      </button>
      <strong class="p-total ${financial.hidden || !total ? '' : total < 0 ? 'neg' : 'pos'}">${value(total)}</strong>
      <div class="p-distribution" role="img" aria-label="${distributionLabel}">${segments}</div>
      <div id="p-banks-collapse" class="p-banks-collapse ${banksExpanded ? '' : 'is-collapsed'}" ${banksExpanded ? '' : 'inert'}>
      <div class="p-banks">${visible.length ? "" : "<p class=muted>Nenhuma conta disponível.</p>"}${withBalance.map(bank => `<a class="p-bank-row" href="#financas">
        ${bankImage(bank.id)}
        <span class="p-bank-name"><strong>${bank.name}</strong></span>
        <span class="p-bank-value ${financial.hidden ? '' : bank.balance < 0 ? 'neg' : 'pos'}"><span>${value(bank.balance)}</span></span>
      </a>`).join('')}${zeroBalance.length ? `<a class="p-bank-row" href="#financas">
        <span class="p-other-bank-icons" aria-hidden="true">${zeroBalance.map(bank => bankImage(bank.id)).join('')}</span>
        <span class="p-bank-name"><strong>Outras contas</strong></span>
        <span class="p-bank-value"><span>${value(0)}</span></span>
      </a>` : ''}</div></div>
    </section>`;
  }

  function alerts() {
    const next = financial.payments(7);
    if (!next.length) return '<section class="p-account-card p-alert-card"><h2>Sem alertas</h2><p>Nenhum pagamento previsto nos próximos 7 dias.</p></section>';
    return `<section class="p-account-card p-alert-card"><h2>Vencimentos nos próximos 7 dias</h2>
      ${next.map(item=>`<p>${dateLabel(item.dueDate)} · ${escapeText(item.description || 'Pagamento')} · ${financial.amount(item.amountCents)}</p>`).join('')}</section>`;
  }

  V.inicio = () => `<div class="pierre-home">
    <div class="p-aurora" aria-hidden="true"></div>
    <header class="p-toolbar">
      <div class="nilo-brand-profile"><a class="p-avatar nilo-profile-avatar" href="#configuracoes" aria-label="Meu perfil"><img src="brand/nilo/mascote-nilo-transparente.png" alt="" draggable="false"></a></div>
      <div class="p-toolbar-right">
        <button class="p-eye" data-p-hide aria-label="${financial.hidden ? 'Mostrar valores' : 'Ocultar valores'}" aria-pressed="${financial.hidden}">${eye}</button>
        ${bankPicker()}
      </div>
    </header>
    <div class="p-greeting"><h1>${greeting()}, Danilo</h1><p>Você está no Nilo</p></div>
    ${NiloData.review.pending.length ? `<a class="p-account-card review-link" href="#pendentes">Pendentes <b>${NiloData.review.pending.length}</b><span aria-hidden="true">›</span></a>` : ''}
    ${accounts()}
    ${cashFlow()}
    ${alerts()}
    ${categories()}
  </div>`;

  const previousRender = render;
  render = function renderHome() {
    if (!dataReady) return;
    const route = Object.hasOwn(V,location.hash.slice(1)) ? location.hash.slice(1) : 'inicio';
    document.body.classList.toggle('pierre-home-mode', route === 'inicio');
    previousRender();
    if (route !== 'inicio') return;
    const view = document.getElementById('view');
    const banksToggle = view.querySelector('[data-p-banks-toggle]');
    banksToggle.onclick = () => {
      banksExpanded = !banksExpanded;
      banksToggle.setAttribute('aria-expanded', String(banksExpanded));
      banksToggle.setAttribute('aria-label', banksExpanded ? 'Recolher bancos' : 'Expandir bancos');
      const panel = view.querySelector('#p-banks-collapse');
      panel.classList.toggle('is-collapsed', !banksExpanded);
      panel.inert = !banksExpanded;
    };
    view.querySelector('[data-p-hide]').onclick = () => {
      financial.toggle();
      render();
    };
    const picker = view.querySelector('[data-p-picker]');
    const menu = view.querySelector('#p-bank-menu');
    picker.onclick = () => {
      menu.hidden = !menu.hidden;
      picker.setAttribute('aria-expanded', String(!menu.hidden));
    };
    view.querySelectorAll('[data-p-select-bank]').forEach(option => option.onclick = () => {
      financial.select(option.dataset.pSelectBank);
      render();
      document.querySelector('[data-p-picker]').focus();
    });

  };
  function closeBankMenu(restoreFocus) {
    const picker = document.querySelector('[data-p-picker]');
    const menu = document.querySelector('#p-bank-menu');
    if (!picker || !menu || menu.hidden) return;
    menu.hidden = true;
    picker.setAttribute('aria-expanded', 'false');
    if (restoreFocus) picker.focus();
  }
  document.addEventListener('click', event => {
    if (!event.target.closest('[data-p-picker], #p-bank-menu')) closeBankMenu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeBankMenu(true);
  });
})();
