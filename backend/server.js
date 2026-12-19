'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@aadilclips.ai').toLowerCase();
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update(String(process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD_HASH || 'dev-secret-change-me')).digest('hex');
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '*').split(',').map(s => s.trim()).filter(Boolean);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'aadilclips.json');

const DEFAULT_CONTENT = {
  siteName: 'AadilClips AI Studio',
  headline: 'Long videos. Short-form magic.',
  subheadline: 'Turn your own long-form videos into scroll-stopping vertical clips. Find energetic highlights, crop for Reels, and download in minutes.',
  announcement: '',
  instagramUrl: 'https://www.instagram.com/earnwaadil',
  instagramHandle: '@earnwaadil',
  
  museReferralLink: 'https://muse.ai',
  faq: [
    { q: 'Clip export quality kitni hai?', a: '9:16 clips 1080x1920 Full HD me export hote hain.' },
    { q: 'YouTube link se direct clip banta hai?', a: 'YouTube link se preview milta hai; clip ke liye apni video upload karo.' },
    { q: 'Caption Generator kya deta hai?', a: 'Instagram caption, YouTube title options, description aur tags ek click me.' }
  ],
  campaigns: [
    { id: 'whop-journey', name: 'Whop Journey', hashtags: ['#whop', '#clipping', '#contentrewards'] },
    { id: 'knife-rivals', name: 'Knife Rivals', hashtags: ['#kniferivals', '#roblox'] },
    { id: 'anime-genesis', name: 'Anime Genesis', hashtags: ['#animegenesis', '#roblox'], discord: 'discord.gg/animegenesis' },
    { id: 'mcoc', name: 'Marvel Contest of Champions', hashtags: ['#mcoc', '#marvelcontestofchampions'] },
    { id: 'tjr', name: 'TJR', hashtags: ['#TJR'] }
  ]
};

