(() => {
  V.ias = () => header('IAs', 'Suas ferramentas conectadas ao Nilo') + `
    <section class="card"><div class="list">
      ${[['Dot', 'OpenAI'], ['Muse', 'Meta'], ['Grok Bot', 'Grok']].map(([name, provider]) => `
        <div class="row"><span class="iconbtn" aria-hidden="true">${ic('bot')}</span>
          <div class="t"><b>${name}</b><small>${provider}</small></div>
          <span class="pill prev">A conectar</span>
        </div>`).join('')}
    </div></section>
    <p class="muted">As integrações serão configuradas em uma próxima etapa.</p>`;
  const previousRender = render;
  render = function renderAppDesign() {
    document.body.classList.add('norte-app');
    previousRender();
    const route = location.hash.slice(1) || 'inicio';
    if (route === 'inicio') return;
    if (['financas', 'cartoes', 'dividas', 'analise', 'investimentos', 'extrato'].includes(route)) {
      document.getElementById('view').insertAdjacentHTML('afterbegin', '<div class="app-aurora" aria-hidden="true"></div>');
      return;
    }
    document.getElementById('view').insertAdjacentHTML('afterbegin', `
      <div class="app-aurora" aria-hidden="true"></div>
      <header class="app-chrome">
        <div class="nilo-brand-profile"><a class="p-avatar nilo-profile-avatar" href="#configuracoes" aria-label="Meu perfil"><img src="brand/nilo/mascote-nilo-transparente.png" alt="" draggable="false"></a></div>
        <a class="p-eye" href="#inicio" aria-label="Voltar ao Início">${ic('home')}</a>
      </header>`);
  };
  render();
})();
