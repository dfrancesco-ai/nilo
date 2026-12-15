(() => {
  'use strict';
  const view = document.getElementById('view');
  const demo = new URLSearchParams(location.search).get('demo') === '1';
  const redirect = location.origin + location.pathname;
  const storageKey = 'nilo-auth';
  let lastLoad = 0;
  let client, owner, leaving = false, checking = false, offline = false, loading = false;

  function limited(error) {
    return error.status === 429 || ['over_request_rate_limit','over_email_send_rate_limit'].includes(error.code);
  }

  function authMessage(error, action) {
    if (limited(error)) return action === 'send'
      ? 'Aguarde um minuto para pedir outro código.'
      : 'Muitas tentativas. Aguarde um minuto e tente de novo.';
    if (error.name === 'AuthSessionMissingError' || error.code === 'session_not_found')
      return 'Sua sessão expirou, entre de novo.';
    if (['TypeError','AuthRetryableFetchError','TimeoutError'].includes(error.name) && !(error.status >= 500))
      return 'Sem conexão. Tente de novo.';
    switch (error.code) {
      case 'weak_password': return 'Senha fraca. Use uma senha mais longa e combine letras, números e símbolos.';
      case 'same_password': return 'Escolha uma senha diferente da atual.';
      case 'reauthentication_needed': return 'Entre de novo com um código e salve a senha logo em seguida.';
      case 'otp_expired': return 'Código inválido ou expirado. Ele vale por 10 minutos. Peça outro código.';
      case 'email_address_invalid': return 'Confira o endereço de e-mail.';
    }
    if (action === 'verify' && (error.code === 'invalid_credentials' || [400,403,422].includes(error.status)))
      return 'Código incorreto ou expirado. Confira os 6 dígitos ou peça outro código.';
    if (action === 'password' && (error.code === 'invalid_credentials' || error.status === 400))
      return 'Confira o e-mail e a senha.';
    return {
      save:'Não foi possível salvar a senha. Tente de novo em instantes.',
      send:'Não foi possível enviar o código. Confira o e-mail e tente de novo.',
      verify:'Não foi possível conferir o código. Tente de novo em instantes.',
      password:'Não foi possível entrar. Tente de novo em instantes.'
    }[action];
  }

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
        const {error} = await client.auth.updateUser({password:password.value});
        if (error) throw error;
        dialog.close();
        toast('Senha salva');
      } catch (error) {
        status.textContent = authMessage(error,'save');
      } finally { save.disabled = false; }
    };
    dialog.showModal();
  }

  function show(api) {
    if (leaving) return;
    offline = false;
    lastLoad = Date.now();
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
  });

  function login() {
    document.body.classList.add('login-mode');
    view.innerHTML = `<div class="app-aurora" aria-hidden="true"></div>
      <button class="p-eye login-theme" aria-label="Alternar tema">${ic('theme')}</button>
      <form class="login-form">
        <img width="112" height="112" src="brand/nilo/mascote-nilo-transparente.png" alt="">
        <h1>Entrar no Nilo</h1>
        <p class="muted">Você continuará conectado neste aparelho.</p>
        <label class="field">E-mail<input required type="email" name="email" autocomplete="username" placeholder="voce@exemplo.com"></label>
        <label class="field" hidden>Senha<input required disabled type="password" name="password" autocomplete="current-password"></label>
        <label class="field" hidden>Código<input required disabled name="otp" inputmode="numeric" pattern="[0-9]{6}" title="Digite os 6 dígitos" autocomplete="one-time-code"></label>
        <button class="btn primary" type="submit">Receber código</button>
        <button class="login-alt resend" type="button" hidden>Reenviar código</button>
        <button class="login-alt alternate" type="button">Entrar com senha</button>
        <div role="status"></div>
      </form>`;
    view.querySelector('.login-theme').onclick = toggleTheme;
    const form = view.querySelector('form');
    const { email, password, otp } = form.elements;
    const submit = form.querySelector('[type=submit]');
    const alternate = form.querySelector('.alternate');
    const resend = form.querySelector('.resend');
    const status = form.querySelector('[role=status]');
    const description = form.querySelector('p');
    let mode = 'send', busy = false, deadline = 0, lastAddress, timer;

    function controls() {
      clearTimeout(timer);
      const same = email.value.trim().toLowerCase() === lastAddress;
      const seconds = same ? Math.max(0,Math.ceil((deadline-Date.now())/1000)) : 0;
      const wait = seconds ? ` (${seconds} s)` : '';
      resend.disabled = busy || seconds > 0;
      resend.textContent = 'Reenviar código' + wait;
      submit.disabled = busy || (mode === 'send' && seconds > 0);
      submit.textContent = mode === 'send' ? 'Receber código' + wait : 'Entrar';
      alternate.disabled = email.readOnly = busy;
      if (seconds && mode !== 'password' && form.isConnected) timer = setTimeout(controls,1000);
    }
    function change(next) {
      mode = next;
      password.value = otp.value = status.textContent = '';
      password.disabled = password.parentElement.hidden = mode !== 'password';
      email.disabled = email.parentElement.hidden = mode === 'verify';
      otp.disabled = otp.parentElement.hidden = resend.hidden = mode !== 'verify';
      description.textContent = mode === 'verify'
        ? `${demo ? 'Demonstração para' : 'Enviamos 6 dígitos para'} ${email.value.trim()}. O código vale por 10 minutos.`
        : 'Você continuará conectado neste aparelho.';
      alternate.textContent = mode === 'verify' ? 'Trocar e-mail' :
        mode === 'password' ? 'Entrar com código' : 'Entrar com senha';
      controls();
    }
    email.oninput = controls;
    otp.oninput = () => { otp.value = otp.value.replace(/\s/g,''); };
    alternate.onclick = () => {
      change(mode === 'send' ? 'password' : 'send');
      if (mode === 'password' && email.value) password.focus();
      else email.focus();
    };
    resend.onclick = () => run('send');
    form.onsubmit = e => { e.preventDefault(); return run(mode); };
    async function run(action) {
      controls();
      if (busy || (action === 'send' && resend.disabled)) return;
      if (!client && !demo) {
        status.textContent = 'Acesso indisponível. Recarregue a página para tentar novamente.';
        return;
      }
      const address = email.value.trim();
      const token = otp.value.replace(/\s/g,'');
      if (action === 'verify' && !/^[0-9]{6}$/.test(token)) {
        status.textContent = 'Digite os 6 dígitos do código.';
        return;
      }
      busy = true;
      controls();
      status.textContent = action === 'send' ? 'Enviando…' : 'Entrando…';
      try {
        if (!demo) {
          const {error} = action === 'password'
            ? await client.auth.signInWithPassword({email:address,password:password.value})
            : action === 'verify'
            ? await client.auth.verifyOtp({email:address,token,type:'email'})
            : await client.auth.signInWithOtp({email:address,options:{shouldCreateUser:false}});
          if (error) throw error;
        }
        if (action === 'send') {
          lastAddress = address.toLowerCase();
          deadline = Date.now()+60000;
          change('verify');
          otp.focus();
        } else {
          password.value = otp.value = '';
          if (demo) status.textContent = 'A demonstração não autentica usuários.';
        }
      } catch (error) {
        if (action === 'send' && limited(error)) {
          lastAddress = address.toLowerCase();
          deadline = Date.now()+60000;
        }
        status.textContent = authMessage(error,action);
      } finally {
        busy = false;
        controls();
      }
    }
    change('send');
    niloBoot.finish();
  }

  function disconnected() {
    if (leaving) return;
    offline = true;
    window.NiloData = null;
    dataReady = false;
    document.getElementById('layer').replaceChildren();
    document.body.classList.remove('pierre-home-mode');
    document.body.classList.add('login-mode');
    view.innerHTML = '<div class="login-form"><h1>Sem conexão</h1><button class="btn primary">Tentar novamente</button><button id="logout">Sair</button></div>';
    view.querySelector('.primary').onclick = () => client ? resume() : boot();
    niloBoot.finish();
  }

  async function hydrate() {
    if (leaving) return false;
    if (loading) return loading;
    loading = Promise.resolve().then(()=>NiloCloud.load(client))
      .then(api=>{show(api);return !leaving;})
      .catch(()=>{disconnected();return false;})
      .finally(()=>{loading=false;});
    return loading;
  }
  window.refreshNilo = async () => {
    if (!demo) {
      if (loading) await loading;
      return hydrate();
    }
    render();
    return true;
  };

  function accept(session) {
    if (leaving) return;
    if (owner && owner !== session.user.id) return location.reload();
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
        else if (offline || (Date.now()-lastLoad>=60000 &&
          !document.querySelector?.('dialog[open],.review-busy'))) await hydrate();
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
      auth:{storageKey,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false},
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
