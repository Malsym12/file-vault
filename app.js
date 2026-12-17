{
const SUPABASE_URL=window.VAULT.url, SUPABASE_KEY=window.VAULT.key, BUCKET=window.VAULT.bucket;
const LIMIT=1024**3, PART=45*1024**2;
const $=i=>document.getElementById(i);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=b=>b<1024?b+' B':b<1048576?(b/1024).toFixed(1)+' KB':b<1073741824?(b/1048576).toFixed(1)+' MB':(b/1073741824).toFixed(2)+' GB';
const ext=n=>(n.includes('.')?n.split('.').pop():'').toLowerCase();
const show=k=>k.replace(/^\d{13}-/,'');
const PRE=/^(.*)\.__p(\d{3})of(\d{3})$/;
const IMG=/^(png|jpe?g|gif|webp|svg|avif)$/;
let files=[], confirmKey=null, sb=null, busy=false;

$('ticks').innerHTML=Array.from({length:21},()=>'<i></i>').join('');

if(SUPABASE_URL.includes('YOUR-PROJECT')){
  $('list').innerHTML='<div class="empty">Setup needed: open this file in a text editor and paste your Supabase URL and key near the bottom.</div>';
}else{
  sb=supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
  load();
  setInterval(()=>{if(!busy)load()},10000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!busy)load()});
}

const pub=(k,dl)=>sb.storage.from(BUCKET).getPublicUrl(k,dl?{download:show(k)}:undefined).data.publicUrl;

function used(){return files.reduce((s,f)=>s+f.size,0)}
function meter(){
  const u=used(),pct=Math.min(100,u/LIMIT*100),mb=u/1048576;
  $('used').innerHTML=(mb<10?mb.toFixed(1):Math.round(mb))+' <small>MB</small>';
  $('left').textContent=fmt(Math.max(0,LIMIT-u))+' free of 1 GB';
  $('fill').style.width=pct+'%';$('ptr').style.left='calc('+pct+'% - 1px)';
}

async function load(){
  const {data,error}=await sb.storage.from(BUCKET).list('',{limit:1000,sortBy:{column:'name',order:'asc'}});
  if(error){$('list').innerHTML='<div class="empty">Could not reach storage: '+esc(error.message)+'</div>';return}
  const map=new Map();
  for(const o of (data||[])){
    if(!o.id||o.name==='.emptyFolderPlaceholder')continue;
    const m=o.name.match(PRE), size=o.metadata?.size||0;
    if(m){
      let g=map.get(m[1]);
      if(!g){g={key:m[1],size:0,at:o.created_at,parts:[],n:+m[3]};map.set(m[1],g)}
      g.parts.push(o.name);g.size+=size;
    }else map.set(o.name,{key:o.name,size,at:o.created_at,parts:null});
  }
  for(const g of map.values())if(g.parts)g.parts.sort();
  files=[...map.values()].sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  render();
}

function render(){
  meter();
  const term=$('q').value.trim().toLowerCase();
  const rows=files.filter(f=>!term||show(f.key).toLowerCase().includes(term));
  $('count').textContent=files.length?files.length+(files.length===1?' file':' files'):'Files';
  if(!files.length){$('list').innerHTML='<div class="empty">No files yet. Drop something above to get started.</div>';return}
  if(!rows.length){$('list').innerHTML='<div class="empty">No files match “'+esc(term)+'”.</div>';return}
  $('list').innerHTML=rows.map(f=>{
    const n=show(f.key),e=ext(n),d=f.at?new Date(f.at).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}):'';
    const broken=f.parts&&f.parts.length<f.n;
    const k=esc(f.key);
    let acts;
    if(confirmKey===f.key)acts='<button class="yes" data-do="yes" data-k="'+k+'">Delete for good</button><button data-do="no">Cancel</button>';
    else if(f.parts)acts=(broken?'':'<button data-do="get" data-k="'+k+'">Download</button>')+'<button class="del" data-do="del" data-k="'+k+'">Delete</button>';
    else acts='<a href="'+esc(pub(f.key))+'" target="_blank" rel="noopener">Open</a><a href="'+esc(pub(f.key,true))+'">Download</a><button class="del" data-do="del" data-k="'+k+'">Delete</button>';
    const note=broken?' · incomplete upload ('+f.parts.length+'/'+f.n+' parts)':'';
    return '<div class="f"><div class="th">'+(!f.parts&&IMG.test(e)?'<img loading="lazy" alt="" src="'+esc(pub(f.key))+'">':esc(e.slice(0,4).toUpperCase()||'FILE'))+'</div>'+
      '<div><div class="name" title="'+esc(n)+'">'+esc(n)+'</div><div class="meta">'+fmt(f.size)+(d?' · '+esc(d):'')+esc(note)+'</div></div>'+
      '<div class="acts">'+acts+'</div></div>';
  }).join('');
}

function qItem(name){
  const el=document.createElement('div');el.className='q';
  el.innerHTML='<span class="name"></span><span class="st">Starting…</span><div class="bar"><i></i></div>';
  el.querySelector('.name').textContent=name;$('queue').prepend(el);return el;
}
const qSay=(el,msg)=>el.querySelector('.st').textContent=msg;
function qBar(el,frac){const i=el.querySelector('.bar i');i.style.animation='none';i.style.transform='none';i.style.width=(Math.max(0,Math.min(1,frac))*100).toFixed(1)+'%'}
function qDone(el,ok,msg){el.classList.add(ok?'ok':'err');qSay(el,msg);if(ok)setTimeout(()=>el.remove(),4000)}
const dur=s=>!isFinite(s)||s<0?'':s<60?Math.ceil(s)+' s left':s<3600?Math.ceil(s/60)+' min left':(s/3600).toFixed(1)+' h left';

