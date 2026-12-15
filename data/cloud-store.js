// A API de leitura permanece síncrona depois da carga completa.
(function (root, factory) {
  if (typeof module !== 'undefined') module.exports = factory(require('./demo-store.js').factory);
  else root.NiloCloud = factory(root.NiloStore);
})(globalThis, function (factory) {
  'use strict';
  const { makeApi, buildScenario } = factory;
  const todayBR = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Sao_Paulo'}).format(new Date());
  const civilDate = day => new Date(day + 'T00:00:00');
  const iso = date => date.toISOString().slice(0,10);
  const colors = { itau:'#ed7100', inter:'#ff8300', santander:'#ed232a', xp:'#eab92c', revolut:'#6489dc', bradesco:'#cc092f', nubank:'#820ad1' };

  async function result(query) {
    const { data, error } = await query;
    if (error || data === false) throw new Error('Falha na operação do Nilo');
    return data;
  }
  async function rows(client, table, fields) {
    const items = [];
    // Ordenação estável para atravessar o limite de linhas da Data API.
    for (;;) {
      const page = await result(client.from(table).select(fields).order('id').range(items.length, items.length + 499));
      items.push(...page);
      if (page.length < 500) return items;
    }
  }

  // Mesmos critérios de nilo_srv_gastos_por_categoria para a seleção de um banco e o demo.
  function reviewScope(scenario, categories, day) {
    const accounts = new Map([...scenario.accounts,...scenario.cards].map(a=>[a.id,a]));
    const byCategory = new Map(categories.map(c=>[c.id,c]));
    return {
      accountLabel(id) { return accounts.get(id)?.displayName || 'Revolut'; },
      movement(id) {
        const t=scenario.transactions.find(t=>t.id===id);
        if(t) return {id,data:t.effectiveDate,descricao:t.description,valor_centavos:t.amountCents,
          categoria_id:t.kind==='transfer'?'transferencia_propria':t.categoryId};
      },
      spendingFor(bank) {
        if(bank==='all' && scenario.cloud) return this.spending;
        const totals=new Map();
        for(const t of [...scenario.transactions,...scenario.cardPurchases]){
          if(bank!=='all' && accounts.get(t.accountId || t.cardId)?.institutionId!==bank) continue;
          const key=t.categoryId || null;
          const c=byCategory.get(key);
          if(t.kind==='transfer' || key==='transferencia_propria' || (c?.grupo && c.grupo!=='despesa')
            || t.amountCents>=0 || !(t.effectiveDate || t.date).startsWith(day.slice(0,7))) continue;
          if(!totals.has(key)) totals.set(key,{categoria_id:key,nome:c?.nome,confirmados_centavos:0,pendentes_centavos:0});
          totals.get(key)[t.status==='pending'?'pendentes_centavos':'confirmados_centavos']-=t.amountCents;
        }
        return [...totals.values()];
      }
    };
  }

  async function load(client, day = todayBR()) {
    const start = day.slice(0,7) + '-01';
    const end = iso(new Date(Date.UTC(+day.slice(0,4), +day.slice(5,7), 0)));
    const since = iso(new Date(Date.parse(day) - 29 * 86400000));
    const [banks, accounts, cards, invoices, investments, tx, runs, categories, pending, unknown, spending] = await Promise.all([
      rows(client, 'institutions', 'id,name'),
      rows(client, 'accounts', 'id,institution_id,display_name,type,balance_cents,balance_as_of'),
      rows(client, 'cards', 'id,institution_id,display_name,last4,brand,closing_day,due_day,next_due,limit_cents,available_limit_cents'),
      rows(client, 'invoices', 'id,card_id,due_date,status,amount_cents,estimated'),
      rows(client, 'investments', 'id,institution_id,display_name,value_cents,detail'),
      rows(client, 'transactions', 'id,account_id,card_id,effective_date,amount_cents,description,kind,category_id,installments,forecast,source,status'),
      result(client.from('sync_runs').select('as_of,finished_at,status').in('status',['ok','partial']).order('finished_at',{ascending:false}).limit(1)),
      result(client.from('categories').select('id,nome,grupo,ordem').eq('ativo',true).order('ordem')),
      result(client.rpc('nilo_listar_pendentes')),
      result(client.rpc('nilo_listar_nao_classificados', {p_desde:since})),
      result(client.rpc('nilo_gastos_por_categoria', {p_inicio:start,p_fim:end}))
    ]);
    const run = runs[0];
    const cardBank = new Map(cards.map(c => [c.id,c.institution_id]));
    const movements = tx.map(t => ({
      id:t.id, accountId:t.account_id, cardId:t.card_id, effectiveDate:t.effective_date, date:t.effective_date,
      amountCents:t.amount_cents, description:t.description, categoryId:t.category_id, kind:t.category_id === 'transferencia_propria' ? 'transfer' : t.kind,
      source:t.source, status:t.status === 'pendente' ? 'pending' : 'posted', installments:t.installments,
      forecast:t.forecast, currency:'BRL'
    }));
    const common = r => ({id:r.id,institutionId:r.institution_id,displayName:r.display_name,currency:'BRL'});
    const scenario = {
      cloud:true, asOf:run?.as_of || day, syncedAt:run?.finished_at || null, warnings:run?.status === 'ok' ? [] : ['partial'],
      institutions:banks.map(b => ({...b,logoKey:b.id,brandColor:colors[b.id] || '#8b919d'})),
      accounts:accounts.map(a => ({...common(a),type:a.type,balanceCents:a.balance_cents,balanceAsOf:a.balance_as_of})),
      cards:cards.map(c => ({...common(c),last4:c.last4,brand:c.brand,closingDay:c.closing_day,dueDay:c.due_day,
        nextDue:c.next_due, imageKey:'cards/' + c.institution_id, limitCents:c.limit_cents, availableLimitCents:c.available_limit_cents,
        usedCents:c.limit_cents == null || c.available_limit_cents == null ? null : c.limit_cents - c.available_limit_cents})),
      invoices:invoices.map(i => ({id:i.id,cardId:i.card_id,institutionId:cardBank.get(i.card_id),dueDate:i.due_date,
        amountCents:i.amount_cents,status:i.status,estimated:i.estimated})).sort((a,b)=>String(a.dueDate).localeCompare(String(b.dueDate))),
      investments:investments.map(i => ({...common(i),valueCents:i.value_cents,detail:i.detail})),
      transactions:movements.filter(t => t.accountId), cardPurchases:movements.filter(t => t.cardId),
      recurringRules:[], reminders:[], personalLists:[], listItems:[]
    };
    const api = makeApi(scenario,civilDate(day));
    const review = {
      ...reviewScope(scenario,categories,day),
      categories, pending:pending.filter(t=>['extrato','bot','atalho','manual'].includes(t.origem)),
      unknown:unknown.filter(t=>!pending.some(p=>p.id===t.id && p.origem!=='pluggy')), spending,
      revise(id, action, changes = {}) {
        return result(client.rpc('nilo_revisar_pendente', {
          p_id:id, p_acao:action, p_valor_centavos:changes.value ?? null, p_descricao:changes.description ?? null,
          p_data:changes.date ?? null, p_categoria_id:changes.category || null
        }));
      },
      classify(id, category, pattern) {
        return result(client.rpc('nilo_classificar', {
          p_id:id, p_categoria_id:category, p_criar_regra:!!pattern, p_padrao:pattern || null
        }));
      }
    };
    return Object.assign(api,{ review, ready:Promise.resolve(api) });
  }

  function demo(day = todayBR()) {
    const date = civilDate(day);
    const scenario = buildScenario(date);
    scenario.review = true;
    const api = makeApi(scenario,date);
    const categories = ['Mercado','Transporte','Restaurantes','Compras','Saúde','Assinaturas','Outros']
      .map(nome=>({id:nome.toLowerCase().replace('ú','u'),nome}));
    categories.push({id:'transferencia_propria',nome:'Transferência própria',grupo:'transferencia'},
      {id:'outras_receitas',nome:'Outras receitas',grupo:'receita'});
    const pending = [
      {id:'demo1',data:day,descricao:'Café do Parque',valor_centavos:-2450,origem:'atalho',categoria_id:'restaurantes'},
      {id:'demo2',data:day,descricao:'Táxi Central',valor_centavos:-4280,origem:'bot',categoria_id:'transporte'}
    ];
    const unknown = [{id:'demo3',data:day,descricao:'Empório da Praça',valor_centavos:-8390,origem:'pluggy'}];
    const add = (row,status) => scenario.transactions.push({id:row.id,accountId:'acc_revolut_cc',effectiveDate:row.data,
      amountCents:row.valor_centavos,description:row.descricao,categoryId:row.categoria_id,kind:row.categoria_id==='transferencia_propria'?'transfer':row.valor_centavos<0?'expense':'income',status});
    pending.forEach(row=>add(row,'pending'));
    add(unknown[0],'posted');
    const review = {
      categories, pending, unknown,
      ...reviewScope(scenario,categories,day),
      get spending() { return this.spendingFor('all'); },
      async revise(id,action,changes) {
        const row = pending.find(t=>t.id===id);
        if (!row) throw new Error('Lançamento indisponível');
        scenario.transactions = scenario.transactions.filter(t=>t.id!==id);
        if (action === 'corrigir') {
          Object.assign(row,{valor_centavos:changes.value,descricao:changes.description,data:changes.date,categoria_id:changes.category || row.categoria_id});

        }
        pending.splice(pending.indexOf(row),1);
        if (action!=='excluir') {
          add(row,'posted');
          if (!row.categoria_id) unknown.push(row);
        }
      },
      async classify(id,category,pattern) {
        for(const t of scenario.transactions){
          if(t.id!==id && (!pattern || t.manual || !t.description.toLowerCase().includes(pattern.toLowerCase()))) continue;
          t.manual=t.id===id;
          t.categoryId=category;
          t.kind=category==='transferencia_propria'?'transfer':t.amountCents<0?'expense':'income';
          const row=pending.find(p=>p.id===t.id);
          if(row) row.categoria_id=category;
          const index=unknown.findIndex(r=>r.id===t.id);
          if(index>=0) unknown.splice(index,1);
        }
      }
    };
    return Object.assign(api,{review,ready:Promise.resolve(api)});
  }
  return {load,demo};
});
