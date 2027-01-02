const POS=['QB','RB','WR','TE','OT','IOL','EDGE','IDL','LB','CB','S','K','P'];
const NEED={QB:1,RB:1,WR:3,TE:1,OT:2,IOL:3,EDGE:2,IDL:2,LB:2,CB:3,S:2,K:1,P:1};
const MIN={QB:2,RB:3,WR:5,TE:3,OT:4,IOL:5,EDGE:4,IDL:5,LB:5,CB:5,S:4,K:1,P:1};
const TOP={QB:58,EDGE:42,WR:38,OT:29,CB:29,IDL:29,LB:20,S:23,IOL:23,TE:19,RB:20,K:6,P:4};
const MULT={QB:8000,EDGE:3800,WR:3600,OT:3400,CB:3200,IDL:2900,LB:1700,S:1800,TE:1700,IOL:1900,RB:1500,K:90,P:60};
const PEAK={QB:34,RB:26,OT:31,IOL:31,K:40,P:40,TE:30};
const OW={QB:.3,RB:.08,WR:.2,TE:.08,OT:.16,IOL:.18},DW={EDGE:.25,IDL:.2,LB:.14,CB:.24,S:.17};
const OSC={WZ:['Wide zone',['RB','OT','TE'],'Stretch runs and play action off them'],WC:['West Coast',['QB','TE','RB'],'Timing throws, backs and tight ends involved'],SP:['Spread',['QB','WR'],'Three wide, tempo, quarterback reads'],PW:['Power run',['IOL','RB','TE'],'Double teams between the tackles'],VT:['Vertical',['WR','OT'],'Deep drops, shots outside']};
const DSC={C3:['4-3 Cover 3',['EDGE','S'],'Four rush, single-high safety'],TH:['3-4 two-high',['IDL','S'],'Light boxes, two deep safeties'],MB:['Man blitz',['CB','LB'],'Extra rushers, corners alone'],OP:['Odd pressure',['EDGE','LB'],'Simulated pressure from anywhere']};
const PH=['REG','PO','STAFF','RESIGN','FA','DRAFT','CAMP'];
const PHN={REG:'Season',PO:'Playoffs',STAFF:'Staff',RESIGN:'Re-sign',FA:'Free agency',DRAFT:'Draft',CAMP:'Camp'};
const HURT=['Ankle','Hamstring','Knee','Shoulder','Concussion','Groin','Calf','Foot','Ribs','Back'];
const rnd=(a,b)=>a+Math.random()*(b-a),ri=(a,b)=>Math.floor(rnd(a,b+1)),pick=a=>a[Math.floor(Math.random()*a.length)],clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const gauss=()=>(Math.random()+Math.random()+Math.random()+Math.random()-2)*1.73;
const wpick=(a,w)=>{let s=0;const v=a.map(x=>{const y=Math.max(.001,w(x));s+=y;return y});let r=Math.random()*s;for(let i=0;i<a.length;i++){r-=v[i];if(r<=0)return a[i]}return a[a.length-1]};
const last=n=>{const p=n.split(' ');const e=p[p.length-1];return /^(Jr\.|Sr\.|II|III|IV|V)$/.test(e)&&p.length>2?p.slice(1,-1).join(' ').replace(/,$/,''):p.slice(1).join(' ')||n};
// League data arrives from data/league.json and data/classes.json (see backend.js)
const TM=[],TI={};let LG=null,CLS=null;
function initLeague(l,c){LG=l;CLS=c;TM.length=0;l.teams.forEach((t,i)=>{TM.push({i,id:t[0],city:t[1],name:t[2],conf:t[3],div:t[4],col:'#'+t[5],full:t[1]+' '+t[2]});TI[t[0]]=i})}
// Franchises wear the name they had that season
function era(y){const set=(k,id,city,name)=>{const t=TM[TI[k]];t.id=id;t.city=city;t.name=name;t.full=city===name?city:city+' '+name};
 y<=2015?set('LAR','STL','St. Louis','Rams'):set('LAR','LAR','Los Angeles','Rams');y<=2016?set('LAC','SD','San Diego','Chargers'):set('LAC','LAC','Los Angeles','Chargers');y<=2019?set('LV','OAK','Oakland','Raiders'):set('LV','LV','Las Vegas','Raiders');y<=2019?set('WAS','WAS','Washington','Washington'):y<=2021?set('WAS','WAS','Washington','Football Team'):set('WAS','WAS','Washington','Commanders');G.infl=capOf(y)/3012}
const pl_=n=>n+(n===1?' year':' years');
const $M=x=>(x<0?'-$':'$')+(Math.abs(x)/10).toFixed(1)+'M';
const capOf=y=>LG.cap[y]||Math.round(3200*Math.pow(1.065,y-2027));
const minPay=x=>Math.max(4,Math.round((x<2?9:12)*G.infl));