function putObject(key,blob,type,onProg){
  return new Promise((res,rej)=>{
    const x=new XMLHttpRequest();
    x.open('POST',SUPABASE_URL+'/storage/v1/object/'+BUCKET+'/'+encodeURIComponent(key));
    x.setRequestHeader('Authorization','Bearer '+SUPABASE_KEY);
    x.setRequestHeader('apikey',SUPABASE_KEY);
    x.setRequestHeader('x-upsert','false');
    x.setRequestHeader('Content-Type',type||'application/octet-stream');
    x.upload.onprogress=e=>{if(e.lengthComputable)onProg(e.loaded)};
    x.onload=()=>{if(x.status>=200&&x.status<300){onProg(blob.size);res()}else{let m='HTTP '+x.status;try{m=JSON.parse(x.responseText).message||m}catch(_){}if(x.status===409||/exist/i.test(m)){onProg(blob.size);res()}else rej(new Error(m))}};
    x.onerror=()=>rej(new Error('network error'));
    x.send(blob);
  });
}

async function upload(list){
  if(!sb)return;
  busy=true;
  for(const file of list){
    const el=qItem(file.name);
    if(!file.size){qDone(el,false,'Empty file');continue}
    if(used()+file.size>LIMIT){qDone(el,false,'Not enough space ('+fmt(Math.max(0,LIMIT-used()))+' free)');continue}
    const base=Date.now()+'-'+file.name.replace(/[^\w.\-]+/g,'_');
    const n=file.size<=PART?1:Math.ceil(file.size/PART),pad=x=>String(x).padStart(3,'0');
    const t0=performance.now();let done=0,failed=null;
    const tick=(i,loaded)=>{
      const sent=done+loaded,frac=sent/file.size,secs=(performance.now()-t0)/1000,rate=sent/Math.max(secs,0.5);
      qBar(el,frac);
      qSay(el,Math.floor(frac*100)+'% · '+fmt(sent)+' of '+fmt(file.size)+(n>1?' · part '+(i+1)+'/'+n:'')+(sent>0&&frac<1?' · '+dur((file.size-sent)/rate):''));
    };
    tick(0,0);
    for(let i=0;i<n;i++){
      const chunk=n===1?file:file.slice(i*PART,Math.min(file.size,(i+1)*PART));
      const key=n===1?base:base+'.__p'+pad(i+1)+'of'+pad(n);
      const type=n===1?(file.type||'application/octet-stream'):'application/octet-stream';
      let tries=0;
      while(true){
        try{await putObject(key,chunk,type,l=>tick(i,l));break}
        catch(err){if(++tries>=3){failed=err.message;break}qSay(el,'Retrying part '+(i+1)+'…');await new Promise(r=>setTimeout(r,2000))}
      }
      if(failed)break;
      done+=chunk.size;
    }
    if(failed){qDone(el,false,'Failed: '+failed+(n>1?'. Delete the incomplete file and try again.':''));await load();continue}
    await load();
    qBar(el,1);
    qDone(el,true,'Saved · '+fmt(file.size));
  }
  busy=false;
}

async function getBig(f,btn){
  busy=true;
  const old=btn.textContent;btn.disabled=true;
  try{
    const blobs=[];
    for(let i=0;i<f.parts.length;i++){
      btn.textContent='Part '+(i+1)+'/'+f.parts.length+'…';
      const res=await fetch(pub(f.parts[i]));
      if(!res.ok)throw new Error('part '+(i+1));
      blobs.push(await res.blob());
    }
    btn.textContent='Saving…';
    const url=URL.createObjectURL(new Blob(blobs));
    const a=document.createElement('a');a.href=url;a.download=show(f.key);document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    btn.textContent=old;
  }catch(err){btn.textContent='Retry download'}
  btn.disabled=false;busy=false;
}

$('pick').addEventListener('click',e=>{e.stopPropagation();$('fi').click()});
$('drop').addEventListener('click',()=>$('fi').click());
$('drop').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('fi').click()}});
$('fi').addEventListener('change',e=>{upload([...e.target.files]);e.target.value=''});
['dragenter','dragover'].forEach(t=>$('drop').addEventListener(t,e=>{e.preventDefault();$('drop').classList.add('on')}));
['dragleave','drop'].forEach(t=>$('drop').addEventListener(t,e=>{e.preventDefault();$('drop').classList.remove('on')}));
$('drop').addEventListener('drop',e=>upload([...e.dataTransfer.files]));
$('q').addEventListener('input',render);

$('list').addEventListener('click',async e=>{
  const b=e.target.closest('button[data-do]');if(!b)return;
  const act=b.dataset.do,k=b.dataset.k,f=files.find(x=>x.key===k);
  if(act==='get'&&f){getBig(f,b);return}
  if(act==='del'){confirmKey=k;render();return}
  if(act==='no'){confirmKey=null;render();return}
  if(act==='yes'&&f){
    b.disabled=true;b.textContent='Deleting…';
    const {error}=await sb.storage.from(BUCKET).remove(f.parts||[f.key]);
    if(error){b.disabled=false;b.textContent='Retry delete';return}
    files=files.filter(x=>x.key!==k);confirmKey=null;render();
  }
});
}
