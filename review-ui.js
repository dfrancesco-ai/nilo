function reviewAnalysis() {
  const {hidden,amount} = financial;
  const rows = [...NiloData.review.spendingFor(financial.institution)];
  const total = r => r.confirmados_centavos + r.pendentes_centavos;
  const name = r => r.nome || (r.categoria_id ? financial.category(r.categoria_id) : 'Sem categoria');
  rows.sort((a,b)=>hidden ? name(a).localeCompare(name(b)) : total(b)-total(a));
  const max = Math.max(1,...rows.map(total));
  return `<section class="card analysis-chart">
    <h2>Gastos por categoria</h2>
    <p class="muted">Este mês · ${financial.institution==='all'?'Todos os bancos e cartões':escapeText(financial.bank(financial.institution)?.name)}</p>
    ${rows.length ? `<div class="analysis-key"><span>Confirmados</span><span>Pendentes</span></div>` : '<p>Sem gastos neste mês.</p>'}
    ${rows.map(r=>`<div class="analysis-item">
      <div class="review-line"><b>${escapeText(name(r))}</b>
        <div>${amount(-r.confirmados_centavos)}
        ${r.pendentes_centavos ? `<small>Pendente ${amount(-r.pendentes_centavos)}</small>` : ''}</div>
      </div>
      ${hidden?'':`<div class="analysis-bar" aria-hidden="true"><i style="width:${100*r.confirmados_centavos/max}%"></i><i style="width:${100*r.pendentes_centavos/max}%"></i></div>`}
    </div>`).join('')}
    <a class="review-link" href="#pendentes">Revisar lançamentos <span aria-hidden="true">›</span></a>
  </section>`;
}