function nowIso(){ return new Date().toISOString(); }
function id(){ return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex'); }
function timingSafeEqualStr(a,b){
  const ba=Buffer.from(String(a)); const bb=Buffer.from(String(b));
  if(ba.length!==bb.length){ crypto.timingSafeEqual(ba,ba); return false; }
  return crypto.timingSafeEqual(ba,bb);
}
function verifyPassword(password){
  const hashEnv = process.env.ADMIN_PASSWORD_HASH;
  if(hashEnv){
    // Formats: scrypt:<saltHex>:<hashHex>  OR sha256:<hex>
    const parts = hashEnv.split(':');
    if(parts[0]==='scrypt' && parts.length===3){
      const derived = crypto.scryptSync(String(password), Buffer.from(parts[1],'hex'), 64);
      return timingSafeEqualStr(derived.toString('hex'), parts[2]);
    }
    if(parts[0]==='sha256' && parts.length===2){
      return timingSafeEqualStr(crypto.createHash('sha256').update(String(password)).digest('hex'), parts[1]);
    }
    return false;
  }
  if(process.env.ADMIN_PASSWORD) return timingSafeEqualStr(password, process.env.ADMIN_PASSWORD);
  if(!IS_PROD) return timingSafeEqualStr(password, 'admin123'); // local dev only, README warns
  return false;
}
function sign(value){ return crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('base64url'); }
function makeSession(email){
  const payload = Buffer.from(JSON.stringify({email, exp: Date.now()+7*24*3600*1000, jti:id()})).toString('base64url');
  return payload+'.'+sign(payload);
}
function parseSession(req){
  const cookie = req.headers.cookie||'';
  const m = cookie.match(/(?:^|;\s*)aadil_admin=([^;]+)/);
  if(!m) return null;
  const token = decodeURIComponent(m[1]);
  const [payload,sig]=token.split('.');
  if(!payload||!sig||!timingSafeEqualStr(sig, sign(payload))) return null;
  try{ const data=JSON.parse(Buffer.from(payload,'base64url').toString()); if(data.exp<Date.now()||data.email!==ADMIN_EMAIL) return null; data.token=token; return data; }catch{ return null; }
}
function csrfFor(session){ return sign('csrf:'+session.token); }

// ---------- Storage ----------
class JsonStore {
  constructor(){ this.mode='json'; this.data=null; this.queue=Promise.resolve(); }
  async init(){
    fs.mkdirSync(DATA_DIR,{recursive:true});
    if(fs.existsSync(DATA_FILE)){
      try{ this.data=JSON.parse(fs.readFileSync(DATA_FILE,'utf8')); }catch{ this.data=null; }
    }
    if(!this.data) this.data={content:structuredClone(DEFAULT_CONTENT), events:[], leads:[]};
    if(!this.data.content) this.data.content=structuredClone(DEFAULT_CONTENT);
    this.data.events ||= []; this.data.leads ||= [];
    await this.save();
    console.warn('[storage] Using local JSON file fallback at '+DATA_FILE+' — on Render free/ephemeral disk this can reset on redeploy/restart. Set DATABASE_URL (Postgres) for persistent production data.');
  }
  save(){
    const run=async()=>{ const tmp=DATA_FILE+'.tmp'; fs.writeFileSync(tmp, JSON.stringify(this.data,null,2)); fs.renameSync(tmp,DATA_FILE); };
    this.queue=this.queue.then(run,run); return this.queue;
  }
  async getContent(){ return structuredClone(this.data.content); }
  async setContent(content){ this.data.content=content; await this.save(); return structuredClone(content); }
  async addEvent(ev){ this.data.events.push(ev); if(this.data.events.length>50000) this.data.events=this.data.events.slice(-50000); await this.save(); }
  async addLead(lead){ this.data.leads.push(lead); await this.save(); return lead; }
  async getLeads(limit=200){ return this.data.leads.slice(-limit).reverse(); }
  async stats(){
    const events=this.data.events;
    const byType={}; const visitors=new Set(); const days={};
    for(const e of events){ byType[e.type]=(byType[e.type]||0)+1; if(e.anonId) visitors.add(e.anonId); const d=e.createdAt.slice(0,10); days[d]=(days[d]||0)+1; }
    return { totalEvents:events.length, pageViews:byType.page_view||0, toolUses:byType.tool_use||0, captionGenerations:byType.caption_generation||0, clipExports:byType.clip_export||0, uniqueVisitors:visitors.size, leads:this.data.leads.length, byType, last14Days:Object.entries(days).sort().slice(-14).map(([date,count])=>({date,count})), recentEvents:events.slice(-30).reverse() };
  }
}
class PgStore {
  constructor(url){ this.mode='postgres'; this.url=url; }
  async init(){
    let pg; try{ pg=require('pg'); }catch(e){ throw new Error('DATABASE_URL set but pg package not installed. Run npm install.'); }
    this.pool=new pg.Pool({connectionString:this.url, ssl: this.url.includes('localhost')?false:{rejectUnauthorized:false}});
    await this.pool.query(`CREATE TABLE IF NOT EXISTS aadil_content(id int PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz DEFAULT now());
      CREATE TABLE IF NOT EXISTS aadil_events(id text PRIMARY KEY, type text NOT NULL, anon_id text, path text, meta jsonb, created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS aadil_leads(id text PRIMARY KEY, name text, email text, anon_id text, created_at timestamptz NOT NULL DEFAULT now());`);
    const r=await this.pool.query('SELECT data FROM aadil_content WHERE id=1');
    if(!r.rows.length) await this.pool.query('INSERT INTO aadil_content(id,data) VALUES(1,$1)',[JSON.stringify(DEFAULT_CONTENT)]);
    console.log('[storage] Using Postgres via DATABASE_URL');
  }
  async getContent(){ const r=await this.pool.query('SELECT data FROM aadil_content WHERE id=1'); return r.rows[0]?.data||structuredClone(DEFAULT_CONTENT); }
  async setContent(content){ await this.pool.query('INSERT INTO aadil_content(id,data,updated_at) VALUES(1,$1,now()) ON CONFLICT(id) DO UPDATE SET data=$1,updated_at=now()',[JSON.stringify(content)]); return content; }
  async addEvent(ev){ await this.pool.query('INSERT INTO aadil_events(id,type,anon_id,path,meta,created_at) VALUES($1,$2,$3,$4,$5,$6)',[ev.id,ev.type,ev.anonId||null,ev.path||null,JSON.stringify(ev.meta||{}),ev.createdAt]); }
  async addLead(lead){ await this.pool.query('INSERT INTO aadil_leads(id,name,email,anon_id,created_at) VALUES($1,$2,$3,$4,$5)',[lead.id,lead.name||null,lead.email||null,lead.anonId||null,lead.createdAt]); return lead; }
  async getLeads(limit=200){ const r=await this.pool.query('SELECT id,name,email,anon_id AS "anonId",created_at AS "createdAt" FROM aadil_leads ORDER BY created_at DESC LIMIT $1',[limit]); return r.rows; }
  async stats(){
    const total=await this.pool.query(`SELECT count(*)::int total, count(*) FILTER(WHERE type='page_view')::int page_views, count(*) FILTER(WHERE type='tool_use')::int tool_uses, count(*) FILTER(WHERE type='caption_generation')::int caption_generations, count(*) FILTER(WHERE type='clip_export')::int clip_exports, count(DISTINCT anon_id)::int unique_visitors FROM aadil_events`);
    const by=await this.pool.query('SELECT type,count(*)::int count FROM aadil_events GROUP BY type');
    const days=await this.pool.query("SELECT to_char(created_at::date,'YYYY-MM-DD') date,count(*)::int count FROM aadil_events WHERE created_at>now()-interval '14 days' GROUP BY 1 ORDER BY 1");
    const recent=await this.pool.query('SELECT id,type,anon_id AS "anonId",path,meta,created_at AS "createdAt" FROM aadil_events ORDER BY created_at DESC LIMIT 30');
    const leads=await this.pool.query('SELECT count(*)::int c FROM aadil_leads');
    const t=total.rows[0]; const byType={}; by.rows.forEach(r=>byType[r.type]=r.count);
    return {totalEvents:t.total,pageViews:t.page_views,toolUses:t.tool_uses,captionGenerations:t.caption_generations,clipExports:t.clip_exports,uniqueVisitors:t.unique_visitors,leads:leads.rows[0].c,byType,last14Days:days.rows,recentEvents:recent.rows};
  }
}
const store = process.env.DATABASE_URL ? new PgStore(process.env.DATABASE_URL) : new JsonStore();

// ---------- HTTP helpers ----------
const rateBuckets=new Map();
function rateLimit(req,key,limit,windowMs){
  const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'unknown').toString().split(',')[0].trim();
  const k=key+':'+ip; const now=Date.now(); let b=rateBuckets.get(k);
  if(!b||now>b.reset){ b={count:0,reset:now+windowMs}; rateBuckets.set(k,b); }
  b.count++; return b.count<=limit;
}
function corsHeaders(req){
  const origin=req.headers.origin;
  let allow='*';
  if(origin){ if(ALLOWED_ORIGINS.includes('*')||ALLOWED_ORIGINS.includes(origin)) allow=origin; else allow='null'; }
  return {'Access-Control-Allow-Origin':allow,'Access-Control-Allow-Methods':'GET,POST,PUT,OPTIONS','Access-Control-Allow-Headers':'Content-Type, X-CSRF-Token','Vary':'Origin'};
}
function send(req,res,status,body,type='application/json'){
  const data=type==='application/json'?JSON.stringify(body):String(body);
  res.writeHead(status,{
    'Content-Type':type+'; charset=utf-8',
    'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'strict-origin-when-cross-origin',
    'Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https:; frame-ancestors 'none'",
    'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
    ...(IS_PROD?{'Strict-Transport-Security':'max-age=31536000; includeSubDomains'}:{}),
    ...corsHeaders(req)
  });
  res.end(data);
}
function readBody(req){
  return new Promise((resolve,reject)=>{
    let size=0; const chunks=[];
    req.on('data',c=>{size+=c.length; if(size>1024*1024){reject(new Error('body too large')); req.destroy();} else chunks.push(c);});
    req.on('end',()=>{ const raw=Buffer.concat(chunks).toString(); if(!raw) return resolve({}); try{resolve(JSON.parse(raw));}catch{reject(new Error('invalid json'));} });
    req.on('error',reject);
  });
}
function cleanStr(v,max=500){ return typeof v==='string'?v.trim().slice(0,max):''; }
function sanitizeContent(input,current){
  const c=structuredClone(current||DEFAULT_CONTENT);
  for(const k of ['siteName','headline','subheadline','announcement','instagramUrl','instagramHandle','museReferralLink']){
    if(typeof input[k]==='string') c[k]=cleanStr(input[k], k==='subheadline'?1000:500);
  }
  delete c.museReferralCode; if(Array.isArray(input.faq)) c.faq=input.faq.slice(0,30).map(x=>({q:cleanStr(x.q,300),a:cleanStr(x.a,1000)})).filter(x=>x.q&&x.a);
  if(Array.isArray(input.campaigns)) c.campaigns=input.campaigns.slice(0,30).map(x=>({
    id:cleanStr(x.id,80)||cleanStr(x.name,80).toLowerCase().replace(/[^a-z0-9]+/g,'-'),
    name:cleanStr(x.name,120),
    hashtags:Array.isArray(x.hashtags)?x.hashtags.slice(0,20).map(h=>cleanStr(h,80)).filter(Boolean):cleanStr(x.hashtags,500).split(/[\s,]+/).filter(Boolean),
    ...(x.discord?{discord:cleanStr(x.discord,200)}:{})
  })).filter(x=>x.name);
  c.updatedAt=nowIso();
  return c;
}
const EVENT_TYPES=new Set(['page_view','tool_use','caption_generation','clip_export','lead_submit','cta_click','custom']);

