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
      chat: {
        send(text, playerName) {
          const body = String(text || '').trim().slice(0, 240);
          if (!body) return Promise.resolve();
          return D.set(D.push(D.ref(db, 'partyChat/' + name.replace(/^cl-p/, ''))), {
            uid, name: String(playerName || 'Player').slice(0, 14), text: body, at: D.serverTimestamp()
          });
        },
        listen(f) {
          const ref = D.query(D.ref(db, 'partyChat/' + name.replace(/^cl-p/, '')), D.limitToLast(60));
          const stop = D.onChildAdded(ref, s => {
            const v = s.val();
            if (v && typeof v.text === 'string') f({ id: s.key, ...v });
          });
          return stop;
        }
      },
      voice(onStream, onStatus) {
        const root = D.ref(db, 'partySignals/' + name.replace(/^cl-p/, '') + '/' + uid);
        const pcs = new Map(), stopsVoice = [];
        const config = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
        let local = null, stopped = false;
        const status = t => { if (onStatus) onStatus(t); };
        const sendSignal = (target, payload) =>
          D.set(D.push(D.ref(db, 'partySignals/' + name.replace(/^cl-p/, '') + '/' + target)), { from: uid, payload });
        async function makePeer(q, initiator) {
          if (stopped || !q || q.sameTab || !q.by || q.by === uid || pcs.has(q.by)) return;
          const pc = new RTCPeerConnection(config), state = { pc, queued: [] };
          pcs.set(q.by, state);
          if (local) local.getTracks().forEach(t => pc.addTrack(t, local));
          pc.onicecandidate = e => { if (e.candidate) sendSignal(q.by, { type: 'candidate', candidate: e.candidate.toJSON() }).catch(()=>{}); };
          pc.ontrack = e => { if (onStream) onStream(q.by, e.streams[0]); };
          pc.onconnectionstatechange = () => status('Voice: ' + pc.connectionState);
          if (initiator) {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await sendSignal(q.by, { type: 'offer', sdp: pc.localDescription });
          }
          return state;
        }
        async function handle(s) {
          const v = s.val(); if (!v || !v.from || !v.payload || stopped) return;
          let state = pcs.get(v.from);
          if (!state) {
            const q = peers().find(p => p.by === v.from);
            if (!q) return;
            state = await makePeer(q, false);
          }
          if (!state) return;
          const p = v.payload, pc = state.pc;
          try {
            if (p.type === 'offer') {
              await pc.setRemoteDescription(p.sdp);
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await sendSignal(v.from, { type: 'answer', sdp: pc.localDescription });
              for (const c of state.queued) await pc.addIceCandidate(c);
              state.queued = [];
            } else if (p.type === 'answer') {
              await pc.setRemoteDescription(p.sdp);
              for (const c of state.queued) await pc.addIceCandidate(c);
              state.queued = [];
            } else if (p.type === 'candidate') {
              if (pc.remoteDescription) await pc.addIceCandidate(p.candidate);
              else state.queued.push(p.candidate);
            }
          } catch (e) { console.warn('Voice signaling:', e); }
        }
        async function start() {
          if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access requires HTTPS.');
          local = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          status('Microphone on. Connecting to party…');
          stops.push(D.onValue(D.ref(db, path), () => { for (const q of peers()) if (!q.sameTab && q.by && uid < q.by && !pcs.has(q.by)) makePeer(q, true).catch(()=>{}); }));
          stopsVoice.push(D.onChildAdded(D.ref(db, 'partySignals/' + name.replace(/^cl-p/, '') + '/' + uid), handle));
          for (const q of peers()) if (!q.sameTab && q.by && uid < q.by) await makePeer(q, true);
          return local;
        }
        return {
          start,
          stop() {
            stopped = true; stopsVoice.forEach(fn => fn());
            pcs.forEach(x => x.pc.close()); pcs.clear();
            if (local) local.getTracks().forEach(t => t.stop());
            local = null; status('Voice chat off.');
          }
        };
      },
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
