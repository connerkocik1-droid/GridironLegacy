// Turns the markup in <script id="view"> into React elements.
// {{path}} reads a value, <sc-if value="{{x}}"> branches, <sc-for list="{{xs}}" as="x"> repeats.
const h=React.createElement;
const ATTR={class:'className',for:'htmlFor','stroke-width':'strokeWidth','vector-effect':'vectorEffect'};
const get=(path,V,sc)=>{const k=path.split('.');let v=k[0] in sc?sc[k[0]]:V[k[0]];for(let i=1;i<k.length&&v!=null;i++)v=v[k[i]];return v};
function hole(str){ // -> function(V,scope)
 const one=/^\{\{\s*([\w.]+)\s*\}\}$/.exec(str);if(one)return(V,s)=>get(one[1],V,s);
 if(!str.includes('{{'))return()=>str;
 const parts=str.split(/\{\{\s*([\w.]+)\s*\}\}/);return(V,s)=>parts.map((p,i)=>i%2?(get(p,V,s)??''):p).join('')}
const styleObj=str=>{const o={};for(const d of str.split(';')){const i=d.indexOf(':');if(i<1)continue;const k=d.slice(0,i).trim();o[k.startsWith('--')?k:k.replace(/-(\w)/g,(m,c)=>c.toUpperCase())]=d.slice(i+1).trim()}return o};
function compile(n){
 if(n.nodeType===3){let t=n.data;if(!t.trim()&&t.includes('\n'))return null;t=t.replace(/\s+/g,' ');const f=hole(t);return(V,s)=>{const v=f(V,s);return v===true||v===false?null:v}}
 if(n.nodeType!==1)return null;
 const kids=[...n.childNodes].map(compile).filter(Boolean),run=(V,s)=>kids.map(k=>k(V,s));
 if(n.localName==='sc-if'){const c=hole(n.getAttribute('value'));return(V,s)=>c(V,s)?h(React.Fragment,null,...run(V,s)):null}
 if(n.localName==='sc-for'){const l=hole(n.getAttribute('list')),as=n.getAttribute('as');return(V,s)=>(l(V,s)||[]).map((x,i)=>h(React.Fragment,{key:x&&x.key!=null?x.key:i},...run(V,{...s,[as]:x})))}
 const at=[];for(const a of n.attributes){if(a.name.startsWith('hint-')||a.name==='xmlns')continue;
  if(a.name==='style'){if(a.value.includes('{{')){const f=hole(a.value);at.push(['style',(V,s)=>styleObj(f(V,s))])}else{const o=styleObj(a.value);at.push(['style',()=>o])}}
  else at.push([ATTR[a.name]||a.name,hole(a.value)])}
 return(V,s)=>{const p={};for(const[k,f]of at)p[k]=f(V,s);return h(n.localName,p,...run(V,s))}}
function makeView(src){const d=new DOMParser().parseFromString('<root>'+src.replace(/<br>/g,'<br/>')+'</root>','application/xml');const e=d.querySelector('parsererror');if(e)throw new Error(e.textContent);const f=compile(d.documentElement.firstElementChild);return V=>f(V,{})}
