// Paste into audience static site. Set API base to deployed backend URL.
const AADIL_API = 'https://YOUR-BACKEND.onrender.com';
function aadilAnonId(){
  let id = localStorage.getItem('aadil_anon_id');
  if(!id){ id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())+Math.random()); localStorage.setItem('aadil_anon_id', id); }
  return id;
}
async function aadilTrack(type, meta={}){
  try{ await fetch(AADIL_API+'/api/track',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,anonId:aadilAnonId(),path:location.pathname,meta})}); }catch(e){}
}
async function aadilContent(){
  const r = await fetch(AADIL_API+'/api/public/content'); const d = await r.json(); return d.content;
}
async function aadilLead(name,email){
  await fetch(AADIL_API+'/api/leads',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,email,anonId:aadilAnonId(),path:location.pathname})});
}
// Examples:
// aadilTrack('page_view');
// aadilTrack('tool_use',{tool:'clip-studio'});
// aadilTrack('caption_generation',{campaign:'mcoc'});
// aadilTrack('clip_export',{aspect:'9:16',resolution:'1080x1920'});
