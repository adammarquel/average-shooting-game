// Online play for GitHub Pages: rooms, profiles and accounts on Firebase.
(() => {
  const cfg = window.HUDDY_CONFIG || {};
  let ready;
  async function boot() {
    if (!cfg.apiKey || cfg.apiKey.startsWith('PASTE')) return null;
    const base = 'https://www.gstatic.com/firebasejs/10.12.2/';
    const [A, Auth, D] = await Promise.all(['app', 'auth', 'database'].map(n => import(base + 'firebase-' + n + '.js')));
    const app = A.initializeApp(cfg);
    const uid = (await Auth.signInAnonymously(Auth.getAuth(app))).user.uid;
    const db = D.getDatabase(app);
    const out = document.getElementById('amsgout');
    if (out) out.textContent = 'Your player ID: ' + uid;
    return { D, db, uid };
  }
  const parse = s => { try { return JSON.parse(s) || {}; } catch (e) { return {}; } };

  function join({ D, db, uid }, name) {
    const path = 'rooms/' + name, me = D.push(D.ref(db, path));
    const mine = {}, subs = new Set(), stops = [];
    let others = [], last = '', timer = 0, gone = false;
    const peers = () => [{ peer: me.key, sameTab: true, by: uid, presence: mine }, ...others];
    const tell = () => subs.forEach(f => f({ peers: peers() }));
    const write = () => {
      timer = 0;
      const j = JSON.stringify(mine);
      if (gone || j === last) return;
      last = j;
      D.set(me, { u: uid, j }).catch(() => { last = ''; });
    };
    stops.push(D.onValue(D.ref(db, '.info/connected'), s => {
      if (!s.val() || gone) return;
      D.onDisconnect(me).remove();
      last = '';
      write();
    }));
    stops.push(D.onValue(D.ref(db, path), s => {
      others = [];
      s.forEach(c => {
        const v = c.val();
        if (c.key !== me.key && v && v.u) others.push({ peer: c.key, sameTab: false, by: v.u, presence: parse(v.j) });
      });
      tell();
    }));
    return {
      peers,
      presence(patch) {
        for (const [k, v] of Object.entries(patch)) v === null ? delete mine[k] : (mine[k] = v);
        if (!timer) timer = setTimeout(write, 80);
        return Promise.resolve();
      },
      onPeers(f) { subs.add(f); queueMicrotask(() => f({ peers: peers() })); return () => subs.delete(f); },
      leave() { gone = true; clearTimeout(timer); stops.forEach(f => f()); subs.clear(); return D.remove(me); }
    };
  }

  const snap = (id, raw) => ({ id, exists: raw != null, data: () => (raw == null ? undefined : parse(raw)) });
  const store = ({ D, db }) => ({
    doc: p => ({
      set: o => D.set(D.ref(db, p), JSON.stringify(o)),
      onSnapshot: (f, err) => D.onValue(D.ref(db, p), s => f(snap(s.key, s.val())), err)
    }),
    collection: p => ({
      onSnapshot: (f, err) => D.onValue(D.ref(db, p), s => {
        const docs = [];
        s.forEach(c => { docs.push(snap(c.key, c.val())); });
        f({ docs });
      }, err)
    })
  });

  window.claude = {
    async use(kind) {
      const c = await (ready = ready || boot().catch(e => { console.error(e); return null; }));
      if (!c) return null;
      if (kind === 'user') return { id: async () => c.uid, isOwner: async () => c.uid === cfg.adminUid };
      if (kind === 'db') return store(c);
      const lobby = join(c, '_lobby');
      lobby.join = async name => join(c, name);
      return lobby;
    }
  };
})();
