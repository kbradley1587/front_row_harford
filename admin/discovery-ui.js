'use strict';
const logo='/Front%20Row%20Logo%20v5.jpg', el=id=>document.getElementById(id), E=(tag,cls,text)=>{let x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
el('brand').src=logo;
let records=[],baseline=[],selected=null,filter='pending',publishEnabled=false,busy=false,identityUser=null;
const endpoint='/.netlify/functions/frm-discovery';
const sourceImageEndpoint='/.netlify/functions/frm-discovery-art';
const imageHosts=new Set(['static.wixstatic.com','booktixscarlet-cdn.s3.amazonaws.com','images.squarespace-cdn.com','images.squarespace.com','cdn.prod.website-files.com','uploads-ssl.webflow.com','i0.wp.com','i1.wp.com','i2.wp.com','cdn.evbuc.com']);
function officialImageURL(c){
 try{const u=new URL(c.artwork_url);return u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&imageHosts.has(u.hostname)?u.href:''}catch{return ''}
}
async function useOfficialArtwork(c){
 if(c.artLoading)return;
 if(!confirm('Confirm FRM has permission from the appropriate rights holder to retrieve, resize and publish this specific production artwork, including any source-site restrictions. Public access alone is not permission.'))return;
 c.artLoading=true;renderDetail();
 try{
  const user=window.netlifyIdentity?.currentUser();if(!user)throw Error('Sign in first.');
  const jwt=await user.jwt();
  const r=await fetch(sourceImageEndpoint,{method:'POST',headers:{Authorization:'Bearer '+jwt,'Content-Type':'application/json'},body:JSON.stringify({id:c.id,artworkRightsConfirmed:true}),cache:'no-store'});
  let data;try{data=await r.json()}catch{throw Error('Artwork function unavailable. Confirm it deployed successfully.')}
  if(!r.ok)throw Error(data.error||'Artwork could not be retrieved.');
  c.artData=await formatImage(data.artwork);c.artMode='authorized';c.artChoiceMade=true;
  msg('Official artwork retrieved and formatted to 1100 × 660. Review it before approving.');
 }catch(e){msg(e.message,true)}finally{c.artLoading=false;if(current()?.id===c.id)renderDetail()}
}
function button(text,cls,fn){let b=E('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;}
function link(label,url){let a=E('a','',label);if(FRM.isURL(url)){a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';}return a;}
function msg(text,warn=false){const x=el('app-message');x.textContent=text;x.className='notice'+(warn?' warn':'')}
function status(c){return c.status[0].toUpperCase()+c.status.slice(1)}
function current(){return records.find(c=>c.id===selected)}
async function api(method='GET',body,query=''){
 const user=window.netlifyIdentity?.currentUser();if(!user)throw Error('Sign in with Netlify Identity.');
 const jwt=await user.jwt();const r=await fetch(endpoint+query,{method,headers:{Authorization:'Bearer '+jwt,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store'});
 let data;try{data=await r.json()}catch{throw Error('API unavailable. Confirm the Netlify function deployed successfully.')}
 if(!r.ok)throw Error(data.error||'Request failed.');return data;
}
async function load(){
 if(busy)return;busy=true;el('refresh').disabled=true;el('mode').textContent='LOADING';
 try{let data=await api();records=(data.candidates||[]).map(c=>({...c,artMode:officialImageURL(c)?'source':'placeholder'}));baseline=data.baseline||[];publishEnabled=!!data.publishEnabled;
 selected=records.find(c=>c.id===selected)?.id||records.find(c=>c.status==='pending')?.id||records[0]?.id||null;
 el('mode').textContent=publishEnabled?'LIVE APPROVAL REQUIRED':'TEST MODE · NO PUBLISHING';el('list-note').textContent=data.checked_at?'Last checked '+new Date(data.checked_at).toLocaleString():'No discovery run yet';
 msg(data.setup|| (publishEnabled?'Live mode. Review details; publishing creates a single GitHub commit.':'Safe test mode. Validate drafts without changing the public site.'));
 render();
 }catch(e){msg(e.message,true);el('mode').textContent='NOT CONNECTED'}finally{busy=false;el('refresh').disabled=false}
}
async function loadArt(c){
 if(!c.prepared_art_path||c.artLoading||c.preparedArtData||c.artFailed)return;
 c.artLoading=true;try{let d=await api('GET',null,'?art='+encodeURIComponent(c.id));c.preparedArtData=d.artwork;if(!c.artChoiceMade)c.artMode='preview';}catch(e){c.artFailed=true}finally{c.artLoading=false;if(current()?.id===c.id)renderDetail()}
}
function field(parent,c,key,label,opts,wide=false){let wrap=E('div','field'+(wide?' span':'')),l=E('label','',label),i=opts?E('select'):E('input');i.id='field-'+key;l.htmlFor=i.id;if(opts){for(let [v,t] of opts){let o=E('option','',t);o.value=v;i.append(o)}}i.value=c[key]||'';i.disabled=c.status!=='pending';i.addEventListener('input',()=>{c[key]=i.value;renderQueue();updatePoster(c);updateStatus(c);});wrap.append(l,i);parent.append(wrap);}
function renderStats(){el('found').textContent=records.length;el('pending').textContent=records.filter(c=>c.status==='pending').length;el('approved').textContent=records.filter(c=>c.status==='published').length;el('baseline').textContent=baseline.length}
function renderQueue(){let tabs=el('tabs');tabs.replaceChildren();for(const t of ['pending','published','rejected','all'])tabs.append(button(t[0].toUpperCase()+t.slice(1),t===filter?'active':'',()=>{filter=t;const v=records.filter(c=>filter==='all'||c.status===filter);if(!v.some(c=>c.id===selected))selected=v[0]?.id||null;render()}));let list=el('queue');list.replaceChildren();let visible=records.filter(c=>filter==='all'||c.status===filter);if(!visible.length){list.append(E('div','empty','No drafts in this view.'));return}for(const c of visible){let b=button('','draft'+(c.id===selected?' selected':''),()=>{selected=c.id;render()});b.append(E('b','',c.title),E('small','',c.organization+' • '+(FRM.counties[c.county]||c.county)),E('span','tag status-'+c.status,status(c)));list.append(b)}}
function updatePoster(c){if(!el('poster'))return;let p=el('poster');p.replaceChildren();if((c.artMode==='authorized'&&c.artData)||(c.artMode==='preview'&&c.preparedArtData)){let im=E('img');im.src=c.artMode==='preview'?c.preparedArtData:c.artData;im.alt='Prepared promotional artwork';p.append(im)}else if(c.artMode==='source'&&officialImageURL(c)&&!c.sourcePreviewFailed){let im=E('img');im.src=officialImageURL(c);im.referrerPolicy='no-referrer';im.alt='Official source image preview — permission required before reuse';im.onerror=()=>{c.sourcePreviewFailed=true;if(current()?.id===c.id)renderDetail()};p.append(im)}else{let im=E('img','minilogo');im.src=logo;im.alt='FRM';p.append(im,E('div','poster-title',c.title),E('div','poster-org',c.organization),E('div','poster-org','FRONT ROW MARYLAND'))}}
function updateStatus(c){let v=el('dup-message');if(v){let du=FRM.duplicate(c,baseline);v.className='notice'+(du.length?' warn':'');v.textContent=du.length?'Possible duplicate: '+du.map(x=>x.title+' • '+x.organization+' • '+x.show_year).join('; '):'No matching title/producer or title/venue in last scan. Latest main is checked again before publication.'}}
function perfEditor(c,container){container.replaceChildren();c.performances.forEach((s,i)=>{let wrap=E('div','performance'),d=E('input'),t=E('input');d.type='date';t.type='time';d.setAttribute('aria-label','Performance '+(i+1)+' date');t.setAttribute('aria-label','Performance '+(i+1)+' time');d.value=s?.split('T')[0]||'';t.value=s?.split('T')[1]||'';d.disabled=t.disabled=c.status!=='pending';const change=()=>{c.performances[i]=d.value+'T'+t.value;updateStatus(c)};d.addEventListener('change',change);t.addEventListener('change',change);let rm=button('×','danger',()=>{c.performances.splice(i,1);perfEditor(c,container);updateStatus(c)});rm.disabled=c.status!=='pending';rm.setAttribute('aria-label','Remove performance '+(i+1));wrap.append(d,t,rm);container.append(wrap)});if(c.status==='pending')container.append(button('+ Add performance','',()=>{c.performances.push('T');perfEditor(c,container);updateStatus(c)}))}
async function canvasData(canvas){return canvas.toDataURL('image/png')}
async function formatImage(src){const im=new Image();im.src=src;await im.decode();if(!im.naturalWidth||!im.naturalHeight||im.naturalWidth*im.naturalHeight>25000000)throw Error('Image has unsupported dimensions.');
 const c=document.createElement('canvas');c.width=1100;c.height=660;const ctx=c.getContext('2d');ctx.fillStyle='#18283c';ctx.fillRect(0,0,1100,660);
 const cover=Math.max(1100/im.naturalWidth,660/im.naturalHeight);ctx.save();ctx.filter='blur(32px)';ctx.drawImage(im,(1100-im.naturalWidth*cover)/2,(660-im.naturalHeight*cover)/2,im.naturalWidth*cover,im.naturalHeight*cover);ctx.restore();
 const fit=Math.min(1100/im.naturalWidth,660/im.naturalHeight);ctx.drawImage(im,(1100-im.naturalWidth*fit)/2,(660-im.naturalHeight*fit)/2,im.naturalWidth*fit,im.naturalHeight*fit);return canvasData(c)}
async function placeholder(c){const canvas=document.createElement('canvas');canvas.width=1100;canvas.height=660;let ctx=canvas.getContext('2d');let g=ctx.createLinearGradient(0,0,1100,660);g.addColorStop(0,'#243651');g.addColorStop(1,'#101c30');ctx.fillStyle=g;ctx.fillRect(0,0,1100,660);ctx.fillStyle='#f0c65b';ctx.fillRect(0,0,1100,12);const im=new Image();im.src=logo;await im.decode();ctx.drawImage(im,495,55,110,110);ctx.textAlign='center';ctx.fillStyle='#fff';ctx.font='bold 58px Georgia';let lines=[],row='';for(const word of c.title.split(' ')){let r=row?row+' '+word:word;if(ctx.measureText(r).width>980&&row){lines.push(row);row=word}else row=r}if(row)lines.push(row);const start=300-(Math.min(5,lines.length)-1)*36;lines.slice(0,5).forEach((l,i)=>ctx.fillText(l,550,start+i*67,980));ctx.font='25px system-ui';ctx.fillStyle='#e8edf4';ctx.fillText(c.organization,550,492,980);ctx.font='bold 22px system-ui';ctx.fillStyle='#f0c65b';ctx.fillText('FRONT ROW MARYLAND',550,580);return canvasData(canvas)}
async function review(c,op,buttonEl){
 if(busy)return;const err=el('errors');err.textContent='';
 if(op==='reject'&&!confirm('Reject this discovery draft? It will be remembered in the inbox.'))return;
 if(op!=='reject'){
  let errs=FRM.validate(c,baseline);if(c.artMode==='preview'||c.artMode==='source')errs.push('Confirm official artwork permission and prepare it, or select the FRM title card.');if(c.artLoading)errs.push('Wait for artwork preparation to finish.');if(errs.length){err.textContent=errs.join(' ');return}
  if(op==='publish'&&!confirm('Publish '+c.title+' to Front Row Maryland? This creates a commit on main and starts the normal Netlify deploy.'))return;
 }
 busy=true;buttonEl.disabled=true;msg('Working…');
 try{
  let b={id:c.id,operation:op};if(op!=='reject'){b.draft=c;b.artwork=c.artMode==='authorized'?c.artData:await placeholder(c);b.artworkMode=c.artMode==='authorized'?'authorized':'placeholder';b.artworkRightsConfirmed=c.artMode==='authorized';b.confirmPublish=op==='publish';// Send only required editable fields, not draft artwork duplicates.
   b.draft=Object.fromEntries(['title','organization','venue','city','county','genre','season','audience','price','ticket_url','source_url','performances'].map(k=>[k,c[k]]));}
  const r=await api('POST',b);
  if(r.status==='validated')msg('Validation passed: '+r.showPath+'. Nothing published.');
  else if(r.status==='rejected'){c.status='rejected';msg('Draft rejected.');render()}
  else if(r.status==='committed'){c.status='published';msg('GitHub commit '+r.commit.slice(0,9)+' created. Check Netlify for deployment completion. '+(r.queueWarning||''),!!r.queueWarning);render();}
  else throw Error('Unexpected server response. Refresh before retrying.');
 }catch(e){msg(e.message,true);if(err)err.textContent=e.message}finally{busy=false;buttonEl.disabled=false}
}
function renderDetail(){const root=el('detail');root.replaceChildren();let c=current();if(!c){root.append(E('div','empty','Select a discovered show.'));return}
 let editor=E('div','editor'),top=E('div','editor-top'),title=E('div');title.append(E('h3','',c.title),E('p','',c.organization+' · '+(c.checked_at||'')));top.append(title,E('span','tag status-'+c.status,status(c)));editor.append(top);let dup=E('div','notice');dup.id='dup-message';editor.append(dup);
 let stage=E('div','stage'),preview=E('div','preview'),poster=E('div','poster');poster.id='poster';let meta=E('div','art-meta');meta.append(E('b','','Listing artwork'),E('small','',c.artMode==='preview'?'Authorized-source artwork already prepared at 1100 × 660 px. Review before using.':c.artMode==='authorized'?'Prepared authorized artwork, 1100 × 660 px.':c.artMode==='source'?(c.sourcePreviewFailed?'Source preview could not be displayed. Try Use official artwork or choose the FRM title card.':'Official source artwork preview. It will be formatted to 1100 × 660 after your permission confirmation.'):'FRM branded title card, 1100 × 660 px. Official artwork needs permission.'));
 if(c.artLoading)meta.append(E('small','','Preparing artwork…'));if(c.artFailed)meta.append(E('small','','Prepared image unavailable; title card remains.'));
 if(c.artwork_url)meta.append(link('View source artwork in original page',c.artwork_url));
 if(c.status==='pending'){
  if(officialImageURL(c)&&!c.preparedArtData&&c.artMode!=='authorized'){
   const use=button(c.artLoading?'Preparing official artwork…':'Use official artwork','gold',()=>useOfficialArtwork(c));use.disabled=!!c.artLoading;meta.append(use);
  }else if(c.artwork_url&&!officialImageURL(c)&&!c.preparedArtData){
   meta.append(E('small','','Automatic downloading is not yet available for this image host.'));
  }
  if(c.preparedArtData)meta.append(button(c.artMode==='preview'?'Use prepared artwork':'Preview prepared artwork','',async()=>{if(c.artMode==='preview'){if(!confirm('Confirm FRM has permission to reuse this artwork.'))return;c.artData=await formatImage(c.preparedArtData);c.artMode='authorized';c.artChoiceMade=true}else{c.artMode='preview';c.artChoiceMade=true}renderDetail()}));
  const file=E('input');file.type='file';file.accept='image/png,image/jpeg,image/webp';file.hidden=true;file.addEventListener('change',async()=>{let f=file.files[0];if(!f)return;if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>8*1024*1024){alert('Choose a PNG, JPEG or WebP under 8 MB.');return}if(!confirm('Confirm you have permission to publish this source artwork on FRM.'))return;const reader=new FileReader();reader.onload=async()=>{try{c.artData=await formatImage(reader.result);c.artMode='authorized';c.artChoiceMade=true;renderDetail()}catch(e){msg(e.message,true)}};reader.readAsDataURL(f)});
  meta.append(file,button('Attach authorized artwork','',()=>file.click()),button('Use FRM title card','',()=>{c.artMode='placeholder';c.artChoiceMade=true;delete c.artData;renderDetail()}));
 }
 preview.append(poster,meta);stage.append(preview);
 let fields=E('div','fields');field(fields,c,'title','Show title',null,true);field(fields,c,'organization','Producing organization',null,true);field(fields,c,'venue','Venue',null,true);field(fields,c,'city','City');field(fields,c,'county','County',[['','Select county'],...Object.entries(FRM.counties)]);field(fields,c,'genre','Genre',[['','Not announced'],...FRM.genres.map(x=>[x,x])]);field(fields,c,'season','Season',[['','Select season'],...FRM.seasons.map(x=>[x,x])]);field(fields,c,'audience','Audience',[['','Not announced'],['family','Family friendly'],['teen','PG-13 / teen'],['adult','Adult']],true);field(fields,c,'price','Price and sale information',null,true);field(fields,c,'ticket_url','Ticket / details link',null,true);field(fields,c,'source_url','Official source link',null,true);stage.append(fields);editor.append(stage);
 let source=E('div','notice');source.append(E('b','','Official source and verification'),E('div','',c.address||'Address not announced'),E('div','',c.notes||'Verify dates and pricing against the original announcement.'),link('Open official announcement',c.source_url));editor.append(source,E('div','section','Performance dates & times (Eastern)'));let perf=E('div');perfEditor(c,perf);editor.append(perf);
 let err=E('div','errors');err.id='errors';err.setAttribute('role','alert');editor.append(err);
 if(c.status==='pending'){let actions=E('div','actions'),left=E('div','toolbar'),right=E('div','toolbar');let reject=button('Reject draft','danger',()=>review(c,'reject',reject));left.append(reject);let approve=button(publishEnabled?'Approve & publish':'Validate draft (test only)','gold',()=>review(c,publishEnabled?'publish':'validate',approve));right.append(approve);actions.append(left,right);editor.append(actions)}root.append(editor);updatePoster(c);updateStatus(c);loadArt(c)
}
function render(){renderStats();renderQueue();renderDetail()}
el('refresh').addEventListener('click',()=>{if(confirm('Refresh discovery inbox? Unsaved edits in this browser will be lost.'))load()});
el('login').addEventListener('click',()=>window.netlifyIdentity?.open('login'));
if(window.netlifyIdentity){netlifyIdentity.on('init',user=>{identityUser=user;if(user){el('login').hidden=true;load()}});netlifyIdentity.on('login',user=>{identityUser=user;netlifyIdentity.close();el('login').hidden=true;load()});netlifyIdentity.on('logout',()=>{identityUser=null;records=[];baseline=[];selected=null;publishEnabled=false;el('mode').textContent='SIGN IN TO CONTINUE';el('login').hidden=false;render();msg('Signed out.')});netlifyIdentity.init();if(netlifyIdentity.currentUser()){el('login').hidden=true;load();}}
else msg('Netlify Identity widget unavailable. Reload this page on the deployed FRM site.',true);
render();
