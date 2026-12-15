(() => {
  V.ias = () => header('Conexões', 'Assistentes e integrações') + `
    <section class="card"><div class="list">
      ${[['Dot', 'OpenAI'], ['Muse', 'Meta'], ['Grok Bot', 'Grok']].map(([name, provider]) => `
        <div class="row"><span class="iconbtn" aria-hidden="true">${ic('bot')}</span>
          <div class="t"><b>${name}</b><small>${provider}</small></div>
        </div>`).join('')}
    </div></section>
    <p class="muted">O gerenciamento das conexões ainda não está disponível no app.</p>`;
  const previousRender = render;
  render = function renderAppDesign() {
    document.body.classList.add('norte-app');
    previousRender();
    if (!dataReady) return;
    const view = document.getElementById('view');
    if (view.querySelector('.pierre-home')) return;
    const route = location.hash.slice(1);
    const tools = financial.toolbar(route);
    view.insertAdjacentHTML('afterbegin', '<div class="app-aurora" aria-hidden="true"></div>' + tools);
    financial.bindToolbar(view);
  };
  render();
})();