(() => {
  const layer = document.getElementById('layer');
  const origin = source => ({bot:'Grok',atalho:'Atalho',pluggy:'Open Finance',extrato:'Extrato',manual:'Manual'})[source] || source;
  const opt = (id,name,current) => `<option value="${escapeText(id)}" ${id===current?'selected':''}>${escapeText(name)}</option>`;
  function categoryPicker(current,required) {
    return `<label class="field">Categoria<select name="category" ${required?'required':''}>
      ${current?'':opt('',required?'Escolha uma categoria':'Sem categoria','')}
      ${NiloData.review.categories.map(c=>opt(c.id,c.nome,current)).join('')}
    </select></label>`;
  }
  function row(t,index,unclassified=false) {
    const subtitle = [dateLabel(t.data),NiloData.review.accountLabel(t.conta),origin(t.origem),
      unclassified?'':t.categoria_id?financial.category(t.categoria_id):'Sem categoria'].filter(Boolean).join(' · ');
    return `<article class="review-row" data-index="${index}">
      <div class="review-line"><b>${escapeText(t.descricao)}</b>${financial.amount(t.valor_centavos)}</div>
      <small>${escapeText(subtitle)}</small>
      ${unclassified ? `<button class="btn" data-review="classificar">Escolher categoria</button>` :
        `<div class="review-buttons">
          <button class="btn primary" data-review="aprovar">Aprovar</button>
          <button class="btn" data-review="corrigir">Corrigir</button>
          <button data-review="excluir">Excluir</button>
          <button class="btn" data-review="categoria">Classificar</button>
        </div>`}
    </article>`;
  }

  V.pendentes = () => {
    const {pending,unknown} = NiloData.review;
    const visibility = `<button class="p-eye" data-review-eye aria-label="${financial.hidden?'Mostrar':'Ocultar'} valores" aria-pressed="${financial.hidden}">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 12s3-5 9-5 9 5 9 5"/><circle cx="12" cy="12" r="3"/></svg></button>`;
    return header('Pendentes','Atalho, Grok e extratos',visibility) +
      `<section class="card review-list" aria-label="Aguardando aprovação">
        ${pending.map((t,i)=>row(t,i)).join('') || '<p class="muted">Tudo revisado por aqui.</p>'}
      </section>
      <section class="card review-list"><h2>Sem categoria</h2><small>Últimos 30 dias · Todos os bancos</small>
        ${unknown.map((t,i)=>row(t,i,true)).join('') || '<p class="muted">Nenhum lançamento para classificar.</p>'}
      </section>`;
  };

  let busy = false;
  async function save(operation) {
    if (busy) return;
    busy = true;
    document.body.classList.add('review-busy');
    try {
      await operation();
      if (!await refreshNilo()) return;
      layer.replaceChildren();
      toast('Lançamento atualizado');
    } catch {
      const error = layer.querySelector('[role=alert]');
      const message = 'Não foi possível salvar. Confira os dados ou atualize a página.';
      if (error) error.textContent = message;
      else toast(message);
    } finally {
      busy = false;
      document.body.classList.remove('review-busy');
    }
  }
  function openReview(t,action) {
    const classify = action==='classificar';
    const remove = action==='excluir';
    const label = classify?'Classificar':remove?'Excluir':'Corrigir e aprovar';
    const title = classify?'Escolher categoria':remove?'Excluir lançamento?':'Corrigir lançamento';
    const value = (Math.abs(t.valor_centavos)/100).toFixed(2).replace('.',',');
    layer.innerHTML = `<dialog class="review-dialog" aria-labelledby="review-title">
      <form class="sheet">
        <div class="grab"></div>
        <h2 id="review-title">${title}</h2>
        ${classify || remove ? `<div class="review-line"><b>${escapeText(t.descricao)}</b>${financial.amount(t.valor_centavos)}</div>` :
          `<label class="field">Descrição<input name="description" required maxlength="160" value="${escapeText(t.descricao)}"></label>
          <div class="review-pair"><label class="field">Tipo<select name="direction">${opt('out','Saída',t.valor_centavos<0?'out':'')}${opt('in','Entrada',t.valor_centavos>0?'in':'')}</select></label>
          <label class="field">Valor (R$)<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" value="${value}"></label></div>
          <label class="field">Data<input type="date" name="date" required value="${escapeText(t.data)}"></label>`}
        ${remove?'<p>Este lançamento será retirado da lista e dos gastos.</p>':categoryPicker(t.categoria_id,classify)}
        ${classify?`<label class="review-check"><input type="checkbox" name="always"> Sempre classificar assim</label>
          <label class="field" hidden>Quando a descrição contiver<input name="pattern" maxlength="160" value="${escapeText(t.descricao)}"></label>`:''}
        <div role="alert"></div>
        <button type="submit" class="btn ${remove?'danger':'primary'}">${label}</button>
        <button type="button" data-cancel>Cancelar</button>
      </form></dialog>`;
    const dialog = layer.querySelector('dialog');
    const form = dialog.querySelector('form');
    const fields = form.elements;
    dialog.showModal();
    dialog.oncancel = e => { if (busy) e.preventDefault(); };
    dialog.onclose = () => dialog.remove();
    form.querySelector('[data-cancel]').onclick = () => { if (!busy) dialog.close(); };
    if (classify) fields.always.onchange = () => {
      fields.pattern.parentElement.hidden = !fields.always.checked;
      fields.pattern.required = fields.always.checked;
    };
    form.onsubmit = e => {
      e.preventDefault();
      const review = NiloData.review;
      const error = form.querySelector('[role=alert]');
      if (remove) return save(()=>review.revise(t.id,action));
      const category = fields.category.value;
      if (classify) {
        const pattern = fields.always.checked ? fields.pattern.value.trim() : null;
        if (pattern!==null && /^(|pix|ted|transfer[eê]ncia|transfers|sa[ií]da|entrada|compra no cart[aã]o|cr[eé]dito no cart[aã]o|transfer[eê]ncia pr[oó]pria)$/i.test(pattern)) return error.textContent='Informe um trecho específico da descrição.';
        return save(()=>review.classify(t.id,category,pattern));
      }
      const [whole,fraction=''] = fields.amount.value.split(/[.,]/);
      const value = (+whole*100 + Number(fraction.padEnd(2,'0'))) * (fields.direction.value==='out'?-1:1);
      const description = fields.description.value.trim();
      if (!description || !Number.isSafeInteger(value) || !value) return error.textContent='Informe a descrição e um valor válido maior que zero.';
      save(()=>review.revise(t.id,action,{value,description,date:fields.date.value,
        category:category===t.categoria_id?null:category}));
    };
  }
  addEventListener('hashchange',()=>layer.querySelector('dialog')?.close());
  document.addEventListener('click',event=>{
    if (!dataReady || busy) return;
    if (event.target.closest('[data-review-eye]')) {
      financial.toggle();
      render();
      document.querySelector('[data-review-eye]').focus();
      return;
    }
    const movement=event.target.closest('[data-classify-id]');
    if(movement){
      const t=NiloData.review.movement(movement.dataset.classifyId);
      if(t) openReview(t,'classificar');
      return;
    }
    const button = event.target.closest('[data-review]');
    if (!button) return;
    const action = button.dataset.review;
    const review = NiloData.review;
    const items = action==='classificar'?review.unknown:review.pending;
    const item = items[button.closest('[data-index]').dataset.index];
    if (action==='aprovar') return save(()=>review.revise(item.id,action));
    if (action==='corrigir' && financial.hidden) return toast('Mostre os valores para corrigir.');
    openReview(item,action==='categoria'?'classificar':action);
  });
})();