async function handler(req,res){
  const url=new URL(req.url, 'http://localhost');
  const p=url.pathname;
  try{
    if(req.method==='OPTIONS'){ send(req,res,204,'','text/plain'); return; }
    if(p==='/health'&&req.method==='GET'){ send(req,res,200,{ok:true,service:'aadilclips-backend',storage:store.mode,time:nowIso()}); return; }
    if(p==='/'&&req.method==='GET'){ send(req,res,200,landingHtml(),'text/html'); return; }
    if(p==='/admin'&&req.method==='GET'){ send(req,res,200,adminHtml(),'text/html'); return; }
    if(p==='/api/public/content'&&req.method==='GET'){ const content=await store.getContent(); delete content.museReferralCode; send(req,res,200,{ok:true,content}); return; }
    if(p==='/api/track'&&req.method==='POST'){
      if(!rateLimit(req,'track',120,60000)){ send(req,res,429,{ok:false,error:'rate limited'}); return; }
      const b=await readBody(req);
      const type=EVENT_TYPES.has(b.type)?b.type:'custom';
      const ev={id:id(),type,anonId:cleanStr(b.anonId,120)||null,path:cleanStr(b.path,300),meta:(b.meta&&typeof b.meta==='object')?JSON.parse(JSON.stringify(b.meta).slice(0,2000)):{},createdAt:nowIso()};
      await store.addEvent(ev); send(req,res,201,{ok:true}); return;
    }
    if(p==='/api/leads'&&req.method==='POST'){
      if(!rateLimit(req,'leads',20,60000)){ send(req,res,429,{ok:false,error:'rate limited'}); return; }
      const b=await readBody(req);
      const email=cleanStr(b.email,200).toLowerCase(); const name=cleanStr(b.name,120);
      if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){ send(req,res,400,{ok:false,error:'invalid email'}); return; }
      if(!email&&!name){ send(req,res,400,{ok:false,error:'name or email required'}); return; }
      const lead={id:id(),name,email,anonId:cleanStr(b.anonId,120)||null,createdAt:nowIso()};
      await store.addLead(lead);
      await store.addEvent({id:id(),type:'lead_submit',anonId:lead.anonId,path:cleanStr(b.path,300),meta:{},createdAt:nowIso()});
      send(req,res,201,{ok:true}); return;
    }
    if(p==='/api/admin/login'&&req.method==='POST'){
      if(!rateLimit(req,'login',10,15*60000)){ send(req,res,429,{ok:false,error:'too many login attempts, wait 15 min'}); return; }
      const b=await readBody(req);
      const email=cleanStr(b.email,200).toLowerCase();
      if(email!==ADMIN_EMAIL||!verifyPassword(b.password||'')){ send(req,res,401,{ok:false,error:'invalid email or password'}); return; }
      const token=makeSession(email);
      const session={email,token};
      res.setHeader('Set-Cookie',`aadil_admin=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${7*24*3600}; SameSite=Lax${IS_PROD?'; Secure':''}`);
      send(req,res,200,{ok:true,email,csrfToken:csrfFor(session)}); return;
    }
    if(p.startsWith('/api/admin/')){
      const session=parseSession(req);
      if(!session){ send(req,res,401,{ok:false,error:'login required'}); return; }
      if(p==='/api/admin/me'&&req.method==='GET'){ send(req,res,200,{ok:true,email:session.email,csrfToken:csrfFor(session),storage:store.mode}); return; }
      if(p==='/api/admin/logout'&&req.method==='POST'){
        if(req.headers['x-csrf-token']!==csrfFor(session)){ send(req,res,403,{ok:false,error:'csrf'}); return; }
        res.setHeader('Set-Cookie','aadil_admin=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax'+(IS_PROD?'; Secure':'')); send(req,res,200,{ok:true}); return;
      }
      if(p==='/api/admin/stats'&&req.method==='GET'){ send(req,res,200,{ok:true,stats:await store.stats()}); return; }
      if(p==='/api/admin/leads'&&req.method==='GET'){ send(req,res,200,{ok:true,leads:await store.getLeads(200)}); return; }
      if(p==='/api/admin/content'&&req.method==='GET'){ const content=await store.getContent(); delete content.museReferralCode; send(req,res,200,{ok:true,content}); return; }
      if(p==='/api/admin/content'&&req.method==='PUT'){
        if(req.headers['x-csrf-token']!==csrfFor(session)){ send(req,res,403,{ok:false,error:'csrf token missing/invalid'}); return; }
        const b=await readBody(req);
        const content=sanitizeContent(b.content||b, await store.getContent());
        await store.setContent(content); send(req,res,200,{ok:true,content}); return;
      }
    }
    send(req,res,404,{ok:false,error:'not found'});
  }catch(e){ console.error(e); send(req,res,500,{ok:false,error:'server error'}); }
}

