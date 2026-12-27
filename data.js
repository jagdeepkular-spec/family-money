// Sign-in, saved records, stored statements and document reading. All of it goes through Supabase.
// The address and key below are meant to be public: without signing in as a family member they open nothing.
const SUPABASE_URL = 'https://dbmcghzmlpuwmtidfdxl.supabase.co';
const SUPABASE_KEY = 'sb_publishable_C9pFvAhDaNce1NwagZhYfQ_p69L6RJ1';
const Store = (() => {
  const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: 'family-money-session' } });
  const KINDS = ['bills', 'deposits', 'accounts', 'funds', 'proposals', 'statements', 'inbox', 'meta'];
  let onChange = () => {}, last = '';
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  async function load() {
    const rows = [];
    for (let from = 0; ; from += 1000) { // the server sends at most 1,000 rows at a time
      const part = ok(await sb.from('family_money_records').select('kind,id,data').neq('kind', 'removed').order('kind').order('id').range(from, from + 999));
      rows.push(...part); if (part.length < 1000) break;
    }
    const sign = JSON.stringify(rows); if (sign === last) return;
    last = sign;
    onChange(Object.fromEntries(KINDS.map(k => [k, rows.filter(r => r.kind === k && !(k === 'inbox' && r.data.done)).map(r => ({ ...r.data, id: r.id }))])));
  }

  // Saved statement passwords. They are encrypted here in the browser with a key made from the member's app password,
  // so Supabase only ever stores scrambled text. The opened key stays on this device until sign-out.
  const vault = (() => {
    const text = new TextEncoder(), AES = { name: 'AES-GCM', length: 256 }, ROUNDS = 600000;
    const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    let key = null, items = {}, state = 'locked'; // locked: the app password is needed on this device first
    const user = async () => (await sb.auth.getSession()).data.session?.user;
    const device = (mode, act) => new Promise((yes, no) => {
      const o = indexedDB.open('family-money', 1);
      o.onupgradeneeded = () => o.result.createObjectStore('keys');
      o.onerror = () => no(o.error);
      o.onsuccess = () => { const t = o.result.transaction('keys', mode), r = act(t.objectStore('keys')); t.oncomplete = () => { o.result.close(); yes(r.result); }; t.onerror = () => { o.result.close(); no(t.error); }; };
    });
    const row = async () => ok(await sb.from('family_money_vault').select('data').maybeSingle())?.data;
    const put = async data => ok(await sb.from('family_money_vault').upsert({ user_id: (await user()).id, data, updated_at: new Date().toISOString() }));
    const seal = async (k, plain) => { const iv = crypto.getRandomValues(new Uint8Array(12)); return { iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, plain)) }; };
    const unseal = (k, x) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(x.iv) }, k, un64(x.ct));
    const list = async (k, r) => JSON.parse(new TextDecoder().decode(await unseal(k, r.items)));
    const fromPassword = async (password, salt, iterations) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
      await crypto.subtle.importKey('raw', text.encode(password), 'PBKDF2', false, ['deriveKey']), AES, false, ['encrypt', 'decrypt']);
    const use = async raw => { key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); const id = (await user()).id; await device('readwrite', s => s.put(key, id)).catch(() => {}); };
    return {
      get ready() { return state === 'ready'; },
      get(name) { return items[name]; },
      names: () => Object.keys(items),
      all: () => [...new Set(Object.values(items))],
      // On a device that opened them before, no password is needed.
      async resume() {
        key = null; items = {}; state = 'locked';
        const u = await user(), k = u && await device('readonly', s => s.get(u.id)).catch(() => null), r = k && await row();
        if (!r) return;
        try { items = await list(k, r); key = k; state = 'ready'; } catch { /* the app password was changed on another device */ }
      },
      // Opens the saved passwords with the app password, or starts an empty list. True when an earlier list could not be carried over.
      async unlock(password) {
        const r = await row();
        if (r) try { const raw = await unseal(await fromPassword(password, un64(r.salt), r.rounds), r.key); await use(raw); items = await list(key, r); state = 'ready'; return false; } catch (e) { if (e?.name !== 'OperationError') throw e; }
        if (r && state !== 'ready') await this.resume(); // after a password reset, this device may still be able to open them
        const lost = !!r && state !== 'ready', salt = crypto.getRandomValues(new Uint8Array(16)), raw = crypto.getRandomValues(new Uint8Array(32));
        const wrapped = await seal(await fromPassword(password, salt, ROUNDS), raw), k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
        await put({ v: 1, salt: b64(salt), rounds: ROUNDS, key: wrapped, items: await seal(k, text.encode(JSON.stringify(items))) });
        await use(raw); state = 'ready';
        return lost;
      },
      async change(names) { // { name: password }, or null to forget one
        const r = await row(), now = await list(key, r); // another device may have added some
        for (const [n, p] of Object.entries(names)) if (p == null) delete now[n]; else now[n] = p;
        await put({ ...r, items: await seal(key, text.encode(JSON.stringify(now))) }); items = now;
      },
      async forget() { const u = await user(); key = null; items = {}; state = 'locked'; if (u) await device('readwrite', s => s.delete(u.id)).catch(() => {}); }
    };
  })();
  return {
    load, vault,
    set onChange(f) { onChange = f; last = ''; },
    async save(path, data) { const [k, id] = path.split('/'); ok(await sb.rpc('family_money_save', { p_kind: k, p_id: id, p_data: data })); await load(); },
    async remove(path) { const [k, id] = path.split('/'); ok(await sb.from('family_money_records').delete().eq('kind', k).eq('id', id)); await load(); },
    async signedIn() { return !!(await sb.auth.getSession()).data.session; },
    async isMember() { return ok(await sb.rpc('family_money_is_member')) === true; },
    async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
    async signUp(email, password) { ok(await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } })); },
    async forgot(email) { ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })); },
    async setPassword(password) { ok(await sb.auth.updateUser({ password })); },
    onRecovery(f) { sb.auth.onAuthStateChange(e => { if (e === 'PASSWORD_RECOVERY') setTimeout(f); }); },
    async samePassword(password) { await this.signIn((await sb.auth.getSession()).data.session.user.email, password); },
    async signOut() { await vault.forget(); await sb.auth.signOut({ scope: 'local' }); },
    async file(path) { return new Uint8Array(await ok(await sb.storage.from('family-money').download(path)).arrayBuffer()); },
    async dropFile(path) { await sb.storage.from('family-money').remove([path]); }, // a leftover file is still password protected
    async read(task, text, images = []) {
      const b64 = await Promise.all(images.map(async b => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }));
      const { data, error } = await sb.functions.invoke('family-money-read', { body: { task, text, images: b64 } });
      if (error) { const j = await error.context?.json?.().catch(() => null); throw { code: j?.code || 'offline' }; }
      return data;
    }
  };
})();
