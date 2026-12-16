'use strict';
// Shared server-only GitHub calls. Never expose the repository token to a browser.
function createGithub(repo, token, fetcher=fetch) {
 if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo||'')||!token)throw Object.assign(Error('Configure the GitHub repository and server token.'),{status:503});
 const root='https://api.github.com/repos/'+repo;
 async function api(method,path,body) {
  const response=await fetcher(root+path,{method,headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json','User-Agent':'FRM-discovery'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
  let data;try{data=await response.json()}catch{data={}}
  if(!response.ok)throw Object.assign(Error('GitHub request failed ('+response.status+'). Check repository permissions or retry.'),{status:response.status});
  return data;
 }
 const enc=encodeURIComponent;
 const pathEncode=p=>p.split('/').map(enc).join('/');
 async function getFile(path,ref){return api('GET','/contents/'+pathEncode(path)+'?ref='+enc(ref))}
 async function putFile(path,branch,content,sha,message){return api('PUT','/contents/'+pathEncode(path),{message,branch,content:Buffer.isBuffer(content)?content.toString('base64'):Buffer.from(content).toString('base64'),...(sha?{sha}:{})})}
 async function ref(branch){return (await api('GET','/git/ref/heads/'+enc(branch))).object.sha}
 async function ensureBranch(branch,base='main'){try{return await ref(branch)}catch(e){if(e.status!==404)throw e;const v=await ref(base);await api('POST','/git/refs',{ref:'refs/heads/'+branch,sha:v});return v}}
 async function readInbox(){try{const f=await getFile('frm-discovery-inbox.json','frm-discovery');if(!f.content)throw Error('Inbox file is too large; rerun a smaller scan.');return{data:JSON.parse(Buffer.from(f.content,'base64').toString('utf8')),sha:f.sha}}catch(e){if(e.status===404)return null;throw e}}
 async function writeInbox(data,sha,message){return putFile('frm-discovery-inbox.json','frm-discovery',JSON.stringify(data),sha,message)}
 async function readJSON(path,ref){try{const f=await getFile(path,ref);if(!f.content)throw Error(path+' is too large to read.');return{data:JSON.parse(Buffer.from(f.content,'base64').toString('utf8')),sha:f.sha}}catch(e){if(e.status===404)return null;throw e}}
 async function writeJSON(path,branch,data,sha,message){return putFile(path,branch,JSON.stringify(data,null,1),sha,message)}
 async function mainTree(){let head=await ref('main');let {tree}=await api('GET','/git/commits/'+head);let t=await api('GET','/git/trees/'+tree.sha+'?recursive=1');if(t.truncated)throw Error('GitHub file tree incomplete; publication stopped.');return{head,tree:tree.sha,files:t.tree.filter(x=>x.type==='blob')}}
 async function blob(sha){const b=await api('GET','/git/blobs/'+sha);return Buffer.from(b.content,'base64')}
 async function atomicPublish(state,files,message){
  const entries=[];for(const f of files){const b=await api('POST','/git/blobs',{encoding:'base64',content:Buffer.from(f.data).toString('base64')});entries.push({path:f.path,mode:'100644',type:'blob',sha:b.sha});}
  const t=await api('POST','/git/trees',{base_tree:state.tree,tree:entries});const commit=await api('POST','/git/commits',{message,tree:t.sha,parents:[state.head]});
  // Never force push. A concurrent edit to main causes a conflict instead of being erased.
  await api('PATCH','/git/refs/heads/main',{sha:commit.sha,force:false});return commit.sha;
 }
 return{api,getFile,putFile,ref,ensureBranch,readInbox,writeInbox,readJSON,writeJSON,mainTree,blob,atomicPublish};
}
module.exports={createGithub};
