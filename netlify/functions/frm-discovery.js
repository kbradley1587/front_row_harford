'use strict';
// Netlify legacy function handler: validates the existing Identity JWT at Netlify,
// then restricts discovery operations to the configured owner email. No tokens in browser assets.
const FRM=require('../../admin/discovery-core.js');
const {createGithub}=require('../../scripts/frm-discovery-github.js');
const branch='frm-discovery', keys=['title','organization','venue','city','county','genre','season','audience','price','ticket_url','source_url'];
const reply=(statusCode,body)=>({statusCode,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},body:JSON.stringify(body)});
const error=(message,status=400)=>Object.assign(Error(message),{status});
function parseChangedShow(bytes,file){
 const text=bytes.toString('utf8');let o={};
 if(file.endsWith('.json'))o=JSON.parse(text);
 else{
  const m=text.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);if(!m)throw error('A changed show has invalid front matter. Run the scanner again.',409);
  for(const line of m[1].split(/\r?\n/)){const f=line.match(/^([a-zA-Z0-9_]+):\s*(.*?)\s*$/);if(f)o[f[1]]=f[2].replace(/^["']|["']$/g,'')}
  if(!o.show_year){const years=[...m[1].matchAll(/^\s+year:\s*["']?(\d{4})/gm)].map(x=>+x[1]);if(years.length)o.show_year=Math.min(...years)}
 }
 if(!o.title||!o.organization||!o.show_year)throw error('A changed show cannot be compared reliably. Re-run the scanner.',409);
 return{title:o.title,organization:o.organization,venue:o.venue,county:o.county,show_year:+o.show_year,source_file:file};
}
async function currentBaseline(gh,state,old){
 const map=new Map((old||[]).map(x=>[x.source_file,x]));const list=state.files.filter(x=>/^_data\/shows\/[^/]+\.(?:md|json)$/.test(x.path));const changed=list.filter(x=>map.get(x.path.split('/').pop())?.sha!==x.sha);
 if(changed.length>40)throw error('Many show files changed since discovery. Re-run the discovery workflow before publishing.',409);
 const rebuilt=[];
 for(let i=0;i<changed.length;i+=5){const rows=await Promise.all(changed.slice(i,i+5).map(async f=>parseChangedShow(await gh.blob(f.sha),f.path.split('/').pop())));rebuilt.push(...rows)}
 for(const f of list){const v=map.get(f.path.split('/').pop());if(v?.sha===f.sha)rebuilt.push(v)}
 return rebuilt;
}
function sanitize(raw){
 if(!raw||typeof raw!=='object')throw error('Missing draft fields.');
 const c={};for(const k of keys){if(raw[k]!==undefined&&typeof raw[k]!=='string')throw error('Invalid '+k+'.');c[k]=(raw[k]||'').trim();if(c[k].length>1500)throw error(k+' is too long.');}
 if(!Array.isArray(raw.performances)||raw.performances.length>200||raw.performances.some(p=>typeof p!=='string'||p.length>30))throw error('Invalid performances.');
 c.performances=raw.performances.slice();return c;
}
// Listing artwork is an 1100 × 660 JPEG under 300 KB (the site standard is under 200 KB).
function jpegSize(b){
 if(b.length<4||b[0]!==0xFF||b[1]!==0xD8)return null;
 let i=2;
 while(i+9<b.length){
  if(b[i]!==0xFF){i++;continue}
  const marker=b[i+1];
  if(marker===0xD8||marker===0x01||(marker>=0xD0&&marker<=0xD7)){i+=2;continue}
  const len=b.readUInt16BE(i+2);
  if([0xC0,0xC1,0xC2,0xC3,0xC5,0xC6,0xC7,0xC9,0xCA,0xCB,0xCD,0xCE,0xCF].includes(marker))return{height:b.readUInt16BE(i+5),width:b.readUInt16BE(i+7)};
  i+=2+len;
 }
 return null;
}
function checkJpeg(b){
 const size=jpegSize(b);
 if(!size||size.width!==1100||size.height!==660)throw error('Artwork must be an 1100 × 660 JPEG.');
 if(b.length>300*1024)throw error('Artwork is over 300 KB. Try a smaller image.');
 return b;
}
function jpegFromDataURL(data){
 if(typeof data!=='string'||data.length>600000||!/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(data))throw error('Send the artwork as a JPEG under 300 KB.');
 return checkJpeg(Buffer.from(data.slice('data:image/jpeg;base64,'.length),'base64'));
}
async function listingArtwork(gh,c,body){
 if(body.artworkMode==='prepared'){
  if(!c.prepared_art_path||c.prepared_art_path!=='frm-discovery-artwork/'+c.id+'.jpg')throw error('No prepared artwork for this draft. Use the title card or upload an image.');
  const f=await gh.getFile(c.prepared_art_path,branch);
  if(!f.content)throw error('Prepared artwork is unavailable. Use the title card or upload an image.',422);
  return checkJpeg(Buffer.from(f.content,'base64'));
 }
 if(body.artworkMode==='upload'||body.artworkMode==='placeholder')return jpegFromDataURL(body.artwork);
 throw error('Choose the found artwork, an uploaded image, or the FRM title card.');
}
function makeHandler({env=process.env,githubFactory=createGithub}={}){
 return async(event,context)=>{
  try{
   if(!env.FRM_DISCOVERY_ADMIN_EMAIL)return reply(503,{error:'Set FRM_DISCOVERY_ADMIN_EMAIL in Netlify before testing.'});
   const user=context?.clientContext?.user;const hdr=event.headers?.authorization||event.headers?.Authorization;
   // Netlify verifies the signed bearer JWT; never accept a client-provided email or decode an unverified JWT.
   if(!hdr?.startsWith('Bearer ')||!user?.email||!user?.sub)return reply(401,{error:'Sign in with your existing Netlify Identity administrator account.'});
   if(user.email.trim().toLowerCase()!==env.FRM_DISCOVERY_ADMIN_EMAIL.trim().toLowerCase())return reply(403,{error:'Signed in as '+user.email+'. The configured administrator email does not match.'});
   if(!env.FRM_DISCOVERY_REPO||!env.FRM_DISCOVERY_GITHUB_TOKEN)return reply(503,{error:'Configure FRM_DISCOVERY_REPO and FRM_DISCOVERY_GITHUB_TOKEN in Netlify.'});
   const gh=githubFactory(env.FRM_DISCOVERY_REPO,env.FRM_DISCOVERY_GITHUB_TOKEN),isEnabled=env.FRM_DISCOVERY_PUBLISH_ENABLED==='true';
   const inbox=await gh.readInbox();if(!inbox)return reply(200,{candidates:[],baseline:[],publishEnabled:isEnabled,setup:'No inbox yet. In GitHub Actions, run FRM Discovery in seed mode.'});
   if(event.httpMethod==='GET'){
    const art=event.queryStringParameters?.art;
    if(art){
     if(!/^[0-9a-f]{24}$/.test(art))return reply(400,{error:'Invalid artwork ID.'});
     const c=inbox.data.candidates.find(x=>x.id===art&&x.prepared_art_path==='frm-discovery-artwork/'+art+'.jpg');if(!c)return reply(404,{error:'No prepared artwork for this draft.'});
     const f=await gh.getFile(c.prepared_art_path,branch);if(!f.content)return reply(422,{error:'Artwork is unavailable.'});
     return reply(200,{artwork:'data:image/jpeg;base64,'+f.content.replace(/\s/g,'')});
    }
    return reply(200,{...inbox.data,publishEnabled:isEnabled});
   }
   if(event.httpMethod!=='POST')return reply(405,{error:'Method not allowed.'});
   if(!String(event.headers?.['content-type']||event.headers?.['Content-Type']||'').startsWith('application/json'))return reply(415,{error:'JSON required.'});
   if(event.isBase64Encoded||!event.body||event.body.length>700000)return reply(413,{error:'Request too large.'});
   let body;try{body=JSON.parse(event.body)}catch{return reply(400,{error:'Invalid JSON.'})}
   if(!/^[0-9a-f]{24}$/.test(body.id||''))return reply(400,{error:'Invalid draft ID.'});
   const old=inbox.data.candidates.find(x=>x.id===body.id);if(!old||old.status!=='pending')return reply(409,{error:'Draft is no longer pending. Refresh the inbox.'});
   if(body.operation==='reject'){
    old.status='rejected';old.reviewed_at=new Date().toISOString();await gh.writeInbox(inbox.data,inbox.sha,'Reject FRM discovery draft');return reply(200,{status:'rejected'});
   }
   if(!['validate','publish'].includes(body.operation))return reply(400,{error:'Unknown review action.'});
   const c=sanitize(body.draft);const image=await listingArtwork(gh,old,body);
   const state=await gh.mainTree(),baseline=await currentBaseline(gh,state,inbox.data.baseline),errors=FRM.validate(c,baseline);
   if(errors.length)return reply(422,{error:errors.join(' ')});
   const name=FRM.fileName(c),imagePath='images/'+name+'.jpg',showPath='_data/shows/'+name+'.md';
   if(state.files.some(x=>x.path===imagePath||x.path===showPath))return reply(409,{error:'A production or artwork file with this name already exists. No files changed.'});
   let md;try{md=FRM.markdown(c,'/'+imagePath)}catch(e){return reply(422,{error:e.message})}
   if(body.operation==='validate'||!isEnabled) return reply(200,{status:'validated',message:'Valid draft, no publication performed.',showPath,imagePath});
   if(body.confirmPublish!==true)return reply(400,{error:'Explicit publication confirmation required.'});
   const commit=await gh.atomicPublish(state,[{path:showPath,data:Buffer.from(md)},{path:imagePath,data:image}],'Publish FRM production: '+c.title.slice(0,100));
   let queueWarning='';try{old.status='published';old.reviewed_at=new Date().toISOString();old.commit=commit;await gh.writeInbox(inbox.data,inbox.sha,'Mark FRM discovery published')}catch(e){queueWarning='GitHub commit succeeded; inbox status update did not. Do not republish. Rerun scanner to reconcile.'}
   return reply(200,{status:'committed',commit,message:'GitHub commit created. Netlify still needs to finish its deploy.',queueWarning});
  }catch(e){const status=e.status===401||e.status===403?502:e.status===409||e.status===422?409:e.status===503?503:e.status===400?400:502;return reply(status,{error:e.status===401||e.status===403?'GitHub rejected server credentials. Verify Netlify token permissions.':e.message||'Discovery request failed.'})}
 };
}
exports.handler=makeHandler();exports.makeHandler=makeHandler;exports.currentBaseline=currentBaseline;exports.parseChangedShow=parseChangedShow;exports.checkJpeg=checkJpeg;
