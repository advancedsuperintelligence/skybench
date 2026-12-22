import type { Env } from './types';
import { dashboard } from './dashboard';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const cookie = '__Host-sb-insights';
const ownerLifetime = 365 * 86400;
function signedIn(token:string) {
  return new Response(null,{status:204,headers:{...headers,
    'Set-Cookie':cookie+'='+token+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='+ownerLifetime}});
}
const digest = async (v:string) => Array.from(new Uint8Array(
  await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))
)).map(n=>n.toString(16).padStart(2,'0')).join('');
const headers = {'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow',
  'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff'};
const empty = (status=204) => new Response(null,{status,headers});
function session(r:Request) {
  return r.headers.get('cookie')?.split(/; */).find(v=>v.startsWith(cookie+'='))?.slice(cookie.length+1) || '';
}
async function owner(r:Request,db:D1Database) {
  const token = session(r);
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  return !!await db.prepare("SELECT 1 FROM sb_access WHERE slot='session' AND digest=? AND expires>unixepoch()")
    .bind(await digest(token)).first();
}
const sourceGroups = ['x.com','t.co','twitter.com','reddit.com','youtube.com','youtu.be','google.com',
  'bing.com','github.com','gitlab.com','chatgpt.com','perplexity.ai','claude.ai','gemini.google.com',
  'duckduckgo.com','facebook.com','linkedin.com','discord.com','bsky.app','advancedsuperintelligence.workers.dev'];
function ref(site: unknown) {
  if (typeof site !== 'string') return 'other';
  if (site==='direct'||site==='internal') return site;
  return sourceGroups.find(s=>site===s || site.endsWith('.'+s)) || 'other';
}
async function collect(r:Request,db:D1Database) {
  if (r.headers.get('DNT')==='1'||r.headers.get('Sec-GPC')==='1') return empty();
  if (!r.headers.get('content-type')?.startsWith('text/plain') || Number(r.headers.get('content-length') || Infinity)>8192) return empty(400);
  const rows = await r.json<unknown[]>().catch(()=>null);
  if (!Array.isArray(rows)||!rows.length||rows.length>12) return empty(400);
  const bot = /bot|headless|spider|crawler|curl|wget|python|preview|lighthouse/i.test(r.headers.get('user-agent')||'') ||
    !!(r.cf?.botManagement as {verifiedBot?:boolean}|undefined)?.verifiedBot;
  const own = await owner(r,db);
  const queries:D1PreparedStatement[]=[];
  for (const item of rows) {
    const v=item as Record<string,string>;
    if (!v || ![v.id,v.sid,v.event].every(x=>typeof x==='string'&&uuid.test(x)) ||
      !['view','start','visible','vote','copy','embed','battle','share'].includes(v.kind) ||
      typeof v.slug!=='string' || !/^[a-z0-9-]{0,96}$/.test(v.slug) ||
      (!v.slug && !['battle','view'].includes(v.kind))) return empty(400);
    const page=['grid','w','battle','plaza','about','leaderboard','create'].includes(v.page)?v.page:'other';
    const seconds = v.kind==='visible' ? Number(v.seconds) : 0;
    if (!Number.isInteger(seconds)||seconds<0||seconds>40) return empty(400);
    queries.push(db.prepare(`INSERT OR IGNORE INTO sb_metrics
      (event_id,stamp,browser,visit,audience,country,source,device,page,kind,slug,seconds)
      VALUES (?,unixepoch(),?,?,?,?,?,?,?,?,?,?)`).bind(v.event,await digest(v.id),await digest(v.sid),
        own?'owner':bot||v.auto?'automated':'browser',String(r.cf?.country||'XX'),ref(v.ref),
        v.small?'Narrow':'Wide',page,v.kind,v.slug,seconds));
  }
  await db.batch(queries);
  return empty();
}
export async function insights(r:Request,env:Env,url:URL) {
  const db=env.DB;
  if (r.method==='POST' && r.headers.get('origin')!==url.origin) return empty(403);
  if (url.pathname==='/_metrics') return r.method==='POST'?collect(r,db):empty(405);
  if (url.pathname==='/analytics/unlock' && r.method==='POST') {
    if (Number(r.headers.get('content-length')||Infinity)>128) return empty(400);
    const ticket=await r.text();
    if (!/^[a-f0-9]{64}$/.test(ticket)) return empty(403);
    const token=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
    const ok=await db.prepare(`UPDATE OR REPLACE sb_access SET slot='session',digest=?,expires=unixepoch()+?
      WHERE slot='ticket' AND expires>unixepoch() AND digest=?`)
      .bind(await digest(token),ownerLifetime,await digest(ticket)).run();
    if (!ok.meta.changes) return empty(403);
    return signedIn(token);
  }
  if (url.pathname==='/analytics/renew' && r.method==='POST') {
    const token=session(r);
    if (!/^[a-f0-9]{64}$/.test(token)) return empty(403);
    const result=await db.prepare(`UPDATE sb_access SET expires=unixepoch()+?
      WHERE slot='session' AND digest=? AND expires>unixepoch()`)
      .bind(ownerLifetime,await digest(token)).run();
    return result.meta.changes ? signedIn(token) : empty(403);
  }
  if (url.pathname==='/analytics' && r.method==='GET') return new Response(dashboard,{headers:{...headers,
    'Content-Type':'text/html; charset=UTF-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
  if (url.pathname!=='/analytics/data'||r.method!=='GET'||!await owner(r,db)) return empty(403);
  const days=Number(url.searchParams.get('days'));
  const start=[1,7,30].includes(days)?Math.floor(Date.now()/1000)-days*86400:0;
  const audience=['owner','automated'].includes(url.searchParams.get('group')||'')?url.searchParams.get('group')!:'browser';
  const q=(sql:string)=>db.prepare(sql).bind(start,audience);
  const [summary,worlds,breakdown,groups]=await db.batch([
    q(`WITH visits AS (SELECT visit,browser,MIN(stamp) arrival,MAX(stamp) last,MAX(kind='start') played,
      MAX(page='battle') arena,COUNT(DISTINCT CASE WHEN kind='start' THEN slug END) choices,
      SUM(kind='view') views, SUM(kind='battle') ballots FROM sb_metrics WHERE stamp>=? AND audience=? GROUP BY visit,browser),
      firsts AS (SELECT browser,MIN(stamp) first FROM sb_metrics WHERE audience=?2 GROUP BY browser)
      SELECT COUNT(DISTINCT browser) browsers, COUNT(DISTINCT CASE WHEN first>=?1 THEN browser END) fresh,
      COUNT(DISTINCT CASE WHEN arrival>first THEN browser END) returned,COUNT(*) sessions,SUM(played) played,SUM(choices>=2) compared,SUM(arena) arena,SUM(ballots) ballots,SUM(views) views,
      SUM(played=0 AND last<unixepoch()-1800) exits,SUM(last<unixepoch()-1800) ended FROM visits JOIN firsts USING(browser)`),
    q(`SELECT m.slug,COALESCE(w.title,m.slug) title,COALESCE(w.ai_company||' '||w.model_name,'Unmatched') model,
      SUM(kind='start') starts,SUM(seconds) seconds,SUM(kind='vote') votes,SUM(kind='share') shares,
      SUM(kind='copy') copies,SUM(kind='embed') embeds FROM sb_metrics m LEFT JOIN worlds w ON w.slug=m.slug
      WHERE stamp>=? AND audience=? AND m.slug<>'' GROUP BY m.slug ORDER BY starts DESC LIMIT 500`),
    q(`SELECT country,source,device,COUNT(DISTINCT visit) visits FROM sb_metrics
      WHERE stamp>=? AND audience=? AND kind='view' GROUP BY country,source,device ORDER BY visits DESC LIMIT 1000`),
    db.prepare('SELECT audience,COUNT(DISTINCT visit) visits FROM sb_metrics WHERE stamp>=? GROUP BY audience').bind(start)
  ]);
  return Response.json({summary:summary.results[0],worlds:worlds.results,breakdown:breakdown.results,groups:groups.results},{headers});
}

