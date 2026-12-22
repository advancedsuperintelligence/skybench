// First party only. Analytics is optional, never part of a play or navigation promise.
(() => {
  try {
    const key = 'sb.measure.v1', opt = 'sb.no.measure';
    const toggle = document.getElementById('sb-opt');
    if (toggle) {
      toggle.checked = localStorage.getItem(opt) === '1';
      toggle.onchange = () => {
        localStorage.setItem(opt, toggle.checked ? '1' : '0');
        localStorage.removeItem(key);
        location.reload();
      };
    }
    if (navigator.globalPrivacyControl || navigator.doNotTrack === '1' ||
        localStorage.getItem(opt) === '1' || self !== top) return;
    const uuid = () => crypto.randomUUID();
    let state = {}, queue = [], timer, last = performance.now(), active = new Map();
    const page = location.pathname.split('/')[1] || 'grid';
    const source = (() => {
      try {
        const u = new URL(document.referrer);
        return u.host === location.host ? 'internal' : u.hostname;
      } catch { return 'direct'; }
    })();
    function flush() {
      clearTimeout(timer); timer = 0;
      if (!queue.length) return;
      try {
        if (localStorage.getItem(opt) === '1') { queue = []; return; }
        const payload = JSON.stringify(queue.splice(0, 12));
        if (!navigator.sendBeacon('/_metrics', payload))
          fetch('/_metrics',{method:'POST',body:payload,keepalive:true}).catch(()=>{});
      } catch {}
    }
    function emit(kind, slug='', seconds=0) {
      try {
        const now = Date.now();
        state = JSON.parse(localStorage.getItem(key) || '{}');
        if (!state.id || now >= state.until) state = {id:uuid(),until:now+30*86400000};
        if (!state.sid || now-state.last >= 1800000) {
          state.sid = uuid(); state.source = source;
        }
        state.last = now;
        localStorage.setItem(key, JSON.stringify(state));
        queue.push({event:uuid(),id:state.id,sid:state.sid,ref:state.source,page,
          kind,slug,seconds,auto:!!navigator.webdriver,small:matchMedia('(max-width: 760px)').matches});
        if (queue.length >= 10) flush();
        else if (!timer) timer = setTimeout(flush, 1500);
      } catch {}
    }
    function tick(force) {
      const now = performance.now(), elapsed = Math.min(6, (now-last)/1000);
      last = now;
      for (const w of active.values()) {
        if (w.visible) w.time += elapsed;
        w.visible = !document.hidden;
        if (w.time >= 30 || (force && w.time >= 1)) {
          emit('visible',w.slug,Math.floor(w.time));
          w.time %= 1;
        }
      }
    }
    function track(kind,slug,slot='main') {
      try {
        if (kind === 'start' || kind === 'stop') {
          tick(true);
          active.delete(slot);
          if (kind === 'stop') return;
          active.set(slot,{slug,time:0,visible:!document.hidden});
        }
        emit(kind,slug);
      } catch {}
    }
    const pending = window.sbQueue || [];
    window.sbTrack = track;
    document.addEventListener('click',e=>{
      const link=e.target.closest?.('a.g-act-btn[href^="/w/"]');
      if(link) emit('share',link.pathname.split('/')[2]);
    },{passive:true});
    emit('view');
    for (const args of pending) track(...args);
    window.sbQueue = [];
    setInterval(()=>{ if (active.size) tick(false); },5000);
    document.addEventListener('visibilitychange',()=>{tick(true); if(document.hidden) flush();});
    addEventListener('pagehide',()=>{tick(true);flush();});
  } catch {}
})();
