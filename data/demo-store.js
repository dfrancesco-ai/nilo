/*
 * NiloData — leitura do snapshot local ou do cenário de demonstração.
 *
 * Regras do contrato respeitadas aqui:
 *  - Quantias inteiras em centavos, assinadas (entradas positivas, saídas
 *    negativas). Saldos podem ser negativos. Moeda explícita BRL.
 *  - Transferências entre contas próprias são duas transações assinadas ligadas
 *    por `transferGroupId`; aparecem no extrato, mas não contam como
 *    receita/despesa no fluxo consolidado.
 *  - Período de leitura: `from` inclusivo, `to` exclusivo.
 *  - Paginação de transações por cursor opaco: retorno `{items, nextCursor}`.
 *  - Resumo: `expenseCents` é magnitude positiva e `netCents = income - expense`.
 *
 * Sem credenciais. No cenário de demonstração, datas de
 * transação são geradas de forma relativa a "hoje", então o cenário é estável
 * conforme o calendário, e determinístico quando `today` é injetado (testes).
 *
 * Empacotamento UMD simples:
 *  - Navegador (script clássico): expõe `window.NiloData`.
 *  - Node (testes): `require('.../demo-store.js')` devolve a mesma API.
 */
(function (root, factory) {
  'use strict';
  var api = factory(typeof document !== 'undefined');
  if (typeof document !== 'undefined') {
    root.NiloStore = api;
    return;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.NiloData = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (browser) {
  'use strict';

  var CONTRACT_VERSION = '0.1.0-demo';
  var CURRENCY = 'BRL';
  var TIME_ZONE = 'America/Sao_Paulo';
  var DEFAULT_LIMIT = 25;

  /* ----------------------------- utilidades de data ----------------------------- */

  // Normaliza um Date para a meia-noite local (apenas a data civil importa).
  function startOfDay(date) {
    var d = new Date(date.getTime());
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function startOfToday() {
    return startOfDay(new Date());
  }

  // Formata um Date como 'YYYY-MM-DD' em horário local.
  function toYMD(date) {
    var y = date.getFullYear();
    var m = String(date.getMonth() + 1).padStart(2, '0');
    var d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function addDays(date, n) {
    var d = new Date(date.getTime());
    d.setDate(d.getDate() + n);
    return d;
  }

  // Aceita Date ou string 'YYYY-MM-DD'; devolve string 'YYYY-MM-DD' ou null.
  // Comparar strings ISO lexicograficamente equivale a comparar as datas.
  function coerceYMD(value) {
    if (value == null) return null;
    if (value instanceof Date) return toYMD(value);
    if (typeof value === 'string') return value.slice(0, 10);
    return null;
  }

  // Próxima data civil com o dia-do-mês informado, em ou após `from` (inclusive).
  function nextMonthlyDate(from, dayOfMonth) {
    var d = new Date(from.getFullYear(), from.getMonth(), dayOfMonth);
    d.setHours(0, 0, 0, 0);
    if (d < from) {
      d = new Date(from.getFullYear(), from.getMonth() + 1, dayOfMonth);
      d.setHours(0, 0, 0, 0);
    }
    return d;
  }

  /* ----------------------------- cursor opaco ----------------------------- */
  // Cursor de keyset: guarda o id do último item devolvido. Opaco para a UI.

  function encodeCursor(payload) {
    var s = JSON.stringify(payload);
    if (typeof Buffer !== 'undefined') return Buffer.from(s, 'utf8').toString('base64');
    return btoa(unescape(encodeURIComponent(s)));
  }

  function decodeCursor(cursor) {
    if (!cursor) return null;
    try {
      var s = (typeof Buffer !== 'undefined')
        ? Buffer.from(cursor, 'base64').toString('utf8')
        : decodeURIComponent(escape(atob(cursor)));
      return JSON.parse(s);
    } catch (e) {
      return null;
    }
  }

  /* ----------------------------- cenário canônico ----------------------------- */
  /*
   * CENÁRIO CANÔNICO — APROVADO POR DANILO EM 11/12/2026.
   *
   * Usa os sete bancos de Danilo, cada um com logo em webapp/assets:
   * itau, santander, xp, bradesco, revolut, inter, nubank (mais a carteira
   * manual, sem instituição). O remapeamento provisório anterior
   * (Nubank->Santander, Inter->XP) foi removido. Cada `logoKey` é exatamente o
   * nome do arquivo em webapp/assets/{logoKey}.png. Cores de marca conforme
   * docs/equipe/logos.md. Saldos, transações, cartões, investimentos e
   * recorrências distribuídos entre os sete bancos. Dados fictícios de uso
   * pessoal; nada de dados reais.
   */
  function buildScenario(today) {
    var asOf = toYMD(today);

    var institutions = [
      { id: 'itau', name: 'Itaú', logoKey: 'itau', brandColor: '#ec7000' },
      { id: 'santander', name: 'Santander', logoKey: 'santander', brandColor: '#eb0000' },
      { id: 'xp', name: 'XP', logoKey: 'xp', brandColor: '#111827' },
      { id: 'bradesco', name: 'Bradesco', logoKey: 'bradesco', brandColor: '#cc092f' },
      { id: 'revolut', name: 'Revolut', logoKey: 'revolut', brandColor: '#191c1f' },
      { id: 'inter', name: 'Banco Inter', logoKey: 'inter', brandColor: '#fc6800' },
      { id: 'nubank', name: 'Nubank', logoKey: 'nubank', brandColor: '#820ad1' }
    ];

    // FinancialAccount: id próprio, distinto do id da instituição.
    // Saldos variados: Santander negativo, Revolut zerado (testa "Outras
    // contas"), demais positivos; carteira manual sem instituição.
    var accounts = [
      { id: 'acc_itau_cc', institutionId: 'itau', displayName: 'Itaú — conta corrente', type: 'checking', currency: CURRENCY, balanceCents: 1492040, balanceAsOf: asOf, connectionId: null, archivedAt: null },
      { id: 'acc_santander_cc', institutionId: 'santander', displayName: 'Santander — conta', type: 'checking', currency: CURRENCY, balanceCents: -1883, balanceAsOf: asOf, connectionId: null, archivedAt: null },
      { id: 'acc_xp_cc', institutionId: 'xp', displayName: 'XP — conta', type: 'checking', currency: CURRENCY, balanceCents: 311055, balanceAsOf: asOf, connectionId: null, archivedAt: null },
      { id: 'acc_bradesco_cc', institutionId: 'bradesco', displayName: 'Bradesco — conta corrente', type: 'checking', currency: CURRENCY, balanceCents: 86420, balanceAsOf: asOf, connectionId: null, archivedAt: null },
      { id: 'acc_revolut_cc', institutionId: 'revolut', displayName: 'Revolut — conta', type: 'checking', currency: CURRENCY, balanceCents: 0, balanceAsOf: asOf, connectionId: null, archivedAt: null },
      { id: 'acc_inter_cc', institutionId: 'inter', displayName: 'Inter — conta digital', type: 'checking', currency: CURRENCY, balanceCents: 240900, balanceAsOf: asOf, connectionId: null, archivedAt: null },
      { id: 'acc_nubank_cc', institutionId: 'nubank', displayName: 'Nubank — conta', type: 'checking', currency: CURRENCY, balanceCents: 311055, balanceAsOf: asOf, connectionId: null, archivedAt: null },
      { id: 'acc_carteira', institutionId: null, displayName: 'Carteira (dinheiro)', type: 'cash', currency: CURRENCY, balanceCents: 18000, balanceAsOf: asOf, connectionId: null, archivedAt: null }
    ];

    // Transações com data civil relativa a hoje (offset em dias).
    // `kind`: income/expense/transfer. Transferência = par ligado por transferGroupId.
    var rawTx = [
      { offset: 0, id: 'tx_0001', accountId: 'acc_nubank_cc', amountCents: -6890, description: 'iFood', categoryId: 'restaurantes', kind: 'expense', status: 'posted' },
      { offset: 0, id: 'tx_0002', accountId: 'acc_nubank_cc', amountCents: -2340, description: 'Uber', categoryId: 'transporte', kind: 'expense', status: 'posted' },
      { offset: 0, id: 'tx_0003', accountId: 'acc_itau_cc', amountCents: 15000, description: 'PIX recebido — Ana', categoryId: null, kind: 'income', status: 'posted', classificationStatus: 'unclassified' },
      { offset: -1, id: 'tx_0004', accountId: 'acc_bradesco_cc', amountCents: -31274, description: 'Pão de Açúcar', categoryId: 'mercado', kind: 'expense', status: 'posted' },
      // Transferência Itaú -> Inter (50.000 centavos). Fora de receita/despesa.
      { offset: -1, id: 'tx_0005a', accountId: 'acc_itau_cc', amountCents: -50000, description: 'Transferência Itaú → Inter', categoryId: 'transferencia', kind: 'transfer', status: 'posted', transferGroupId: 'trf_0001' },
      { offset: -1, id: 'tx_0005b', accountId: 'acc_inter_cc', amountCents: 50000, description: 'Transferência Itaú → Inter', categoryId: 'transferencia', kind: 'transfer', status: 'posted', transferGroupId: 'trf_0001' },
      { offset: -2, id: 'tx_0006', accountId: 'acc_itau_cc', amountCents: -22000, description: 'Posto Shell', categoryId: 'transporte', kind: 'expense', status: 'posted' },
      { offset: -2, id: 'tx_0007', accountId: 'acc_nubank_cc', amountCents: -2190, description: 'Spotify', categoryId: 'assinaturas', kind: 'expense', status: 'posted' },
      { offset: -3, id: 'tx_0008', accountId: 'acc_inter_cc', amountCents: -8730, description: 'Farmácia Raia', categoryId: 'saude', kind: 'expense', status: 'posted' },
      { offset: -3, id: 'tx_0009', accountId: 'acc_santander_cc', amountCents: -18400, description: 'Restaurante Mocotó', categoryId: 'restaurantes', kind: 'expense', status: 'posted' },
      { offset: -3, id: 'tx_0010', accountId: 'acc_xp_cc', amountCents: 8600, description: 'Rendimento XP', categoryId: 'rendimentos', kind: 'income', status: 'posted' },
      { offset: -4, id: 'tx_0011', accountId: 'acc_revolut_cc', amountCents: -14990, description: 'Amazon', categoryId: 'compras', kind: 'expense', status: 'posted' },
      { offset: -4, id: 'tx_0012', accountId: 'acc_santander_cc', amountCents: -3450, description: 'Padaria', categoryId: 'mercado', kind: 'expense', status: 'posted' },
      // Transferência Nubank -> XP (100.000 centavos).
      { offset: -5, id: 'tx_0013a', accountId: 'acc_nubank_cc', amountCents: -100000, description: 'Transferência Nubank → XP', categoryId: 'transferencia', kind: 'transfer', status: 'posted', transferGroupId: 'trf_0002' },
      { offset: -5, id: 'tx_0013b', accountId: 'acc_xp_cc', amountCents: 100000, description: 'Transferência Nubank → XP', categoryId: 'transferencia', kind: 'transfer', status: 'posted', transferGroupId: 'trf_0002' },
      { offset: -6, id: 'tx_0014', accountId: 'acc_bradesco_cc', amountCents: 42000, description: 'Reembolso consulta', categoryId: 'reembolsos', kind: 'income', status: 'posted' },
      { offset: -6, id: 'tx_0015', accountId: 'acc_nubank_cc', amountCents: -9980, description: 'Mercado Livre', categoryId: 'compras', kind: 'expense', status: 'posted' },
      // Transferência Bradesco -> Revolut (30.000 centavos).
      { offset: -7, id: 'tx_0016a', accountId: 'acc_bradesco_cc', amountCents: -30000, description: 'Transferência Bradesco → Revolut', categoryId: 'transferencia', kind: 'transfer', status: 'posted', transferGroupId: 'trf_0003' },
      { offset: -7, id: 'tx_0016b', accountId: 'acc_revolut_cc', amountCents: 30000, description: 'Transferência Bradesco → Revolut', categoryId: 'transferencia', kind: 'transfer', status: 'posted', transferGroupId: 'trf_0003' },
      { offset: -7, id: 'tx_0017', accountId: 'acc_inter_cc', amountCents: 120000, description: 'Freela recebido', categoryId: 'receita-extra', kind: 'income', status: 'posted' },
      { offset: -8, id: 'tx_0018', accountId: 'acc_revolut_cc', amountCents: -1490, description: 'iCloud+', categoryId: 'assinaturas', kind: 'expense', status: 'posted' },
      { offset: -9, id: 'tx_0019', accountId: 'acc_itau_cc', amountCents: 1650000, description: 'Salário', categoryId: 'salario', kind: 'income', status: 'posted' }
    ];

    var transactions = rawTx.map(function (t) {
      var date = toYMD(addDays(today, t.offset));
      return {
        id: t.id,
        accountId: t.accountId,
        amountCents: t.amountCents,
        currency: CURRENCY,
        description: t.description,
        effectiveDate: date,
        postedAt: t.status === 'posted' ? date : null,
        status: t.status,
        kind: t.kind,
        categoryId: t.categoryId || null,
        classificationStatus: t.classificationStatus || (t.categoryId ? 'confirmed' : 'unclassified'),
        source: 'manual',
        externalId: null,
        transferGroupId: t.transferGroupId || null
      };
    });

    // Cartões e faturas. Danilo tem exatamente DOIS cartões, os mesmos que a
    // carteira estilo Wallet usa: Santander Visa Signature Elite (final 1727) e
    // Revolut Visa Ultra (final 1899). `last4` indica o final online. `imageKey` resolve
    // para webapp/assets/{imageKey}.webp (arte do cartão). Faturas: `open` =
    // fatura atual (em aberto), `closed` = fatura fechada a vencer (magnitude
    // positiva devida).
    var cards = [
      { id: 'card_santander', institutionId: 'santander', displayName: 'Santander Visa Signature Elite', brand: 'visa', product: 'Visa Signature Elite', last4: '1727', physicalLast4: '8179', imageKey: 'cards/santander', limitCents: 1500000, closingDay: 5, dueDay: 12, futureInstallmentsCents: 612000 },
      { id: 'card_revolut', institutionId: 'revolut', displayName: 'Revolut Ultra', brand: 'visa', product: 'Ultra', last4: '1899', imageKey: 'cards/revolut', limitCents: 1200000, closingDay: 2, dueDay: 10, futureInstallmentsCents: 84000 }
    ];
    var invoices = [
      { id: 'inv_santander_closed', cardId: 'card_santander', institutionId: 'santander', status: 'closed', amountCents: 418327, dueDate: toYMD(nextMonthlyDate(today, 12)) },
      { id: 'inv_santander_open', cardId: 'card_santander', institutionId: 'santander', status: 'open', amountCents: 120450, dueDate: null },
      { id: 'inv_revolut_closed', cardId: 'card_revolut', institutionId: 'revolut', status: 'closed', amountCents: 73680, dueDate: toYMD(nextMonthlyDate(today, 10)) },
      { id: 'inv_revolut_open', cardId: 'card_revolut', institutionId: 'revolut', status: 'open', amountCents: 41200, dueDate: null }
    ];

    // Compras recentes por cartão (nível do cartão, distintas das transações de
    // conta), distribuídas entre os dois cartões atuais. amountCents é saída
    // assinada (negativo); `installments` quando parcelado.
    var rawCardPurchases = [
      // Santander Visa Signature Elite — final 1727 (4 compras)
      { offset: 0, id: 'cp_sa_1', cardId: 'card_santander', amountCents: -6890, description: 'iFood', categoryId: 'restaurantes' },
      { offset: -1, id: 'cp_sa_2', cardId: 'card_santander', amountCents: -14990, description: 'Amazon', categoryId: 'compras', installments: 3 },
      { offset: -2, id: 'cp_sa_3', cardId: 'card_santander', amountCents: -2190, description: 'Spotify', categoryId: 'assinaturas' },
      { offset: -4, id: 'cp_sa_4', cardId: 'card_santander', amountCents: -9980, description: 'Mercado Livre', categoryId: 'compras' },
      // Revolut Visa Ultra — final 1899 (3 compras)
      { offset: -1, id: 'cp_re_1', cardId: 'card_revolut', amountCents: -22000, description: 'Posto Shell', categoryId: 'transporte' },
      { offset: -3, id: 'cp_re_2', cardId: 'card_revolut', amountCents: -8730, description: 'Farmácia Raia', categoryId: 'saude' },
      { offset: -5, id: 'cp_re_3', cardId: 'card_revolut', amountCents: -31274, description: 'Pão de Açúcar', categoryId: 'mercado' }
    ];
    var cardPurchases = rawCardPurchases.map(function (p) {
      return {
        id: p.id,
        cardId: p.cardId,
        amountCents: p.amountCents,
        currency: CURRENCY,
        description: p.description,
        categoryId: p.categoryId || null,
        date: toYMD(addDays(today, p.offset)),
        installments: p.installments || 1
      };
    });

    // Investimentos (posições). Separados do saldo das contas; espalhados
    // entre XP, Itaú, Nubank e Inter.
    var investments = [
      { id: 'inv_pos_xp_cdb', institutionId: 'xp', accountId: null, displayName: 'CDB — reserva', valueCents: 2500000, detail: 'Renda fixa · liquidez diária' },
      { id: 'inv_pos_itau_tesouro', institutionId: 'itau', accountId: null, displayName: 'Tesouro IPCA+ 2035', valueCents: 3140000, detail: 'Renda fixa · vencimento 2035' },
      { id: 'inv_pos_nubank_caixinha', institutionId: 'nubank', accountId: null, displayName: 'Caixinha turbo', valueCents: 450000, detail: 'RDB · liquidez diária' },
      { id: 'inv_pos_inter_cdb', institutionId: 'inter', accountId: null, displayName: 'CDB Inter', valueCents: 180000, detail: 'Renda fixa · vencimento 2028' }
    ];

    // Recorrências por dia do mês (previstos; separados das transações
    // efetivadas), distribuídas entre os bancos.
    var recurringRules = [
      { id: 'rec_salario', description: 'Salário', amountCents: 1650000, dayOfMonth: 1, kind: 'income', categoryId: 'salario', accountId: 'acc_itau_cc' },
      { id: 'rec_condominio', description: 'Condomínio', amountCents: -98000, dayOfMonth: 5, kind: 'expense', categoryId: 'moradia', accountId: 'acc_itau_cc' },
      { id: 'rec_internet', description: 'Internet fibra', amountCents: -12990, dayOfMonth: 7, kind: 'expense', categoryId: 'moradia', accountId: 'acc_inter_cc' },
      { id: 'rec_streaming', description: 'Combo streaming', amountCents: -5590, dayOfMonth: 8, kind: 'expense', categoryId: 'assinaturas', accountId: 'acc_revolut_cc' },
      { id: 'rec_aluguel', description: 'Aluguel', amountCents: -340000, dayOfMonth: 10, kind: 'expense', categoryId: 'moradia', accountId: 'acc_itau_cc' },
      { id: 'rec_fatura_santander', description: 'Fatura Santander', amountCents: -418327, dayOfMonth: 12, kind: 'expense', categoryId: 'cartao', accountId: 'acc_santander_cc' },
      { id: 'rec_veiculo', description: 'Parcela financiamento veículo', amountCents: -187640, dayOfMonth: 15, kind: 'expense', categoryId: 'dividas', accountId: 'acc_itau_cc' },
      { id: 'rec_energia', description: 'Energia', amountCents: -31200, dayOfMonth: 18, kind: 'expense', categoryId: 'moradia', accountId: 'acc_bradesco_cc' },
      { id: 'rec_consultoria', description: 'Consultoria (previsto)', amountCents: 300000, dayOfMonth: 20, kind: 'income', categoryId: 'receita-extra', accountId: 'acc_inter_cc' },
      { id: 'rec_emprestimo', description: 'Parcela empréstimo', amountCents: -112000, dayOfMonth: 20, kind: 'expense', categoryId: 'dividas', accountId: 'acc_nubank_cc' },
      { id: 'rec_academia', description: 'Academia', amountCents: -18900, dayOfMonth: 22, kind: 'expense', categoryId: 'saude', accountId: 'acc_santander_cc' },
      { id: 'rec_fatura_revolut', description: 'Fatura Revolut', amountCents: -73680, dayOfMonth: 10, kind: 'expense', categoryId: 'cartao', accountId: 'acc_revolut_cc' }
    ];

    // Lembretes (agenda pessoal; não é Google Calendar).
    var reminders = [
      { id: 'rem_internet', title: 'Pagar a internet', notes: '', dueDate: toYMD(today), dueTime: '18:00', timeZone: TIME_ZONE, status: 'open', completedAt: null, linkedTransactionId: null },
      { id: 'rem_mensagem', title: 'Mandar mensagem para o proprietário', notes: '', dueDate: toYMD(today), dueTime: '20:00', timeZone: TIME_ZONE, status: 'open', completedAt: null, linkedTransactionId: null },
      { id: 'rem_documentos', title: 'Separar documentos para a mudança', notes: '', dueDate: toYMD(addDays(today, 1)), dueTime: null, timeZone: TIME_ZONE, status: 'open', completedAt: null, linkedTransactionId: null }
    ];

    // Listas pessoais e itens.
    var personalLists = [
      { id: 'list_mercado', title: 'Mercado', position: 0, archivedAt: null },
      { id: 'list_tarefas', title: 'Tarefas pessoais', position: 1, archivedAt: null }
    ];
    var listItems = [
      { id: 'li_cafe', listId: 'list_mercado', title: 'Café', notes: '', position: 0, done: false, completedAt: null },
      { id: 'li_frutas', listId: 'list_mercado', title: 'Frutas', notes: '', position: 1, done: false, completedAt: null },
      { id: 'li_limpeza', listId: 'list_mercado', title: 'Produtos de limpeza', notes: '', position: 2, done: false, completedAt: null },
      { id: 'li_conferir', listId: 'list_tarefas', title: 'Conferir a lista de mercado', notes: 'Casa', position: 0, done: false, completedAt: null },
      { id: 'li_revisar', listId: 'list_tarefas', title: 'Revisar os gastos da semana', notes: 'Finanças', position: 1, done: false, completedAt: null }
    ];

    return {
      institutions: institutions,
      accounts: accounts,
      transactions: transactions,
      cards: cards,
      invoices: invoices,
      cardPurchases: cardPurchases,
      investments: investments,
      recurringRules: recurringRules,
      reminders: reminders,
      personalLists: personalLists,
      listItems: listItems
    };
  }

  /* ----------------------------- API de leitura ----------------------------- */

  function makeApi(scenario, today) {
    var real = scenario.cloud || !!scenario.syncedAt;
    var accountById = Object.create(null);
    scenario.accounts.forEach(function (a) { accountById[a.id] = a; });

    function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

    // Resolve quais contas entram no escopo de um filtro institutionId/accountId.
    function scopedAccounts(filter) {
      filter = filter || {};
      return scenario.accounts.filter(function (a) {
        if (filter.accountId && a.id !== filter.accountId) return false;
        if (filter.institutionId && a.institutionId !== filter.institutionId) return false;
        if (filter.includeArchived !== true && a.archivedAt) return false;
        return true;
      });
    }

    function listInstitutions() {
      return clone(scenario.institutions);
    }

    function listAccounts(params) {
      return clone(scopedAccounts(params));
    }

    // Aplica filtros comuns a uma transação (escopo + período).
    function txInScope(tx, filter) {
      var account = accountById[tx.accountId];
      if (!account) return false;
      if (filter.accountId && tx.accountId !== filter.accountId) return false;
      if (filter.institutionId && (!account || account.institutionId !== filter.institutionId)) return false;
      var from = coerceYMD(filter.from);
      var to = coerceYMD(filter.to);
      if (from && tx.effectiveDate < from) return false;   // `from` inclusivo
      if (to && tx.effectiveDate >= to) return false;       // `to` exclusivo
      return true;
    }

    function listTransactions(params) {
      params = params || {};
      var limit = params.limit > 0 ? Math.floor(params.limit) : DEFAULT_LIMIT;

      var filtered = scenario.transactions.filter(function (tx) {
        return txInScope(tx, params);
      });

      // Ordem estável: data decrescente, depois id crescente (desempate).
      filtered.sort(function (a, b) {
        if (a.effectiveDate !== b.effectiveDate) return a.effectiveDate < b.effectiveDate ? 1 : -1;
        return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
      });

      // Cursor keyset: retoma após o id guardado.
      var start = 0;
      var decoded = decodeCursor(params.cursor);
      if (decoded && decoded.afterId) {
        var idx = filtered.findIndex(function (tx) { return tx.id === decoded.afterId; });
        if (idx >= 0) start = idx + 1;
      }

      var slice = filtered.slice(start, start + limit);
      var hasMore = start + limit < filtered.length;
      var nextCursor = hasMore && slice.length
        ? encodeCursor({ afterId: slice[slice.length - 1].id })
        : null;

      return { items: clone(slice), nextCursor: nextCursor };
    }

    function getSummary(params) {
      params = params || {};
      var accounts = scopedAccounts(params);
      var accountIds = Object.create(null);
      accounts.forEach(function (a) { accountIds[a.id] = true; });

      // Saldo é um ponto no tempo (balanceAsOf), não depende do período.
      var balanceCents = accounts.reduce(function (sum, a) { return sum + a.balanceCents; }, 0);
      if (scenario.cloud && !accounts.some(a => a.balanceCents != null)) balanceCents = null;

      // Período padrão: mês corrente de `today`, se não informado.
      var from = coerceYMD(params.from);
      var to = coerceYMD(params.to);
      if (!from) from = toYMD(new Date(today.getFullYear(), today.getMonth(), 1));
      if (!to) to = toYMD(new Date(today.getFullYear(), today.getMonth() + 1, 1));

      var incomeCents = 0;
      var expenseCents = 0;
      scenario.transactions.forEach(function (tx) {
        if (!accountIds[tx.accountId]) return;
        if ((real || scenario.review) && tx.status !== 'posted') return;
        if (tx.effectiveDate < from || tx.effectiveDate >= to) return;
        if (tx.kind === 'transfer' || tx.categoryId === 'transferencia_propria') return; // transferências fora de receita/despesa
        if (tx.amountCents > 0) incomeCents += tx.amountCents;
        else if (tx.amountCents < 0) expenseCents += -tx.amountCents; // magnitude positiva
      });

      return {
        period: { from: from, to: to, timeZone: TIME_ZONE },
        currency: CURRENCY,
        balanceCents: balanceCents,
        incomeCents: incomeCents,
        expenseCents: expenseCents,
        netCents: incomeCents - expenseCents,
        asOf: real ? scenario.asOf : toYMD(today),
        syncStatus: real ? (scenario.warnings.length ? 'partial' : 'synced') : 'demo',
        accountCount: accounts.length
      };
    }

    // Compromissos previstos (recorrências) nos próximos `days` dias.
    function listUpcoming(params) {
      params = params || {};
      var days = params.days > 0 ? Math.floor(params.days) : 30;
      var start = params.from ? startOfDay(new Date(coerceYMD(params.from) + 'T00:00:00')) : startOfDay(today);
      var end = addDays(start, days);

      var items = scenario.recurringRules.map(function (rule) {
        var when = nextMonthlyDate(start, rule.dayOfMonth);
        var account = accountById[rule.accountId] || null;
        return {
          ruleId: rule.id,
          description: rule.description,
          amountCents: rule.amountCents,
          kind: rule.kind,
          categoryId: rule.categoryId,
          accountId: rule.accountId,
          institutionId: account ? account.institutionId : null,
          dueDate: toYMD(when),
          _when: when
        };
      }).filter(function (item) {
        if (item._when > end) return false;
        if (params.institutionId && item.institutionId !== params.institutionId) return false;
        if (params.accountId && item.accountId !== params.accountId) return false;
        if (params.kind && item.kind !== params.kind) return false;
        return true;
      });

      if (real && !params.accountId && (!params.kind || params.kind === 'expense')) {
        scenario.invoices.forEach(function (inv) {
          if (inv.status !== 'closed' || inv.amountCents <= 0 || !inv.dueDate) return;
          if (params.institutionId && inv.institutionId !== params.institutionId) return;
          if (inv.dueDate < toYMD(start) || inv.dueDate > toYMD(end)) return;
          items.push({ ruleId: inv.id, description: 'Fatura de cartão', amountCents: -inv.amountCents,
            kind: 'expense', categoryId: 'cartao', accountId: null, institutionId: inv.institutionId,
            dueDate: inv.dueDate, _when: new Date(inv.dueDate + 'T00:00:00') });
        });
      }
      items.sort(function (a, b) { return a._when - b._when; });
      items.forEach(function (item) { delete item._when; });
      return clone(items);
    }

    function listReminders(params) {
      params = params || {};
      var items = scenario.reminders.filter(function (r) {
        if (params.status && r.status !== params.status) return false;
        return true;
      });
      return clone(items);
    }

    function listPersonalLists(params) {
      params = params || {};
      var lists = scenario.personalLists.filter(function (l) {
        return params.includeArchived === true || !l.archivedAt;
      }).map(function (l) {
        var copy = clone(l);
        if (params.withItems !== false) {
          copy.items = clone(scenario.listItems.filter(function (i) { return i.listId === l.id; }));
        }
        return copy;
      });
      lists.sort(function (a, b) { return a.position - b.position; });
      return lists;
    }

    // Leitura pura usada pela carteira (Wallet). Cada cartão vem enriquecido
    // com o que a UI precisa: fatura atual (em aberto) e fatura fechada a
    // vencer, limite disponível e as compras recentes do cartão. Filtro
    // opcional por `institutionId`; `withPurchases: false` omite as compras.
    function listCards(params) {
      params = params || {};
      var items = scenario.cards.filter(function (c) {
        return !params.institutionId || c.institutionId === params.institutionId;
      }).map(function (card) {
        var cardInvoices = scenario.invoices.filter(function (inv) { return inv.cardId === card.id; });
        var open = cardInvoices.find(function (inv) { return inv.status === 'open'; }) || null;
        var closed = cardInvoices.find(function (inv) {
          return inv.status === 'closed' && inv.dueDate >= toYMD(today);
        }) || null;
        var openCents = open ? open.amountCents : 0;
        var closedCents = closed ? closed.amountCents : 0;
        var out = {
          id: card.id,
          institutionId: card.institutionId,
          displayName: card.displayName,
          brand: card.brand,
          product: card.product,
          last4: card.last4,
          imageKey: card.imageKey,
          limitCents: card.limitCents,
          closingDay: card.closingDay,
          dueDay: card.dueDay,
          futureInstallmentsCents: card.futureInstallmentsCents,
          currentInvoiceCents: openCents,
          closedInvoiceCents: closedCents,
          closedInvoiceDueDate: closed ? closed.dueDate : null,
          usedCents: openCents + closedCents,
          availableLimitCents: card.limitCents - (openCents + closedCents)
        };
        if (card.physicalLast4) out.physicalLast4 = card.physicalLast4;
        if (real) {
          out.usedCents = card.usedCents;
          out.availableLimitCents = card.availableLimitCents;
          out.currentInvoiceCents = open ? open.amountCents : null;
          out.currentInvoiceEstimated = !!open && !!open.estimated;
        }
        if (params.withPurchases !== false) {
          out.recentPurchases = scenario.cardPurchases
            .filter(function (p) { return p.cardId === card.id; })
            .sort(function (a, b) {
              if (a.date !== b.date) return a.date < b.date ? 1 : -1;
              return a.id < b.id ? 1 : -1;
            });
        }
        return out;
      });
      return clone(items);
    }

    function listInvoices(params) {
      params = params || {};
      var items = scenario.invoices.filter(function (inv) {
        if (params.cardId && inv.cardId !== params.cardId) return false;
        if (params.institutionId && inv.institutionId !== params.institutionId) return false;
        if (params.status && inv.status !== params.status) return false;
        return true;
      });
      return clone(items);
    }

    function listInvestments(params) {
      params = params || {};
      var items = scenario.investments.filter(function (inv) {
        return !params.institutionId || inv.institutionId === params.institutionId;
      });
      return clone(items);
    }

    function listRecurringRules() {
      return clone(scenario.recurringRules);
    }

    function getToday() {
      return toYMD(today);
    }

    return {
      CONTRACT_VERSION: CONTRACT_VERSION,
      source: scenario.cloud ? 'cloud' : real ? 'real' : 'demo',
      syncedAt: scenario.syncedAt || null,
      warnings: clone(scenario.warnings || []),
      currency: CURRENCY,
      timeZone: TIME_ZONE,
      getToday: getToday,
      listInstitutions: listInstitutions,
      listAccounts: listAccounts,
      getSummary: getSummary,
      listTransactions: listTransactions,
      listUpcoming: listUpcoming,
      listReminders: listReminders,
      listPersonalLists: listPersonalLists,
      listCards: listCards,
      listInvoices: listInvoices,
      listInvestments: listInvestments,
      listRecurringRules: listRecurringRules
    };
  }

  // Cria uma instância do adaptador. `options.today` (Date ou 'YYYY-MM-DD')
  // fixa a referência temporal e torna o cenário determinístico (testes).
  function createStore(options) {
    options = options || {};
    var today;
    if (options.today instanceof Date) today = startOfDay(options.today);
    else if (typeof options.today === 'string') today = startOfDay(new Date(options.today + 'T00:00:00'));
    else today = startOfToday();
    return makeApi(buildScenario(today), today);
  }

  // No app, só o boot autenticado (ou ?demo=1) instala NiloData.
  var factory = { makeApi, buildScenario };
  if (browser) return factory;
  // Compatibilidade do adaptador antigo em ambientes sem DOM.
  async function localStore() {
    if (typeof window === 'undefined' || !window.location ||
        !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) return null;
    try {
      var request = await window.fetch('/data/real.local.json', {
        cache: 'no-store', redirect: 'error', mode: 'same-origin', credentials: 'omit'
      });
      if (request.status === 404) return null;
      if (!request.ok) throw new Error();
      var data = await request.json();
      var keys = ['accounts', 'institutions', 'cards', 'transactions', 'invoices',
        'cardPurchases', 'investments', 'warnings'];
      if (!data.syncedAt || !data.asOf || !keys.every(function (k) { return Array.isArray(data[k]); })) {
        throw new Error();
      }
      return makeApi(Object.assign(data, { recurringRules: [], reminders: [], personalLists: [], listItems: [] }), startOfToday());
    } catch (e) {
      console.warn('Snapshot local indisponível ou inválido. Nilo usa a demonstração.');
      return null;
    }
  }
  var api = createStore();
  api.factory = factory;
  api.ready = localStore().then(function (store) {
    if (store) Object.assign(api, store);
    return api;
  });
  api.createStore = createStore;
  api.CONTRACT_VERSION = CONTRACT_VERSION;
  return api;
});
