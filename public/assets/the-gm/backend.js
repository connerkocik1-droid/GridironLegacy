// Backend: league data by season, plus saved franchises.
// On Pylon, saves stay in this browser (localStorage, gm.saves.v2). It never reads or writes a league table.
const BE=(()=>{
 const cache={},LK='gm.saves.v2',SK='gm.set.v2',PART=170000;let col=null,sets=null;
 const json=async f=>{const r=await fetch('data/'+f);if(!r.ok)throw new Error('Could not load '+f);return r.json()};
 const ls=(k,v)=>{try{if(v===undefined)return JSON.parse(localStorage.getItem(k)||'null');v===null?localStorage.removeItem(k):localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return null}};
 const b64=u=>{let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(s)};
 const pack=async o=>{const st=new Blob([JSON.stringify(o)]).stream().pipeThrough(new CompressionStream('gzip'));return b64(new Uint8Array(await new Response(st).arrayBuffer()))};
 const unpack=async s=>{const b=atob(s),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return JSON.parse(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text())};
 const again=async f=>{try{return await f()}catch(e){if(e&&e.code==='unavailable'){await new Promise(r=>setTimeout(r,600+Math.random()*900));return f()}throw e}};
 const loc=()=>ls(LK)||{};
 const api={cloud:false,why:'',
  // ---- league data
  async league(){const[l,c]=await Promise.all([json('league.json'),json('classes.json')]);initLeague(l,c);json('faces.json').then(f=>{FACES=f}).catch(()=>{})},
  async season(y){return cache[y]||(cache[y]=await json('s'+y+'.json'))},
  // ---- connection
  async connect(){try{if(!window.claude||!claude.use)return false;const[db,user]=await Promise.all([claude.use('db'),claude.use('user')]);const id=db&&user?await user.id():null;if(!id)return false;const c=db.collection('data/users/'+id);await again(()=>c.where('k','==','save').get());col=c;api.cloud=true;return true}catch(e){return false}},
  // ---- saves
  async list(){const L=loc(),out={};for(const id in L)out[id]={...L[id].m,id,where:'browser'};
   if(col){const q=await again(()=>col.where('k','==','save').get()),seen={};q.docs.forEach(d=>{const m=d.data(),id=d.id.slice(5);seen[id]=1;if(!out[id]||out[id].at<=m.at)out[id]={...m,id,where:'account'}});
    for(const id in L)if(L[id].synced&&!seen[id]){delete out[id];delete L[id];ls(LK,L)}}
   return Object.values(out).sort((a,b)=>b.at-a.at)},
  async load(m){const L=loc();if(m.where==='browser')return unpack(L[m.id].d);const parts=await Promise.all(Array.from({length:m.n},(_,i)=>again(()=>col.doc('part_'+m.id+'_'+m.rev+'_'+i).get())));if(parts.some(p=>!p.exists))throw new Error('This save is incomplete.');return unpack(parts.map(p=>p.data().d).join(''))},
  async save(id,S,meta){const d=await pack(S),m={...meta,k:'save',at:Date.now()};
   const L=loc();L[id]={m,d,synced:false};let kept=ls(LK,L);if(!kept){for(const k in L)if(k!==id&&L[k].synced)delete L[k];kept=ls(LK,L)}
   if(!col){if(!kept)throw new Error('This browser has no room for the save.');return'browser'}
   const old=await again(()=>col.doc('save_'+id).get()),o=old.exists?old.data():null,rev=o?1-o.rev:0,n=Math.ceil(d.length/PART);
   for(let i=0;i<n;i++)await again(()=>col.doc('part_'+id+'_'+rev+'_'+i).set({k:'part',d:d.slice(i*PART,(i+1)*PART)}));
   await again(()=>col.doc('save_'+id).set({...m,rev,n}));const L2=loc();if(L2[id]&&L2[id].m.at===m.at){L2[id].synced=true;ls(LK,L2)}return'account'},
  async remove(id){const L=loc();delete L[id];ls(LK,L);if(col){const o=await again(()=>col.doc('save_'+id).get());await again(()=>col.doc('save_'+id).delete());const n=o.exists?o.data().n+1:3;for(const r of [0,1])for(let i=0;i<n;i++)await again(()=>col.doc('part_'+id+'_'+r+'_'+i).delete())}},
  // ---- settings
  async settings(v){if(v){sets=v;ls(SK,v);if(col)again(()=>col.doc('settings').set({k:'settings',...v})).catch(()=>{});return v}sets={speed:850,real:true,skin:document.documentElement.dataset.skin,...ls(SK)};if(col){try{const d=await col.doc('settings').get();if(d.exists){const{k,...x}=d.data();sets={...sets,...x}}}catch(e){}}return sets}
 };
 return api})();
