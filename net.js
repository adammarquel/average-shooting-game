// Online play for GitHub Pages: rooms, profiles and accounts on Firebase.
(() => {
  const cfg = window.HUDDY_CONFIG || {};
  let ready;
  async function boot() {
    if (!cfg.apiKey || cfg.apiKey.startsWith('PASTE')) return null;
    const base = 'https://www.gstatic.com/firebasejs/10.12.2/';
    const [A, Auth, D] = await Promise.all(['app', 'auth', 'database'].map(n => import(base + 'firebase-' + n + '.js')));
    const app = A.initializeApp(cfg), auth = Auth.getAuth(app), db = D.getDatabase(app);
    const currentUser = await new Promise(resolve => {
      if (auth.currentUser) return resolve(auth.currentUser);
      let stop = () => {};
      stop = Auth.onAuthStateChanged(auth, u => { stop(); resolve(u); });
    });
    let redirectUser = null;
    try { const result = await Auth.getRedirectResult(auth); redirectUser = result?.user || null; }
    catch (e) { console.warn('Google redirect sign-in:', e); }
    return { D, db, auth, Auth, currentUser: redirectUser || currentUser, redirectUser };
  }
  async function finishGoogle(c, user, username) {
    const profileRef = c.D.ref(c.db, 'profiles/' + user.uid);
    const existing = await c.D.get(profileRef);
    let profile = {};
    try { profile = JSON.parse(existing.val() || '{}') || {}; } catch (_) {}
    // Returning Google users should reconnect to their existing game profile.
    if (profile.name) {
      c.currentUser = user;
      try { sessionStorage.removeItem('huddy-google-username'); } catch (_) {}
      return { uid: user.uid, name: String(profile.name).trim() };
    }

    // Google sign-in does not ask for a separate username. Create a readable,
    // stable default from the Google display name, with a UID suffix if needed.
    const raw = String(username || user.displayName || '').trim().replace(/[^A-Za-z0-9_ ]/g, '').replace(/\s+/g, ' ').trim();
    const base = (raw || 'Player').replace(/\s+/g, '_').slice(0, 10) || 'Player';
    let clean = '';
    let key = '';
    for (let attempt = 0; attempt < 20; attempt++) {
      const suffix = attempt === 0 ? '' : '_' + String(user.uid).slice(0, 3 + Math.min(4, attempt - 1));
      clean = (base.slice(0, 14 - suffix.length) + suffix).slice(0, 14);
      key = clean.toLowerCase().replace(/[^a-z0-9_]/g, '_');
      const claim = c.D.ref(c.db, 'usernames/' + key);
      const tx = await c.D.runTransaction(claim, current => current == null ? user.uid : (current === user.uid ? user.uid : undefined));
      if (tx.committed) break;
      clean = '';
    }
    if (!clean) throw new Error('Could not create a unique game username. Please try again.');
    profile.name = clean;
    profile.google = true;
    profile.adds = Array.isArray(profile.adds) ? profile.adds : [];
    await c.D.set(profileRef, JSON.stringify(profile));
    await c.D.set(c.D.ref(c.db, 'usernameLookup/' + key), {uid: user.uid, name: clean});
    c.currentUser = user;
    try { sessionStorage.removeItem('huddy-google-username'); } catch (_) {}
    return { uid: user.uid, name: clean };
  }
  async function finishEmailRegistration(c, user, username) {
    const clean = String(username || '').trim().replace(/\\s+/g, ' ');
    if (!/^[A-Za-z0-9_ ]{3,14}$/.test(clean)) throw new Error('Username must be 3–14 characters: letters, numbers, spaces or _.');
    const key = clean.toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const claim = c.D.ref(c.db, 'usernames/' + key);
    const tx = await c.D.runTransaction(claim, current => current == null ? user.uid : (current === user.uid ? user.uid : undefined));
    if (!tx.committed) throw new Error('That username is already taken. Choose another.');
    const profileRef = c.D.ref(c.db, 'profiles/' + user.uid);
    const existing = await c.D.get(profileRef);
    let profile = {};
    try { profile = JSON.parse(existing.val() || '{}') || {}; } catch (_) {}
    profile.name = clean;
    profile.adds = Array.isArray(profile.adds) ? profile.adds : [];
    await c.D.set(profileRef, JSON.stringify(profile));
    await c.D.set(c.D.ref(c.db, 'usernameLookup/' + key), {uid:user.uid,name:clean});
    c.currentUser = user;
    return {uid:user.uid,name:clean};
  }
  async function registerEmail(email, password, username) {
    const c = await (ready = ready || boot());
    if (!c) throw new Error('Firebase is not configured. Check config.js.');
    const credential = await c.Auth.createUserWithEmailAndPassword(c.auth, String(email||'').trim(), String(password||''));
    return finishEmailRegistration(c, credential.user, username);
  }
  async function loginEmail(email, password) {
    const c = await (ready = ready || boot());
    if (!c) throw new Error('Firebase is not configured. Check config.js.');
    const credential = await c.Auth.signInWithEmailAndPassword(c.auth, String(email||'').trim(), String(password||''));
    c.currentUser = credential.user;
    const snap = await c.D.get(c.D.ref(c.db, 'profiles/' + credential.user.uid));
    let p = {};
    try { p = JSON.parse(snap.val() || '{}') || {}; } catch (_) {}
    if (!p.name) throw new Error('This account has no game username yet. Create a new account or contact support.');
    return {uid:credential.user.uid,name:String(p.name).trim()};
  }
  async function loginGoogle(username) {
    const c = await (ready = ready || boot());
    if (!c) throw new Error('Firebase is not configured. Check config.js.');
    // Keep Firebase's existing session intact while opening account selection.
    // Signing out first can race the auth-state listener and leave the game stale.
    c.redirectUser = null;
    let user = null;
    if (!user) {
      const provider = new c.Auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try { user = (await c.Auth.signInWithPopup(c.auth, provider)).user; c.currentUser = user; }
      catch (e) {
        if (['auth/popup-blocked','auth/operation-not-supported-in-this-environment','auth/web-storage-unsupported'].includes(e.code)) {
          try { sessionStorage.setItem('huddy-google-username', String(username || '').trim()); } catch (_) {}
          await c.Auth.signInWithRedirect(c.auth, provider);
          return null;
        }
        throw e;
      }
    }
    const savedSnap = await c.D.get(c.D.ref(c.db, 'profiles/' + user.uid));
    let savedProfile = {};
    try { savedProfile = JSON.parse(savedSnap.val() || '{}') || {}; } catch (_) {}
    if (savedProfile.name) {
      c.currentUser = user;
      try { sessionStorage.removeItem('huddy-google-username'); } catch (_) {}
      return {uid:user.uid,name:String(savedProfile.name).trim()};
    }
    return finishGoogle(c, user, username);
  }
  async function completeRedirect() {
    const c = await (ready = ready || boot());
    if (!c) throw new Error('Firebase is not configured. Check config.js.');
    if (!c.redirectUser) return null;
    let username = '';
    try { username = sessionStorage.getItem('huddy-google-username') || ''; } catch (_) {}
    return finishGoogle(c, c.redirectUser, username);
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
        const partyId = name.replace(/^cl-p/, '');
        const pcs = new Map(), voiceStops = [], remoteStreams = new Map();
        const config = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
        let audioTrack = null, videoTrack = null, stopped = false, started = false;
        const status = t => { if (onStatus) onStatus(t); };
        const sendSignal = (target, payload) =>
          D.set(D.push(D.ref(db, 'partySignals/' + partyId + '/' + target)), { from: uid, payload });
        async function applyTracks(state) {
          await Promise.all([
            state.audioSender.replaceTrack(audioTrack),
            state.videoSender.replaceTrack(videoTrack)
          ]);
        }
        async function makePeer(q, initiator) {
          if (stopped || !q || q.sameTab || !q.by || q.by === uid || pcs.has(q.by)) return;
          const pc = new RTCPeerConnection(config);
          const state = { pc, queued: [], audioSender: pc.addTransceiver('audio', {direction:'sendrecv'}).sender,
            videoSender: pc.addTransceiver('video', {direction:'sendrecv'}).sender };
          pcs.set(q.by, state);
          await applyTracks(state);
          pc.onicecandidate = e => { if (e.candidate) sendSignal(q.by, { type: 'candidate', candidate: e.candidate.toJSON() }).catch(()=>{}); };
          pc.ontrack = e => { let stream = remoteStreams.get(q.by); if (!stream) { stream = new MediaStream(); remoteStreams.set(q.by, stream); } if (!stream.getTracks().some(t => t.id === e.track.id)) stream.addTrack(e.track); if (onStream) onStream(q.by, stream, e.track); e.track.onunmute = () => { if (onStream) onStream(q.by, stream, e.track); }; e.track.onmute = () => { if (onStream) onStream(q.by, stream, e.track); }; };
          pc.onconnectionstatechange = () => status('Party connection: ' + pc.connectionState);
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
              if (pc.signalingState !== 'stable') return;
              await pc.setRemoteDescription(p.sdp);
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await sendSignal(v.from, { type: 'answer', sdp: pc.localDescription });
              for (const c of state.queued) await pc.addIceCandidate(c);
              state.queued = [];
            } else if (p.type === 'answer') {
              if (pc.signalingState !== 'have-local-offer') return;
              await pc.setRemoteDescription(p.sdp);
              for (const c of state.queued) await pc.addIceCandidate(c);
              state.queued = [];
            } else if (p.type === 'candidate') {
              if (pc.remoteDescription) await pc.addIceCandidate(p.candidate);
              else state.queued.push(p.candidate);
            }
          } catch (e) { console.warn('Party media signaling:', e); }
        }
        async function start() {
          if (started) return;
          if (!window.RTCPeerConnection) throw new Error('This browser does not support live party media.');
          started = true;
          voiceStops.push(D.onValue(D.ref(db, path), () => {
            for (const q of peers()) if (!q.sameTab && q.by && uid < q.by && !pcs.has(q.by)) makePeer(q, true).catch(e => { console.warn(e); status('Could not connect to party member.'); });
          }));
          voiceStops.push(D.onChildAdded(D.ref(db, 'partySignals/' + partyId + '/' + uid), handle));
          for (const q of peers()) if (!q.sameTab && q.by && uid < q.by) await makePeer(q, true);
          status('Party media ready. Enable your microphone or camera when ready.');
        }
        async function setMicrophone(enabled) {
          if (!started || stopped) throw new Error('Start party media first.');
          if (enabled && !audioTrack) {
            if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access requires HTTPS.');
            const stream = await navigator.mediaDevices.getUserMedia({audio:true,video:false});
            audioTrack = stream.getAudioTracks()[0] || null;
          } else if (!enabled && audioTrack) {
            audioTrack.stop(); audioTrack = null;
          }
          await Promise.all([...pcs.values()].map(applyTracks));
          status(audioTrack ? 'Microphone on. Party members can hear you.' : 'Microphone off.');
          return !!audioTrack;
        }
        async function setCamera(enabled) {
          if (!started || stopped) throw new Error('Start party media first.');
          if (enabled && !videoTrack) {
            if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires HTTPS.');
            const stream = await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'user',width:{ideal:640},height:{ideal:480}}});
            videoTrack = stream.getVideoTracks()[0] || null;
            if (!videoTrack) throw new Error('No camera was found.');
          } else if (!enabled && videoTrack) {
            videoTrack.stop(); videoTrack = null;
          }
          await Promise.all([...pcs.values()].map(applyTracks));
          status(videoTrack ? 'Camera on. Party members can see you.' : 'Camera off.');
          return !!videoTrack;
        }
        return {
          start, setMicrophone, setCamera,
          get microphoneOn(){ return !!audioTrack; },
          get cameraOn(){ return !!videoTrack; },
          get localVideoStream(){ return videoTrack ? new MediaStream([videoTrack]) : null; },
          stop() {
            if (stopped) return;
            stopped = true; voiceStops.forEach(fn => fn());
            pcs.forEach(x => x.pc.close()); pcs.clear(); remoteStreams.clear();
            if (audioTrack) audioTrack.stop();
            if (videoTrack) videoTrack.stop();
            audioTrack = videoTrack = null;
            D.remove(D.ref(db, 'partySignals/' + partyId + '/' + uid)).catch(()=>{});
            status('Party media off. Microphone and camera stopped.');
          }
        };
      },
      leave() { gone = true; clearTimeout(timer); stops.forEach(f => f()); subs.clear(); return D.remove(me); }
    };
  }

  const snap = (id, raw) => ({ id, exists: raw != null, data: () => (raw == null ? undefined : parse(raw)) });
  const store = ({ D, db }) => ({
    async searchUsers(term) { const key=String(term||'').trim().toLowerCase().replace(/[^a-z0-9_]/g,'_'); if(!key) return []; const snap=await D.get(D.ref(db,'usernameLookup')); const all=snap.val()||{}; return Object.entries(all).filter(([k,v])=>k.includes(key)||String(v.name||'').toLowerCase().includes(String(term).toLowerCase())).slice(0,20).map(([k,v])=>({id:v.uid,name:v.name,key:k})); },
    sendFriendRequest(to, from, name) {
      const request = {from, name, at:D.serverTimestamp(), status:'pending'};
      return D.update(D.ref(db), {
        ['friendRequests/'+to+'/'+from]: request,
        ['outgoingFriendRequests/'+from+'/'+to]: {to, name:String(name||'Player').slice(0,14), at:D.serverTimestamp(), status:'pending'}
      });
    },
    async cancelFriendRequest(to, from) {
      await D.update(D.ref(db), {
        ['friendRequests/'+to+'/'+from]: null,
        ['outgoingFriendRequests/'+from+'/'+to]: null
      });
      const check = await D.get(D.ref(db,'friendRequests/'+to+'/'+from));
      if (check.exists()) throw new Error('Friend request still exists after cancellation.');
    },
    listenOutgoingRequests(uid, fn) {
      return D.onValue(D.ref(db,'outgoingFriendRequests/'+uid), s=>fn(s.val()||{}));
    },
    async syncOutgoingRequests(from, ids, name) {
      const changes = {};
      for (const to of [...new Set(ids||[])]) {
        if (!to || to === from) continue;
        changes['outgoingFriendRequests/'+from+'/'+to] = {to, name:String(name||'Player').slice(0,14), status:'pending'};
      }
      if (Object.keys(changes).length) await D.update(D.ref(db), changes);
    },
    listenRequests(uid, fn) { return D.onValue(D.ref(db,'friendRequests/'+uid), s=>fn(s.val()||{})); },
    async respondFriendRequest(uid, from, accept) {
      const changes = {};
      if (accept) {
        changes['friends/' + uid + '/' + from] = true;
        changes['friends/' + from + '/' + uid] = true;
      }
      changes['friendRequests/' + uid + '/' + from] = null;
      await D.update(D.ref(db), changes);
    },
    sendPartyInvite(to, from, name, code) {
      return D.set(D.ref(db, 'partyInvites/' + to + '/' + from), {
        from, name: String(name || 'Player').slice(0,14),
        code: String(code || '').toUpperCase(), at: D.serverTimestamp()
      });
    },
    listenPartyInvites(uid, fn) {
      return D.onValue(D.ref(db, 'partyInvites/' + uid), s => fn(s.val() || {}));
    },
    async removePartyInvite(uid, from) {
      return D.remove(D.ref(db, 'partyInvites/' + uid + '/' + from));
    },
    async getFriends(uid) { const s=await D.get(D.ref(db,'friends/'+uid)); return Object.keys(s.val()||{}); },
    async removeFriend(uid, other) { await D.remove(D.ref(db,'friends/'+uid+'/'+other)); await D.remove(D.ref(db,'friends/'+other+'/'+uid)); },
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
      const c = await (ready = ready || boot().catch(e => { ready = null; console.error('Firebase startup failed; a later request can retry:', e); return null; }));
      if (!c) return null;
      if (kind === 'user') return { id: async () => (c.auth.currentUser || c.currentUser)?.uid || null, isOwner: async () => !!c.currentUser && c.currentUser.uid === cfg.adminUid, loginGoogle, registerEmail, loginEmail, registeremail: registerEmail, loginemail: loginEmail, completeRedirect, async profile() { if (!c.currentUser) return null; const snap = await c.D.get(c.D.ref(c.db, 'profiles/' + c.currentUser.uid)); let p = {}; try { p = JSON.parse(snap.val() || '{}') || {}; } catch (_) {} return { uid: c.currentUser.uid, name: String(p.name || '').trim(), profile: p }; }, current: () => c.auth.currentUser || c.currentUser, signOut: () => c.Auth.signOut(c.auth) };
      if (kind === 'db') return store(c);
      if (!c.currentUser) return null;
      const lobby = join({...c, uid:c.currentUser.uid}, '_lobby');
      lobby.join = async name => join({...c, uid:c.currentUser.uid}, name);
      return lobby;
    }
  };
})();
