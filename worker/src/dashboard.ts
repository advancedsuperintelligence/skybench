export const dashboard = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SkyBench | Private analytics</title>
<style>
*{box-sizing:border-box}body{background:#0a1221;color:#f0f5ff;font:15px/1.55 system-ui;margin:0 auto;padding:4vw;max-width:1250px}
b,small{color:#72e2cb}b{letter-spacing:.14em;font-size:12px}h1{font-size:clamp(28px,4vw,46px);letter-spacing:-.04em;margin:4px 0}h2{font-size:20px;margin:28px 0 10px}
select,button,section,article{color:inherit;background:#121f34;border:1px solid #293b55;border-radius:10px}select,button{font:inherit;padding:8px;margin:4px 8px 4px 0}button{cursor:pointer;color:#72e2cb}
section{overflow:auto}table{width:100%;border-collapse:collapse;text-align:right;font-variant-numeric:tabular-nums}td,th{padding:10px 14px;border-bottom:1px solid #24334c;white-space:nowrap}td:first-child,th:first-child{text-align:left}th,p,label{color:#b3c3dc}article{padding:15px;color:#bacce4}strong{display:block;font-size:28px;color:white}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:10px}#channels{grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr))}small{display:block}#status{margin:16px 0}p{max-width:90ch}a{color:#72e2cb}</style>
<b>SKYBENCH &nbsp; / &nbsp; PRIVATE</b><h1>Worlds people try</h1>
<div id="status" role="status">Checking access...</div>
<main hidden><label>Window <select id="days"><option value="1">24 hours</option><option value="7" selected>7 days</option><option value="30">30 days</option><option value="0">Since launch</option></select></label>
<label>Audience <select id="group"><option value="browser">Likely browsers</option><option value="owner">Owner</option><option value="automated">Suspected automation</option></select></label><button id="refresh">Refresh</button>
<p id="mix"></p><div class="grid" id="summary"></div>
<h2>Models</h2><section id="models"></section><h2>Worlds</h2><section id="worlds"></section>
<div id="channels" class="grid"></div>
<h2>How to read these numbers</h2>
<p>Each launch opens a live frame. Visible time excludes hidden tabs but may include loading or idle time. Two simultaneous battle frames each accrue time. Share opens count clicks on the grid share link. Copies count successful link or embed copies. Votes count successful responses.</p>
<p>New browsers first appeared in this window. Returning browsers had a prior visit, including an earlier session within the window. Sessions expire after 30 idle minutes. Exits count completed sessions without a launch. Multiple worlds means at least two distinct worlds opened in one session.</p>
<p>Counts start at installation. Browser IDs rotate after 30 days. Storage restrictions, privacy signals, shared devices and automated browsers affect estimates. Direct includes missing referrers. Known platforms are grouped. Owner traffic is separate while signed in on this browser. Automation covers detected scripts running the tracker, not every crawler.</p>
<a href="/">Open SkyBench</a></main>
<script>
const el=s=>document.querySelector(s),statusEl=el('#status'),main=el('main');
function add(parent,tag,value){const n=document.createElement(tag);n.textContent=value;parent.append(n);return n}
function table(node,head,rows){
 node.replaceChildren();const t=add(node,'table',''),r=add(t,'tr','');head.forEach(x=>add(r,'th',x));
 if(!rows.length)add(node,'article','No activity in this window.');
 rows.forEach(row=>{const tr=add(t,'tr','');row.forEach(x=>add(tr,'td',x))})
}
function render({summary:s,worlds,breakdown,groups}){
 el('#mix').textContent='Sessions by audience  ·  '+(groups.map(x=>x.audience+' '+x.visits).join('  /  ')||'Awaiting activity');
 const box=el('#summary');box.replaceChildren();
 for(const [k,v] of Object.entries({'Browsers':s.browsers,'New':s.fresh,'Returning':s.returned,'Sessions':s.sessions,
 'Page views':s.views,'Played':s.played,'Multiple worlds':s.compared,'Exits without play':(s.exits||0)+' / '+(s.ended||0),'Battle sessions':s.arena,'Battle votes':s.ballots})){
 add(add(box,'article',k),'strong',v||0)}
 const models=new Map(),keys=['starts','seconds','votes','shares','copies','embeds'];
 for(const w of worlds){const m=models.get(w.model)||{title:w.model};for(const k of keys)m[k]=(m[k]||0)+w[k];models.set(w.model,m)}
 for(const [id,name,list] of [['#models','Model',[...models.values()]],['#worlds','World',worlds]]){
 table(el(id),[name,'Launches','Visible','Votes','Share opens','Link copies','Embed copies'],list.sort((a,b)=>b.starts-a.starts).map(w=>[w.title,w.starts,Math.floor(w.seconds/60)+'m '+w.seconds%60+'s',w.votes,w.shares,w.copies,w.embeds]))}
 const ch=el('#channels');ch.replaceChildren();for(const k of ['source','country','device']){
 const counts=new Map();for(const b of breakdown)counts.set(b[k],(counts.get(b[k])||0)+b.visits);
 const d=add(ch,'div','');add(d,'h2',k==='device'?'Viewport':k==='country'?'Country':'Referral group');
 table(add(d,'section',''),['Channel','Sessions'],[...counts].sort((a,b)=>b[1]-a[1]))}
}
let seq=0,renewAfter=0;
async function refresh(){
 const n=++seq;
 try{
 const res=await fetch('/analytics/data?days='+el('#days').value+'&group='+el('#group').value,{cache:'no-store'});
 if(n!==seq)return;
 if(res.status===403){main.hidden=true;statusEl.textContent='Private dashboard. Use the owner launcher on your PC to sign in.';return}
 if(!res.ok)throw Error();
 const data=await res.json();if(n!==seq)return;render(data);main.hidden=false;
 if(Date.now()>=renewAfter && !document.hidden){
   renewAfter=Date.now()+60000;
   fetch('/analytics/renew',{method:'POST',cache:'no-store'}).then(r=>{
     if(r.ok)renewAfter=Date.now()+86400000;
   }).catch(()=>{});
 }
 statusEl.textContent='Updated '+new Date().toLocaleString()+' · Refreshes every minute · Owner visits separated on this browser';
 }catch{main.hidden=true;statusEl.textContent='Data unavailable. Retrying in one minute.'}}
(async()=>{
 const ticket=location.hash.slice(1);history.replaceState(null,'','/analytics');
 if(ticket)await fetch('/analytics/unlock',{method:'POST',body:ticket}).catch(()=>{});
 el('#days').onchange=el('#group').onchange=el('#refresh').onclick=refresh;
 refresh();setInterval(()=>{if(!document.hidden)refresh()},60000)
})();
</script></html>`;
