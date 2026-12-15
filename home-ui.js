(() => {
  let banksExpanded = true;
  const { bankMark: bankImage, money: value } = financial;
  function greeting(){
    const hour=Number(new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
    return hour<12?'Bom dia':hour<18?'Boa tarde':'Boa noite';
  }
  function cashFlow() {
    const { incomeCents: incoming, expenseCents: outgoing, netCents: net } = financial.summary();
    const scale = Math.max(incoming, outgoing, 1);
    const bar = (amount, type) => `<div class="p-flow-track" aria-hidden="true"><span class="${type}" style="width:${financial.hidden ? 0 : amount / scale * 100}%"></span></div>`;
    return `<section class="p-account-card p-flow-card">
      <a class="p-card-title" href="#movs"><span>Fluxo de caixa nas contas · este mês</span><span aria-hidden="true">›</span></a>
      <div class="p-flow-line"><strong>Entrada</strong><span class="${financial.hidden || !incoming ? '' : 'pos'}">${value(incoming)}</span></div>
      ${bar(incoming, 'p-flow-in')}
      <div class="p-flow-line"><strong>Saída</strong><span class="${financial.hidden || !outgoing ? '' : 'neg'}">${value(-outgoing)}</span></div>
      ${bar(outgoing, 'p-flow-out')}
      <div class="p-flow-net"><strong>Fluxo de caixa</strong><span class="${financial.hidden || net === 0 ? '' : net < 0 ? 'neg' : 'pos'}">${value(net)}</span></div>
    </section>`;
  }

  function categories() {
    const totals = financial.categories();
    const total = [...totals.values()].reduce((sum,n)=>sum+n,0);
    const colors = ['#749ee6','#39b589','#dfaa54','#9696ab'];
    const sorted = [...totals].sort((a,b)=>b[1]-a[1]);
    const top = sorted.slice(0,3);
    if (sorted.length > 3) top.push(['Demais categorias', sorted.slice(3).reduce((sum,[,v])=>sum+v,0)]);
    return `<section class="p-account-card p-category-card">
      <a href="#analise">Gastos confirmados · este mês <span aria-hidden="true">›</span></a>
      <strong class="p-total">${financial.amount(-total)}</strong>
      ${financial.hidden || !total ? `<p class="p-category-count">${financial.hidden ? 'Valores ocultos' : 'Sem gastos neste mês'}</p>` :
        `<div class="p-category-distribution" aria-hidden="true">${top.map(([,amount],i) =>
          `<span style="flex:${amount};background:${colors[i]}"></span>`).join('')}</div>
        <ul class="category-legend">${top.map(([name,amount],i)=>
          `<li><i style="background:${colors[i]}"></i>${escapeText(name)}<span>${(amount/total).toLocaleString('pt-BR',{style:'percent',maximumFractionDigits:1})}</span></li>`).join('')}</ul>`}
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
    const total = visible.some(b => b.balance != null) ? financial.summary().balanceCents : null;
    const magnitude = visible.reduce((sum, bank) => sum + Math.abs(bank.balance || 0), 0);
    const distributionLabel = financial.hidden ? 'Valores ocultos' : magnitude === 0 ? 'Nenhum saldo para distribuir' :
      'Participação pelo valor absoluto dos saldos: ' + visible.filter(bank=>bank.balance!=null).map(bank =>
        bank.name + ' ' + (Math.abs(bank.balance) / magnitude * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%'
      ).join(', ');
    const showDistribution = !financial.hidden && visible.filter(b=>b.balance).length > 1;
    const segments = !showDistribution ? '' : visible.filter(bank => bank.balance != null && bank.balance !== 0).map(bank =>
      `<span style="flex:${Math.abs(bank.balance)};background:${bank.color}"></span>`).join('');
    return `<section class="p-account-card p-balance-card">
      <button class="p-card-title p-banks-toggle" data-p-banks-toggle type="button"
        aria-expanded="${banksExpanded}" aria-controls="p-banks-collapse"
        aria-label="${banksExpanded ? 'Recolher bancos' : 'Expandir bancos'}">
        <span>Saldo em contas${visible.length && total == null ? ' · indisponível' : visible.some(b=>b.balance==null)?' · parcial':''}</span><span class="p-chevron" aria-hidden="true">›</span>
      </button>
      <strong class="p-total ${financial.hidden || !total ? '' : total < 0 ? 'neg' : 'pos'}">${value(total)}</strong>
      ${segments ? `<div class="p-distribution" role="img" aria-label="${distributionLabel}">${segments}</div>` : ""}
      <div id="p-banks-collapse" class="p-banks-collapse ${banksExpanded ? '' : 'is-collapsed'}" ${banksExpanded ? '' : 'inert'}>
      <div class="p-banks">${visible.length ? "" : "<p class=muted>Nenhuma conta disponível.</p>"}${withBalance.map(bank => `<a class="p-bank-row" href="#financas">
        ${bankImage(bank.id)}
        <span class="p-bank-name"><strong>${bank.name}</strong></span>
        <span class="p-bank-value ${financial.hidden || bank.balance == null ? '' : bank.balance < 0 ? 'neg' : 'pos'}"><span>${value(bank.balance)}</span></span>
      </a>`).join('')}${zeroBalance.length ? `<a class="p-bank-row" href="#financas">
        <span class="p-other-bank-icons" aria-hidden="true">${zeroBalance.slice(0,3).map(bank => bankImage(bank.id)).join('')}</span>
        <span class="p-bank-name"><strong>${zeroBalance.length === 1 ? zeroBalance[0].name : `Outras contas (${zeroBalance.length})`}</strong></span>
        <span class="p-bank-value"><span>${value(0)}</span></span>
      </a>` : ''}</div></div>
    </section>`;
  }

  function alerts() {
    const next = financial.payments(7);
    if (!next.length) return '<section class="p-account-card p-alert-card"><h2>Sem alertas</h2><p>Nenhum pagamento previsto nos próximos 7 dias.</p></section>';
    return `<section class="p-account-card p-alert-card"><h2>Vencimentos nos próximos 7 dias</h2>
      ${next.map(item=>`<div class="alert-payment"><span>${escapeText(item.description || 'Pagamento')}<small>Vence ${financial.dueLabel(item.dueDate)}</small></span>${financial.movementAmount(item.amountCents,financial.transfer(item))}</div>`).join('')}</section>`;
  }

  V.inicio = () => `<div class="pierre-home">
    <div class="p-aurora" aria-hidden="true"></div>
    ${financial.toolbar("inicio")}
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
    financial.bindToolbar(view);
  };
})();
