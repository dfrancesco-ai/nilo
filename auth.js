(() => {
  'use strict';
  const view = document.getElementById('view');
  const demo = new URLSearchParams(location.search).get('demo') === '1';
  const redirect = location.origin + location.pathname;
  const storageKey = 'nilo-auth';
  let client, owner, leaving = false, checking = false, offline = false, loading = false;
  let passwordKnown = false, dismissed = false;

  function hintKey() { return 'nilo-password-dismissed-' + owner; }
  function dismiss() {
    dismissed = true;
    if (!demo) try { localStorage.setItem(hintKey(),'1'); } catch {}
    view.querySelector('#password-hint')?.remove();
  }
  window.passwordHint = () => {
    if (!owner || passwordKnown || dismissed) return '';
    try { if (localStorage.getItem(hintKey())) return ''; } catch {}
    return `<section class="card" id="password-hint">
      <p>Crie uma senha para continuar conectado no app da Tela de Início</p>
      <div class="review-buttons"><button class="btn primary" data-password>Criar senha</button>
      <button id="dismiss-password">Dispensar</button></div></section>`;
  };

  function passwordSheet() {
    const layer = document.getElementById('layer');
    layer.innerHTML = `<dialog class="review-dialog" aria-labelledby="password-title">
      <form class="sheet">
        <div class="grab"></div>
        <h2 id="password-title">Senha de acesso</h2>
        <label class="field">Nova senha<input type="password" name="password" required minlength="10" autocomplete="new-password" placeholder="Pelo menos 10 caracteres"></label>
        <label class="field">Confirmar nova senha<input type="password" name="confirmation" required minlength="10" autocomplete="new-password"></label>
        <div role="alert"></div>
        <button class="btn primary" type="submit">Salvar senha</button>
        <button type="button">Cancelar</button>
      </form></dialog>`;
    const dialog = layer.querySelector('dialog');
    const form = dialog.querySelector('form');
    const status = form.querySelector('[role=alert]');
    const save = form.querySelector('[type=submit]');
    form.querySelector('[type=button]').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    form.onsubmit = async e => {
      e.preventDefault();
      const {password,confirmation} = form.elements;
      if ([...password.value].length < 10) return status.textContent = 'Use pelo menos 10 caracteres.';
      if (password.value !== confirmation.value) return status.textContent = 'As senhas precisam ser iguais.';
      if (demo) return status.textContent = 'A demonstração não salva senhas.';
      if (save.disabled) return;
      save.disabled = true;
      status.textContent = 'Salvando…';
      try {
        // O marcador serve apenas para ocultar a dica em outros dispositivos.
        const {error} = await client.auth.updateUser({password:password.value,data:{nilo_password_set:true}});
        if (error) throw error;
        passwordKnown = true;
        dismiss();
        dialog.close();
        toast('Senha salva');
      } catch (error) {
        status.textContent = /reauth|secure password change/i.test(error.code + ' ' + error.message)
          ? 'Entre de novo pelo link do e-mail e tente salvar a senha logo em seguida.'
          : 'Não foi possível salvar. Confira sua conexão e tente outra senha.';
      } finally { save.disabled = false; }
    };
    dialog.showModal();
  }

  function show(api) {
    if (leaving) return;
    offline = false;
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
    if (!demo) document.body.replaceChildren();
    if (!demo) {
      if (!remote) {
        try { await client?.auth.signOut({scope:'local'}); } catch {}
      }
      try {
        for (const suffix of ['', '-code-verifier', '-user']) localStorage.removeItem(storageKey + suffix);
        if (window.caches) await Promise.all((await caches.keys()).filter(k=>k.startsWith('nilo-')).map(k=>caches.delete(k)));
      } catch {}
    }
    if (demo) {
      leaving = false;
      location.hash = 'login';
      login();
    } else location.replace(redirect);
  }

  document.addEventListener('click', e => {
    if (e.target.closest('#logout')) exit();
    else if (e.target.closest('[data-password]')) passwordSheet();
    else if (e.target.closest('#dismiss-password')) dismiss();
  });

  function login() {
    document.body.classList.add('login-mode');
    view.innerHTML = `<div class="app-aurora" aria-hidden="true"></div>
      <button class="p-eye login-theme" aria-label="Alternar tema">${ic('gear')}</button>
      <form class="login-form">
        <img width="112" height="112" src="brand/nilo/mascote-nilo-transparente.png" alt="">
        <h1>Entrar no Nilo</h1>
        <p class="muted">Você continuará conectado neste aparelho.</p>
        <label class="field">E-mail<input required type="email" name="email" autocomplete="username" placeholder="voce@exemplo.com"></label>
        <label class="field">Senha<input required type="password" name="password" autocomplete="current-password"></label>
        <label class="field" hidden>Código de acesso<input name="otp" inputmode="numeric" pattern="[0-9]{6,10}" autocomplete="one-time-code" disabled></label>
        <button class="btn primary" type="submit">Entrar</button>
        <button class="login-link" type="button">Entrar com link por e-mail</button>
        <button type="reset" hidden>Usar outro e-mail ou reenviar</button>
        <div role="status"></div>
      </form>`;
    view.querySelector('.login-theme').onclick = toggleTheme;
    const form = view.querySelector('form');
    const link = form.querySelector(".login-link");
    const { email, password, otp } = form.elements;
    const submit = form.querySelector('[type=submit]');
    const reset = form.querySelector('[type=reset]');
    const status = form.querySelector('[role=status]');
    form.onreset = login;
    link.onclick = () => {
      password.value = '';
      password.parentElement.hidden = password.disabled = link.hidden = true;
      reset.hidden = false;
      reset.textContent = 'Voltar para a senha';
      form.querySelector('p').textContent = 'Enviaremos um link para seu e-mail cadastrado.';
      status.textContent = '';
      submit.textContent = 'Enviar link';
      if (email.value) form.requestSubmit();
      else email.focus();
    };
    form.onsubmit = async e => {
      e.preventDefault();
      if (!client) {
        status.textContent = 'Acesso indisponível. Recarregue a página para tentar novamente.';
        return;
      }
      const verify = !otp.disabled;
      submit.disabled = link.disabled = reset.disabled = true;
      email.readOnly = true;
      status.textContent = verify ? 'Conferindo código…' : password.disabled ? 'Enviando…' : 'Entrando…';
      try {
        const address = email.value.trim();
        const {error} = !password.disabled
          ? await client.auth.signInWithPassword({email:address,password:password.value})
          : verify
          ? await client.auth.verifyOtp({email:address,token:otp.value.trim(),type:'email'})
          : await client.auth.signInWithOtp({email:address,options:{shouldCreateUser:false,emailRedirectTo:redirect}});
        if (error) throw error;
        if (!password.disabled) {
          passwordKnown = true;
          password.value = '';
          return;
        }
        if (verify) return;
        status.textContent = '';
        form.querySelector('p').textContent = 'Abra o e-mail do Nilo neste aparelho e toque no link para entrar. Se vier um código, digite abaixo.';
        otp.disabled = reset.hidden = otp.parentElement.hidden = false;
        reset.textContent = 'Voltar ou usar outro e-mail';
        otp.required = true;
        submit.textContent = 'Entrar';
        otp.focus();
      } catch {
        status.textContent = !password.disabled ? 'Não foi possível entrar. Confira o e-mail, a senha e a conexão.' :
          verify ? 'Código inválido ou expirado. Confira e tente novamente.' : 'Não foi possível enviar. Confira o e-mail e tente de novo em instantes.';
        if (!verify) email.readOnly = false;
      } finally { submit.disabled = link.disabled = reset.disabled = false; }
    };
    niloBoot.finish();
  }

  function disconnected() {
    if (leaving) return;
    offline = true;
    dataReady = false;
    document.getElementById('layer').replaceChildren();
    document.body.classList.remove('pierre-home-mode');
    document.body.classList.add('login-mode');
    view.innerHTML = '<div class="login-form"><h1>Sem conexão</h1><button class="btn primary">Tentar novamente</button><button id="logout">Sair</button></div>';
    view.querySelector('.primary').onclick = () => client ? resume() : boot();
    niloBoot.finish();
  }

  async function hydrate() {
    if (loading || leaving) return;
    loading = true;
    try { show(await NiloCloud.load(client)); return true; }
    catch { disconnected(); return false; }
    finally { loading = false; }
  }
  window.refreshNilo = () => {
    if (!demo) return hydrate();
    render();
    return true;
  };

  function accept(session) {
    if (leaving) return;
    if (owner && owner !== session.user.id) return location.reload();
    passwordKnown ||= !!session.user.user_metadata?.nilo_password_set;
    if (owner) return;
    owner = session.user.id;
    try { window.navigator?.storage?.persist?.().catch(()=>{}); } catch {}
    setTimeout(hydrate,0);
  }

  async function resume() {
    if (!client || leaving || checking || document.hidden) return;
    checking = true;
    try {
      await client.auth.startAutoRefresh();
      // getSession renova automaticamente se o token estiver perto de expirar.
      const {data,error} = await client.auth.getSession();
      if (error) throw error;
      if (data.session) {
        if (!owner) accept(data.session);
        else if (owner !== data.session.user.id) location.reload();
        else if (offline) await hydrate();
      } else if (owner || localStorage.getItem(storageKey)) disconnected();
      else if (offline) { offline = false; login(); }
    } catch { disconnected(); }
    finally { checking = false; }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) client?.auth.stopAutoRefresh().catch(()=>{});
    else resume();
  });
  addEventListener('pageshow', e => { if (e.persisted) resume(); });

  async function request(url,options) {
    // A renovação automática em segundo plano pode falhar sem emitir evento.
    const refreshing = String(url).includes('grant_type=refresh_token');
    try {
      const signal = options?.signal ?? AbortSignal.timeout?.(12000);
      const response = await fetch(url,{...options,cache:'no-store',signal});
      if (refreshing && response.status >= 500) disconnected();
      return response;
    } catch (error) {
      if (refreshing) disconnected();
      throw error;
    }
  }

  async function start() {
    if (demo && location.hash === '#login') return login();
    if (demo) return show(NiloCloud.demo());
    if (NiloConfig.key === 'NILO_SUPABASE_PUBLISHABLE_KEY') return login();
    await new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.100.0/dist/umd/supabase.js';
      script.integrity = 'sha384-+S+7b4Rl4hDb1wDpPZsHL/VzDBGXrAjFCpMmqrEBv+Xh1T9/4qyse+lIC8/bo7rh';
      script.crossOrigin = 'anonymous';
      const timer = setTimeout(reject,12000);
      script.onload = () => { clearTimeout(timer); resolve(); };
      script.onerror = () => { clearTimeout(timer); reject(); };
      document.head.append(script);
    });
    client = window.supabase.createClient(NiloConfig.url,NiloConfig.key,{
      auth:{storageKey,persistSession:true,autoRefreshToken:true,detectSessionInUrl:true},
      global:{fetch:request}
    });
    client.auth.onAuthStateChange((event,session) => {
      if (leaving) return;
      if (event === 'SIGNED_OUT') return exit(true);
      if (session) return accept(session);
      // INITIAL_SESSION pode vir vazio depois de uma falha de renovação.
      if (owner) return disconnected();
      try { if (localStorage.getItem(storageKey)) return disconnected(); } catch {}
      if (event === 'INITIAL_SESSION') login();
    });
  }
  function boot() { return start().catch(disconnected); }
  boot();
})();
