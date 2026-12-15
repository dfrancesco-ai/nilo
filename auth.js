(() => {
  'use strict';
  const view = document.getElementById('view');
  const demo = new URLSearchParams(location.search).get('demo') === '1';
  const redirect = location.origin + location.pathname;
  const storageKey = 'nilo-auth';
  let client, owner, leaving = false;

  function show(api) {
    if (leaving) return;
    window.NiloData = api;
    dataReady = true;
    document.body.classList.remove('login-mode');
    render();
    niloBoot.finish();
  }

  async function exit(remote = false) {
    if (leaving) return;
    leaving = true;
    dataReady = false;
    window.NiloData = null;
    document.body.replaceChildren();
    if (!demo) {
      if (!remote) {
        try { await client.auth.signOut({scope:'local'}); } catch {}
      }
      try {
        for (const suffix of ['', '-code-verifier', '-user']) localStorage.removeItem(storageKey + suffix);
        if (window.caches) await Promise.all((await caches.keys()).filter(k=>k.startsWith('nilo-')).map(k=>caches.delete(k)));
      } catch {}
    }
    location.replace(redirect);
  }

  document.addEventListener('click', e => {
    if (e.target.closest('#logout')) exit();
  });
  addEventListener('pageshow', e => { if (e.persisted && !demo) location.reload(); });

  function login() {
    document.body.classList.add('login-mode');
    view.innerHTML = `<div class="app-aurora" aria-hidden="true"></div>
      <button class="p-eye login-theme" aria-label="Alternar tema">${ic('gear')}</button>
      <form class="login-form">
        <img width="112" height="112" src="brand/nilo/mascote-nilo-transparente.png" alt="">
        <h1>Entrar no Nilo</h1>
        <p class="muted">Use seu e-mail cadastrado para receber um código de acesso.</p>
        <label class="field">E-mail<input required type="email" name="email" autocomplete="email" placeholder="voce@exemplo.com"></label>
        <label class="field" hidden>Código de acesso<input name="otp" inputmode="numeric" pattern="[0-9]{6,10}" autocomplete="one-time-code" disabled></label>
        <button class="btn primary" type="submit">Receber código</button>
        <button type="reset" hidden>Usar outro e-mail ou reenviar</button>
        <div role="status"></div>
      </form>`;
    view.querySelector('.login-theme').onclick = toggleTheme;
    const form = view.querySelector('form');
    const { email, otp } = form.elements;
    const submit = form.querySelector('[type=submit]');
    const reset = form.querySelector('[type=reset]');
    const status = form.querySelector('[role=status]');
    form.onreset = login;
    form.onsubmit = async e => {
      e.preventDefault();
      if (!client) {
        status.textContent = 'Acesso indisponível. Recarregue a página para tentar novamente.';
        return;
      }
      const verify = !otp.disabled;
      submit.disabled = reset.disabled = true;
      email.readOnly = true;
      status.textContent = verify ? 'Conferindo código…' : 'Enviando…';
      try {
        const address = email.value.trim();
        const {error} = verify
          ? await client.auth.verifyOtp({email:address,token:otp.value.trim(),type:'email'})
          : await client.auth.signInWithOtp({email:address,options:{shouldCreateUser:false,emailRedirectTo:redirect}});
        if (error) throw error;
        if (verify) return;
        status.textContent = '';
        form.querySelector('p').textContent = 'Abra o e-mail do Nilo neste aparelho e toque no link para entrar. Se vier um código, digite abaixo.';
        otp.disabled = reset.hidden = otp.parentElement.hidden = false;
        otp.required = true;
        submit.textContent = 'Entrar';
        otp.focus();
      } catch {
        status.textContent = verify ? 'Código inválido ou expirado. Confira e tente novamente.' : 'Não foi possível enviar. Confira o e-mail e tente de novo em instantes.';
        if (!verify) email.readOnly = false;
      } finally { submit.disabled = reset.disabled = false; }
    };
    niloBoot.finish();
  }

  async function hydrate() {
    try { show(await NiloCloud.load(client)); }
    catch {
      if (leaving) return;
      document.body.classList.add('login-mode');
      view.innerHTML = '<div class="login-form"><h1>Sem conexão com os dados</h1><button class="btn primary">Tentar novamente</button><button id="logout">Sair</button></div>';
      view.querySelector('.primary').onclick = () => location.reload();
      niloBoot.finish();
    }
  }
  window.refreshNilo = async () => {
    if (!demo) show(await NiloCloud.load(client));
    else render();
  };

  async function start() {
    if (demo) return show(NiloCloud.demo());
    if (NiloConfig.key === 'NILO_SUPABASE_PUBLISHABLE_KEY') return login();
    await new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.100.0/dist/umd/supabase.js';
      script.integrity = 'sha384-+S+7b4Rl4hDb1wDpPZsHL/VzDBGXrAjFCpMmqrEBv+Xh1T9/4qyse+lIC8/bo7rh';
      script.crossOrigin = 'anonymous';
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
    client = window.supabase.createClient(NiloConfig.url,NiloConfig.key,{
      auth:{storageKey,persistSession:true,autoRefreshToken:true,detectSessionInUrl:true},
      global:{fetch:(url,options)=>fetch(url,{...options,cache:'no-store'})}
    });
    client.auth.onAuthStateChange((event,session) => {
      if (leaving) return;
      if (!session) {
        if (owner) exit(true);
        else login();
      } else if (!owner) {
        owner = session.user.id;
        setTimeout(hydrate,0);
      } else if (owner !== session.user.id) location.reload();
    });
  }
  start().catch(() => { document.documentElement.dataset.appState = 'error'; });
})();
