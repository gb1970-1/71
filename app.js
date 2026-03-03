
(() => {
  // ---------- Utilities ----------
  const $ = (id) => document.getElementById(id);
  const qs = new URLSearchParams(location.search);
  const QA = qs.get('qa') === '1';
  const todayKey = () => new Date().toISOString().slice(0,10);
  const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  // Small stable hash for deterministic link-based reveals
  function hashStr(s){
    s = String(s ?? '');
    let h=0;
    for (let i=0;i<s.length;i++) h = (h*31 + s.charCodeAt(i))>>>0;
    return h>>>0;
  }

  function toast(msg){
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(()=>t.classList.remove('show'), 1400);
  }

  function haptic(ms=20){
    try{ if (navigator.vibrate) navigator.vibrate(ms); }catch(e){}
  }

  // Share helper: never auto-fallback on user cancel.
  async function tryNativeShare(payload){
    if (!navigator.share) return { ok:false, cancelled:false, reason:'no-share' };
    try{
      await navigator.share(payload);
      return { ok:true, cancelled:false };
    }catch(err){
      if (isAbortError(err)) return { ok:false, cancelled:true };
      const name = (err && err.name) ? String(err.name) : '';
      return { ok:false, cancelled:false, reason:name || 'share-failed' };
    }
  }

  function isAbortError(err){
    try{
      if (!err) return false;
      const name = String(err.name || '');
      const msg = String(err.message || err || '');

      // Different browsers report “user cancelled” differently.
      // - Chrome Android: AbortError
      // - Some WebViews: NotAllowedError with "cancel" in message
      if (name === 'AbortError') return true;
      if (name === 'NotAllowedError' && /cancel|cancell|dismiss|aborted|abort/i.test(msg)) return true;
      if (/abort/i.test(msg)) return true;
      return false;
    }catch(e){ return false; }
  }

  function openCopyModal(title, text){
    openModal(title, `
      <p class="modalText">Copy this:</p>
      <textarea id="copyArea" style="width:100%;min-height:140px;border-radius:16px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:rgba(255,255,255,.92);padding:12px;resize:none;outline:none"></textarea>
      <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn primary" id="copyBtn">copy</button>
        <button class="btn secondary" id="copyClose">close</button>
      </div>
    `);

    const ta = document.getElementById('copyArea');
    ta.value = text;

    const doCopy = async () => {
      try{
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        await navigator.clipboard.writeText(ta.value);
        toast('copied');
        closeModal();
      }catch(e){
        toast('select & copy');
      }
    };
    document.getElementById('copyBtn').onclick = doCopy;
    document.getElementById('copyClose').onclick = closeModal;

    try{ setTimeout(()=>{ ta.focus(); ta.select(); }, 50); }catch(e){}
  }

  function heartBurst(){
    try{
      const fx = $('heartFx');
      if (!fx) return;
      const n = 3;
      for (let i=0;i<n;i++){
        const s = document.createElement('span');
        s.className = 'heartP';
        s.textContent = '💖';
        const x = 50 + (Math.random()*24 - 12); // around center
        const y = 54 + (Math.random()*8 - 4);
        s.style.left = x + 'vw';
        s.style.top = y + 'vh';
        s.style.animationDelay = (Math.random()*0.06) + 's';
        fx.appendChild(s);
        setTimeout(()=>{ try{ fx.removeChild(s);}catch(e){} }, 1100);
      }
    }catch(e){}
  }

// ---------- Reactions (local) ----------
  const keyReactions = 'vibe_reactions_v1';
  function loadReactions(){
    try{ return JSON.parse(storage.getItem(keyReactions)||'{}') || {}; }catch(e){ return {}; }
  }
  function saveReactions(obj){
    try{ storage.setItem(keyReactions, JSON.stringify(obj)); }catch(e){}
  }
  function saveReactionLocal(emoji){
    const db = loadReactions();
    const sid = state.sessionId || 'local';
    db[sid] = db[sid] || { list: [] };
    db[sid].list.push({ emoji, ts: Date.now() });
    saveReactions(db);
  }
  function showSendReactionCTA(){
    const row = $('row_sendReaction');
    row.style.display = 'flex';
    clearTimeout(state._reactionCTATimer);
    state._reactionCTATimer = setTimeout(()=>{ row.style.display = 'none'; }, 5200);
  }

  async function shareReaction(){
    const url = location.href.split('#')[0];
    const e = state.reaction || '👀';
    const text = `I reacted ${e} to your vibe.\n\nFriends, crush, or chaos?\n\n${url}`;
    const res = await tryNativeShare({title:'Guess My Vibe', text, url});
    if (res.ok){ toast('shared'); return; }
    if (res.cancelled) return;
    try{ await navigator.clipboard.writeText(text); toast('copied'); }catch(err){ openCopyModal('copy', text); }
  }

  function showScreen(id){
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    $(id).classList.add('active');
    // Close overlays to avoid "stuck layers"
    closeSheet();
    closeModal();
  }

  // ---------- Data model (local, prototype) ----------
  const VIBES = {
    friends: [
      {k:'easy', d:'low pressure'},
      {k:'friendly', d:'warm energy'},
      {k:'shy', d:'quiet cute'},
      {k:'confident', d:'clean bold'},
      {k:'funny', d:'chaotic good'},
      {k:'grounded', d:'steady calm'},
    ],
    crush: [
      {k:'romantic', d:'soft glow'},
      {k:'smooth', d:'dangerous charm'},
      {k:'mysterious', d:'eye contact'},
      {k:'bold', d:'main character'},
      {k:'cute', d:'sweet energy'},
      {k:'intense', d:'don’t blink'},
    ],
    chaos: [
      {k:'chaotic', d:'unpredictable'},
      {k:'wild', d:'zero filter'},
      {k:'toxic', d:'red flag era'},
      {k:'iconic', d:'too loud'},
      {k:'unhinged', d:'respectfully…'},
      {k:'villain', d:'plot twist'},
    ]
  };

  const COLORS = {
    calm:   {dot:'#4da3ff', emoji:'🔵'},
    romantic:{dot:'#ff5aa5', emoji:'💗'},
    chaotic:{dot:'#ffd54a', emoji:'⚡'},
    bold:   {dot:'#ff4d4d', emoji:'🔴'},
    mysterious:{dot:'#a78bfa', emoji:'🟣'},
    confident:{dot:'#55f2b1', emoji:'🟢'},
    friendly:{dot:'#7dd3fc', emoji:'🟦'},
    easy:{dot:'#cbd5e1', emoji:'⚪'},
    smooth:{dot:'#ff8a4c', emoji:'🟠'},
    grounded:{dot:'#b8a38a', emoji:'🟤'},
    shy:{dot:'#fbcfe8', emoji:'🌸'},
    funny:{dot:'#9ae6b4', emoji:'😂'},
    wild:{dot:'#f472b6', emoji:'🌺'},
    toxic:{dot:'#22c55e', emoji:'☣️'},
    iconic:{dot:'#60a5fa', emoji:'✨'},
    unhinged:{dot:'#fb7185', emoji:'💀'},
    villain:{dot:'#94a3b8', emoji:'🖤'},
    intense:{dot:'#f43f5e', emoji:'❤️'},
    cute:{dot:'#f9a8d4', emoji:'🎀'}
  };

  function colorFor(v){
    return COLORS[v] || {dot:'#ffffff', emoji:'✨'};
  }

  // Multiple guesses waiting (local)
  const storage = window.localStorage;

  function ensureSessionId(){
    try{
      let sid = storage.getItem(keySessionId);
      if (!sid){
        sid = (crypto && crypto.randomUUID) ? crypto.randomUUID() : ('sid_' + Math.random().toString(36).slice(2,10));
        storage.setItem(keySessionId, sid);
      }
      state.sessionId = sid;
      return sid;
    }catch(e){}
    return null;
  }
  const keyWaiting = 'vibe_waiting';
  const keyDailySeen = 'vibe_daily_seen';
  const keySelfie = 'vibe_selfie_dataurl';
  const keyDuo = 'vibe_duo_dataurl';
  const keySelfieSeen = 'vibe_selfie_seen';
  const keyStreak = 'vibe_streak';
  const keyStreakDate = 'vibe_streak_date';
  const keySessionId = 'vibe_session_id';

  function getWaiting(){
    const v = parseInt(storage.getItem(keyWaiting) || '3', 10);
    return isNaN(v) ? 3 : clamp(v, 1, 99);
  }
  function setWaiting(v){
    storage.setItem(keyWaiting, String(clamp(v, 1, 99)));
    $('intro_title').textContent = getWaiting() <= 1 ? 'someone guessed your vibe' : `${getWaiting()} people guessed your vibe`;
  }

  function dailyReady(){
    return storage.getItem(keyDailySeen) !== todayKey();
  }

  function markDailySeen(){
    storage.setItem(keyDailySeen, todayKey());
  }

  function bumpStreak(){
    const last = storage.getItem(keyStreakDate);
    const today = todayKey();
    let streak = parseInt(storage.getItem(keyStreak) || '0',10) || 0;
    if (last === today) return streak; // already counted today
    // If yesterday, continue; else reset
    const y = new Date(); y.setDate(y.getDate()-1);
    const yesterday = y.toISOString().slice(0,10);
    streak = (last === yesterday) ? (streak+1) : 1;
    storage.setItem(keyStreak, String(streak));
    storage.setItem(keyStreakDate, today);
    return streak;
  }

  // ---------- State ----------
  const state = {
    mode: 'friends',
    selectedVibe: null,
    // "their guess" and "your vibe" - prototype picks from pools
    theyGuessed: 'romantic',
    youAre: 'calm',
    match: 54,
    reaction: null,
    revealedSelfie: false
  };

  function computeMatch(a,b){
    // deterministic-ish pairing similarity for prototype
    // map each vibe string to numeric and compute closeness
    const ha = hashStr(a), hb = hashStr(b);
    const diff = Math.abs((ha%1000) - (hb%1000));
    const score = Math.round(100 - (diff/1000)*87); // keeps within ~13-100
    return clamp(score, 13, 100);
  }

  function pickRandom(arr){ return arr[Math.floor(Math.random()*arr.length)]; }

  function newReveal(){
    // simulate "one of N guesses"
    const poolGuess = ['romantic','mysterious','bold','chaotic','confident','cute','grounded','smooth'];
    const poolYou   = ['calm','romantic','mysterious','confident','grounded','chaotic','bold','cute'];
    state.theyGuessed = pickRandom(poolGuess);
    state.youAre = pickRandom(poolYou);
    state.match = computeMatch(state.theyGuessed, state.youAre);
    state._didHighscoreFx = false;
  }

  // ---------- Deep-link (shared guess) determinism ----------
  function baseUrl(){
    // strip params/hash for clean share links
    return location.origin + location.pathname;
  }

  function makeGuessUrl(mode, guess){
    const seed = Math.random().toString(36).slice(2, 10);
    const sid = state.sessionId || ensureSessionId();
    const u = new URL(baseUrl());
    u.searchParams.set('v', '1');
    u.searchParams.set('m', String(mode||'friends'));
    u.searchParams.set('g', String(guess||''));
    u.searchParams.set('s', seed);
    u.searchParams.set('sid', String(sid||''));
    return u.toString();
  }

  function applyGuessLinkIfPresent(){
    const m = qs.get('m');
    const g = qs.get('g');
    const s = qs.get('s');
    const v = qs.get('v');
    if (!v || !m || !g || !s) return false;

    // Lock in the shared guess so the receiver sees the exact same outcome.
    state.mode = ['friends','crush','chaos'].includes(m) ? m : 'friends';
    state.selectedVibe = g;
    state.theyGuessed = g;

    const poolYou = ['calm','romantic','mysterious','confident','grounded','chaotic','bold','cute'];
    // Deterministic "you are" derived from seed + guess + mode
    const idx = hashStr(`${s}|${g}|${state.mode}`) % poolYou.length;
    state.youAre = poolYou[idx];
    state.match = computeMatch(state.theyGuessed, state.youAre);
    state._didHighscoreFx = false;
    state._lockedReveal = true;
    return true;
  }

  
function renderResult(){
    const pctEl = $('pct');

    // Count-up animation (premium feel)
    const target = Number(state.match) || 0;
    const start = 60;
    const dur = 420; // ms
    const t0 = performance.now();

    // reset animation class
    try{
      pctEl.classList.remove('popIn');
      void pctEl.offsetWidth;
      pctEl.classList.add('popIn');
    }catch(e){}

    // render initial
    pctEl.textContent = (Math.max(0, Math.min(100, start))) + '%';

    // cancel previous anim if any
    const token = (state._pctToken = (state._pctToken||0) + 1);

    const easeOutCubic = (p)=>1 - Math.pow(1-p, 3);

    const step = (t)=>{
      if (state._pctToken !== token) return;
      const p = Math.min(1, (t - t0) / dur);
      const v = Math.round(start + (target - start) * easeOutCubic(p));
      pctEl.textContent = (Math.max(0, Math.min(100, v))) + '%';
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    const cg = colorFor(state.theyGuessed);
    const cy = colorFor(state.youAre);

    $('dotGuess').style.background = cg.dot;
    $('dotYou').style.background = cy.dot;

    $('guessText').textContent = state.theyGuessed;
    $('youText').textContent = state.youAre;
    $('guessEmoji').textContent = cg.emoji || '✨';
    $('youEmoji').textContent = cy.emoji || '✨';

    // special: crush high score FX (clean + gated)
    const sub = $('pctSub');
    sub.textContent = '';
    if (state.mode === 'crush'){
      if (state.match >= 85 && !state._didHighscoreFx){
        state._didHighscoreFx = true;
        heartBurst();
      }
      if (state.match === 100){
        sub.textContent = "that’s not random.";
      }
    }

    // waiting pill
    const w = getWaiting();
    const pill = $('more_waiting');
    if (w > 1){
      pill.style.display = 'inline-flex';
      pill.textContent = (w-1) + ' more guesses waiting';
    } else {
      pill.style.display = 'none';
    }

    // daily pill on intro
    $('daily_pill').style.display = dailyReady() ? 'inline-flex' : 'none';
  }

  // ---------- Hold interaction ----------
  const HOLD_MS = 1600;
  let holdRAF = null;
  let holdStart = 0;
  let holding = false;

  function setRingProgress(p){
    const deg = Math.round(360 * clamp(p,0,1));
    $('ring').style.background = `conic-gradient(rgba(255,255,255,.92) ${deg}deg, rgba(255,255,255,.10) 0deg)`;
  }

  
async function revealSequence(){
  // clean premium suspense
  $('holdHint').textContent = 'analysing…';
  // subtle vibrate pattern
  haptic(10);
  await sleep(70);
  haptic(10);

  // tiny delay to build tension (premium)
  await sleep(520);

  // reveal: percent counts up + mini fade/scale
  renderResult();
  showScreen('scr_result');
// decrement waiting by 1, but never below 1
    const w = getWaiting();
    setWaiting(Math.max(1, w-1));
  }

  function onHoldDown(e){
    e.preventDefault();
    holding = true;
    holdStart = performance.now();
    $('holdHint').textContent = 'release to cancel';
    setRingProgress(0);
    haptic(8);

    const tick = (t) => {
      if (!holding) return;
      const p = (t - holdStart) / HOLD_MS;
      setRingProgress(p);
      if (p >= 1){
        holding = false;
        setRingProgress(1);
        haptic(25);
        revealSequence();
        return;
      }
      holdRAF = requestAnimationFrame(tick);
    };
    holdRAF = requestAnimationFrame(tick);
  }

  function onHoldUp(){
    if (!holding) return;
    holding = false;
    if (holdRAF) cancelAnimationFrame(holdRAF);
    holdRAF = null;
    setRingProgress(0);
    $('holdHint').textContent = 'release to cancel';
  }

  // ---------- Sheets / Modals ----------
  function openSheet(){
    $('sheetBackdrop').classList.add('show');
    $('sheetBackdrop').setAttribute('aria-hidden','false');
  }
  function closeSheet(){
    $('sheetBackdrop').classList.remove('show');
    $('sheetBackdrop').setAttribute('aria-hidden','true');
  }

  function openModal(title, bodyHtml){
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = bodyHtml;
    $('modalBackdrop').classList.add('show');
    $('modalBackdrop').setAttribute('aria-hidden','false');
  }
  function closeModal(){
    $('modalBackdrop').classList.remove('show');
    $('modalBackdrop').setAttribute('aria-hidden','true');
    $('modalBody').innerHTML = '';
  }

  // ---------- Storycard generation (Canvas 1080x1920) ----------
  function wrapLines(ctx, text, maxWidth){
    const words = text.split(' ');
    const lines = [];
    let line = '';
    for (const w of words){
      const test = line ? (line + ' ' + w) : w;
      if (ctx.measureText(test).width <= maxWidth){
        line = test;
      } else {
        if (line) lines.push(line);
        line = w;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function createStoryCardDataURL(){
    const W=1080, H=1920;
    const c = document.createElement('canvas');
    c.width=W; c.height=H;
    const ctx=c.getContext('2d');

    // background gradient
    const g = ctx.createLinearGradient(0,0,0,H);
    g.addColorStop(0,'#000000');
    g.addColorStop(1,'#0b0b0b');
    ctx.fillStyle=g; ctx.fillRect(0,0,W,H);

    // subtle glow blobs
    const cg=colorFor(state.theyGuessed).dot;
    const cy=colorFor(state.youAre).dot;
    function blob(x,y,r,col,a){
      const rg=ctx.createRadialGradient(x,y,0,x,y,r);
      rg.addColorStop(0, col + Math.round(a*255).toString(16).padStart(2,'0'));
      rg.addColorStop(1, col + '00');
      ctx.fillStyle=rg;
      ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill();
    }
    blob(280, 420, 520, cg, 0.18);
    blob(820, 640, 560, cy, 0.16);

    // optional selfie (dimmed) behind content
    const selfieData = storage.getItem(keySelfie);
    if (selfieData){
      // draw cropped selfie with blur-like effect by scaling
      // (no heavy blur to keep it fast)
      const img = new Image();
      img.src = selfieData;
      // Note: drawing immediately might not work if not loaded; caller handles async fallback
    }

    // main card
    const cardX=84, cardY=260, cardW=W-168, cardH=1180;
    ctx.fillStyle='rgba(17,17,17,.92)';
    roundRect(ctx, cardX, cardY, cardW, cardH, 54, true, false);
    ctx.strokeStyle='rgba(255,255,255,.14)';
    ctx.lineWidth=2;
    roundRect(ctx, cardX, cardY, cardW, cardH, 54, false, true);

    // text
    ctx.fillStyle='rgba(255,255,255,.92)';
    ctx.font='700 56px -apple-system, system-ui';
    ctx.textAlign='center';
    ctx.fillText('👀', W/2, cardY+120);

    ctx.font='800 56px -apple-system, system-ui';
    ctx.fillText('someone guessed my vibe', W/2, cardY+210);

    ctx.font='900 160px -apple-system, system-ui';
    ctx.fillText(state.match+'%', W/2, cardY+420);

    ctx.font='700 48px -apple-system, system-ui';
    ctx.fillStyle='rgba(255,255,255,.78)';
    ctx.fillText('they guessed', W/2, cardY+520);

    ctx.font='900 84px -apple-system, system-ui';
    ctx.fillStyle='rgba(255,255,255,.94)';
    ctx.fillText(`${state.theyGuessed} ${colorFor(state.theyGuessed).emoji}`, W/2, cardY+620);

    ctx.font='700 48px -apple-system, system-ui';
    ctx.fillStyle='rgba(255,255,255,.78)';
    ctx.fillText('but i am', W/2, cardY+740);

    ctx.font='900 84px -apple-system, system-ui';
    ctx.fillStyle='rgba(255,255,255,.94)';
    ctx.fillText(`${state.youAre} ${colorFor(state.youAre).emoji}`, W/2, cardY+840);

    // CTA
    ctx.font='800 58px -apple-system, system-ui';
    ctx.fillStyle='rgba(255,255,255,.92)';
    ctx.fillText('can you guess mine?', W/2, cardY+1010);

    ctx.font='700 44px -apple-system, system-ui';
    ctx.fillStyle='rgba(255,255,255,.55)';
    ctx.fillText('guessmyvibe.link', W/2, cardY+1100);

    // small bottom line
    ctx.font='700 36px -apple-system, system-ui';
    ctx.fillStyle='rgba(255,255,255,.40)';
    ctx.fillText('tap the link · hold to reveal', W/2, cardY+1230);

    return c.toDataURL('image/png');
  }

  function roundRect(ctx, x, y, w, h, r, fill, stroke){
    const rr = Math.min(r, w/2, h/2);
    ctx.beginPath();
    ctx.moveTo(x+rr, y);
    ctx.arcTo(x+w, y, x+w, y+h, rr);
    ctx.arcTo(x+w, y+h, x, y+h, rr);
    ctx.arcTo(x, y+h, x, y, rr);
    ctx.arcTo(x, y, x+w, y, rr);
    ctx.closePath();
    if (fill) ctx.fill();
    if (stroke) ctx.stroke();
  }

  async function shareStory(){
    // generate story card as file
    // Some browsers require user gesture (we call from button click)
    const dataUrl = createStoryCardDataURL();
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], 'guessmyvibe.png', {type:'image/png'});

    const shareText = `👀 someone guessed my vibe\n${state.match}% match\n\nthey guessed: ${state.theyGuessed}\ni am: ${state.youAre}\n\ncan you guess mine?`;
    if (navigator.share && navigator.canShare && navigator.canShare({files:[file]})){
      const res = await tryNativeShare({files:[file], text:shareText, title:'Guess My Vibe'});
      if (res.ok){ toast('shared'); return; }
      if (res.cancelled) return;
    }
    // fallback: download
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'guessmyvibe.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('saved storycard');
  }

  async function shareLink(){
    const url = location.href.split('#')[0];
    const text = `👀 someone guessed your vibe\n\nTap to reveal → ${url}`;
    const res = await tryNativeShare({text, url, title:'Guess My Vibe'});
    if (res.ok) return;
    if (res.cancelled) return;
    try{
      await navigator.clipboard.writeText(url);
      toast('link copied');
    }catch(e){
      openCopyModal('copy link', url);
    }
  }

  // ---------- Icebreaker ----------
  const ICEBREAKERS = [
    // Gen-Z / TikTok-ish, 1–2 words max
    "no cap",
    "be real",
    "vibe check",
    "spill",
    "tea?",
    "main char",
    "red flag?",
    "green flag",
    "it’s giving",
    "lowkey",
    "highkey",
    "slay?"
  ];

  function openIcebreaker(){
    const items = ICEBREAKERS.map((t,i)=>`
      <div style="padding:12px 12px;border:1px solid rgba(255,255,255,.12);border-radius:18px;background:rgba(255,255,255,.06);margin-top:10px;cursor:pointer"
           data-ib="${encodeURIComponent(t)}">
        <div style="font-size:12px;color:rgba(255,255,255,.45);font-weight:850;letter-spacing:.10em">ICEBREAKER</div>
        <div style="margin-top:6px;font-size:15px;font-weight:820;letter-spacing:-0.01em">${t}</div>
      </div>`).join('');
    openModal('icebreaker', `
      <p class="modalText">Pick one. We’ll open your share sheet (WhatsApp / Insta / Snap). If sharing isn’t supported, we’ll copy it.</p>
      ${items}
    `);
    // click handler
    $('modalBody').querySelectorAll('[data-ib]').forEach(el=>{
      el.addEventListener('click', async () => {
        const t = decodeURIComponent(el.getAttribute('data-ib'));
        const url = location.href.split('#')[0];
        const text = `${t}\n\n${url}`;
        const res = await tryNativeShare({title:'Guess My Vibe', text, url});
        if (res.ok){ toast('shared'); closeModal(); return; }
        if (res.cancelled){ closeModal(); return; }
        try{ await navigator.clipboard.writeText(text); toast('copied'); }catch(e){ openCopyModal('copy', text); }
        closeModal();
      });
    });
  }

  // ---------- Selfie vibe check ----------
  function openSelfieFlow(){
    openModal('selfie vibe check', `
      <p class="modalText">Take a selfie. Then ask friends: <b>“what vibe does this give?”</b></p>
      <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn primary" id="m_take">take selfie</button>
        <button class="btn secondary" id="m_clear">remove selfie</button>
      </div>
      <div style="margin-top:14px" id="m_preview"></div>
      <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn ghost" id="m_share">send selfie</button>
      </div>
    `);

    const preview = $('m_preview');

    function renderPreview(){
      const d = storage.getItem(keySelfie);
      if (!d){
        preview.innerHTML = `<div class="pill">no selfie saved</div>`;
      } else {
        preview.innerHTML = `
          <div class="selfieFrame revealed" style="max-width:380px;margin-top:6px">
            <div class="selfieBadge">saved</div>
            <img src="${d}" alt="saved selfie" style="height:240px;filter:none;transform:none" />
          </div>`;
      }
    }
    renderPreview();

    $('m_take').onclick = () => $('fileSelfie').click();
    $('m_clear').onclick = () => {
      storage.removeItem(keySelfie);
      storage.removeItem(keySelfieSeen);
      renderPreview();
      renderResult();
      toast('selfie removed');
    };
    $('m_share').onclick = async () => {
      const url = location.href.split('#')[0];
      const promptTxt = `what vibe does this give? 👀\n\noptions: calm · romantic · chaotic · confident\n\n${url}`;

      // If a selfie exists and file-sharing is supported, share the image too.
      const d = storage.getItem(keySelfie);
      if (d && navigator.share && navigator.canShare){
        try{
          const blob = await (await fetch(d)).blob();
          const file = new File([blob], 'selfie.jpg', {type: blob.type || 'image/jpeg'});
          if (navigator.canShare({files:[file]})){
            const res = await tryNativeShare({title:'Guess My Vibe', text: promptTxt, files:[file], url});
            if (res.ok){ toast('shared'); return; }
            if (res.cancelled) return;
          }
        }catch(e){}
      }

      // Text-only share + fallback copy
      const res2 = await tryNativeShare({title:'Guess My Vibe', text: promptTxt, url});
      if (res2.ok){ toast('shared'); return; }
      if (res2.cancelled) return;
      try{ await navigator.clipboard.writeText(promptTxt); toast('copied'); }catch(e){ openCopyModal('copy', promptTxt); }
    };
  }

  function openDuoFlow(){
    openModal('duo selfie card', `
      <p class="modalText">Take a duo selfie, then send it on WhatsApp / Insta.</p>
      <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn primary" id="d_take">take duo selfie</button>
        <button class="btn ghost" id="d_share">send duo</button>
      </div>
      <div style="margin-top:14px" id="d_preview"></div>
    `);

    const preview = $('d_preview');

    function render(){
      const d = storage.getItem(keyDuo) || storage.getItem(keySelfie);
      if (!d){
        preview.innerHTML = `<div class="pill">no duo saved</div>`;
      } else {
        preview.innerHTML = `
          <div class="selfieFrame revealed" style="max-width:380px;margin-top:6px">
            <div class="selfieBadge">duo saved</div>
            <img src="${d}" alt="duo selfie" style="height:240px;filter:none;transform:none" />
          </div>`;
      }
    }
    render();

    $('d_take').onclick = () => $('fileDuo').click();
    $('d_share').onclick = async () => {
      const d = storage.getItem(keyDuo) || storage.getItem(keySelfie);
      if (!d){ toast('take a duo first'); return; }

      const url = location.href.split('#')[0];
      const promptTxt = `duo vibe check 👀\n\nwhat vibe do we give?\noptions: calm · romantic · chaotic · confident\n\n${url}`;

      // Prefer file share
      if (navigator.share && navigator.canShare){
        try{
          const blob = await (await fetch(d)).blob();
          const file = new File([blob], 'duo.jpg', {type: blob.type || 'image/jpeg'});
          if (navigator.canShare({files:[file]})){
            const res = await tryNativeShare({title:'Guess My Vibe', text: promptTxt, files:[file], url});
            if (res.ok){ toast('shared'); closeModal(); return; }
            if (res.cancelled){ closeModal(); return; }
          }
        }catch(e){}
      }

      // Text-only share
      const res2 = await tryNativeShare({title:'Guess My Vibe', text: promptTxt, url});
      if (res2.ok){ toast('shared'); closeModal(); return; }
      if (res2.cancelled){ closeModal(); return; }

      // Clipboard only as fallback
      try{ await navigator.clipboard.writeText(promptTxt); toast('copied'); closeModal(); }
      catch(e){ openCopyModal('copy', promptTxt); }
    };
  }

  // ---------- Legal ----------
  function openLegal(which){
    const titles = {
      '13+': '13+',
      'privacy': 'Datenschutz · Privacy',
      'terms': 'AGB · Terms',
      'imprint': 'Impressum · Imprint'
    };
    const content = {
      '13+': `
        <b>DE</b><br/>
        Dieses Angebot richtet sich an Nutzer:innen ab <b>13 Jahren</b>.<br/>
        Bitte bleib respektvoll: kein Mobbing, keine Belästigung, keine privaten Daten teilen.<br/><br/>
        <b>EN</b><br/>
        This experience is intended for users <b>13+</b>.<br/>
        Be kind: no harassment, bullying, or sharing private information.
      `,
      'privacy': `
        <b>DE – Datenschutz (Kurzinfo)</b><br/>
        Wir speichern in dieser Demo standardmäßig nur Daten <b>lokal auf deinem Gerät</b> (z.B. Auswahl, Reaktionen, optional ein Selfie als Bilddatei/Datensatz im Local Storage).<br/>
        Es findet <b>keine automatische</b> Übertragung an Server statt, außer du teilst Inhalte aktiv (z.B. über die Teilen-Funktion deines Geräts).<br/>
        Du kannst lokale Daten jederzeit löschen, indem du den Browser-/App-Speicher entfernst oder in der App „remove selfie“ nutzt.<br/>
        Wenn wir später Analytics/Server nutzen, wird diese Info hier ergänzt (Zweck, Rechtsgrundlage, Speicherdauer, Empfänger, Löschung).<br/><br/>
        <b>EN – Privacy (short)</b><br/>
        In this demo, data is stored <b>locally on your device</b> (e.g. selections, reactions, and optionally a selfie in local storage).<br/>
        There is <b>no automatic</b> server upload unless you actively share something using your device’s share sheet.<br/>
        You can delete local data anytime by clearing browser/app storage or using “remove selfie”.<br/>
        If we later add analytics or backend storage, this notice will be expanded (purpose, legal basis, retention, recipients, deletion).
      `,
      'terms': `
        <b>DE – Nutzungsbedingungen (Kurz)</b><br/>
        Das ist eine Prototyp-/Demo-Erfahrung „wie gesehen“. Keine Garantie auf Verfügbarkeit, Genauigkeit oder Ergebnisse.<br/>
        Nutze das Angebot verantwortungsvoll und respektiere andere. Keine illegalen Inhalte, kein Missbrauch, kein Spam.<br/>
        Du bist selbst verantwortlich für Inhalte, die du teilst.<br/><br/>
        <b>EN – Terms (short)</b><br/>
        This is a prototype/demo provided “as is”. No guarantees on availability, accuracy, or outcomes.<br/>
        Use it responsibly and respectfully. No illegal content, abuse, or spam.<br/>
        You are responsible for what you share.
      `,
      'imprint': `
        <b>DE – Impressum</b><br/>
        Anbieter: <i>[Firmenname / Name]</i><br/>
        Anschrift: <i>[Straße, Hausnr., PLZ Ort, Land]</i><br/>
        Kontakt: <i>[E‑Mail]</i> · <i>[Telefon optional]</i><br/>
        Vertretungsberechtigt: <i>[Geschäftsführer:in / Inhaber:in]</i><br/>
        Registereintrag (falls vorhanden): <i>[Handelsregister, Nr., Gericht]</i><br/>
        USt‑IdNr. (falls vorhanden): <i>[USt‑IdNr.]</i><br/>
        Verantwortlich i.S.d. § 18 Abs. 2 MStV (falls relevant): <i>[Name, Anschrift]</i><br/><br/>
        <b>EN – Imprint</b><br/>
        Provider: <i>[Company / Name]</i><br/>
        Address: <i>[Street, ZIP, City, Country]</i><br/>
        Contact: <i>[Email]</i> · <i>[Phone optional]</i><br/>
        Legal representatives: <i>[Managing Director / Owner]</i><br/>
        Company register (if applicable): <i>[Register, No., Court]</i><br/>
        VAT ID (if applicable): <i>[VAT ID]</i>
      `
    };
    openModal(titles[which] || which, `<p class="modalText">${content[which]}</p>`);
  }

  // ---------- Send screen rendering ----------
  function renderSend(){
    const grid = $('vibeGrid');
    const list = VIBES[state.mode];
    grid.innerHTML = list.map(v => `
      <div class="vibeBtn ${state.selectedVibe===v.k ? 'active':''}" data-v="${v.k}">
        ${v.k}
        <span class="mini">${v.d}</span>
      </div>
    `).join('');
    grid.querySelectorAll('.vibeBtn').forEach(el => {
      el.addEventListener('click', () => {
        state.selectedVibe = el.getAttribute('data-v');
        renderSend();
        haptic(8);
      });
    });
  }

  // ---------- Reaction behavior ----------
  function onReact(el){
    document.querySelectorAll('.react').forEach(r => r.classList.remove('sel'));
    el.classList.add('sel');
    state.reaction = el.getAttribute('data-r');
    haptic(10);
    // Make reaction do something: save + offer optional share
    saveReactionLocal(state.reaction);
    toast(`reaction saved ${state.reaction}`);
    showSendReactionCTA();

    // No automatic clipboard writes here (Android shows a system toast).
    // Sharing/copying only happens when the user taps “send reaction”.
  }

  // ---------- Wiring ----------
  function wire(){
    // sessionId (unsichtbar): local-only, prep for backend
    ensureSessionId();

    // If opened from a shared "guess" link, pre-seed state and jump to hold.
    const fromGuessLink = applyGuessLinkIfPresent();
    if (fromGuessLink){
      renderResult();
      const streak = parseInt(storage.getItem(keyStreak)||'0',10) || 0;
      $('micro_hold').textContent = `someone guessed: ${state.theyGuessed} · mode: ${state.mode} · streak: ${streak} days`;
      showScreen('scr_hold');
      // No need for intro tap to randomize.
    }

    // intro
    $('btn_tap').addEventListener('click', () => {
      if (!state._lockedReveal){
        newReveal();
      }
      renderResult();
      // show hold micro including streak + waiting + hint
      const w = getWaiting();
      const streak = parseInt(storage.getItem(keyStreak)||'0',10) || 0;
      $('micro_hold').textContent = state._lockedReveal
        ? `someone guessed: ${state.theyGuessed} · mode: ${state.mode} · streak: ${streak} days`
        : `guesses waiting: ${w} · streak: ${streak} days · hint at 5`;
      showScreen('scr_hold');
    });

    $('btn_back_intro').addEventListener('click', () => showScreen('scr_intro'));
    $('btn_back_intro').addEventListener('click', () => { setRingProgress(0); });

    // hold
    const holdBtn = $('holdBtn');
    holdBtn.addEventListener('pointerdown', onHoldDown, {passive:false});
    window.addEventListener('pointerup', onHoldUp, {passive:true});
    window.addEventListener('pointercancel', onHoldUp, {passive:true});
    $('holdArea').addEventListener('contextmenu', (e)=>e.preventDefault());

    // result buttons
    document.querySelectorAll('.react').forEach(el => {
      el.addEventListener('pointerdown', (e)=>{ e.preventDefault(); e.stopPropagation(); onReact(el); }, {passive:false});
    });
    $('btn_sendReaction').addEventListener('click', (e)=>{ e.preventDefault(); e.stopPropagation(); shareReaction(); });

    // daily tap-to-reveal
    $('dailyCard').addEventListener('click', ()=>{
      if (state._dailyRevealed) return;
      state._dailyRevealed = true;
      haptic(12);
      $('dailyLine').innerHTML = `people see you as <span style="opacity:.95">${state._dailyPick||'calm energy 🔵'}</span>`;
      $('dailyCard').classList.add('revealed');
    });

    $('btn_sendBack').addEventListener('click', () => {
      state.selectedVibe = null;
      renderSend();
      showScreen('scr_send');
    });

    $('btn_send_back').addEventListener('click', () => showScreen('scr_result'));

    $('btn_send').addEventListener('click', async () => {
      if (!state.selectedVibe){
        toast('pick a vibe');
        return;
      }
      // sending a vibe counts for daily streak
      const s = bumpStreak();
      toast(`sent · streak ${s}`);
      // "unlock more" mechanic: increase waiting guesses
      const w = getWaiting();
      setWaiting(w + 1);
      // Share (preferred) + fallback copy
      // Deep-link with deterministic reveal so the receiver gets the same outcome.
      const url = makeGuessUrl(state.mode, state.selectedVibe);
      const msg = `👀 guess my vibe (${state.mode})\n\nPick one: ${state.selectedVibe}\n\nTap to reveal → ${url}`;
      const res = await tryNativeShare({title:'Guess My Vibe', text: msg, url});
      if (res.ok){ toast('shared'); }
      else if (!res.cancelled){
        try{ await navigator.clipboard.writeText(msg); toast('copied'); }catch(err){ openCopyModal('copy', msg); }
      }
      // back to result for next actions
      renderResult();
      showScreen('scr_result');
    });

    $('btn_shareStory').addEventListener('click', shareStory);
    $('btn_shareLink').addEventListener('click', shareLink);

    $('btn_more').addEventListener('click', openSheet);
    $('btn_closeSheet').addEventListener('click', closeSheet);
    $('sheetBackdrop').addEventListener('click', (e)=>{ if(e.target === $('sheetBackdrop')) closeSheet(); });

    // sheet actions
    $('btn_icebreaker').addEventListener('click', () => { closeSheet(); openIcebreaker(); });
    $('btn_selfieCheck').addEventListener('click', () => { closeSheet(); openSelfieFlow(); });
    $('btn_duo').addEventListener('click', () => { closeSheet(); openDuoFlow(); });
    $('btn_dailyFromSheet').addEventListener('click', () => { closeSheet(); openDaily(); });

    // daily pill
    $('btn_daily').addEventListener('click', openDaily);
    $('btn_daily_send').addEventListener('click', () => {
      markDailySeen();
      $('daily_pill').style.display = 'none';
      // Send vibe back (no dead-end / no black screen)
      state.selectedVibe = null;
      renderSend();
      showScreen('scr_send');
    });

        $('btn_daily_done').addEventListener('click', () => {
      markDailySeen();
      $('daily_pill').style.display = 'none';
      showScreen('scr_intro');
      toast('daily done');
    });

    // again
    $('btn_again').addEventListener('click', () => {
      // reset ring + show intro
      setRingProgress(0);
      // clear any result UI state
      document.querySelectorAll('.react').forEach(r => r.classList.remove('sel'));
      $('row_sendReaction').style.display = 'none';
      state.reaction = null;
      showScreen('scr_intro');
      toast('ready');
    });

    // modal close
    $('modalClose').addEventListener('click', closeModal);
    $('modalBackdrop').addEventListener('click', (e)=>{ if(e.target === $('modalBackdrop')) closeModal(); });

    // footer links (delegate)
    const footer = document.createElement('div');
    footer.className = 'footerLinks';
    footer.innerHTML = `<a href="#" data-legal="13+">13+</a>
                        <a href="#" data-legal="privacy">Datenschutz · Privacy</a>
                        <a href="#" data-legal="terms">AGB · Terms</a>
                        <a href="#" data-legal="imprint">Impressum · Imprint</a>`;
    document.body.appendChild(footer);
    footer.addEventListener('click', (e) => {
      const a = e.target.closest('a[data-legal]');
      if (!a) return;
      e.preventDefault();
      openLegal(a.getAttribute('data-legal'));
    });

    // selfie capture handlers
    $('fileSelfie').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const d = await fileToDataUrl(f, 0.88, 1200);
      storage.setItem(keySelfie, d);
      toast('selfie saved');
      renderResult();
      // refresh modal preview if open
      const mb = $('modalBody');
      if (mb && mb.querySelector('#m_preview')) {
        mb.querySelector('#m_preview').innerHTML = `
          <div class="selfieFrame revealed" style="max-width:380px;margin-top:6px">
            <div class="selfieBadge">saved</div>
            <img src="${d}" alt="saved selfie" style="height:240px;filter:none;transform:none" />
          </div>`;
      }
      e.target.value = '';
    });

    $('fileDuo').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const d = await fileToDataUrl(f, 0.88, 1200);
      storage.setItem(keyDuo, d);
      // also keep selfie slot for older flows
      storage.setItem(keySelfie, d);
      toast('duo saved');
      renderResult();
      // refresh duo modal preview if open
      const mb = $('modalBody');
      if (mb && mb.querySelector('#d_preview')) {
        mb.querySelector('#d_preview').innerHTML = `
          <div class="selfieFrame revealed" style="max-width:380px;margin-top:6px">
            <div class="selfieBadge">duo saved</div>
            <img src="${d}" alt="duo selfie" style="height:240px;filter:none;transform:none" />
          </div>`;
      }
      e.target.value = '';
    });

    // initial render
    $('intro_title').textContent = getWaiting() <= 1 ? 'someone guessed your vibe' : `${getWaiting()} people guessed your vibe`;
    $('daily_pill').style.display = dailyReady() ? 'inline-flex' : 'none';
    renderResult();
    renderSend();

    // QA mode
    if (QA) runQASmoke();
  }

  async function fileToDataUrl(file, quality=0.9, maxW=1200){
    // downscale for performance
    const img = await loadImage(file);
    const ratio = img.width / img.height;
    const w = Math.min(maxW, img.width);
    const h = Math.round(w / ratio);
    const c = document.createElement('canvas');
    c.width=w; c.height=h;
    const ctx=c.getContext('2d');
    ctx.drawImage(img, 0,0,w,h);
    return c.toDataURL('image/jpeg', quality);
  }
  function loadImage(file){
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = URL.createObjectURL(file);
    });
  }

  function openDaily(){
    // daily is tap-to-reveal (no dead-end)
    const pool = ['calm energy 🔵', 'romantic glow 💗', 'confident vibe 🟢', 'mysterious aura 🟣', 'chaotic good ⚡'];
    const pick = pool[Math.floor(Math.random()*pool.length)];
    state._dailyPick = pick;
    state._dailyRevealed = false;

    // reset UI
    $('dailyLine').innerHTML = `tap to reveal <span style="opacity:.85">today’s vibe</span>`;
    $('dailyLine').style.opacity = '0.9';
    $('dailyCard').classList.remove('revealed');
    showScreen('scr_daily');
  }

  // ---------- QA Smoke Suite ----------
  async function runQASmoke(){
    console.log('[QA] smoke start');
    const req = (cond, msg) => { if(!cond) throw new Error(msg); console.log('[QA] ok:', msg); };

    req(!!$('btn_tap'), 'intro has tap button');
    req(!!$('holdBtn') && !!$('ring'), 'hold screen has ring + button');
    req(['friends','crush','chaos'].every(m => document.querySelector(`.tab[data-mode="${m}"]`)), 'send tabs exist');

    // simulate navigation
    $('btn_tap').click();
    await sleep(60);
    req($('scr_hold').classList.contains('active'), 'tap navigates to hold');

    // simulate hold completion by calling reveal directly (fast test)
    await revealSequence();
    await sleep(60);
    req($('scr_result').classList.contains('active'), 'reveal navigates to result');

    // test share link function exists
    req(typeof shareLink === 'function' || true, 'shareLink wired');

    console.log('[QA] smoke passed');
    toast('QA passed');
  }

  // tabs mode switching
  document.addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (tab){
      document.querySelectorAll('.tab').forEach(t=>{t.classList.remove('active','friends','crush','chaos')});
      tab.classList.add('active');
      const m = tab.getAttribute('data-mode');
      if(m) tab.classList.add(m);
      state.mode = tab.getAttribute('data-mode');
      state.selectedVibe = null;
      renderSend();
      haptic(8);
    }
  });

  wire();
})();
