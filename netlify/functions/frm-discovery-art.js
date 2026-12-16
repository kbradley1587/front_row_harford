'use strict';
// Authenticated, read-only retrieval of a discovered promotional image.
// No arbitrary client URLs and no writes to GitHub.
const {createGithub}=require('../../scripts/frm-discovery-github.js');
const HOSTS=new Set([
 'static.wixstatic.com','booktixscarlet-cdn.s3.amazonaws.com',
 'images.squarespace-cdn.com','images.squarespace.com',
 'cdn.prod.website-files.com','uploads-ssl.webflow.com',
 'i0.wp.com','i1.wp.com','i2.wp.com','cdn.evbuc.com'
]);
const MAX=2*1024*1024;
const reply=(statusCode,body)=>({statusCode,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},body:JSON.stringify(body)});
function allowedURL(value){
 try{
  if(typeof value!=='string'||value.length>3000)return null;
  const u=new URL(value);
  return u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&HOSTS.has(u.hostname)?u:null;
 }catch{return null}
}
function recognized(bytes,type){
 if(type==='image/png')return bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 if(type==='image/jpeg')return bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 if(type==='image/webp')return bytes.length>=16&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
 return false;
}
function makeHandler({env=process.env,githubFactory=createGithub,fetcher=fetch}={}){
 return async(event,context)=>{
  try{
   if(event.httpMethod!=='POST')return reply(405,{error:'POST required.'});
   if(!env.FRM_DISCOVERY_ADMIN_EMAIL||!env.FRM_DISCOVERY_REPO||!env.FRM_DISCOVERY_GITHUB_TOKEN)return reply(503,{error:'Discovery credentials are not configured.'});
   const user=context?.clientContext?.user,auth=event.headers?.authorization||event.headers?.Authorization;
   if(!auth?.startsWith('Bearer ')||typeof user?.email!=='string'||!user.sub)return reply(401,{error:'Sign in first.'});
   if(user.email.trim().toLowerCase()!==env.FRM_DISCOVERY_ADMIN_EMAIL.trim().toLowerCase())return reply(403,{error:'This account is not authorized.'});
   if(event.isBase64Encoded||!event.body||event.body.length>4000)return reply(400,{error:'Invalid request.'});
   let body;try{body=JSON.parse(event.body)}catch{return reply(400,{error:'Invalid request.'})}
   if(!body||!(/^[0-9a-f]{24}$/.test(body.id||''))||body.artworkRightsConfirmed!==true)return reply(400,{error:'Confirm permission to use the production artwork.'});
   const gh=githubFactory(env.FRM_DISCOVERY_REPO,env.FRM_DISCOVERY_GITHUB_TOKEN);
   const inbox=await gh.readInbox();
   const c=inbox?.data?.candidates?.find(x=>x.id===body.id&&x.status==='pending');
   if(!c)return reply(404,{error:'Pending production not found.'});
   const url=allowedURL(c.artwork_url);
   if(!url)return reply(422,{error:'This image host is not yet supported for automatic downloading. Use the official artwork link or attach an authorized image.'});
   const response=await fetcher(url.href,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{Accept:'image/png,image/jpeg,image/webp'}});
   if(!response.ok||!response.body)return reply(422,{error:'Official image could not be retrieved.'});
   const type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
   if(!['image/png','image/jpeg','image/webp'].includes(type))return reply(422,{error:'The discovered link is not a supported direct image.'});
   if(Number(response.headers.get('content-length'))>MAX)return reply(422,{error:'Source image exceeds 2 MB. Attach a smaller version if available.'});
   const pieces=[];let size=0;
   for await(const part of response.body){
    size+=part.length;
    if(size>MAX)return reply(422,{error:'Source image exceeds 2 MB. Attach a smaller version if available.'});
    pieces.push(Buffer.from(part));
   }
   const bytes=Buffer.concat(pieces);
   if(!recognized(bytes,type))return reply(422,{error:'Source did not return a valid image.'});
   return reply(200,{artwork:'data:'+type+';base64,'+bytes.toString('base64')});
  }catch(e){return reply(502,{error:'Official artwork could not be loaded. The FRM title card and manual upload remain available.'})}
 };
}
exports.handler=makeHandler();exports.makeHandler=makeHandler;exports.allowedURL=allowedURL;
