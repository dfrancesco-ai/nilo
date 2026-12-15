// Um filtro e uma preferência de privacidade para toda a navegação.
const financial = (() => {
  let hidden = false;
  let institution = 'all';
  let statementSearch = '';
  let statementType = 'all';
  const scope = () => institution === 'all' ? {} : { institutionId: institution };
  const summary = () => NiloData.getSummary(scope());
  const accounts = () => NiloData.listAccounts(scope());
  const banks = () => NiloData.listInstitutions();
  const bank = id => banks().find(item => item.id === id);
  const bankName = id => bank(id)?.name || 'Conta';
  const money = value => hidden ? '••••' : Number.isFinite(value) ? srNeg(value) : '—';
  const amount = value => `<span class="num ${hidden || !value ? '' : value < 0 ? 'neg' : 'pos'}">${money(value)}</span>`;
  const transfer = item => item.kind === 'transfer' || (item.categoryId ?? item.categoria_id) === 'transferencia_propria';
  const movementAmount = (value, own) => own
    ? `<span class="num transfer-value">${ic('transfer','aria-hidden="true"')}<span class="finance-sr-only">Transferência própria </span>${money(value)}</span>`
    : amount(value);
  function dueLabel(iso) {
    const today = civil(NiloData.getToday());
    return +civil(iso) === +today ? 'hoje' : +civil(iso) === +addD(today,1) ? 'amanhã' : dateLabel(iso);
  }
  function accountNames(items) {
    return new Map(items.map(a => {
      const name = bank(a.institutionId)?.name;
      const unique = !items.some(b => b.id !== a.id && b.institutionId === a.institutionId);
      return [a.id, (unique && name) || a.displayName || name || 'Conta'];
    }));
  }

  const labels = new Map([['salario','Salário'],['saude','Saúde'],['dividas','Dívidas'],['cartao','Cartão'],['transferencia','Transferência']]);
  const category = id => {
    if (!id) return 'Categoria a definir';
    return NiloData.review.categories.find(c=>c.id===id)?.nome || labels.get(id) || String(id).replace(/[-_]/g,' ').replace(/^./, c => c.toUpperCase());
  };
  function transactions(monthOnly = false, limit = Infinity) {
    const params = monthOnly ? { ...scope(), ...summary().period } : scope();
    const rows = [];
    let cursor;
    do {
      const page = NiloData.listTransactions({ ...params, cursor, limit: Math.min(limit, 250) });
      rows.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor && rows.length < limit);
    return rows;
  }
  function categories() {
    const totals = new Map();
    for(const item of NiloData.review.spendingFor(institution)){
      if(!item.confirmados_centavos) continue;
      const name=item.nome || (item.categoria_id ? category(item.categoria_id) : 'Sem categoria');
      totals.set(name,(totals.get(name)||0)+item.confirmados_centavos);
    }
    return totals;
  }
  const upcoming = (days = 35) => NiloData.listUpcoming({ ...scope(), days });
  const payments = days => upcoming(days).filter(item => item.amountCents < 0);
  // Caminhos literais para a verificação e a sincronização dos recursos locais.
  const bankAssets = {
    itau: '<img src="assets/itau.png" alt="" draggable="false">',
    santander: '<img src="assets/santander.png" alt="" draggable="false">',
    xp: '<img src="assets/xp.png" alt="" draggable="false">',
    bradesco: '<img src="assets/bradesco.png" alt="" draggable="false">',
    revolut: '<img src="assets/revolut.png" alt="" draggable="false">',
    inter: '<img src="assets/inter.png" alt="" draggable="false">',
    nubank: '<img src="assets/nubank.png" alt="" draggable="false">'
  };
  const bankMark = id => {
    const key = bank(id)?.logoKey;
    return Object.hasOwn(bankAssets, key)
      ? `<span class="p-bank-icon ${key}">${bankAssets[key]}</span>`
      : `<span class="p-bank-icon finance-generic" aria-hidden="true">${ic('bank')}</span>`;
  };
  const eye = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 12s3-5 9-5 9 5 9 5"/><circle cx="12" cy="12" r="3"/></svg>';
  const normalizeSearch = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');

  function statementIcon(item) {
    if (item.tr) return ic('transfer');
    if (item.v > 0) return ic('bank');
    if (item.cat === 'Saúde') return ic('heart');
    if (item.cat === 'Transporte') return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 10 2-5h12l2 5M3 10h18v8H3zM6 18v2M18 18v2M6 14h2M16 14h2"/></svg>';
    if (item.cat === 'Restaurantes') return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3v7M8 3v7M11 3v7M5 8h6M8 10v11M18 3c-3 4-3 8 0 9v9M18 3v9"/></svg>';
    return ic(item.cat === 'Mercado' ? 'note' : 'card');
  }

  function statementResults({ limit = Infinity, applyFilters = true } = {}) {
    const query = applyFilters ? normalizeSearch(statementSearch.trim()) : '';
    const scoped = accounts();
    const labels = accountNames(scoped);
    const fullNames = new Map(scoped.map(a=>[a.id,a.displayName]));
    const filtered = transactions(location.hash === '#movs', limit).map(tx => ({
      id:tx.id, pending: tx.status && tx.status !== 'posted', d: tx.effectiveDate, v: tx.amountCents, tr: transfer(tx), full: fullNames.get(tx.accountId),
      desc: tx.description || 'Movimentação', cat: category(tx.categoryId),
      account: labels.get(tx.accountId) || 'Conta'
    })).filter(item => (!applyFilters || statementType === 'all' ||
      (!item.tr && (statementType === 'in' ? item.v > 0 : item.v < 0)))
      && (!query || normalizeSearch(`${item.desc} ${item.cat} ${item.account} ${item.full || ""}`).includes(query)));
    const recent = filtered.slice(0, limit);
    if (!recent.length) return '<p class="muted finance-statement-empty" role="status">Nenhuma movimentação encontrada para esses filtros.</p>';
    const groups = new Map();
    recent.forEach(item => {
      if (!groups.has(item.d)) groups.set(item.d, []);
      groups.get(item.d).push(item);
    });
    const today = civil(NiloData.getToday());
    return [...groups].map(([iso, items]) => {
      const date = civil(iso);
      const label = `${+date === +today ? 'Hoje' : +date === +addD(today,-1) ? 'Ontem' : DIAS[date.getDay()] || 'Data indisponível'} · ${dateLabel(iso)}`;
      const posted = items.filter(item => !item.tr && !item.pending);
      const total = posted.reduce((sum, item) => sum + item.v, 0);
      return `<section class="finance-statement-day" aria-label="${label}">
        <div class="finance-statement-date"><h3>${label}</h3>${posted.length ? `<span class="finance-statement-day-total"><span class="finance-sr-only">${hidden ? '' : total < 0 ? 'Saída líquida dos itens exibidos: ' : 'Entrada líquida dos itens exibidos: '}</span>${amount(total)}</span>` : ''}</div>
        ${items.map(item => `<button type="button" class="finance-statement-row" data-classify-id="${escapeText(item.id)}" title="Alterar categoria ou transferência">
          <span class="finance-statement-icon" aria-hidden="true">${statementIcon(item)}</span>
          <span class="finance-statement-description"><b>${escapeText(item.desc)}</b>
            <small>${item.pending ? '<span class="pending-tag">Pendente</span>' : ''}<span>${escapeText(item.account)} · ${item.tr ? 'Transferência própria' : escapeText(item.cat === '?' ? 'Sem categoria' : item.cat)}</span></small></span>
          <span class="finance-statement-value"><span class="finance-sr-only">${hidden ? '' : item.tr ? 'Transferência: ' : item.v < 0 ? 'Saída: ' : 'Entrada: '}</span>${item.tr ? `<span class="num transfer-value">${money(item.v)}</span>` : amount(item.v)}</span>
        </button>`).join('')}
      </section>`;
    }).join('');
  }

  function statementControls() {
    return `<div class="finance-statement-controls">
        <label class="finance-statement-search">${ic('search')}<input type="search" data-finance-search aria-label="Pesquisar movimentações" placeholder="Pesquisar movimentações" value="${escapeText(statementSearch)}"></label>
        <div class="finance-statement-types" role="group" aria-label="Tipo de movimentação">${[['all', 'Todas'], ['in', 'Entradas'], ['out', 'Saídas']].map(([id, label]) => `<button type="button" data-finance-type="${id}" aria-pressed="${statementType === id}">${label}</button>`).join('')}</div>
      </div>`;
  }

  function miniStatement() {
    return `<section class="card finance-statement finance-statement-mini" aria-label="Últimas movimentações">
      <div class="head"><h2>Últimas movimentações</h2></div>
      <div>${statementResults({ limit: 4, applyFilters: false })}</div>
      <a class="finance-statement-more" href="#extrato">Abrir extrato completo <span aria-hidden="true">›</span></a>
    </section>`;
  }

  function currentBalance(compact = false) {
    const total = summary().balanceCents;
    const list = accounts();
    if (!list.length) return '<section class="card"><p class="muted">Nenhuma conta disponível.</p></section>';
    return `<div class="finance-current-balance ${compact ? 'is-compact' : ''}"><strong>${amount(total)}</strong><span class="finance-current-balance-label">${total == null ? 'Saldo indisponível' : list.some(a=>a.balanceCents==null) ? 'Saldo informado · parcial' : 'Saldo atual'}</span></div>`;
  }

  function upcomingCommitments() {
    const next = payments().slice(0, 3);
    return `<section class="card finance-upcoming" aria-label="Próximos compromissos financeiros">
      <a class="finance-upcoming-heading" href="#fluxo"><h2>Próximos compromissos financeiros</h2><span aria-hidden="true">›</span></a>
      ${next.length ? next.map(item => `<div class="finance-upcoming-row">
        <span class="finance-upcoming-icon" aria-hidden="true">${ic('cal')}</span>
        <div class="finance-upcoming-description"><b>${escapeText(item.description)}</b><small>Vence ${dueLabel(item.dueDate)}</small></div>
        <span class="finance-upcoming-value"><span class="finance-sr-only">${hidden ? '' : 'Pagamento previsto: '}</span>${movementAmount(item.amountCents,transfer(item))}</span>
      </div>`).join('') : `<p class="muted finance-upcoming-empty">${institution === 'all' ? 'Nenhum pagamento previsto nos próximos 35 dias.' : 'Nenhum pagamento vinculado a este banco nos próximos 35 dias.'}</p>`}
    </section>`;
  }

  function toolbar(current) {
    const filtered = current === 'inicio' || FINANCE_ROUTES.some(([route]) => route === current);
    const showEye = filtered || current === 'pendentes';
    const institutionIds = filtered ? banks().map(item => item.id) : [];
    const selected = institution === 'all' ? institutionIds : [institution];
    return `<header class="p-toolbar finance-toolbar">
      ${current === 'extrato' ? '<a class="finance-statement-back" href="#financas" aria-label="Voltar para Contas"><span aria-hidden="true">‹</span> Contas</a>' : '<div class="nilo-brand-profile"><a class="p-avatar nilo-profile-avatar" href="#configuracoes" aria-label="Meu perfil"><img src="brand/nilo/mascote-nilo-transparente.png" alt="" draggable="false"></a></div>'}
      <div class="p-toolbar-right">
        ${showEye ? `<button class="p-eye" data-finance-visibility type="button" aria-label="${hidden ? 'Mostrar valores' : 'Ocultar valores'}" aria-pressed="${hidden}">${eye}</button>` : `<a class="p-eye" href="#inicio" aria-label="Voltar ao Início">${ic("home")}</a>`}
        ${filtered ? `<button class="p-bank-picker" data-finance-bank type="button" aria-expanded="false" aria-controls="finance-bank-menu" aria-label="Filtrar bancos: ${institution === 'all' ? 'Todos os bancos' : escapeText(bankName(institution))}"><span class="p-mini-banks" aria-hidden="true">${selected.slice(0, 3).map(bankMark).join('')}<span>${ic("down")}</span></span></button>` : ""}
      </div>
      ${filtered ? `<div class="p-bank-menu" id="finance-bank-menu" role="group" aria-label="Selecione um banco" hidden>
        <button class="p-bank-option" data-finance-select="all" type="button" aria-pressed="${institution === 'all'}"><span class="p-menu-all-icon" aria-hidden="true">${ic('bank')}</span><span>Todos os bancos</span><span class="p-bank-check" aria-hidden="true">${institution === 'all' ? '✓' : ''}</span></button>
        ${institutionIds.map(id => `<button class="p-bank-option" data-finance-select="${escapeText(id)}" type="button" aria-pressed="${institution === id}">${bankMark(id)}<span>${escapeText(bankName(id))}</span><span class="p-bank-check" aria-hidden="true">${institution === id ? '✓' : ''}</span></button>`).join('')}
        <a class="p-bank-manage" href="#configuracoes">Configurações</a>
      </div>` : ""}
    </header>`;
  }
  function top(current) {
    if (current === 'extrato') return header('Extrato','Toque em uma movimentação para alterar a categoria ou marcar uma transferência própria.');
    return header('Finanças', '') + `
      <nav class="finance-tabs" aria-label="Visões financeiras">
        ${[['financas', 'Contas'], ['cartoes', 'Cartões'], ['dividas', 'Dívidas'], ['analise', 'Análise'], ['investimentos', 'Invest.']].map(([route, label]) =>
          `<a href="#${route}" ${route==="investimentos"?'aria-label="Investimentos"':""} ${route === current ? 'aria-current="page"' : ''}>${label}</a>`).join('')}
      </nav>`;
  }

  V.financas = () => top('financas') + currentBalance() + miniStatement() + upcomingCommitments();

  V.extrato = () => top('extrato') + currentBalance(true) + `<section class="card finance-statement finance-statement-full">
    ${statementControls()}<div data-finance-statement>${statementResults()}</div>
  </section>`;

  V.cartoes = () => top('cartoes') + '<div class="finance-card-list"></div>';

  const positions = () => NiloData.listInvestments(scope());
  const invested = items => items.every(item=>Number.isFinite(item.valueCents))
    ? items.reduce((sum,item)=>sum+item.valueCents,0) : null;
  V.investimentos = () => {
    const items = positions();
    return top('investimentos') + `<section class="card accounts-overview">
      <h2>Investimentos</h2>
      ${items.length ? `<div class="big">${amount(invested(items))}</div>` : ''}
      <div class="list">${items.map(item => `<div class="row bank-row">${bankMark(item.institutionId)}
        <div class="t"><b>${escapeText(item.displayName || 'Investimento')}</b><small>${escapeText([bank(item.institutionId)?.name,item.detail].filter(Boolean).join(' · '))}</small></div>
        <div class="v">${amount(item.valueCents)}</div></div>`).join('') ||
        '<p class="muted">Nenhum investimento disponível.</p>'}</div></section>`;
  };

  function scheduled(items, empty) {
    return items.map(item => `<div class="row bank-row">${bankMark(item.institutionId)}
      <div class="t"><b>${escapeText(item.description || 'Pagamento')}</b><small>${escapeText(bankName(item.institutionId))} · ${dateLabel(item.dueDate)}</small></div>
      <div class="v">${movementAmount(item.amountCents,transfer(item))}</div></div>`).join('') || `<p class="muted">${empty}</p>`;
  }
  V.dividas = () => {
    const installments = payments().filter(item => item.categoryId === 'dividas');
    return top('dividas') + `<section class="card accounts-overview"><h2>Próximas parcelas</h2>
      <div class="list">${scheduled(installments, 'Nenhuma parcela informada para os próximos 35 dias.')}</div></section>
      <section class="card"><div class="head">${ic('target')}<h2>Simulador de quitação</h2></div>
      <p class="muted">Para simular a quitação, precisamos do saldo devedor, da taxa de juros e do prazo de cada contrato.</p></section>`;
  };

  function breakdown() {
    const totals = hidden ? [...categories()] : [...categories()].sort((a,b)=>b[1]-a[1]);
    return `<section class="card accounts-overview"><h2>Gastos por categoria</h2>
      <div class="list">${totals.map(([name,total])=>`<div class="row"><span class="t">${escapeText(name)}</span><span class="v">${amount(-total)}</span></div>`).join('') || '<p class="muted">Nenhum gasto neste mês.</p>'}</div></section>`;
  }
  V.analise = () => {
    const {incomeCents,expenseCents,netCents} = summary();
    return top('analise') + reviewAnalysis() + `<section class="card accounts-overview"><h2>Fluxo nas contas</h2><p class="muted finance-footnote">Este mês</p><div class="list">
      <div class="row"><span class="t">Entradas</span><span class="v">${amount(incomeCents)}</span></div>
      <div class="row"><span class="t">Saídas</span><span class="v">${amount(-expenseCents)}</span></div>
      <div class="row"><span class="t">Resultado</span><span class="v">${amount(netCents)}</span></div></div></section>`;
  };

  V.movs = () => header('Movimentações','Este mês') + `<section class="card finance-statement finance-statement-full">
    ${statementControls()}<div data-finance-statement>${statementResults()}</div></section>`;
  V.planejar = () => header('Planejamento','Este mês') + breakdown() +
    `<section class="card"><h2>Próximas assinaturas</h2><div class="list">${scheduled(payments().filter(item=>item.categoryId==='assinaturas'),'Nenhuma assinatura prevista.')}</div></section>`;
  V.patrimonio = () => {
    const items = positions();
    return header('Patrimônio','Saldos disponíveis') + `<section class="card"><h2>Ativos</h2>
      <div class="row"><span class="t">Contas</span>${amount(accounts().length ? summary().balanceCents : null)}</div>
      <a class="row" href="#investimentos"><span class="t">Investimentos</span>${amount(items.length ? invested(items) : null)} ›</a>
      <p class="muted">O patrimônio líquido depende dos saldos devedores dos contratos.</p></section>`;
  };

  let horizon = 35;
  V.fluxo = () => {
    const balance = accounts().length ? summary().balanceCents : null;
    let projected = balance;
    const days = new Map();
    // listUpcoming fornece só a próxima ocorrência de cada regra por chamada.
    for (let offset = 0; offset <= horizon; offset += 28) {
      const start = addD(civil(NiloData.getToday()), offset);
      const from = `${start.getFullYear()}-${pad(start.getMonth()+1)}-${pad(start.getDate())}`;
      const windowDays = Math.min(27,horizon-offset);
      for (const item of NiloData.listUpcoming({...scope(),from,days:windowDays})) {
        if (!days.has(item.dueDate)) days.set(item.dueDate,[]);
        days.get(item.dueDate).push(item);
      }
    }
    const rows = [...days].map(([date,items])=>{
      const net = items.reduce((sum,item)=>sum+item.amountCents,0);
      if (projected != null) projected += net;
      const label = escapeText(items.map(item=>item.description).join(' · '));
      return `<tr><td>${dateLabel(date)}<small class="evm">${label}</small></td><td class="ev">${label}</td><td>${movementAmount(net,items.every(transfer))}</td><td>${amount(projected)}</td></tr>`;
    }).join('');
    return header('Fluxo diário','Projeção com os compromissos informados') +
      `<div class="grid"><section class="card c6"><div class="label">Hoje</div><div class="mid">${amount(balance)}</div></section>
      <section class="card c6"><div class="label">Em ${horizon} dias</div><div class="mid">${amount(rows ? projected : null)}</div></section></div>
      <div class="chips" role="group" aria-label="Período">${[15,35,60].map(n=>`<button class="chip" data-fd="${n}" aria-pressed="${horizon===n}">${n} dias</button>`).join('')}</div>
      ${rows ? `<div class="tablewrap"><table><thead><tr><th>Dia</th><th class="evh">Descrição</th><th>Fluxo</th><th>Saldo</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<section class="card"><p class="muted">Sem previsões para este período.</p></section>'}`;
  };

  FINANCE_ROUTES.push(['investimentos', 'Investimentos']);
  FINANCE_ROUTES.push(['analise', 'Análise']);
  FINANCE_ROUTES.push(['extrato', 'Extrato']);
  const baseRender = render;
  render = function renderFinance() {
    if (!dataReady) return;
    if (institution!=='all' && !bank(institution)) institution='all';
    baseRender();
    const page = location.hash.slice(1);
    const view = document.getElementById('view');
    view.querySelectorAll('[data-fd]').forEach(button=>button.onclick=()=>{ horizon=+button.dataset.fd; render(); });
    if (page !== 'extrato' && page !== 'movs') return;

    const search = view.querySelector('[data-finance-search]');
    if (search) {
      const results = view.querySelector('[data-finance-statement]');
      search.oninput = () => {
        statementSearch = search.value;
        results.innerHTML = statementResults();
      };
      view.querySelectorAll('[data-finance-type]').forEach(button => button.onclick = () => {
        statementType = button.dataset.financeType;
        view.querySelectorAll('[data-finance-type]').forEach(option => option.setAttribute('aria-pressed', String(option === button)));
        results.innerHTML = statementResults();
      });
    }
  };
  function bindToolbar(view) {
    const visibility = view.querySelector('[data-finance-visibility]');
    if (!visibility) return;
    visibility.onclick = () => {
      hidden = !hidden;
      render();
      document.querySelector('[data-finance-visibility]').focus();
    };
    const bankPicker = view.querySelector('[data-finance-bank]');
    const menu = view.querySelector('#finance-bank-menu');
    if (!bankPicker) return;
    bankPicker.onclick = () => {
      menu.hidden = !menu.hidden;
      bankPicker.setAttribute('aria-expanded', String(!menu.hidden));
    };
    view.querySelectorAll('[data-finance-select]').forEach(option => option.onclick = () => {
      institution = option.dataset.financeSelect;
      render();
      document.querySelector('[data-finance-bank]').focus();
    });
  }
  function closeBankMenu(restoreFocus = false) {
    const menu = document.getElementById('finance-bank-menu');
    const picker = document.querySelector('[data-finance-bank]');
    if (!menu || !picker || menu.hidden) return;
    menu.hidden = true;
    picker.setAttribute('aria-expanded', 'false');
    if (restoreFocus) picker.focus();
  }
  document.addEventListener('click', event => {
    if (!event.target.closest('[data-finance-bank], #finance-bank-menu')) closeBankMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeBankMenu(true);
  });
  return { toolbar, bindToolbar, transfer, movementAmount, accountNames, dueLabel, banks, bank, bankMark, scope, accounts, summary, categories, category, payments, money, amount,
    get hidden() { return hidden; }, toggle() { hidden = !hidden; },
    get institution() { return institution; }, select(id) { institution = id; }
  };
})();
