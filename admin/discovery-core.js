/* Pure FRM draft validation, duplicate detection, Markdown writer and ZIP writer.
 * No network access, no write to the website. */
const FRM = (() => {
 const months=['Jan','Feb','Mar','Apr','May','June','July','Aug','Sept','Oct','Nov','Dec'];
 const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
 const counties={allegany:'Allegany',caroline:'Caroline',dorchester:'Dorchester',garrett:'Garrett',kent:'Kent',somerset:'Somerset',talbot:'Talbot',harford:'Harford',cecil:'Cecil','baltimore-county':'Baltimore County','baltimore-city':'Baltimore City',carroll:'Carroll',wicomico:'Wicomico',worcester:'Worcester','st-marys':"St. Mary's",'anne-arundel':'Anne Arundel',washington:'Washington',frederick:'Frederick',howard:'Howard','prince-georges':"Prince George's",montgomery:'Montgomery',charles:'Charles',calvert:'Calvert','queen-annes':"Queen Anne's"};
 const genres=['musical','play','dance','ballet','concert','murder-mystery'];
 const seasons=['fall','holiday','winter','spring','summer'];
 const audiences=['family','teen','adult'];
 const norm=v=>String(v??'').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();
 const orgNorm=v=>norm(v).replace(/\bhs\b/g,'high school').replace(/\bms\b/g,'middle school').replace(/\b(theatre|theater|drama|company|productions|the)\b/g,'').replace(/\s+/g,' ').trim();
 const titleNorm=v=>norm(v).replace(/\b(the musical|a musical)\b/g,'').replace(/\s+/g,' ').trim();
 const slug=v=>norm(v).replace(/ /g,'-').slice(0,95);
 const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
 const isURL=v=>{try{const u=new URL(v);return u.protocol==='https:' && !u.username&&!u.password;}catch{return false}};
 function parseDate(s){
  const m=String(s).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if(!m)throw Error('Dates must use YYYY-MM-DDTHH:MM (Eastern time).');
  let [,y,mo,d,h,min]=m.map(Number);
  const dt=new Date(Date.UTC(y,mo-1,d,h,min));
  if(y<2026||y>2028||dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==d||h>23||min>59)throw Error('Invalid date or unsupported show year: '+s);
  return {weekday:weekdays[dt.getUTCDay()],month:months[mo-1],day:d,year:y,time:(h%12||12)+':'+String(min).padStart(2,'0')+(h>=12?'PM':'AM')};
 }
 function duplicate(c,all){
  let y=Number((c.performances||[]).slice().sort()[0]?.slice(0,4));
  const t=titleNorm(c.title),o=orgNorm(c.organization);
  if(!t||!o)return [];
  return all.filter(s=>Number(s.show_year)===y && titleNorm(s.title)===t &&
   (orgNorm(s.organization)===o || (s.county===c.county&&norm(s.venue)===norm(c.venue))));
 }
 function validate(c,all,override=false){
  const errors=[];
  for(const key of ['title','organization','venue','city'])if(!String(c[key]||'').trim())errors.push('Enter '+key+'.');
  for(const key of ['title','organization','venue','city','price','ticket_url','source_url'])if(/[\r\n\x00-\x1f]/.test(String(c[key]||'')))errors.push(key+' must be a single line.');
  if(!Object.hasOwn(counties,c.county))errors.push('Select a county supported by the current CMS.');
  if(!genres.includes(c.genre))errors.push('Select a genre.');
  if(!seasons.includes(c.season))errors.push('Select a season.');
  if(c.audience&&!audiences.includes(c.audience))errors.push('Select a valid audience.');
  if(!isURL(c.ticket_url))errors.push('Enter an HTTPS ticket/details URL.');
  if(!isURL(c.source_url))errors.push('Enter an HTTPS source URL.');
  if(!Array.isArray(c.performances)||!c.performances.length)errors.push('Enter at least one verified performance.');
  else{
   if(new Set(c.performances).size!==c.performances.length)errors.push('Remove duplicate performance times.');
   for(const p of c.performances)try{parseDate(p)}catch(e){errors.push(e.message)}
   if(!c.performances.some(p=>p.slice(0,10)>=today()))errors.push('Only upcoming productions can be published (Eastern time).');
  }
  if(duplicate(c,all).length&&!override)errors.push('Possible duplicate in the repository. Resolve before approving.');
  return [...new Set(errors)];
 }
 function fileName(c){const y=c.performances.slice().sort()[0].slice(0,4);return y+'-'+slug(c.title)+'-'+slug(c.organization)}
 function q(v){v=String(v??'');if(/[\r\n\x00-\x1f]/.test(v))throw Error('Multi-line values are not supported.');if(!/["\\]/.test(v))return '"'+v+'"';if(!v.includes("'"))return "'"+v+"'";throw Error('Use typographic quotation marks instead of mixed straight quotes/backslashes in '+v.slice(0,30));}
 function markdown(c,imagePath){
  const perf=c.performances.slice().sort().map(parseDate);const y=perf[0].year;
  const obj={show_year:String(y),title:c.title,image:imagePath||'',venue:c.venue,organization:c.organization,city:c.city,county:c.county,season:c.season,genre:c.genre,audience:c.audience||'',price:c.price||'',ticket_url:c.ticket_url,source_url:c.source_url};
  return '---\n'+Object.entries(obj).map(([k,v])=>k+': '+q(v)).join('\n')+'\nperformances:\n'+perf.map(p=>'  - weekday: '+p.weekday+'\n    month: '+p.month+'\n    day: '+p.day+(p.year===y?'':'\n    year: '+p.year)+'\n    time: '+p.time).join('\n')+'\n---\n';
 }
 // Uncompressed, standards-compliant ZIP. UTF-8 filenames; no dependencies.
 const enc=new TextEncoder();
 function crc(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
 function zip(files){let offset=0;const chunks=[],central=[];const u=(len)=>new Uint8Array(len);
  for(const f of files){const n=enc.encode(f.name), b=typeof f.data==='string'?enc.encode(f.data):f.data, cs=crc(b);let h=u(30),v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint32(14,cs,true);v.setUint32(18,b.length,true);v.setUint32(22,b.length,true);v.setUint16(26,n.length,true);chunks.push(h,n,b);let c=u(46),w=new DataView(c.buffer);w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint32(16,cs,true);w.setUint32(20,b.length,true);w.setUint32(24,b.length,true);w.setUint16(28,n.length,true);w.setUint32(42,offset,true);central.push(c,n);offset+=h.length+n.length+b.length;}
  let e=u(22),d=new DataView(e.buffer),sz=central.reduce((t,x)=>t+x.length,0);d.setUint32(0,0x06054b50,true);d.setUint16(8,files.length,true);d.setUint16(10,files.length,true);d.setUint32(12,sz,true);d.setUint32(16,offset,true);
  return new Blob([...chunks,...central,e],{type:'application/zip'});
 }
 return {today,counties,genres,seasons,audiences,norm,parseDate,duplicate,validate,fileName,markdown,isURL,zip};
})();
if(typeof module!=='undefined')module.exports=FRM;
