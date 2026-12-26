// Sign-in, saved records, stored statements and document reading. All of it goes through Supabase.
// The address and key below are meant to be public: without signing in as a family member they open nothing.
const SUPABASE_URL = 'https://dbmcghzmlpuwmtidfdxl.supabase.co';
const SUPABASE_KEY = 'sb_publishable_C9pFvAhDaNce1NwagZhYfQ_p69L6RJ1';
const Store = (() => {
  const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: 'family-money-session' } });
  const KINDS = ['bills', 'deposits', 'accounts', 'statements', 'inbox', 'meta'];
  let onChange = () => {}, last = '';
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  async function load() {
    const rows = [];
    for (let from = 0; ; from += 1000) { // the server sends at most 1,000 rows at a time
      const part = ok(await sb.from('family_money_records').select('kind,id,data').order('kind').order('id').range(from, from + 999));
      rows.push(...part); if (part.length < 1000) break;
    }
    const sign = JSON.stringify(rows); if (sign === last) return;
    last = sign;
    onChange(Object.fromEntries(KINDS.map(k => [k, rows.filter(r => r.kind === k && !(k === 'inbox' && r.data.done)).map(r => ({ ...r.data, id: r.id }))])));
  }
  return {
    load,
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
    async signOut() { await sb.auth.signOut({ scope: 'local' }); },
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