function landingHtml(){ const f=path.join(__dirname,'index.html'); if(fs.existsSync(f)) return fs.readFileSync(f,'utf8'); return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>AadilClips AI Studio API</title><style>body{margin:0;font-family:system-ui;background:#0a0a0a;color:#fff;display:grid;place-items:center;min-height:100vh}.card{max-width:640px;padding:32px}h1{font-size:42px}h1 span{color:#e11d2e}a{color:#fff;background:#e11d2e;padding:12px 18px;border-radius:12px;text-decoration:none;font-weight:700}p{color:#bbb;line-height:1.6}</style></head><body><div class="card"><h1>AadilClips <span>AI Studio</span></h1><p>Backend API live hai. Audience site <code>/api/public/content</code> se content legi aur <code>/api/track</code> par stats bhejegi.</p><a href="/admin">Admin Panel</a></div></body></html>`; }
function adminHtml(){ const a=path.join(__dirname,'public','admin.html'); const b=path.join(__dirname,'admin.html'); return fs.readFileSync(fs.existsSync(a)?a:b,'utf8'); }

async function main(){
  await store.init();
  const server=http.createServer(handler);
  server.listen(PORT,HOST,()=>console.log(`AadilClips backend listening on http://${HOST}:${PORT} storage=${store.mode}`));
}
if(require.main===module) main().catch(e=>{console.error(e);process.exit(1);});
module.exports={handler,store,DEFAULT_CONTENT};