// Ratings. The sim runs on p.o, a rank against every player in the league at the position, backups
// included, so it reads high. rt() is the rating people see: a typical starter is about 80 and 90 means a star.
const RTC=[[60,60],[66,66],[73,69.5],[80,74],[85,78],[89,81.5],[92,85],[94,87.5],[96,90.5],[97.5,93.5],[98.5,96.5],[99,99]];
const rtf=o=>{for(let i=1;i<RTC.length;i++)if(o<=RTC[i][0]){const[a,b]=RTC[i-1],[c,d]=RTC[i];return b+(o-a)/(c-a)*(d-b)}return 99};
const rt=(o,p)=>Math.round(p==='K'||p==='P'?(o+rtf(o))/2:rtf(o));
const RW={QB:[.62,.18,.2],RB:[.55,.25,.2],WR:[.55,.2,.25],TE:[.52,.23,.25],OT:[.12,.4,.48],IOL:[.12,.42,.46],EDGE:[.5,.2,.3],IDL:[.45,.23,.32],LB:[.38,.34,.28],CB:[.36,.32,.32],S:[.34,.36,.3],K:[.8,0,.2],P:[.8,0,.2]};
const G={
 infl:1,
 // F: a season file. mode: 'wk1' opening day, 'off' the offseason after it, 'now' live 2026
 fresh(F,team,mode,real){
  const wk1=mode==='wk1',Y=F.y;era(Y);
  const S={v:2,team,start:{y:Y,mode,real,team},real,year:Y,phase:mode==='off'?'STAFF':'REG',week:1,news:[],offers:{},depth:{},inst:{o:0,d:0},scout:24,wave:0,hist:[],tagged:0,over:0,over2:'',last:null,tries:{},used:{}};
  S.p=[];F.P.forEach(r=>{const t=wk1?r[2]:r[3];if(t<0&&r[5]<70)return;S.p.push({i:S.p.length,n:r[0],p:r[1],t,a:r[4],o:r[5],q:real?r[6]:r[4]<27?clamp(Math.round(r[5]+Math.max(0,27-r[4])*rnd(.2,2.6)),r[5],99):r[5],x:r[7],k:r[8],s:wk1?G.zero(r[1]):r[9].slice(),j:mode==='now'&&r[10]?{n:r[10][0],w:r[10][1]}:0,c:t<0?[]:r[11].map(c=>c.slice()),v:t<0?0:r[12],dr:r[14]&&r[13]<260?r[13]:0,dy:r[14]})});
  G.fine(S);
  S.t=F.T.map(t=>({hc:wk1?{n:t[8],r:t[9]}:{n:t[0],r:t[1]},oc:{n:t[2]||'Incumbent OC',r:t[3]},dc:{n:t[4]||'Incumbent DC',r:t[5]},os:t[6],ds:t[7],w:0,l:0,d:0,pf:0,pa:0}));
  S.g=LG.games[Y].map(g=>({w:g[0],a:g[1],h:g[2],s:!wk1&&g.length>3?[g[3],g[4]]:0}));S.wks=Math.max(...S.g.map(g=>g.w));
  for(const g of S.g)if(g.s){const A=S.t[g.a],H=S.t[g.h],r=g.s;A.pf+=r[0];A.pa+=r[1];H.pf+=r[1];H.pa+=r[0];if(r[0]>r[1]){A.w++;H.l++}else if(r[0]<r[1]){H.w++;A.l++}else{A.d++;H.d++}}
  if(mode==='now')S.week=Math.min(...S.g.filter(g=>!g.s).map(g=>g.w));
  S.dead=TM.map(()=>[0,0]);S.pool=Y===2026?LG.staff26.map(c=>({n:c[0],job:c[1],k:c[2],r:c[3],s:c[4]})):[];
  S.picks=[];G.addPicks(S,Y+1);G.addPicks(S,Y+2);
  (wk1?F.k1:F.k2).forEach(k=>{const x=S.picks.find(p=>p.y===k[0]&&p.r===k[1]&&p.o===k[2]);if(x)x.t=k[3]});
  S.cls=G.makeClass(Y+1,real);
  const me=S.t[team],n=me.w+me.l+me.d;S.owner=n?Math.round(clamp(34+(me.w+.5*me.d)/n*46,34,80)):58;
  if(mode!=='off')TM.forEach(t=>POS.forEach(q=>{let n=S.p.filter(p=>p.t===t.i&&p.p===q).length;while(n++<NEED[q]){const f=S.p.filter(p=>p.t===-1&&p.p===q).sort((a,b)=>b.o-a.o)[0]||G.gen(S,q);f.t=t.i;f.c=[[minPay(f.x),0,0]];f.v=0}}));
  if(mode==='off'){S.order=F.ord;S.picks.filter(p=>p.y===Y+1).forEach(p=>p.n=(p.r-1)*32+F.ord.indexOf(p.o)+1);
   const f=F.po,all=f.flat(),sd={};for(const c of ['AFC','NFC'])sd[c]=G.seeds(S,c).filter(t=>all.some(g=>g[0]===t||g[1]===t));const q=f[3][0];
   S.po={r:3,names:['Wild card','Divisional','Conference title','Super Bowl'],sd,al:{AFC:[],NFC:[]},g:[],h:f.map(r=>r.map(g=>({a:g[0],h:g[1],s:[g[2],g[3]]}))),ch:q[2]>q[3]?q[0]:q[1],ru:q[2]>q[3]?q[1]:q[0]};G.cands(S)}
  LF.up(S);G.say(S,'You take over as general manager of the '+TM[team].full+(mode==='off'?' after a '+G.rec(S,team)+' season.':wk1?' on opening day '+Y+'.':', '+G.rec(S,team)+', in Week '+S.week+'.'),1);
  return S;
 },
 addPicks(S,y){for(let r=1;r<=7;r++)TM.forEach(t=>S.picks.push({id:y+'-'+r+'-'+t.i,y,r,o:t.i,t:t.i,n:0,u:0}))},
 makeClass(y,real){
  let L;
  if(CLS[y])L=CLS[y].map(r=>({n:r[0],p:r[1],sc:r[2],to:real?r[3]:0,tq:real?r[4]:0,ag:r[5]}));
  else{const f=['Marcus','Jalen','Tyler','Devin','Isaiah','Cole','Darius','Eli','Trey','Mason','Xavier','Caleb','Jordan','Andre','Malik','Owen','Terrell','Bryce','Kendall','Noah','Quentin','Rashad','Luke','Dante','Emeka','Tavon','Grant','Micah'],l=['Whitfield','Okafor','Bramlett','Sutter','Delacroix','Hargrove','Tuiasosopo','Pennington','Ashby','Mercer','Lockwood','Ferrante','Boateng','Crowder','Vance','Holloway','Stamps','Reddick','Nwosu','Gentry','Pruitt','Larkin','Ellery','Fonoti','Castellan','Briggs','Yarbrough','Tillery'],s=['Alabama','Ohio State','Georgia','Texas','Oregon','Penn State','Michigan','LSU','Clemson','Notre Dame','USC','Iowa','Utah','Washington','Tennessee','Miami (FL)','Oklahoma','Wisconsin'];
   const mix=['QB','RB','WR','WR','WR','TE','OT','OT','IOL','EDGE','EDGE','IDL','IDL','LB','CB','CB','S'];const seen={};L=[];
   while(L.length<290){const n=pick(f)+' '+pick(l);if(seen[n])continue;seen[n]=1;L.push({n,p:pick(mix),sc:pick(s)})}}
  return L.map((r,i)=>{const k=i+1,sd=1.4+k/60,o=clamp(Math.round(87-10.2*Math.log10(k)/Math.log10(40)*1.05+gauss()*sd*.8),67,90),q=clamp(Math.round(97-9*Math.log10(k)/Math.log10(60)+gauss()*(sd+2.6)),o+1,k<=32?99:k<=100?98:97);const O=r.to||o,Q=r.tq||q,w=Math.round(4+k/40),c=r.tq?Math.round((97-9*Math.log10(k)/Math.log10(60))*.75+Q*.25)+ri(-2,2):Q+ri(-2,2);
   return{n:r.n,p:r.p,sc:r.sc,i,rk:k,o:O,q:Math.max(O,Q),lo:clamp(c-w,67,97),hi:clamp(c+w,70,Math.max(Q,O,k<=32?99:k<=100?98:97)),sct:0,gone:0,rl:r.tq?1:0,a:r.ag||pick([21,21,22,22,23])}});
 },
 // Separates players tied on a whole number, by what is behind each rating
 fine(S){if(S.rf)return S.t?LF.up(S):S;const by={};for(const p of S.p)if(p.k)(by[p.p+p.o]=by[p.p+p.o]||[]).push(p);
  for(const k in by){const L=by[k],w=RW[L[0].p],v=p=>p.k[0]*w[0]+p.k[1]*w[1]+p.k[2]*w[2];L.sort((a,b)=>v(a)-v(b)||a.i-b.i);const o=L[0].o,lo=o<=66?66:o-.45,hi=o>=99?99:o+.45;
   L.forEach((p,i)=>{p.o=Math.round((lo+(hi-lo)*(i+1)/(L.length+(o>=99?0:1)))*100)/100;p.q=Math.max(p.q,p.o)})}S.rf=1;return S},
 say(S,x,k){S.news.unshift({x,k:k||0,w:S.phase==='REG'?'Wk '+S.week:PHN[S.phase],y:S.year});if(S.news.length>60)S.news.length=60},
 rec(S,t){const x=S.t[t];return x.w+'-'+x.l+(x.d?'-'+x.d:'')},
 pct(x){const n=x.w+x.l+x.d;return n?(x.w+.5*x.d)/n:.5},
 ix(S){return S.phase==='STAFF'||S.phase==='RESIGN'?1:0},
 capY(S){return S.year+G.ix(S)},
 cap(S){return capOf(G.capY(S))},
 pay(S,t,ix){if(ix==null)ix=G.ix(S);const h=[];for(const p of S.p)if(p.t===t&&p.c[ix])h.push(p.c[ix][0]);h.sort((a,b)=>b-a);let s=S.dead[t][ix]||0;if(ix===1)for(const p of S.p)if(p.t===t&&p.v&&p.c.length===1)s+=p.v;const n=Math.min(h.length,S.phase==='REG'||S.phase==='PO'?70:51);for(let i=0;i<n;i++)s+=h[i];return s},
 space(S,t){t=t==null?S.team:t;return G.cap(S)-G.pay(S,t)},
 idx(S){const R=TM.map(()=>{const o={};POS.forEach(p=>o[p]=[]);return o});for(const p of S.p)if(p.t>=0)R[p.t][p.p].push(p);
  R.forEach((r,t)=>POS.forEach(q=>{const d=t===S.team&&S.depth[q];r[q].sort((a,b)=>{if(d){const x=d.indexOf(a.i),y=d.indexOf(b.i);if(x>=0||y>=0)return(x<0?99:x)-(y<0?99:y)}return b.o-a.o})}));return R},
 up(p){return!(p.j&&p.j.w>0)},
 st(R,t,q,n){return R[t][q].filter(G.up).slice(0,n||NEED[q])},
 avg(R,t,q){const a=G.st(R,t,q),n=NEED[q];let s=0;for(let i=0;i<n;i++)s+=a[i]?a[i].o:62;return s/n},
 side(R,t,W,em){let s=0,w=0;for(const q in W){const k=W[q]*(em&&em.includes(q)?1.45:1);s+=k*G.avg(R,t,q);w+=k}return s/w},
 unit(S,R,t){const x=S.t[t],m=t===S.team;return{o:G.side(R,t,OW,OSC[x.os][1])+(x.oc.r-80)*.07+(x.hc.r-80)*.06-(m&&S.inst.o>0?S.inst.o*.4:0)+(m?LF.chem(S,R):0),d:G.side(R,t,DW,DSC[x.ds][1])+(x.dc.r-80)*.07+(x.hc.r-80)*.06-(m&&S.inst.d>0?S.inst.d*.4:0)+(m?LF.chem(S,R):0)}},
 ovr(S,R,t){const u=G.unit(S,R,t);return Math.round((u.o+u.d)/2)},
 // ---- one game, drive by drive
 play(S,R,a,h,opt){
  opt=opt||{};const U=[G.unit(S,R,a),G.unit(S,R,h)],T=[a,h];U[1].o+=opt.neutral?0:.9;U[1].d+=opt.neutral?0:.9;
  const L=T.map(t=>({qb:G.st(R,t,'QB')[0],rb:G.st(R,t,'RB',2),wr:G.st(R,t,'WR').concat(G.st(R,t,'TE')),df:['EDGE','IDL','LB','CB','S'].flatMap(q=>G.st(R,t,q)),k:G.st(R,t,'K')[0],p:G.st(R,t,'P')[0]}));
  const run=[.42,.42],risk=[0,0];
  T.forEach((t,i)=>{const o=S.t[t].os;run[i]+=o==='PW'?.08:o==='WZ'?.04:o==='VT'?-.05:o==='SP'?-.04:0;
   if(t===S.team&&opt.plan){const e=G.edges(R,t,T[1-i]);const P=opt.plan;if(P.o==='run'){run[i]+=.14;U[i].o+=clamp((e.run-e.pass)*.22,-2.6,2.6)}if(P.o==='pass'){run[i]-=.14;U[i].o+=clamp((e.pass-e.run)*.22,-2.6,2.6)}
    if(P.d==='box'){U[i].d+=clamp((e.xrun-e.xpass)*.22,-2.6,2.6)}if(P.d==='shell'){U[i].d+=clamp((e.xpass-e.xrun)*.22,-2.6,2.6)}if(P.d==='blitz'){U[i].d+=clamp(e.rush*.16,-2.4,2.4);risk[i]=1}}});
  const box={},add=(p,k,v)=>{if(!p)return;const b=box[p.i]||(box[p.i]={});b[k]=(b[k]||0)+v};
  const sc=[0,0],log=[];let clk=0,pos=ri(0,1);const first=pos;let yl=ri(22,32),ot=0,half=1;const line=[[0,0,0,0,0],[0,0,0,0,0]];
  const score=(i,n,q)=>{sc[i]+=n;line[i][Math.min(4,q-1)]+=n};
  const base=(U[1].o-U[1].d*0-U[0].o+U[1].d-U[0].d)*.45;
  const wp=()=>{const rem=ot?.03:Math.max(.002,1-clk/3600);const m=(sc[1]-sc[0])+base*rem;return 1/(1+Math.exp(-m/(7.4*Math.sqrt(rem)+.15)))};
  let guard=0,otd=0;
  while(guard++<60){
   if(!ot&&clk>=3600){if(sc[0]!==sc[1])break;ot=1;pos=ri(0,1);yl=30;otd=0}
   if(ot){if(otd>=2&&sc[0]!==sc[1])break;if(otd>=6&&!opt.po)break;if(otd>=14){score(ri(0,1),3,5);break}}
   if(!ot&&half===1&&clk>=1800){half=2;pos=1-first;yl=ri(22,32)}
   const i=pos,j=1-i,diff=U[i].o-U[j].d,me=L[i],op=L[j],q=ot?5:Math.min(4,Math.floor(clk/900)+1);
   const lim=ot?9999:(half===1?1800:3600)-clk,start=yl;
   const td=clamp(.217+diff*.0125+(yl-28)*.0042+risk[j]*.012,.05,.62),fg=clamp(.15+diff*.002+(yl-28)*.0035,.05,.36),to=clamp(.112-diff*.0028+risk[j]*.022,.045,.2);
   let r=Math.random(),res=r<td?'TD':r<td+fg?'FG':r<td+fg+to?(Math.random()<.62?'INT':'FUM'):Math.random()<.11?'DOWNS':'PUNT';
   let secs=res==='TD'?ri(110,330):res==='FG'?ri(140,340):res==='PUNT'?ri(70,190):ri(60,220);
   const late=!ot&&half===2&&lim<330,down=sc[j]-sc[i];
   if(late&&down>3&&(res==='FG'||res==='PUNT'))res=Math.random()<.22+diff*.008?'TD':'DOWNS';
   if(late&&secs>lim){if(down>0)secs=Math.max(20,lim-ri(1,40));else if(res!=='TD'){res='END';secs=lim}else secs=Math.max(20,lim-5)}
   else if(secs>lim){if(lim<45){res='END'}else if(res==='PUNT')res='END';secs=lim}
   let gain=res==='TD'?100-yl:res==='FG'?clamp(ri(62,88)-yl,-3,70):res==='PUNT'?ri(-4,Math.min(34,58-Math.min(yl,50))):res==='END'?ri(0,18):ri(0,Math.min(45,95-yl));
   if(res==='FG'&&yl+gain<58)gain=58-yl;
   const end=clamp(yl+gain,1,100),plays=Math.max(res==='END'?1:3,Math.round(Math.abs(gain)/6.4+rnd(1,4)));
   // stats
   const ry=Math.round(gain*clamp(run[i]*.84+gauss()*.12,.05,.62)),py=gain-ry,c1=wpick(me.rb.length?me.rb:me.wr,p=>Math.pow(p.o-55,1.1)),rq=me.qb&&ry>0?Math.round(ry*rnd(.04,.2)):0;
   add(c1,'ry',ry-rq);if(rq)add(me.qb,'ry',rq);add(me.qb,'py',py);let lf=py,tg=Math.max(1,Math.round(py/12));
   for(let k=0;k<tg&&k<7;k++){const w=wpick(me.wr.concat(me.rb.slice(0,1)),p=>Math.pow(Math.max(1,p.o-50),1.35)*(p.p==='RB'?.42:p.p==='TE'?.75:1));const y=k===tg-1?lf:Math.round(py/tg*rnd(.4,1.6));lf-=y;add(w,'re',1);add(w,'rv',y)}
   for(let k=0;k<Math.round(plays*.85);k++)add(wpick(op.df,p=>p.p==='LB'?1.9:p.p==='S'?1.7:p.p==='CB'?1.1:.8),'tk',1);
   if(Math.random()<.2+risk[j]*.08){add(wpick(op.df.filter(p=>p.p==='EDGE'||p.p==='IDL'||p.p==='LB'),p=>Math.pow(Math.max(1,p.o-52),1.35)*(p.p==='EDGE'?1.6:p.p==='LB'?.5:1)),'sk',1);add(me.qb,'sx',1)}
   let txt='',kind=res;
   if(res==='TD'){const isRun=Math.random()<clamp(run[i]*.95,.2,.65),d=isRun?ri(1,Math.min(14,gain||1)):ri(2,Math.max(3,Math.min(48,gain)));
    if(isRun){const w=Math.random()<.18?me.qb:c1;add(w,'rt',1);txt=(w?last(w.n):'')+' runs it in from '+d}
    else{const w=wpick(me.wr.concat(me.rb.slice(0,1)),p=>Math.pow(p.o-58,2)*(p.p==='RB'?.4:1));add(w,'ct',1);add(me.qb,'pt',1);txt=(me.qb?last(me.qb.n):'')+' to '+(w?last(w.n):'')+', '+d+'-yard touchdown'}
    score(i,Math.random()<.95?7:6,q);yl=ri(22,33)}
   else if(res==='FG'){const dist=100-end+17,pr=clamp(1.13-dist*.0072+((me.k?me.k.o:66)-80)*.004,.35,.99);add(me.k,'fa',1);if(Math.random()<pr){add(me.k,'fm',1);score(i,3,q);txt=(me.k?last(me.k.n):'Kicker')+' good from '+dist;yl=ri(22,33)}else{kind='MISS';txt=(me.k?last(me.k.n):'Kicker')+' misses from '+dist;yl=100-end+7}}
   else if(res==='PUNT'){const net=Math.round(rnd(36,48)+((me.p?me.p.o:66)-80)*.1);add(me.p,'pu',1);txt=pick(['Three and out','Stalls on third down','Drive dies','Third-down throw falls short']);if(plays>6&&txt==='Three and out')txt='Stalls on third down';yl=clamp(100-end-net,6,45);txt+=', punt'}
   else if(res==='INT'){const w=wpick(op.df,p=>Math.pow(p.o-55,1.6)*(p.p==='CB'?2:p.p==='S'?1.8:p.p==='LB'?.6:.12));add(w,'in',1);add(me.qb,'ix',1);txt=(w?last(w.n):'')+' intercepts '+(me.qb?last(me.qb.n):'');yl=clamp(100-end+ri(-4,20),4,88)}
   else if(res==='FUM'){const w=wpick(op.df,p=>p.o-55);txt=(c1?last(c1.n):'')+' fumbles, '+(w?last(w.n):'')+' recovers';yl=clamp(100-end,4,88)}
   else if(res==='DOWNS'){txt='Turned over on downs';yl=clamp(100-end,4,88)}
   else{txt=half===1&&clk+secs>=1800?'Half ends':'Clock runs out';yl=30}
   const cs=ot?0:clk;clk+=secs;if(ot)otd++;
   log.push({q,c:ot?'OT':G.clk(cs),i,f:clamp(start,1,99),e:end,r:kind,x:txt,n:plays+' plays, '+gain+' yds',s:[sc[0],sc[1]],wp:wp()});
   pos=1-pos;
  }
  if(log.length)log[log.length-1].wp=sc[1]>sc[0]?1:sc[1]<sc[0]?0:.5;
  G.book(S,box);const hurt=G.hurts(R,T);
  return{s:sc,log:opt.log?log:0,box:opt.log||opt.box?box:0,line:opt.log?line:0,hurt,ot};
 },
 // Adds a game's box score to the season stats
 book(S,box){for(const id in box){const p=S.p[id],b=box[id],s=p.s,z=k=>b[k]||0;if(p.p==='QB'){s[0]+=z('py');s[1]+=z('pt');s[2]+=z('ix');s[3]+=z('ry')}else if(p.p==='RB'){s[0]+=z('ry');s[1]+=z('rt')+z('ct');s[2]+=z('rv')}else if(p.p==='WR'||p.p==='TE'){s[0]+=z('re');s[1]+=z('rv');s[2]+=z('ct')}else if(p.p==='K'){s[0]+=z('fm');s[1]+=z('fa')}else if(p.p==='P')s[0]+=z('pu');else if(s.length>2){s[0]+=z('tk');s[1]=Math.round((s[1]+z('sk'))*10)/10;s[2]+=z('in')}}},
 hurts(R,T){const hurt=[];T.forEach(t=>POS.forEach(q=>{if(q==='K'||q==='P')return;G.st(R,t,q).forEach(p=>{if(Math.random()<(q==='QB'?.018:q==='RB'?.034:.026)){const w=pick([1,1,1,2,2,3,4,6,9,30]);hurt.push({p:p.i,t,w,n:pick(HURT)})}})}));return hurt},
 clk(s){const r=900-(s%900);const m=Math.floor(r/60),x=r%60;return m+':'+(x<10?'0':'')+x},
 edges(R,t,o){const A=(t,q)=>G.avg(R,t,q);return{run:(A(t,'IOL')*.5+A(t,'RB')*.3+A(t,'OT')*.2)-(A(o,'IDL')*.55+A(o,'LB')*.45),pass:(A(t,'QB')*.45+A(t,'WR')*.35+A(t,'OT')*.2)-(A(o,'CB')*.45+A(o,'S')*.25+A(o,'EDGE')*.3),xrun:(A(o,'IOL')*.5+A(o,'RB')*.3+A(o,'OT')*.2)-82,xpass:(A(o,'QB')*.5+A(o,'WR')*.35+A(o,'TE')*.15)-82,rush:A(t,'EDGE')*.6+A(t,'IDL')*.4-A(o,'OT')*.6-A(o,'IOL')*.4}},
 myGame(S){if(S.phase==='REG')return S.g.find(g=>g.w===S.week&&!g.s&&(g.a===S.team||g.h===S.team));if(S.phase==='PO')return S.po.g.find(g=>!g.s&&(g.a===S.team||g.h===S.team));return null},
 week(S,plan){
  const R=G.idx(S),po=S.phase==='PO',gs=po?S.po.g:S.g.filter(g=>g.w===S.week&&!g.s);let mine=null;const hurt=[];
  for(const g of gs){const m=g.a===S.team||g.h===S.team,r=m&&PB.live(S)?PB.close(S,R,plan):G.play(S,R,g.a,g.h,{log:m,plan:m?plan:0,po,neutral:po&&S.po.r===3,box:po&&S.po.r===3});if(po&&S.po.r===3)LF.box=r.box;g.s=r.s;if(r.ot)g.ot=1;hurt.push(...r.hurt);
   if(!po){const A=S.t[g.a],H=S.t[g.h];A.pf+=r.s[0];A.pa+=r.s[1];H.pf+=r.s[1];H.pa+=r.s[0];if(r.s[0]>r.s[1]){A.w++;H.l++}else if(r.s[0]<r.s[1]){H.w++;A.l++}else{A.d++;H.d++}}
   if(m){mine={g,...r,a:g.a,h:g.h,lab:po?S.po.names[S.po.r]:'Week '+S.week,rec0:0};const us=g.a===S.team?0:1,d=r.s[us]-r.s[1-us],op=us?g.a:g.h,u=G.unit(S,R,S.team),v=G.unit(S,R,op),e=1/(1+Math.exp(-((u.o+u.d)-(v.o+v.d))*.11));
    S.owner=clamp(S.owner+((d>0?1:d<0?0:.5)-e)*(po?7:3),0,100);
    G.say(S,(d>0?'Win':d<0?'Loss':'Tie')+' '+Math.max(...r.s)+'-'+Math.min(...r.s)+(us?' vs ':' at ')+TM[op].name+'.',d>0?2:3)}}
  for(const p of S.p)if(p.j&&p.j.w>0&&p.j.w<30){p.j.w--;if(!p.j.w)p.j=0}else if(p.j&&!p.j.w)p.j=0;
  for(const h of hurt){const p=S.p[h.p];p.j={n:h.n,w:h.w};if(h.t===S.team)G.say(S,p.n+' ('+p.p+') hurts his '+h.n.toLowerCase().replace('concussion','head')+', out '+(h.w>=30?'for the season':h.w+(h.w>1?' weeks':' week'))+'.',3)}
  if(S.inst.o>0)S.inst.o--;if(S.inst.d>0)S.inst.d--;
  if(!po){S.week++;if(S.week>S.wks)G.seed(S)}else G.nextRound(S);
  LF.week(S,mine);S.pg=0;S.last=mine;return mine;
 },
 cmp(S){return(a,b)=>{const A=S.t[a],B=S.t[b];return G.pct(B)-G.pct(A)||(B.pf-B.pa)-(A.pf-A.pa)}},
 seeds(S,conf){const c=G.cmp(S),ds=['East','North','South','West'].map(d=>TM.filter(t=>t.conf===conf&&t.div===d).map(t=>t.i).sort(c));const w=ds.map(d=>d[0]).sort(c),r=ds.flatMap(d=>d.slice(1)).sort(c);return w.concat(r)},
 seed(S){LF.regEnd(S);S.phase='PO';S.inb=[];S.dem=[];const n=S.year<2020?6:7,A=G.seeds(S,'AFC').slice(0,n),N=G.seeds(S,'NFC').slice(0,n);S.po={r:0,names:['Wild card','Divisional','Conference title','Super Bowl'],sd:{AFC:A,NFC:N},al:{AFC:A.slice(),NFC:N.slice()},g:[],h:[]};
  for(const s of [A,N])(n===7?[[1,6],[2,5],[3,4]]:[[2,5],[3,4]]).forEach(x=>S.po.g.push({a:s[x[1]],h:s[x[0]],s:0}));
  const m=[...A,...N].includes(S.team);const k=A.indexOf(S.team)+N.indexOf(S.team)+2;G.say(S,m?'Playoffs clinched as the No. '+k+' seed.':'Season over at '+G.rec(S,S.team)+'. No playoffs.',m?2:3)},
 nextRound(S){const P=S.po;P.h.push(P.g.map(g=>({...g,r:P.r})));const win=P.g.map(g=>g.s[0]>g.s[1]?g.a:g.h),out=P.g.map(g=>g.s[0]>g.s[1]?g.h:g.a);
  if(P.r===3){P.ch=win[0];P.ru=out[0];G.say(S,TM[win[0]].full+' win the Super Bowl.',win[0]===S.team?2:1);return G.endSeason(S)}
  for(const c of ['AFC','NFC'])P.al[c]=P.al[c].filter(t=>!out.includes(t));P.r++;P.g=[];
  if(P.r===3){P.g.push({a:P.al.AFC[0],h:P.al.NFC[0],s:0});return}
  for(const c of ['AFC','NFC']){const a=P.al[c];for(let i=0;i<a.length/2;i++)P.g.push({a:a[a.length-1-i],h:a[i],s:0})}},
 endSeason(S){
  const P=S.po,made=[...P.sd.AFC,...P.sd.NFC],c=G.cmp(S),out=TM.map(t=>t.i).filter(t=>!made.includes(t)).sort((a,b)=>c(b,a)),lose=[];
  P.h.forEach(r=>lose.push(...r.map(g=>g.s[0]>g.s[1]?g.h:g.a).sort((a,b)=>c(b,a))));const ord=out.concat(lose,[P.ch]);S.order=ord;
  S.picks.filter(p=>p.y===S.year+1).forEach(p=>p.n=(p.r-1)*32+ord.indexOf(p.o)+1);
  if(S.year===2026){const g=S.picks.find(p=>p.id==='2027-1-'+TI.GB),d=S.picks.find(p=>p.id==='2027-1-'+TI.DAL);if(g.t===TI.DAL&&d.t===TI.NYJ&&g.n<d.n){g.t=TI.NYJ;d.t=TI.DAL}}
  const mi=made.includes(S.team),x=S.t[S.team];let res=P.ch===S.team?'Champions':mi?'Lost in the '+P.names[P.h.findIndex(r=>r.some(g=>(g.a===S.team||g.h===S.team)&&(g.s[0]>g.s[1]?g.h:g.a)===S.team))].toLowerCase():'Missed playoffs';res=res.replace('super bowl','Super Bowl');
  LF.final(S,LF.box);LF.box=null;const rv=LF.review(S);S.owner=clamp(S.owner+(P.ch===S.team?30:0)+(S.rev?rv:mi?9:G.pct(x)<.35?-9:-3),0,100);S.lp=S.t.map(G.pct);
  S.hist.push({y:S.year,t:S.team,r:G.rec(S,S.team),x:res,c:P.ch});
  const f=TM.map(t=>t.i).sort((a,b)=>S.t[a].pf-S.t[b].pf),d=TM.map(t=>t.i).sort((a,b)=>S.t[b].pa-S.t[a].pa);
  S.t.forEach((t,i)=>{if(S.year>2026){t.oc.r=Math.round(t.oc.r*.6+(70+26*f.indexOf(i)/31)*.4);t.dc.r=Math.round(t.dc.r*.6+(70+26*d.indexOf(i)/31)*.4);t.hc.r=Math.round(t.hc.r*.75+(68+28*G.pct(t))*.25)}});
  S.phase='STAFF';S.wk=0;S.tagged=0;S.tries={};S.ctr={};S.walk={};G.cands(S);
  if(P.ch!==S.team&&S.hist.length>1&&(S.owner<12||S.gm>=2&&S.owner<30)){S.over=1;S.over2=(S.gm>=2?'Two years running you missed the owner\'s main goal. You were let go after':'The owner has seen enough. You were let go after')+' a '+G.rec(S,S.team)+' season.'}
  else LF.stage(S),G.say(S,'Black Monday. Coaching changes and trades are open.',1);
 },
 cands(S){const y=S.year,emp=n=>S.t.some(t=>t.hc.n===n||t.oc.n===n||t.dc.n===n);if(y<2026)for(const c of LG.coaches){const up=c[1]>y&&c[1]<=y+7,ex=c[2]<=y&&c[2]>=y-5&&c[1]<=y;if((!up&&!ex)||emp(c[0])||S.pool.some(p=>p.n===c[0]))continue;S.pool.push({n:c[0],job:ex?'Former HC, '+TM[c[5]].id:'Head coaching prospect',k:ex?'H':c[3],r:c[4],s:pick(Object.keys(c[3]==='O'?OSC:DSC))})}
  if(y>=2022&&y!==2026)for(const c of LG.staff26)if(!emp(c[0])&&!S.pool.some(p=>p.n===c[0]))S.pool.push({n:c[0],job:'Assistant or college coach',k:c[2],r:c[3],s:c[4]});
  S.t.forEach((t,i)=>{if(i===S.team)return;for(const k of ['oc','dc']){const c=t[k];if(c.r>=87&&!c.n.startsWith('Inc')&&!S.pool.some(p=>p.n===c.n))S.pool.push({n:c.n,job:(k==='oc'?'OC ':'DC ')+TM[i].id,k:k==='oc'?'O':'D',r:c.r-3,s:k==='oc'?t.os:t.ds})}});
  S.pool=S.pool.filter(p=>!S.t.some(t=>t.hc.n===p.n)&&!(S.t[S.team].oc.n===p.n||S.t[S.team].dc.n===p.n));S.pool.sort((a,b)=>b.r-a.r)},
 sitting(S,n){return S.t.findIndex(t=>t.oc.n===n||t.dc.n===n)},
 fire(S,k){const t=S.t[S.team],c=t[k];if(!c.n)return;if(!c.n.startsWith('Inc'))S.pool.push({n:c.n,job:'Former '+(k==='hc'?'HC':k==='oc'?'OC':'DC')+', '+TM[S.team].id,k:k==='hc'?'H':k==='oc'?'O':'D',r:c.r,s:k==='dc'?t.ds:t.os,me:1});t[k]={n:'',r:66};S.owner=clamp(S.owner-(k==='hc'?4:1.5),0,100);G.say(S,c.n+' is fired as '+(k==='hc'?'head coach':k==='oc'?'offensive coordinator':'defensive coordinator')+'.',3)},
 hire(S,k,n){const t=S.t[S.team],c=S.pool.find(p=>p.n===n);if(!c)return;const at=G.sitting(S,n);
  if(at>=0&&at!==S.team){const w=S.t[at].oc.n===n?'oc':'dc';const r=S.pool.filter(p=>p.n!==n&&p.k===(w==='oc'?'O':'D')&&G.sitting(S,p.n)<0&&!p.me)[ri(2,6)]||{n:'Interim staff',r:74};S.t[at][w]={n:r.n,r:r.r};S.pool=S.pool.filter(p=>p.n!==r.n)}
  t[k]={n:c.n,r:c.r};S.pool=S.pool.filter(p=>p.n!==n);
  const o=(k==='oc'||(k==='hc'&&c.k!=='D'))&&OSC[c.s]&&t.os!==c.s,d=(k==='dc'||(k==='hc'&&c.k==='D'))&&DSC[c.s]&&t.ds!==c.s;if(o){t.os=c.s;S.inst.o=6}if(d){t.ds=c.s;S.inst.d=6}
  G.say(S,c.n+' hired as '+(k==='hc'?'head coach':k==='oc'?'offensive coordinator':'defensive coordinator')+(o?', installing '+OSC[c.s][0]:d?', installing '+DSC[c.s][0]:'')+'.',2)},
 aiStaff(S){const w=TM.map(t=>t.i).filter(t=>t!==S.team&&S.t[t].hc.r<84).sort((a,b)=>G.pct(S.t[a])-G.pct(S.t[b])).slice(0,ri(4,6));
  for(const t of w){const c=S.pool.filter(p=>!p.me&&p.r<99).slice(0,9);if(!c.length)break;const x=pick(c),old=S.t[t].hc;const at=G.sitting(S,x.n);if(at>=0){const k=S.t[at].oc.n===x.n?'oc':'dc';const r=S.pool.filter(p=>p!==x&&p.k===(k==='oc'?'O':'D')&&G.sitting(S,p.n)<0)[ri(1,4)]||{n:'Interim staff',r:74};if(at!==S.team){S.t[at][k]={n:r.n,r:r.r};S.pool=S.pool.filter(p=>p!==r)}else continue}
   S.pool=S.pool.filter(p=>p!==x);S.pool.push({n:old.n,job:'Former HC, '+TM[t].id,k:'H',r:old.r,s:S.t[t].os});S.t[t].hc={n:x.n,r:x.r};if(OSC[x.s])S.t[t].os=x.s;else if(DSC[x.s])S.t[t].ds=x.s;G.say(S,TM[t].name+' fire '+old.n+' and hire '+x.n+'.',1)}},
 // ---- money
 mk(p){const e=p.p==='QB'?2:2.6;let v=TOP[p.p]*Math.pow(clamp((p.o-66)/33,0,1),e);const pk=(PEAK[p.p]||28)+1;if(p.a>pk)v*=Math.pow(p.p==='RB'?.78:.87,p.a-pk);return Math.max(minPay(p.x),Math.round(v*10*G.infl))},
 // What a player cares about, fixed per player: 0 money, 1 security, 2 winning
 cares(p){let h=0;for(const c of p.n)h=(h*31+c.charCodeAt(0))%997;return h%3},
 yrs(p){const y=p.a<27?4:p.a<30?3:p.a<33?2:1;return G.cares(p)===1&&p.a<33?Math.min(5,y+1):y},
 ask(S,p){const w=G.pct(S.t[S.team]),c=G.cares(p);let k=1.04-(w-.5)*(c===2?.36:c===0?.06:.16);
  if(p.t<0){if(S.phase==='FA')k*=1-.1*(S.wave-1);if(S.phase==='CAMP'||S.phase==='REG'||S.phase==='DRAFT')k*=.55}
  k*=1-clamp(p.g||0,-30,20)*.007+(p.t===S.team?clamp((60-LF.m(p))*.002,-.05,.1):0);return Math.max(minPay(p.x),Math.round(G.mk(p)*k))},
 // o: {s:'front'|'even'|'back', g:0|1|2} pay shape and guarantee level. Other teams use the default.
 deal(apy,y,o){const g=o?o.g:1,sh=o?o.s:'back',tot=apy*y,b=y>1?Math.round(tot*[.18,.32,.48][g]):0,pr=Math.round(b/y),rest=tot-b;
  const w=Array.from({length:y},(_,i)=>y===1?1:sh==='even'?1:sh==='front'?1.35-.7*i/(y-1):.55+.88*i/(y-1)),ws=w.reduce((a,x)=>a+x,0);
  return w.map((x,i)=>{const s=Math.max(minPay(5),Math.round(rest*x/ws));return[pr+s,pr,i===0?s:i===1?Math.round(s*[0,.5,1][g]):0]})},
 deadIf(p,ix){let pr=p.v||0,g=0;for(let i=ix;i<p.c.length;i++){pr+=p.c[i][1];g+=p.c[i][2]}return{pr,g,all:pr+g}},
 cut(S,p,quiet){const ix=G.ix(S),d=G.deadIf(p,ix),c=p.c[ix];const t=p.t;if(c){if(S.phase==='REG'||S.phase==='PO'){S.dead[t][0]+=c[1]+c[2];S.dead[t][1]+=Math.max(0,d.all-c[1]-c[2])}else S.dead[t][ix]+=d.all}
  if(t===S.team){LF.grudge(p,-9);delete p.m;if(p.o>=86)for(const q of S.p)if(q.t===t&&q.o>=85)LF.add(q,-2)}p.lt=t;p.t=-1;p.c=[];p.v=0;if(!quiet)G.say(S,p.n+' ('+p.p+') released. '+(d.all?$M(d.all)+' dead money.':'No dead money.'),3)},
 canRe(S,p){const ix=G.ix(S),n=p.c.length-ix;return n>=1&&p.rs!==S.year+ix&&p.c[ix][0]-p.c[ix][1]>30*G.infl},
 // Turns part of this year's salary into a bonus spread over five cap years. f: share of what can move, 0 to 1
 planRe(S,p,f){const ix=G.ix(S),n=Math.min(5,p.c.length-ix),b=Math.round((p.c[ix][0]-p.c[ix][1]-minPay(5))*.9*(f==null?1:f)),s=Math.round(b/5),c=p.c.map(x=>x.slice());
  c[ix][0]-=b;c[ix][2]=Math.max(0,c[ix][2]-b);for(let i=ix;i<ix+n;i++){c[i][0]+=s;c[i][1]+=s}return{c,v:(p.v||0)+s*(5-n),save:b-s,later:s,tail:s*(5-n)}},
 reSave(S,p,f){return G.planRe(S,p,f).save},
 restr(S,p,f){const r=G.planRe(S,p,f);p.c=r.c;p.v=r.v;p.rs=S.year+G.ix(S);return r},
 will(S,p,apy,y,o){if((p.g||0)<=-18&&p.t!==S.team)return .4;const a=G.ask(S,p),w=G.yrs(p),c=G.cares(p);return apy/a-(y===w?0:Math.abs(y-w)*(c===1&&y<w?.055:.03))+(p.t===S.team?.03:0)+(o?(o.g-1)*(c===1?.055:.035)+(o.s==='front'?.015:o.s==='back'?-.015:0):0)},
 // The contract a player would hold after signing: new years go after the ones he has
 planExt(S,p,apy,y,o){const ix=G.ix(S),d=G.deal(apy,y,o);let c=p.c.map(x=>x.slice()),v=p.v||0;while(c.length<ix)c.push([0,0,0]);
  if(c.length===ix){if(v){const n=Math.min(5,y),s=Math.round(v/n);for(let i=0;i<n;i++){d[i][0]+=s;d[i][1]+=s}v=0}return{c:c.concat(d),v}}
  const rem=c.length-ix,b=d.reduce((s,x)=>s+x[1],0),n=Math.min(5,rem+y),sh=Math.round(b/n);c=c.concat(d.map(x=>[x[0]-x[1],0,x[2]]));for(let i=ix;i<ix+n;i++){c[i][0]+=sh;c[i][1]+=sh}return{c,v}},
 // Cap room if one player's contract changed
 roomIf(S,p,x){return G.space({...S,p:S.p.map(q=>q===p?{...p,t:S.team,...x}:q)})},
 extend(S,p,apy,y,o){const s=G.will(S,p,apy,y,o);S.ctr=S.ctr||{};
  if(s<.985){if(s<.72)LF.grudge(p,-7),LF.add(p,-8);S.tries[p.i]=(S.tries[p.i]||0)+(s<.8?2:1);if(S.tries[p.i]>=4){delete S.ctr[p.i];return'walk'}const a=G.ask(S,p);S.ctr[p.i]={a:Math.ceil(apy+(.99-s)*a),y,s:o?o.s:'even',g:o?o.g:1};return'no'}
  const r=G.planExt(S,p,apy,y,o);p.c=r.c;p.v=r.v;LF.grudge(p,p.pr?10:4);delete p.pr;p.m=Math.max(LF.m(p),76);LF.drop(S,p.i);delete S.ctr[p.i];if(S.walk)delete S.walk[p.i];
  G.say(S,p.n+' ('+p.p+') signs for '+y+(y>1?' years, ':' year, ')+$M(apy)+' a year.',2);return'yes'},
 // ---- help: who is worth keeping, and how to get under the cap
 nextUp(S,p){const ix=G.ix(S);return S.p.filter(q=>q.t===S.team&&q.p===p.p&&q!==p&&q.c.length>ix+(ix?0:1)).sort((a,b)=>b.o-a.o)},
 advice(S,p){const L=G.nextUp(S,p),n=NEED[p.p],ab=L.filter(q=>q.o>=p.o).length,rep=L[n-1]?L[n-1].o:64,gap=p.o-rep,old=p.a>=(PEAK[p.p]||28)+3;
  if(ab>=n)return{k:'Let him walk',c:'',x:'Better players are already signed at '+p.p};
  if(p.p==='K'||p.p==='P')return{k:'Keep',c:'ok',x:'Cheap, and nobody else is signed'};
  if(old&&p.o<92)return{k:'One year only',c:'',x:'A starter, but he is '+p.a+' and fading'};
  if(gap>=8||p.o>=92)return{k:'Keep',c:'ok',x:'You drop from '+rt(p.o,p.p)+' to '+rt(rep,p.p)+' without him'};
  if(gap>=3)return{k:'Keep at his price',c:'ok',x:'Starter, but do not bid far past his ask'};
  return{k:'Let him walk',c:'',x:'Your next man rates '+rt(rep,p.p)}},
 reTip(S,p){const n=p.c.length-G.ix(S);if(p.a>=31&&p.p!=='QB')return{k:'Risky',c:'led',x:'He is '+p.a+', and the money lands as he fades'};if(n===1)return{k:'Costly later',c:'led',x:p.a<31?'Final year. Extend him first, then restructure':'Final year, so most of it hits after he is gone'};if(p.o>=88&&p.a<=29)return{k:'Good fit',c:'ok',x:'Young star you plan to keep'};return{k:'Fine',c:'',x:pl_(n)+' left to spread it over'}},
 // mode 'keep' leans on restructures, 'clean' leans on cuts. skip: {'r12':1,'c40':1}
 planCap(S,mode,room,skip){const T=S.team,ix=G.ix(S),X={...S,news:[],p:S.p.map(p=>p.t===T?{...p,c:p.c.map(c=>c.slice())}:p),dead:S.dead.map(d=>d.slice())},st=[];const from=G.space(S);
  for(let k=0;k<30;k++){const sp=G.space(X);if(sp>=room)break;const need=room-sp,L=X.p.filter(p=>p.t===T&&p.c[ix]),by={};L.forEach(p=>(by[p.p]=by[p.p]||[]).push(p));for(const q in by)by[q].sort((a,b)=>b.o-a.o);let b=null,bs=1e9;
   for(const th of [20,8]){if(b)break;for(const p of L){const n=p.c.length-ix;
    if(!skip['r'+p.i]&&G.canRe(X,p)){const v=G.reSave(X,p);if(v>th*G.infl){const c=v*.3*(1+(p.a>=31&&p.p!=='QB'?1.2:0)+(p.o<84?1:0)+(n===1?1.3:0))*(mode==='clean'?3:1)/Math.min(v,need*1.4);if(c<bs){bs=c;b={k:'r',p}}}}
    if(!skip['c'+p.i]&&by[p.p].length>NEED[p.p]){const v=p.c[ix][0]-G.deadIf(p,ix).all;if(v>th*G.infl){const r=by[p.p].indexOf(p),c=(G.mk(p)*(r<NEED[p.p]?1.7:.8)*(p.o>=90?2:1)+3)*(mode==='clean'?.8:1.7)/Math.min(v,need*1.4);if(c<bs){bs=c;b={k:'c',p}}}}}}
   if(!b)break;let x='';if(b.k==='r'){const r=G.restr(X,b.p);x=$M(r.later)+' a year for four more years'}else{const d=G.deadIf(b.p,ix).all;x=d?$M(d)+' dead money':'No dead money';G.cut(X,b.p,1)}
   st.push({k:b.k,i:b.p.i,save:G.space(X)-sp,x})}
  return{st,from,to:G.space(X),ok:G.space(X)>=room}},
 tag(S,p){const v=Math.max(Math.round(TOP[p.p]*7.2*G.infl),Math.round((p.c[0]?p.c[0][0]:0)*1.2));p.c=p.c.slice(0,1).concat([[v,0,v]]);S.tagged=p.i;LF.add(p,-14);LF.grudge(p,-3);G.say(S,'Franchise tag placed on '+p.n+' at '+$M(v)+'.',2)},
 tagCost(p){return Math.max(Math.round(TOP[p.p]*7.2*G.infl),Math.round((p.c[0]?p.c[0][0]:0)*1.2))},
 // ---- trades
 pv(S,p){const ix=G.ix(S),e=p.o+(p.a<26?(p.q-p.o)*.5:0),pk=PEAK[p.p]||28;let m=MULT[p.p]*Math.pow(clamp((e-66)/33,.04,1),4)*Math.pow(.84,Math.max(0,p.a-pk));const n=p.c.length-ix;if(n<=0)return 0;let c=0;for(let i=ix;i<p.c.length;i++)c+=p.c[i][0]-p.c[i][1];c/=n;const mk=G.mk(p);m*=1+.6*clamp((mk-c)/Math.max(mk,40),-1.3,.6);if(n===1)m*=.65;if(p.j&&p.j.w>8)m*=.8;return Math.max(0,Math.round(m))},
 slot(S,k){if(k.n)return k.n;const o=TM.map(t=>t.i).sort((a,b)=>G.pct(S.t[a])-G.pct(S.t[b]));const x=o.indexOf(k.o)+1;return(k.r-1)*32+(k.y===S.year+1&&S.phase==='REG'?x:Math.round(16+(x-16)*.4))},
 kv(S,k){const n=G.slot(S,k),v=2600*Math.exp(-.05*(n-1))+400*Math.exp(-.012*(n-1));const yo=k.y-G.nextDraft(S);return Math.round(v*(yo>0?.72:1))},
 nextDraft(S){return S.phase==='FA'||S.phase==='DRAFT'||(S.phase==='STAFF'||S.phase==='RESIGN')?(S.phase==='FA'||S.phase==='DRAFT'?S.year:S.year+1):S.year+1},
 kname(S,k){const n=k.n?' No. '+k.n:'';return k.y+' R'+k.r+(n||'')+(k.o!==k.t||(!k.n&&k.o!==k.t)?' ('+TM[k.o].id+')':'')},
 needOf(R,t,q){const a=G.avg(R,t,q);return clamp((88-a)/9,-.6,1.4)},
 open(S){return S.phase!=='PO'&&!(S.phase==='REG'&&S.week>G.deadline)},
 aval(S,R,t,x){if(x.y)return G.kv(S,x);const v=G.pv(S,x),n=G.needOf(R,t,x.p);return Math.round(v*(x.t===t?1.06:x.p==='QB'&&n<-.1?.5:.94+n*.12))},
 judge(S,R,t,mine,theirs){let g=0,w=0;mine.forEach(x=>g+=G.aval(S,R,t,x));theirs.forEach(x=>w+=G.aval(S,R,t,x));const ks=theirs.length-mine.length;if(ks>0)w+=ks*12;return{g,w,ok:theirs.length>0&&g>=w*1.03&&g>0,r:w?g/w:g?2:0}},
 tcap(S,mine,theirs,t){const ix=G.ix(S);const f=x=>x.y?0:x.c[ix]?x.c[ix][0]-x.c[ix][1]:0,s=a=>a.reduce((q,x)=>q+f(x),0);const acc=a=>a.reduce((q,x)=>q+(x.y?0:G.deadIf(x,ix).pr-(x.c[ix]?x.c[ix][1]:0)),0);return{me:G.space(S)+s(mine)-s(theirs)-acc(mine),it:G.space(S,t)+s(theirs)-s(mine)-acc(theirs)}},
 move(S,x,to){if(x.y){x.t=to;return}const ix=G.ix(S),d=G.deadIf(x,ix);if(S.phase==='REG'){S.dead[x.t][0]+=x.c[0][1];S.dead[x.t][1]+=d.pr-x.c[0][1]}else S.dead[x.t][ix]+=d.pr;for(const c of x.c){c[0]=Math.max(4,c[0]-c[1]);c[1]=0}x.v=0;x.t=to},
 trade(S,t,mine,theirs){mine.forEach(x=>{if(!x.y){const d=S.dem.find(d=>d.i===x.i);if(d)LF.drop(S,x.i);LF.grudge(x,d&&d.k==='out'?8:-2);delete x.m;if(!d&&x.o>=90)for(const q of S.p)if(q.t===S.team&&q.o>=85)LF.add(q,-3)}G.move(S,x,t)});theirs.forEach(x=>{if(!x.y)x.m=60});theirs.forEach(x=>G.move(S,x,S.team));const f=a=>a.map(x=>x.y?G.kname(S,x):x.n).join(', ');G.say(S,'Trade with '+TM[t].name+': '+f(theirs)+' for '+f(mine)+'.',2)},
 want(S,R,t,mine,theirs){const j=G.judge(S,R,t,mine,theirs),gap=j.w*1.04-j.g;if(gap<=0)return null;const ix=G.ix(S),A=S.picks.filter(k=>k.t===S.team&&!k.u&&!mine.includes(k)).concat(S.p.filter(p=>p.t===S.team&&p.c[ix]&&!mine.includes(p)&&p.p!=='K'&&p.p!=='P'));let b=null,bv=1e9;for(const x of A){const v=G.aval(S,R,t,x);if(v>=gap&&v<bv){b=x;bv=v}}return b},
 shop(S,R,p){const v=G.pv(S,p),o=[];const ts=TM.map(t=>t.i).filter(t=>t!==S.team).map(t=>({t,v:G.aval(S,R,t,p)*rnd(.86,1.02)})).sort((a,b)=>b.v-a.v).slice(0,9);
  for(const x of ts){if(o.length>=3)break;if(G.tcap(S,[p],[],x.t).it<0)continue;const K=S.picks.filter(k=>k.t===x.t&&!k.u).map(k=>({k,v:G.kv(S,k)})).sort((a,b)=>b.v-a.v);let left=x.v;const g=[];for(const k of K)if(k.v<=left*1.02&&g.length<3){g.push(k.k);left-=k.v}if(g.length&&x.v-left>x.v*.55)o.push({t:x.t,g})}return o},
 // ---- offseason
 aiCap(S,t,room){const ix=G.ix(S);let n=0;while(G.space(S,t)<room&&n++<40){const L=S.p.filter(p=>p.t===t&&p.c[ix]);const r=L.filter(p=>G.canRe(S,p)&&p.o>=80).sort((a,b)=>G.reSave(S,b)-G.reSave(S,a))[0];if(r&&G.reSave(S,r)>25*G.infl){G.restr(S,r);continue}const c=L.filter(p=>p.c.length>ix).map(p=>({p,s:p.c[ix][0]-G.deadIf(p,ix).all})).filter(x=>x.s>8).sort((a,b)=>(b.s-G.mk(b.p)*.9)-(a.s-G.mk(a.p)*.9))[0];if(!c||(c.s<G.mk(c.p)*.9&&G.space(S,t)>=0))break;if(c.p.o>=86)G.say(S,TM[t].name+' cut '+c.p.n+' ('+c.p.p+') to get under the cap.',1);G.cut(S,c.p,1)}},
 newYear(S){
  LF.due(S);
  TM.forEach(t=>{if(t.i===S.team)return;const L=S.p.filter(p=>p.t===t.i&&p.c.length===1).sort((a,b)=>b.o-a.o);for(const p of L){const m=G.mk(p),star=p.a<34&&(p.o>=95||(p.p==='QB'&&p.o>=88));if(star&&G.space(S,t.i)<m*.8)G.aiCap(S,t.i,m*.8);if(Math.random()<(p.o>=95||(p.p==='QB'&&p.o>=88)?.95:p.o>=90?.85:p.o>=78?.6:.35)&&(star||G.space(S,t.i)>m*.8)){p.c=p.c.concat(G.deal(Math.round(m*rnd(.94,1.05)),G.yrs(p)))}}G.aiCap(S,t.i,110*G.infl)});
  S.year++;era(S.year);S.phase='FA';S.wave=1;S.offers={};S.dead=S.dead.map(d=>[d[1],0]);S.fresh=[];
  for(const p of S.p){if(p.t===-2)continue;
   if(p.t>=0){p.c.shift();if(!p.c.length){S.dead[p.t][0]+=p.v||0;p.v=0;p.lt=p.t;p.t=-1}}
   p.a++;p.x++;p.j=0;const pk=PEAK[p.p]||28,dv=p.t>=0?(S.t[p.t].hc.r-80)*.03:0;let d;if(p.a<=25)d=(p.q-p.o)*rnd(.15,.5)+gauss()*1.4+dv;else if(p.a<=pk)d=gauss()*1.7+.2+dv;else d=-(p.a-pk)*rnd(.25,.75)+gauss()*1.5+dv;p.po=p.o;p.o=clamp(Math.round((p.o+d)*10)/10,66,99);p.q=Math.max(p.o,p.a<=25?p.q:p.o);
   if((p.a>=35&&p.p!=='K'&&p.p!=='P'&&Math.random()<(p.a-33)*.14+(p.o<80?.25:0))||(p.a>=32&&p.t<0&&p.o<74&&Math.random()<.6)||(p.a>=43)){if(p.o>=84||p.t===S.team)G.say(S,p.n+' ('+p.p+') retires.',1);LF.retire(S,p);p.t=-2;p.c=[];p.k=0;p.s=[]}
   else if(p.t<0&&p.o<70&&Math.random()<.45){p.t=-2;p.c=[]}}
  for(const p of S.p)if(p.t>=-1)LF.swing(S,p);
  for(const q of POS)S.p.filter(p=>p.p===q&&p.t!==-2).sort((x,y)=>y.o-x.o).slice(1,25).forEach((p,i)=>{p.o=Math.min(p.o,Math.round((98.7-.12*i)*100)/100)});
  G.addPicks(S,S.year+2);S.picks=S.picks.filter(p=>p.y>=S.year);
  TM.forEach(t=>{if(t.i!==S.team)G.aiCap(S,t.i,70*G.infl)});
  LF.turn(S);LF.stage(S);G.say(S,'The '+S.year+' league year opens. Cap: '+$M(capOf(S.year))+'.',1);
 },
 fas(S){return S.p.filter(p=>p.t===-1).sort((a,b)=>b.o-a.o||a.a-b.a)},
 wave(S){
  const R=G.idx(S),L=G.fas(S).slice(0,[0,80,110,150,220][S.wave]),out=[],sp=TM.map(t=>G.space(S,t.i)),ct=TM.map(()=>0),mx=[0,2,3,4,9][S.wave];
  for(const p of L){const base=Math.max(minPay(3),Math.round(G.mk(p)*(1-.1*(S.wave-1)))),of=S.offers[p.i];let b=null;const wait=!of&&S.wave<4&&Math.random()<.4;
   for(const t of TM){if(wait)break;if(t.i===S.team||ct[t.i]>=mx)continue;const ls=G.st(R,t.i,p.p,NEED[p.p]),lo=ls[NEED[p.p]-1]?ls[NEED[p.p]-1].o:62,dp=R[t.i][p.p].length;if(p.o<lo+1&&!(dp<MIN[p.p]))continue;if(sp[t.i]<base*.75+15)continue;const s=rnd(.72,.99)+clamp((p.o-lo)*.01,0,.09)+(p.lt===t.i?.03:0);if(!b||s>b.s)b={t:t.i,s}}
   if(b&&b.s<.84)b=null;
   let me=0;if(of){me=G.will(S,p,of.a,of.y,of)+.01}
   if(of&&me<.72)LF.grudge(p,-7);if(of&&me>=.93-.03*(S.wave-1)&&(!b||me>=b.s)){p.c=G.deal(of.a,of.y,of);p.t=S.team;p.v=0;R[S.team][p.p].push(p);out.push({p:p.i,ok:1,x:of.y+' yr, '+$M(of.a)+' a year'});G.say(S,'Signed '+p.n+' ('+p.p+'), '+of.y+(of.y>1?' years, ':' year, ')+$M(of.a)+' a year.',2)}
   else if(b){const y=G.yrs(p),a=Math.round(base*b.s);p.c=G.deal(a,y);p.v=0;p.t=b.t;sp[b.t]-=p.c[0][0];ct[b.t]++;R[b.t][p.p].push(p);R[b.t][p.p].sort((x,z)=>z.o-x.o);if(of)out.push({p:p.i,ok:0,x:'took '+$M(a)+' a year from '+TM[b.t].name});if(p.o>=90||of)G.say(S,p.n+' ('+p.p+') signs with '+TM[b.t].name+', '+$M(a)+' a year.',of?3:1)}
   else if(of)out.push({p:p.i,ok:0,x:'turned your offer down and is still available'})}
  S.offers={};S.wave++;S.out=out;S.inb.forEach(o=>o.w--);LF.clean(S);if(S.wave<=4&&Math.random()<.6)LF.ring(S,G.idx(S),1);if(S.wave>4)G.startDraft(S);
 },
 startDraft(S){S.phase='DRAFT';S.dt=[];S.inb=[];S.dr=S.picks.filter(p=>p.y===S.year).sort((a,b)=>a.n-b.n).map(p=>p.id);S.cur=0;S.dl=[];G.say(S,'The '+S.year+' draft is open. '+TM[G.pk(S).t].name+' are on the clock.',1)},
 pk(S){return S.picks.find(p=>p.id===S.dr[S.cur])},
 // Your own picks, made for you: 'need' weighs your roster, 'best' takes the top of the board
 rank(S,R,style){const T=S.team,n={};S.dl.forEach(d=>{if(d.t===T){const q=S.p[d.p].p;n[q]=(n[q]||0)+1}});const k=G.pk(S),w=style==='best'?2.5:k.n<40?9:15;return S.cls.filter(c=>!c.gone).slice(0,style==='best'?10:26).map(c=>{const nd=G.needOf(R,T,c.p)-(n[c.p]||0)*(c.p==='QB'?2:.7);let s=-c.rk*(k.n<40?1:.5)+nd*w;if((c.p==='QB'||c.p==='K'||c.p==='P')&&(n[c.p]||G.avg(R,T,c.p)>=86))s-=45;return{c,s,nd}}).sort((a,b)=>b.s-a.s)},
 autoPick(S,R,style){const c=G.rank(S,R,style)[0].c;G.take(S,G.pk(S),c,R);return c},
 aiPick(S,R){const up=LF.tradeUp(S,R);if(up)return G.take(S,G.pk(S),up,R);const k=G.pk(S),av=S.cls.filter(c=>!c.gone).slice(0,14);let b=null,bs=-1e9;for(const c of av){const nd=G.needOf(R,k.t,c.p);let s=-c.rk*(k.n<40?1:.45)+nd*(k.n<40?7:12)+gauss()*3;if(c.p==='QB'&&G.avg(R,k.t,'QB')>=88)s-=45;if(s>bs){bs=s;b=c}}G.take(S,k,b,R)},
 take(S,k,c,R){c.gone=1;const n=k.n,apy=Math.max(minPay(0),Math.round((105*Math.exp(-.045*(n-1))+14*Math.exp(-.006*(n-1)))*G.infl)),d=[0,1,2,3].map(i=>{const v=Math.round(apy*(.76+.16*i)),pr=Math.round(apy*(n<=32?.5:.2));return[Math.max(v,pr+8),pr,n<=32?Math.max(0,v-pr):i===0?4:0]});
  const p={i:S.p.length,n:c.n,p:c.p,t:k.t,a:c.a,o:c.o,q:c.q,x:0,k:0,s:G.zero(c.p),j:0,c:d,v:0,dr:n,dy:S.year,sc:c.sc,sv:k.t===S.team?c.sct||0:0,real:c.rl||0};S.p.push(p);k.u=1;S.dl.push({n,t:k.t,p:p.i,c:c.i,mine:k.t===S.team});if(R)R[k.t][c.p].push(p);if(k.t===S.team)G.say(S,'Drafted '+c.n+' ('+c.p+', '+c.sc+') at No. '+n+'.',2);S.cur++;if(S.cur>=S.dr.length)G.endDraft(S)},
 endDraft(S){for(const c of S.cls.filter(c=>!c.gone).slice(0,60))S.p.push({i:S.p.length,n:c.n,p:c.p,t:-1,a:c.a,o:c.o,q:c.q,x:0,k:0,s:G.zero(c.p),j:0,c:[],v:0,dy:S.year,sc:c.sc});S.phase='CAMP';S.picks=S.picks.filter(p=>p.y>S.year);S.cls=G.makeClass(S.year+1,S.real);S.scout=24;S.inb=[];G.say(S,'Camp opens. Get to 53 players and under the cap.',1)},
 zero(q){return q==='QB'?[0,0,0,0]:q==='OT'||q==='IOL'?[0]:q==='K'?[0,0]:q==='P'?[0]:[0,0,0]},
 downs(S,R){const k=G.pk(S);if(!k||k.t!==S.team)return[];const v=G.kv(S,k),o=[];for(let i=S.cur+2;i<Math.min(S.dr.length,S.cur+18)&&o.length<2;i++){const x=S.picks.find(p=>p.id===S.dr[i]);if(x.t===S.team||o.some(y=>y.t===x.t))continue;const g=[x];let s=G.kv(S,x);for(const e of S.picks.filter(p=>p.t===x.t&&!p.u&&p!==x).map(p=>({p,v:G.kv(S,p)})).sort((a,b)=>b.v-a.v)){if(s<v*1.05&&s+e.v<v*1.3&&g.length<3){g.push(e.p);s+=e.v}}if(s>=v*.97&&g.length>1)o.push({t:x.t,g});i+=3}return o},
 fill(S,t,R){for(const q of POS){let n=S.p.filter(p=>p.t===t&&p.p===q).length;while(n<MIN[q]){const f=S.p.filter(p=>p.t===-1&&p.p===q).sort((a,b)=>b.o-a.o)[0]||G.gen(S,q);f.t=t;f.c=[[minPay(f.x),0,0]];f.v=0;n++}}
  let L=S.p.filter(p=>p.t===t);while(L.length<53){const f=S.p.filter(p=>p.t===-1&&p.p!=='K'&&p.p!=='P'&&p.p!=='QB').sort((a,b)=>b.o-a.o)[0]||G.gen(S,'LB');f.t=t;f.c=[[minPay(f.x),0,0]];f.v=0;L.push(f)}},
 gen(S,q){const f=pick(['Jared','Corey','Damon','Reggie','Travis','Kyle','Brandon','Myles']),l=pick(['Hollis','Barrow','Tate','Winslow','Mackey','Rowe','Sharpe','Odom','Finch','Beasley']);const p={i:S.p.length,n:f+' '+l,p:q,t:-1,a:ri(23,27),o:ri(66,70),q:71,x:2,k:0,s:G.zero(q),j:0,c:[],v:0};S.p.push(p);return p},
 trim(S,t){let L=S.p.filter(p=>p.t===t),n={};L.forEach(p=>n[p.p]=(n[p.p]||0)+1);const ix=G.ix(S);L=L.map(p=>({p,s:p.o+(p.a<25?(p.q-p.o)*.5:0)+(p.dy===S.year&&p.dr?6:0)+Math.max(0,G.deadIf(p,ix).all-(p.c[ix]?p.c[ix][0]:0))/20})).sort((a,b)=>a.s-b.s);let c=L.length;const out=[],lim=53-POS.reduce((s,q)=>s+Math.max(0,MIN[q]-(n[q]||0)),0);for(const x of L.filter(x=>n[x.p.p]>MIN[x.p.p]+3).slice(0,Math.max(0,c-lim))){if(c<=lim)break;if(n[x.p.p]<=MIN[x.p.p]+3)continue;n[x.p.p]--;c--;x.z=1;out.push(x.p)}for(const x of L){if(x.z)continue;if(c<=lim)break;if(n[x.p.p]<=MIN[x.p.p])continue;n[x.p.p]--;c--;out.push(x.p)}return out},
 startSeason(S){TM.forEach(t=>{if(t.i!==S.team){G.trim(S,t.i).forEach(p=>G.cut(S,p,1));G.fill(S,t.i);G.aiCap(S,t.i,0);G.fill(S,t.i)}});
  S.phase='REG';S.week=1;S.po=null;S.last=null;S.inst.o=Math.min(S.inst.o,6);S.g=LG.games[S.year]?LG.games[S.year].map(g=>({w:g[0],a:g[1],h:g[2],s:0})):S.g.map(g=>({w:g.w,a:g.h,h:g.a,s:0}));S.wks=Math.max(...S.g.map(g=>g.w));S.t.forEach(t=>{t.w=t.l=t.d=t.pf=t.pa=0});for(const p of S.p){p.s=G.zero(p.p);p.k=0;p.j=0}G.say(S,'The '+S.year+' season kicks off.',1)},
 count(S,t){return S.p.filter(p=>p.t===t&&!(p.j&&p.j.w>=4&&S.phase!=='CAMP')).length},
 block(S){
  if(S.phase==='STAFF'){const t=S.t[S.team];if(!t.hc.n)return'Hire a head coach first';if(!t.oc.n)return'Hire an offensive coordinator first';if(!t.dc.n)return'Hire a defensive coordinator first'}
  if(S.phase==='RESIGN'&&G.space(S)<0)return'Clear '+$M(-G.space(S))+' to get under the '+(S.year+1)+' cap';
  if(S.phase==='CAMP'){const n=S.p.filter(p=>p.t===S.team).length;if(n>53)return'Cut '+(n-53)+' more to reach 53';if(G.space(S)<0)return'Clear '+$M(-G.space(S))+' of cap';for(const q of POS){if(S.p.filter(p=>p.t===S.team&&p.p===q).length<NEED[q])return'Sign a '+q+' first'}if(n<46)return'Sign at least '+(46-n)+' more players'}
  return''},
 next(S,plan){
  if(S.phase==='REG'||S.phase==='PO')return G.week(S,plan);
  if(S.phase==='STAFF'){G.aiStaff(S);S.phase='RESIGN';LF.stage(S);G.say(S,'Expiring contracts are on your desk.',1)}
  else if(S.phase==='RESIGN')G.newYear(S);
  else if(S.phase==='FA')G.wave(S);
  else if(S.phase==='CAMP')G.startSeason(S);
  return null},
 // Trades close once this week is played
 deadline:9,
 // Plays games until the given week is next up (or, with no week, until the regular season ends)
 toWeek(S,w,plan){while(S.phase==='REG'&&(!w||S.week<w))G.week(S,plan);S.last=null},
 toOff(S){let n=0;while((S.phase==='REG'||S.phase==='PO')&&n++<40)G.week(S);S.last=null},
};
