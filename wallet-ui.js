/* Carteira. O estado de abertura é local e os valores vêm do NiloData. */
(() => {
  /* Tags <img> literais por cartão: evita interpolação em `src`, que a checagem
     (tools/check.mjs) rejeita, e garante que os assets sejam verificados. */
  const CARD_IMG = {
    'cards/santander': '<img class="wallet-img" src="assets/cards/santander.webp" alt="" draggable="false">',
    'cards/revolut': '<img class="wallet-img" src="assets/cards/revolut.webp" alt="" draggable="false">'
  };
  const CARD_THUMB = {
    'cards/santander': '<img src="assets/cards/santander.webp" alt="" draggable="false">',
    'cards/revolut': '<img src="assets/cards/revolut.webp" alt="" draggable="false">'
  };

  const prefersReduced = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let openId = null;
  let flipped = false;
  const digits = value => /^\d{4}$/.test(value) ? String(value) : '';
  const day = n => Number.isInteger(n) && n > 0 && n <= 31 ? 'dia ' + n : '—';
  function present(card) {
    const name = card.displayName || financial.bank(card.institutionId)?.name || 'Cartão';
    const last = digits(card.last4);
    const closed = card.currentInvoiceCents == null && !!card.closedInvoiceDueDate;
    const invoice = closed ? card.closedInvoiceCents : card.currentInvoiceCents;
    const status = invoice == null ? 'indisponível' : closed ? 'fechada' : 'aberta';
    return { ...card, id: String(card.id), name, status,
      maskArt: financial.hidden || NiloData.source !== 'demo',
      final: financial.hidden ? '' : last,
      label: last && !financial.hidden ? `${name}, final ${last}` : name,
      invoice: invoice == null ? null : -invoice,
      image: Object.hasOwn(CARD_IMG, card.imageKey) ? card.imageKey : null };
  }

  function backMarkup(card) {
    const last = financial.hidden ? '' : digits(card.physicalLast4) || digits(card.last4);
    const due = card.status === 'fechada' ? dateLabel(card.closedInvoiceDueDate) : day(card.dueDay);
    return `<span class="wallet-back-top">
        <span class="wallet-back-thumb">${card.maskArt ? financial.bankMark(card.institutionId) : CARD_THUMB[card.image] || ''}</span>
        <span class="wallet-back-seal is-${card.status}">FATURA ${card.status.toUpperCase()}</span>
      </span>
      <span class="wallet-back-mid">
        <span class="wallet-back-num">Crédito •••• ${last} · Titular</span>
        <span class="wallet-back-product">${escapeText(card.name.toUpperCase())}</span>
        <span class="wallet-back-dates">Vence: ${due} · Fecha: ${day(card.closingDay)}</span>
      </span>
      <span class="wallet-back-foot">
        <span><small>${card.currentInvoiceEstimated ? 'Fatura estimada' : 'Valor da fatura'}</small><b>${financial.amount(card.invoice)}</b></span>
        <span><small>Disponível</small><b>${financial.amount(card.availableLimitCents)}</b></span>
      </span>`;
  }

  function detailMarkup(card) {
    const today = civil(NiloData.getToday());
    const body = (card.recentPurchases || []).slice(0,3).map(item => {
      const date = civil(item.date);
      const label = +date === +today ? 'Hoje' : +date === +addD(today,-1) ? 'Ontem' : dateLabel(item.date);
      const own = financial.transfer(item);
      return `<div class="wallet-line">
        <span class="wallet-line-desc"><b>${escapeText(item.description || 'Compra')}</b><small>${label} · ${item.status==='pending'?'Pendente · ':''}${own ? 'Transferência própria' : escapeText(financial.category(item.categoryId))}</small></span>
        <span class="wallet-line-val">${financial.movementAmount(item.amountCents,own)}</span>
      </div>`;
    }).join('');
    return `<section class="wallet-sec">
        <h3>${card.status==='fechada'?'Fatura fechada':card.currentInvoiceEstimated?'Fatura atual · estimativa':'Fatura atual'}</h3>
        <div class="wallet-kpi"><span class="wallet-kpi-val">${financial.amount(card.invoice)}</span><span class="wallet-status is-${card.status}">Fatura ${card.status}</span></div>
        <div class="wallet-meta"><span>Fechamento <b>${day(card.closingDay)}</b></span><span>Vencimento <b>${card.status==='fechada'?dateLabel(card.closedInvoiceDueDate):day(card.dueDay)}</b></span></div>
      </section>
      <section class="wallet-sec"><h3>Últimos lançamentos</h3>${body || '<p>Sem lançamentos disponíveis.</p>'}</section>`;
  }

  function walletMarkup(cards) {
    return `<div class="wallet" role="list">
      <div class="wallet-back-bar"><button type="button" class="wallet-back-btn" data-wallet-close aria-label="Fechar cartão e voltar à carteira"><span aria-hidden="true">‹</span> Carteira</button></div>
      ${cards.map(card => `<article class="wallet-item" role="listitem" data-card-id="${escapeText(card.id)}">
        <button type="button" class="wallet-card" data-wallet-toggle="${escapeText(card.id)}"
          data-label="${escapeText(card.label)}" aria-expanded="false" aria-pressed="false"
          aria-label="${escapeText(card.label)}. Toque para abrir.">
          <span class="wallet-flip">
            <span class="wallet-face wallet-face-front">${CARD_IMG[card.image] || `<span class="wallet-generic">${escapeText(card.label)}</span>`}
              ${card.image && card.maskArt ? `<span class="wallet-digits">•••• ${card.final}</span>` : ''}
            </span>
            <span class="wallet-face wallet-face-back">${backMarkup(card)}</span>
          </span>
        </button>
        <div class="wallet-detail"><div class="wallet-detail-inner">${detailMarkup(card)}</div></div>
      </article>`).join('')}
    </div>`;
  }

  function sizeWallet(wallet) {
    const width = wallet.clientWidth;
    if (width) wallet.style.setProperty('--wallet-h', Math.round(width / 1.586) + 'px');
  }

  function applyAria(wallet) {
    wallet.querySelectorAll('.wallet-item').forEach(item => {
      const id = item.dataset.cardId;
      const toggle = item.querySelector('[data-wallet-toggle]');
      const card = toggle.dataset;
      const active = !!openId && id === openId;
      item.classList.toggle('is-active', active);
      item.classList.toggle('is-collapsed', !!openId && !active);
      item.classList.toggle('is-flipped', active && flipped);
      toggle.setAttribute('aria-expanded', String(active));
      toggle.setAttribute('aria-pressed', String(active && flipped));
      if (active) {
        toggle.setAttribute('aria-label', flipped
          ? `${card.label}. Mostrando o verso; toque para ver a frente.`
          : `${card.label}. Toque para ver o verso.`);
      } else {
        toggle.setAttribute('aria-label', `${card.label}. Toque para abrir.`);
      }
      const detail = item.querySelector('.wallet-detail');
      detail.toggleAttribute('inert', !active);
      detail.setAttribute('aria-hidden', String(!active));
    });
  }

  function setOpen(wallet, id) {
    openId = id;
    flipped = false;
    wallet.classList.toggle('is-open', !!id);
    applyAria(wallet);
    if (id) {
      const bar = wallet.querySelector('.wallet-back-bar');
      if (bar && bar.scrollIntoView) bar.scrollIntoView({ block: 'start', behavior: prefersReduced() ? 'auto' : 'smooth' });
    }
  }

  function flip(wallet) {
    flipped = !flipped;
    applyAria(wallet);
  }

  function focusToggle(wallet, id) {
    const toggle = wallet.querySelector(`[data-wallet-toggle="${CSS.escape(id)}"]`);
    if (toggle) toggle.focus();
  }

  function render(view) {
    const list = view.querySelector('.finance-card-list');
    if (!list) return;

    const cards = NiloData.listCards(financial.scope()).map(present);
    if (!cards.length) {
      openId = null;
      flipped = false;
      list.innerHTML = '<section class="card wallet-empty"><p class="muted">Nenhum cartão nesta instituição.</p></section>';
      return;
    }
    list.innerHTML = walletMarkup(cards);
    const wallet = list.querySelector('.wallet');
    sizeWallet(wallet);

    wallet.querySelectorAll('[data-wallet-toggle]').forEach(toggle => {
      toggle.addEventListener('click', () => {
        const id = toggle.dataset.walletToggle;
        if (openId === id) flip(wallet);
        else setOpen(wallet, id);
      });
    });
    const back = wallet.querySelector('[data-wallet-close]');
    if (back) back.addEventListener('click', () => {
      const id = openId;
      setOpen(wallet, null);
      if (id) focusToggle(wallet, id);
    });

    /* Preserva o lado e o cartão ao alternar privacidade ou banco. */
    if (openId && cards.some(card => card.id === openId)) {
      wallet.classList.add('is-open');
    } else {
      openId = null;
      flipped = false;
    }
    applyAria(wallet);
  }

  /* Listeners globais registrados uma única vez. */
  if (!window.__niloWalletBound) {
    window.__niloWalletBound = true;
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !openId) return;
      const wallet = document.querySelector('.wallet.is-open');
      if (!wallet) return;
      const id = openId;
      setOpen(wallet, null);
      focusToggle(wallet, id);
    });
    window.addEventListener('resize', () => {
      const wallet = document.querySelector('.wallet');
      if (wallet) sizeWallet(wallet);
    });
  }

  const previousRender = window.render;
  window.render = function renderWallet() {
    if (!dataReady) return;
    previousRender();
    const route = location.hash.slice(1) || 'inicio';
    if (route !== 'cartoes') return;
    const view = document.getElementById('view');
    if (view) render(view);
  };

})();
