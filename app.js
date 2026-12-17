{
const SUPABASE_URL=window.VAULT.url, SUPABASE_KEY=window.VAULT.key, BUCKET=window.VAULT.bucket;
const LIMIT=1024**3, MAXF=50*1024**2;
const $=i=>document.getElementById(i);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=b=>b<1024?b+' B':b<1048576?(b/1024).toFixed(1)+' KB':b<1073741824?(b/1048576).toFixed(1)+' MB':(b/1073741824).toFixed(2)+' GB';
const ext=n=>(n.includes('.')?n.split('.').pop():'').toLowerCase();
const show=k=>k.replace(/^\d{13}-/,'');
const IMG=/^(png|jpe?g|gif|webp|svg|avif)$/;
let files=[], confirmKey=null, sb=null, busy=false;

$('ticks').innerHTML=Array.from({length:21},()=>'<i></i>').join('');

sb=supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
load();
setInterval(()=>{if(!busy)load()},10000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!busy)load()});

const pub=(k,dl)=>sb.storage.from(BUCKET).getPublicUrl(k,dl?{download:show(k)}:undefined).data.publicUrl;

function used(){return files.reduce((s,f)=>s+f.size,0)}
function meter(){
  const u=used(),pct=Math.min(100,u/LIMIT*100),mb=u/1048576;
  $('used').innerHTML=(mb<10?mb.toFixed(1):Math.round(mb))+' <small>MB</small>';
  $('left').textContent=fmt(Math.max(0,LIMIT-u))+' free of 1 GB';
  $('fill').style.width=pct+'%';$('ptr').style.left='calc('+pct+'% - 1px)';
}

async function load(){
  const {data,error}=await sb.storage.from(BUCKET).list('',{limit:1000,sortBy:{column:'created_at',order:'desc'}});
  if(error){$('list').innerHTML='<div class="empty">Could not reach storage: '+esc(error.message)+'</div>';return}
  files=(data||[]).filter(o=>o.id&&o.name!=='.emptyFolderPlaceholder').map(o=>({key:o.name,size:o.metadata?.size||0,at:o.created_at}));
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
    const k=esc(f.key);
    const acts=confirmKey===f.key
      ?'<button class="yes" data-do="yes" data-k="'+k+'">Delete for good</button><button data-do="no">Cancel</button>'
      :'<a href="'+esc(pub(f.key))+'" target="_blank" rel="noopener">Open</a><a href="'+esc(pub(f.key,true))+'">Download</a><button class="del" data-do="del" data-k="'+k+'">Delete</button>';
    return '<div class="f"><div class="th">'+(IMG.test(e)?'<img loading="lazy" alt="" src="'+esc(pub(f.key))+'">':esc(e.slice(0,4).toUpperCase()||'FILE'))+'</div>'+
      '<div><div class="name" title="'+esc(n)+'">'+esc(n)+'</div><div class="meta">'+fmt(f.size)+(d?' · '+esc(d):'')+'</div></div>'+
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
    const up=new tus.Upload(blob,{
      endpoint:SUPABASE_URL.replace('.supabase.co','.storage.supabase.co')+'/storage/v1/upload/resumable',
      retryDelays:[0,3000,5000,10000,20000],
      headers:{authorization:'Bearer '+SUPABASE_KEY,apikey:SUPABASE_KEY,'x-upsert':'false'},
      uploadDataDuringCreation:true,
      removeFingerprintOnSuccess:true,
      metadata:{bucketName:BUCKET,objectName:key,contentType:type||'application/octet-stream',cacheControl:'3600'},
      chunkSize:6*1024*1024,
      onProgress:(sent)=>onProg(sent),
      onError:err=>{let m=String(err&&err.message||err);const r=err&&err.originalResponse;if(r){try{const j=JSON.parse(r.getBody());m=j.message||j.error||m}catch(_){}}rej(new Error(m.length>160?m.slice(0,160)+'…':m))},
      onSuccess:()=>{onProg(blob.size);res()}
    });
    up.findPreviousUploads().then(p=>{if(p.length)up.resumeFromPreviousUpload(p[0]);up.start()});
  });
}

async function upload(list){
  busy=true;
  for(const file of list){
    const el=qItem(file.name);
    if(!file.size){qDone(el,false,'Empty file');continue}
    if(file.size>MAXF){qDone(el,false,'Too big ('+fmt(file.size)+'). Max 50 MB per file.');continue}
    if(used()+file.size>LIMIT){qDone(el,false,'Not enough space ('+fmt(Math.max(0,LIMIT-used()))+' free)');continue}
    const key=Date.now()+'-'+file.name.replace(/[^\w.\-]+/g,'_');
    const t0=performance.now();
    const tick=sent=>{
      const frac=sent/file.size,rate=sent/Math.max((performance.now()-t0)/1000,0.5);
      qBar(el,frac);
      qSay(el,Math.floor(frac*100)+'% · '+fmt(sent)+' of '+fmt(file.size)+(sent>0&&frac<1?' · '+dur((file.size-sent)/rate):''));
    };
    tick(0);
    try{await putObject(key,file,file.type,tick)}
    catch(err){qDone(el,false,'Failed: '+err.message);continue}
    await load();
    qBar(el,1);
    qDone(el,true,'Saved · '+fmt(file.size));
  }
  busy=false;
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
  const act=b.dataset.do,k=b.dataset.k;
  if(act==='del'){confirmKey=k;render();return}
  if(act==='no'){confirmKey=null;render();return}
  if(act==='yes'){
    b.disabled=true;b.textContent='Deleting…';
    const {error}=await sb.storage.from(BUCKET).remove([k]);
    if(error){b.disabled=false;b.textContent='Retry delete';return}
    files=files.filter(x=>x.key!==k);confirmKey=null;render();
  }
});
}
