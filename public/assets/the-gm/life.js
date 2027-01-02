// The league outside your office: other teams call and deal, players have moods and long memories,
// seasons leave awards and records behind, and the owner wants things. All of it is plain data on S, so it saves.
const hx=(n,s)=>{let h=s||7;for(const c of n)h=(h*31+c.charCodeAt(0))%9973;return h/9972*2-1};
const REC={py:['Passing yards',p=>p.p==='QB'?p.s[0]:0],pt:['Passing touchdowns',p=>p.p==='QB'?p.s[1]:0],ry:['Rushing yards',p=>p.p==='RB'?p.s[0]:0],rv:['Receiving yards',p=>p.p==='WR'||p.p==='TE'?p.s[1]:0],sk:['Sacks',p=>['EDGE','IDL','LB'].includes(p.p)?p.s[1]:0],in:['Interceptions',p=>['CB','S','LB'].includes(p.p)?p.s[2]:0]};
const AP={QB:1,RB:1,WR:3,TE:1,OT:2,IOL:3,EDGE:2,IDL:2,LB:2,CB:2,S:2,K:1,P:1};
const LF={
 // Fills in whatever an older save is missing
 up(S){if(S.life)return S;S.life=1;S.inb=[];S.dem=[];S.aw=[];S.hof=[];S.ring=[];S.rq=[];S.rct={};S.gm=0;S.rev=null;S.own=ri(0,2);S.dt=[];S.inbn=1;
  const g=S.start.y>=2026||S.start.y===2025&&S.start.mode==='off';S.rcd={py:[5477,'Peyton Manning','DEN',2013],pt:[55,'Peyton Manning','DEN',2013],ry:[2105,'Eric Dickerson','LAR',1984],rv:[1964,'Calvin Johnson','DET',2012],sk:g?[23,'Myles Garrett','CLE',2025]:[22.5,'Michael Strahan','NYG',2001],in:[14,'Dick "Night Train" Lane','LAR',1952]};
  for(const p of S.p){const r=rt(p.o,p.p);p.e8=r>=90?Math.min(p.x,9)*.6:r>=86?Math.min(p.x,9)*.25:0}
  S.goals=S.phase==='REG'&&S.week<=6||S.phase==='CAMP'||S.phase==='DRAFT'||S.phase==='FA'?LF.mkGoals(S):[];return S},
 // ---- trade offers coming in
 val:(S,x)=>x.y?G.kv(S,x):G.pv(S,x),
 pack(S,from,v,cap){const K=S.picks.filter(k=>k.t===from&&!k.u).map(k=>({k,v:G.kv(S,k)})).sort((a,b)=>b.v-a.v),g=[];let left=v;for(const k of K)if(k.v<=left*1.04&&g.length<(cap||3)){g.push(k.k);left-=k.v}return{g,v:v-left}},
 key:x=>x.y?x.id:x.i,
 get:(S,k)=>typeof k==='number'?S.p[k]:S.picks.find(p=>p.id===k),
 good(S,o){const ix=G.ix(S),f=(k,t)=>{const x=LF.get(S,k);return x&&x.t===t&&(x.y?!x.u:x.c.length>ix)};return o.give.every(k=>f(k,o.t))&&o.want.every(k=>f(k,S.team))},
 clean(S){S.inb=S.inb.filter(o=>o.w>0&&LF.good(S,o))},
 // Someone wants a player of yours
 buy(S,R,only){const ix=G.ix(S),T=S.team,me=G.pct(S.t[T]),out=i=>S.dem.some(d=>d.i===i&&d.k==='out');
  const L=only?[only]:S.p.filter(p=>p.t===T&&p.c[ix]&&p.c.length>ix&&p.p!=='K'&&p.p!=='P'&&!p.dr_&&G.pv(S,p)>110&&(p.p!=='QB'||G.st(R,T,'QB',2).length>1&&R[T].QB[0]!==p||out(p.i))&&!S.inb.some(o=>o.want.includes(p.i)));if(!L.length)return null;
  const p=only||wpick(L,p=>(out(p.i)?14:1)*(p.a>=28&&me<.5?2:1)*(p.c.length-ix===1?1.5:1)*(R[T][p.p].indexOf(p)>=NEED[p.p]?2:1));
  const c=TM.map(t=>t.i).filter(t=>t!==T&&G.needOf(R,t,p.p)>(only?-.3:.25)&&G.tcap(S,[p],[],t).it>=0&&(p.a<28||S.phase!=='REG'||G.pct(S.t[t])>=.45)).map(t=>({t,v:G.needOf(R,t,p.p)+rnd(0,.7)})).sort((a,b)=>b.v-a.v)[0];if(!c)return null;
  const v=G.aval(S,R,c.t,p)*rnd(.82,1.1),k=LF.pack(S,c.t,v);if(!k.g.length||k.v<v*.58)return null;const a=G.avg(R,c.t,p.p),t=S.t[c.t],hurt=R[c.t][p.p].some(q=>!G.up(q)&&q.o>=82);
  return{t:c.t,give:k.g.map(LF.key),want:[p.i],w:S.phase==='REG'?2:1,x:(hurt?'They lost a starter at '+p.p+' and need help now.':S.phase==='REG'&&G.pct(t)>=.6?'They are '+G.rec(S,c.t)+' and think '+last(p.n)+' puts them over the top.':'They rate '+rt(a,p.p)+' at '+p.p+' and see '+last(p.n)+' as the fix.')+(out(p.i)?' They know he wants out.':'')}},
 // A losing team shops you one of theirs
 sell(S,R){const ix=G.ix(S),T=S.team,nd=POS.slice(0,11).map(q=>({q,v:G.needOf(R,T,q)})).filter(x=>x.v>.3).sort((a,b)=>b.v-a.v).slice(0,4);if(!nd.length)return null;const q=pick(nd).q,lo=G.avg(R,T,q);
  const L=S.p.filter(p=>p.p===q&&p.t>=0&&p.t!==T&&p.c[ix]&&p.c.length>ix&&p.o>=Math.max(80,lo+4)&&p.a>=25&&(S.phase!=='REG'||G.pct(S.t[p.t])<=.48)&&!S.inb.some(o=>o.give.includes(p.i))&&R[p.t][q].length>NEED[q]-(S.phase==='REG'?0:1));if(!L.length)return null;
  const p=wpick(L,p=>p.a),v=G.pv(S,p)*rnd(.92,1.14),k=LF.pack(S,T,v);if(!k.g.length||k.v<v*.72||G.tcap(S,k.g,[p],p.t).me<0)return null;
  return{t:p.t,give:[p.i],want:k.g.map(LF.key),w:S.phase==='REG'?2:1,x:(S.phase==='REG'?'They are '+G.rec(S,p.t)+' and selling.':'They want to get younger.')+' You rate '+rt(lo,q)+' at '+q+' now.'}},
 ring(S,R,n){for(let i=0;i<n;i++){if(S.inb.length>=4)return;const o=Math.random()<.6?LF.buy(S,R):LF.sell(S,R)||LF.buy(S,R);if(!o)continue;o.id='o'+S.inbn++;S.inb.push(o)}},
 // ---- rivals deal with each other
 rival(S,R){const ix=G.ix(S),T=S.team,reg=S.phase==='REG';
  const L=S.p.filter(p=>p.t>=0&&p.t!==T&&p.c[ix]&&p.c.length>ix&&p.o>=85&&p.a>=25&&p.p!=='K'&&p.p!=='P'&&(p.p!=='QB'||!reg&&R[p.t].QB.length>1&&R[p.t].QB[1].o>=84)&&G.pct(S.t[p.t])<(reg?.43:.55)&&G.pv(S,p)>150);if(!L.length)return 0;
  const p=wpick(L,p=>(p.a>=28?2:1)*(p.c.length-ix===1?2:1)),c=TM.map(t=>t.i).filter(t=>t!==T&&t!==p.t&&G.needOf(R,t,p.p)>.2&&(!reg||G.pct(S.t[t])>=.5)&&G.tcap(S,[p],[],t).it>=0&&G.avg(R,t,p.p)<p.o-3).map(t=>({t,v:G.needOf(R,t,p.p)+rnd(0,.6)})).sort((a,b)=>b.v-a.v)[0];if(!c)return 0;
  const k=LF.pack(S,c.t,G.aval(S,R,c.t,p)*rnd(.85,1.05),2);if(!k.g.length)return 0;const f=p.t;G.move(S,p,c.t);k.g.forEach(x=>G.move(S,x,f));G.say(S,TM[c.t].name+' trade '+k.g.map(x=>'a '+x.y+' round '+x.r+' pick').join(' and ')+' to '+TM[f].name+' for '+p.n+' ('+p.p+').',1);
  R[f][p.p]=R[f][p.p].filter(q=>q!==p);R[c.t][p.p].push(p);R[c.t][p.p].sort((a,b)=>b.o-a.o);return 1},
 // A team jumps up the board for a player it cannot wait on
 tradeUp(S,R){const k=G.pk(S);if(k.t===S.team||k.n>70)return;const c=S.cls.filter(c=>!c.gone).slice(0,4),qb=c.find(x=>x.p==='QB'&&x.rk<=k.n+6),t=qb||c[0];if(!t||Math.random()>(qb&&k.n<=20?.22:k.n<=32?.09:.05))return;
  for(let i=S.cur+2;i<Math.min(S.dr.length,S.cur+15);i++){const x=S.picks.find(p=>p.id===S.dr[i]);if(x.t===S.team||x.t===k.t)continue;const a=G.avg(R,x.t,t.p);if(t.p==='QB'?a>=85:G.needOf(R,x.t,t.p)<.55)continue;
   const gap=(G.kv(S,k)-G.kv(S,x))*rnd(.98,1.15),ex=LF.pack({...S,picks:S.picks.filter(p=>p!==x)},x.t,gap,3);if(ex.v<gap*.9)continue;const up=x.t,dn=k.t;k.t=up;x.t=dn;ex.g.forEach(e=>e.t=dn);
   const near=S.dr.slice(S.cur+1,S.cur+5).some(id=>S.picks.find(p=>p.id===id).t===S.team),hit=near&&G.needOf(R,S.team,t.p)>.3,tx=TM[up].name+' trade up with '+TM[dn].name+' to No. '+k.n+' and take '+t.n+' ('+t.p+')'+(hit?', right in front of you':'')+'.';S.dt.unshift({x:tx,h:hit?1:0});if(S.dt.length>6)S.dt.length=6;if(k.n<=32||hit)G.say(S,tx,hit?3:1);return t}},
 // ---- moods. 0 to 100, 60 is content. Only your own roster keeps one
 m:p=>p.m==null?60:p.m,
 add(p,d){p.m=clamp(LF.m(p)+d,0,100)},
 grudge(p,d){p.g=clamp((p.g||0)+d,-40,25)},
 chem(S,R){let s=0,n=0;for(const q of POS.slice(0,11))for(const p of G.st(R,S.team,q)){s+=LF.m(p);n++}return n?clamp((s/n-55)*.045,-1.5,.9):0},
 word:m=>m>=78?'Thrilled':m>=55?'Happy':m>=40?'Restless':m>=25?'Unhappy':'Wants out',
 why(S,R,p){const ix=G.ix(S),L=R[S.team][p.p].filter(G.up),s=L.slice(0,NEED[p.p]),sit=G.up(p)&&!s.includes(p)&&p.p!=='K'&&p.p!=='P',w=[];
  if(sit&&s.some(q=>q.o<p.o-1))w.push(['role',6]);else if(sit&&p.x>=4&&p.o>=85)w.push(['role',2.2]);
  if(S.phase==='REG'&&p.c.length===1&&p.o>=88&&p.a<=31&&p.pr!==S.year)w.push(['pay',G.cares(p)===1?4.6:3.6]);
  else if(p.c.length>1&&p.o>=93&&p.x>=3&&p.a<=30&&(p.c.reduce((a,c)=>a+c[0]-c[1],0)/p.c.length+p.c[0][1])<G.mk(p)*.42&&p.pr!==S.year)w.push(['pay',2.6]);
  const t=S.t[S.team],n=t.w+t.l+t.d;if(n>=5&&G.pct(t)<.36&&p.o>=90)w.push(['out',G.cares(p)===2?4:1.8]);return w.sort((a,b)=>b[1]-a[1])},
 moods(S,R,won){const T=S.team;for(const p of S.p)if(p.t===T&&p.o>=78){const w=LF.why(S,R,p);let d=won==null?0:won?1.1:-1.3;if(G.cares(p)===2)d*=1.6;for(const x of w)d-=x[1];LF.add(p,d+(60-LF.m(p))*.05)}
  for(const d of S.dem.slice()){const p=S.p[d.i];if(!p||p.t!==T){LF.drop(S,d.i);continue}if(d.k==='role'&&G.st(R,T,p.p).includes(p)||d.k==='pay'&&p.c.length>2){LF.drop(S,d.i);LF.add(p,20);continue}
   if(--d.w>0)continue;LF.drop(S,d.i);LF.add(p,-10);if(d.k!=='out'&&Math.random()<.55)LF.ask(S,p,'out');else{p.dq=S.year;LF.grudge(p,-6);G.say(S,last(p.n)+' never heard back from you. He has stopped asking, and he will remember it.',3)}}
  if(S.dem.length<2&&S.week>=3){const L=S.p.filter(p=>p.t===T&&p.o>=82&&LF.m(p)<36&&p.dq!==S.year&&!S.dem.some(d=>d.i===p.i)).sort((a,b)=>b.o-a.o);if(L.length&&Math.random()<.65){const p=L[0],w=LF.why(S,R,p)[0];if(w)LF.ask(S,p,w[0])}}},
 ask(S,p,k){S.dem.push({i:p.i,k,w:3});G.say(S,p.n+' ('+p.p+') '+({pay:'wants a new contract.',role:'wants to start.',out:'asks for a trade.'})[k],3)},
 drop(S,i){S.dem=S.dem.filter(d=>d.i!==i)},
 // What you tell him
 answer(S,i,a){const p=S.p[i],n=last(p.n),t=S.t[S.team];if(a==='prom'){p.pr=S.year;LF.add(p,24);LF.drop(S,i);return n+' will wait. He expects a new deal before free agency opens.'}
  if(a==='no'){LF.add(p,-16);LF.grudge(p,-4);LF.drop(S,i);if(Math.random()<.5){LF.ask(S,p,'out');return n+' did not take that well. Now he wants a trade.'}p.dq=S.year;return n+' will play it out, and he is not happy.'}
  if(a==='start'){const L=S.p.filter(q=>q.t===S.team&&q.p===p.p).sort((x,y)=>y.o-x.o),d=S.depth[p.p]||L.map(q=>q.i);S.depth[p.p]=[i].concat(d.filter(x=>x!==i));LF.add(p,30);LF.drop(S,i);return n+' is a starter.'}
  if(a==='earn'){LF.drop(S,i);if(Math.random()<.45+(t.hc.r-80)*.012){LF.add(p,18);p.dq=S.year;return n+' takes it as a challenge.'}LF.add(p,-8);LF.ask(S,p,'out');return n+' has heard that before. He wants a trade.'}
  if(a==='talk'){const d=S.dem.find(d=>d.i===i);if(Math.random()<.2+G.pct(t)*.45+(t.hc.r-80)*.015){LF.add(p,32);p.dq=S.year;LF.drop(S,i);return n+' agrees to stay and see it through.'}if(d)d.t=1;LF.add(p,-4);return n+' has made up his mind.'}
  if(a==='deny'){LF.add(p,-14);LF.grudge(p,-7);p.dq=S.year;LF.drop(S,i);return'You turn down the request. '+n+' will report, but the locker room noticed.'}return''},
 memo(p){const g=p.g||0;return g<=-18?'He has not forgotten how you treated him, and will not sign with you.':g<=-6?'He remembers how you treated him. It costs you extra.':g>=6?'You have kept your word with him, and he gives you a better price.':''},
 // ---- the year turns
 week(S,mine){if(S.phase!=='REG')return;const R=G.idx(S),us=mine?(mine.a===S.team?0:1):0;LF.moods(S,R,mine?mine.s[us]>mine.s[1-us]:null);S.inb.forEach(o=>o.w--);
  // S.week is now the next week to play; trades close once week G.deadline is played
  if(S.week<=G.deadline){const late=S.week>=G.deadline-1;if(Math.random()<(late?.8:.4))LF.ring(S,R,late?ri(1,2):1);for(const d of S.dem)if(d.k==='out'&&Math.random()<.6&&S.inb.length<5){const o=LF.buy(S,R,S.p[d.i]);if(o&&!S.inb.some(x=>x.want.includes(d.i)&&x.t===o.t)){o.id='o'+S.inbn++;S.inb.push(o)}}
   if(Math.random()<(late?.75:.22))LF.rival(S,R);if(late&&Math.random()<.6)LF.rival(S,R)}else S.inb=[];LF.clean(S)},
 // Called as each offseason stage opens
 stage(S){S.inb=[];const R=G.idx(S);if(['STAFF','RESIGN','FA'].includes(S.phase)){for(let i=ri(1,S.phase==='FA'?2:1);i>0;i--)LF.rival(S,R);LF.ring(S,G.idx(S),ri(1,2))}LF.clean(S)},
 // ---- awards, records and careers, taken when the regular season ends
 sc(p){const s=p.s;if(!s)return 0;switch(p.p){case'QB':return s[0]*.04+s[1]*5-s[2]*3+(s[3]||0)*.08;case'RB':return(s[0]+s[2])*.075+s[1]*4.5;case'WR':case'TE':return s[1]*.075+s[2]*4.5;case'OT':case'IOL':return(p.o-78)*4;case'K':return s[0]*2;case'P':return p.o;case'CB':case'S':return s[2]*13+s[0]*.55+s[1]*5;default:return s[1]*9+s[0]*.5+s[2]*9}},
 line(p){const s=p.s,f=n=>Math.round(n).toLocaleString('en-US');return p.p==='QB'?f(s[0])+' yards, '+s[1]+' TD, '+s[2]+' INT':p.p==='RB'?f(s[0])+' rushing, '+f(s[2])+' receiving, '+s[1]+' TD':p.p==='WR'||p.p==='TE'?s[0]+' catches, '+f(s[1])+' yards, '+s[2]+' TD':p.p==='OT'||p.p==='IOL'?'Rated '+rt(p.o,p.p):p.p==='K'?s[0]+' of '+s[1]+' field goals':p.p==='P'?s[0]+' punts':s[0]+' tackles, '+s[1]+' sacks, '+s[2]+' INT'},
 regEnd(S){const P=S.p.filter(p=>p.t>=0&&p.s&&p.s.length),by=(f,l)=>l.map(p=>({p,v:f(p)})).sort((a,b)=>b.v-a.v).map(x=>x.p),win=p=>.62+.76*G.pct(S.t[p.t]),off=P.filter(p=>['QB','RB','WR','TE'].includes(p.p)),df=P.filter(p=>['EDGE','IDL','LB','CB','S'].includes(p.p)),rk=p=>p.dy===S.year&&p.x===0,E=p=>p?{i:p.i,n:p.n,p:p.p,t:p.t,x:LF.line(p)}:null;
  const mvp=by(p=>LF.sc(p)*win(p)*(p.p==='QB'?1:1.22),off)[0],sk=off.filter(p=>p.p!=='QB'),op=by(LF.sc,sk)[0],dp=by(LF.sc,df)[0],or=by(p=>LF.sc(p)*(p.p==='QB'?.7:1),off.filter(rk))[0],dr=by(LF.sc,df.filter(rk))[0],lp=S.lp||[];
  const co=TM.map(t=>({t:t.i,v:G.pct(S.t[t.i])*1.15-(G.pct(S.t[t.i])<.58?1:0)-(lp[t.i]==null?.5:lp[t.i])})).sort((a,b)=>b.v-a.v)[0].t,ap=[];for(const q of POS)by(LF.sc,P.filter(p=>p.p===q)).slice(0,AP[q]).forEach(p=>ap.push(E(p)));
  const A={y:S.year,mvp:E(mvp),op:E(op),dp:E(dp),or:E(or),dr:E(dr),co:{n:S.t[co].hc.n||'Interim coach',t:co,x:G.rec(S,co)},ex:co===S.team?1:0,ap};S.awn=A;
  const aw=(p,k)=>{if(!p)return;p.aw=p.aw||{};p.aw[k]=(p.aw[k]||0)+1;if(p.t===S.team)LF.add(p,12)};aw(mvp,'mvp');aw(op,'op');aw(dp,'dp');aw(or,'rk');aw(dr,'rk');ap.forEach(e=>aw(S.p[e.i],'ap'));
  const tr=S.rct[S.team]||(S.rct[S.team]={});for(const k in REC){const f=REC[k][1],p=by(f,P)[0],v=p?f(p):0;if(v>S.rcd[k][0]){G.say(S,p.n+' sets the NFL single-season record for '+REC[k][0].toLowerCase()+': '+v.toLocaleString('en-US')+', past '+S.rcd[k][1]+'\'s '+S.rcd[k][0].toLocaleString('en-US')+'.',p.t===S.team?2:1);S.rcd[k]=[v,p.n,TM[p.t].id,S.year]}
   const m=by(f,P.filter(p=>p.t===S.team))[0],w=m?f(m):0;if(w>0&&(!tr[k]||w>tr[k][0])){if(tr[k])G.say(S,m.n+' sets your franchise mark for '+REC[k][0].toLowerCase()+' in a season, '+w.toLocaleString('en-US')+'.',2);tr[k]=[w,m.n,TM[S.team].id,S.year]}}
  for(const p of P){const r=rt(p.o,p.p);if(r>=88)p.e8=(p.e8||0)+1;if(p.t===S.team)p.yu=(p.yu||0)+1;if(p.s.some(x=>x)){p.cr=p.cr||[0];p.cr[0]++;p.s.forEach((x,i)=>p.cr[i+1]=Math.round(((p.cr[i+1]||0)+x)*10)/10);if(p.t===S.team||p.hs||r>=83){p.hs=p.hs||[];p.hs.push([S.year,p.t,r].concat(p.s))}}}},
 final(S,box){const P=S.po,A=S.awn,ch=P.ch;if(A){const L=box?Object.keys(box).map(i=>({p:S.p[i],b:box[i]})).filter(x=>x.p.t===ch):[],z=(b,k)=>b[k]||0,v=x=>{const b=x.b;return x.p.p==='QB'?z(b,'py')*.05+z(b,'pt')*7-z(b,'ix')*5:z(b,'ry')*.09+z(b,'rv')*.09+(z(b,'rt')+z(b,'ct'))*8+z(b,'sk')*9+z(b,'in')*13+z(b,'tk')*.5};
   const m=L.sort((a,b)=>v(b)-v(a))[0];A.sb=m?{i:m.p.i,n:m.p.n,p:m.p.p,t:ch}:null;if(m){m.p.aw=m.p.aw||{};m.p.aw.sb=(m.p.aw.sb||0)+1}A.ch=ch;A.ru=P.ru;S.aw.push(A);S.awn=null;if(S.aw.length>30)S.aw.shift();
   G.say(S,A.mvp.n+' ('+TM[A.mvp.t].name+') is the Most Valuable Player.',A.mvp.t===S.team?2:1);if(A.ex)G.say(S,'You are the Executive of the Year.',2);const mine=A.ap.filter(e=>e.t===S.team);if(mine.length)G.say(S,'All-Pro: '+mine.map(e=>e.n).join(', ')+'.',2)}
  for(const p of S.p)if(p.t===ch){p.aw=p.aw||{};p.aw.r=(p.aw.r||0)+1}},
 pts(p){const a=p.aw||{};return(a.mvp||0)*24+(a.ap||0)*9+(a.op||0)*10+(a.dp||0)*12+(a.sb||0)*9+(a.r||0)*4+(a.rk||0)*3+(p.e8||0)*3.6},
 honors(p){const a=p.aw||{},o=[],f=(k,s,m)=>{if(a[k])o.push(a[k]>1?a[k]+' '+m:s)};f('mvp','MVP','MVPs');f('ap','All-Pro','All-Pros');f('op','Offensive Player of the Year','Offensive Player of the Year awards');f('dp','Defensive Player of the Year','Defensive Player of the Year awards');f('sb','Super Bowl MVP','Super Bowl MVPs');f('r','Super Bowl ring','rings');f('rk','Rookie of the Year','Rookie of the Year awards');return o.join(', ')},
 career(p){const c=p.cr;if(!c||!c[0])return'';const q={...p,s:c.slice(1)};return p.p==='OT'||p.p==='IOL'||p.p==='P'?'':LF.line(q)},
 retire(S,p){const v=LF.pts(p),t=p.t>=0?p.t:p.lt!=null&&p.lt>=0?p.lt:-1;if(v>=50){S.hof.unshift({y:S.year,n:p.n,p:p.p,t,x:LF.honors(p)||Math.round(p.e8)+' seasons among the best at his position',me:(p.yu||0)>0?1:0});if(S.hof.length>80)S.hof.length=80;G.say(S,p.n+' ('+p.p+') retires and is headed to the Hall of Fame.',(p.yu||0)>0?2:1)}
  if((p.yu||0)>=4&&v>=18&&t===S.team)S.rq.push({i:p.i,n:p.n,p:p.p,yu:p.yu,x:LF.honors(p)||LF.career(p)});p.hs=null},
 honor(S,i){const q=S.rq.find(x=>x.i===i);if(!q)return;S.rq=S.rq.filter(x=>x!==q);S.ring.push({...q,t:S.team,y:S.year});G.say(S,q.n+' goes into the '+TM[S.team].name+' Ring of Honor.',2);for(const p of S.p)if(p.t===S.team)LF.add(p,3);S.owner=clamp(S.owner+1.5,0,100)},
 // Before contracts run out: promises come due
 due(S){for(const p of S.p){if(p.t===S.team&&p.pr===S.year&&p.c.length===1){LF.grudge(p,-22);LF.add(p,-30);G.say(S,'You promised '+p.n+' a new deal and he never got one. Players talk.',3);for(const q of S.p)if(q.t===S.team&&q.o>=85)LF.add(q,-4)}if(p.pr)delete p.pr;if(p.g)p.g=Math.round(p.g*.75*10)/10;if(!p.g)delete p.g}S.dem=[];S.inb=[]},
 turn(S){for(const p of S.p){if(p.m!=null){if(p.t===S.team)p.m=Math.round(p.m+(60-p.m)*.6);else delete p.m}delete p.dq}S.goals=LF.mkGoals(S)},
 // ---- what the owner wants. 0 wins now, 1 watches the money, 2 builds
 OWN:['He wants to win right now.','He watches every dollar.','He wants something that lasts.'],
 rate(S){const R=G.idx(S),T=S.team,o=TM.map(t=>({t:t.i,o:G.ovr(S,R,t.i),p:G.pct(S.t[t.i])})),a=o.slice().sort((x,y)=>y.o-x.o).findIndex(x=>x.t===T),b=o.slice().sort((x,y)=>y.p-x.p).findIndex(x=>x.t===T);return S.phase==='REG'?a+1:Math.round(a*.6+b*.4)+1},
 mkGoals(S){const r=LF.rate(S),T=S.team,me=TM[T],g=[],add=(k,t,v,w)=>g.push({k,t,v,w});
  if(r<=5)add('conf','Reach the conference title game',0,3);else if(r<=13)add('play','Make the playoffs',0,3);else{const v=r<=20?8:r<=27?7:6;add('win','Win at least '+v+' games',v,3)}
  const d=Math.round(Math.max(250,(S.dead[T][0]||0)+120)*Math.max(.6,G.infl)/50)*50,y=S.phase==='REG'?0:1,pool=[[['div','Win the '+me.conf+' '+me.div]],[['dead','Keep dead money under '+$M(d).replace('.0M','M'),d]],[['young','Start at least 5 players 24 or younger',5],['rook','Get a starter out of this draft class']]][S.own];
  let c=pick(pool.filter(x=>x[0]!=='rook'||y));if(c[0]==='div'&&r>16)c=['off','Finish in the top half of the league in scoring',16];add(c[0],c[1],c[2],1);
  const dv=TM.filter(t=>t.conf===me.conf&&t.div===me.div&&t.i!==T).map(t=>t.i).sort((a,b)=>G.pct(S.t[b])-G.pct(S.t[a])),f=dv[0];c=pick([['beat','Beat '+TM[f].name+' at least once',f],['off','Finish top 12 in scoring',12],['def','Finish top 12 in points allowed',12]].filter(x=>!g.some(z=>z.k===x[0])));add(c[0],c[1],c[2],1);return g},
 // Where a goal stands: ok so far, and the number behind it
 goal(S,g){const T=S.team,t=S.t[T],n=t.w+t.l+t.d,po=S.po,sd=po&&po.sd?[...po.sd.AFC,...po.sd.NFC]:null,rk=(k,s)=>TM.map(x=>x.i).sort((a,b)=>s*(S.t[b][k]-S.t[a][k])).indexOf(T)+1;
  switch(g.k){case'win':return{ok:t.w>=g.v,x:t.w+' of '+g.v};case'play':return{ok:sd?sd.includes(T):G.seeds(S,TM[T].conf).indexOf(T)<(S.year<2020?6:7)&&n>0,x:sd?(sd.includes(T)?'In':'Missed'):n?'Seed '+(G.seeds(S,TM[T].conf).indexOf(T)+1):'Not started'};
   case'conf':{const z=po?(po.h[2]||(po.r===2?po.g:[])):[],i=z.some(z=>z.a===T||z.h===T);return{ok:i,x:i?'Made it':po?(sd.includes(T)&&(po.r<2)?'In the playoffs':'Fell short'):n?G.rec(S,T):'Not started'}}
   case'div':{const d=TM.filter(x=>x.conf===TM[T].conf&&x.div===TM[T].div).map(x=>x.i).sort(G.cmp(S)).indexOf(T);return{ok:d===0&&n>0,x:n?['1st','2nd','3rd','4th'][d]:'Not started'}}
   case'dead':{const d=S.dead[T][0]||0;return{ok:d<=g.v,x:$M(d)+' so far'}}
   case'young':{const R=G.idx(S);let c=0;for(const q of POS)G.st(R,T,q).forEach(p=>{if(p.a<=24)c++});return{ok:c>=g.v,x:c+' of '+g.v}}
   case'rook':{const R=G.idx(S);let c=0;for(const q of POS)G.st(R,T,q).forEach(p=>{if(p.dy===S.year&&p.dr&&q!=='K'&&q!=='P')c++});return{ok:c>0,x:c?c+(c>1?' rookies start':' rookie starts'):'None yet'}}
   case'beat':{const z=S.g.filter(z=>z.s&&(z.a===T&&z.h===g.v||z.h===T&&z.a===g.v)),w=z.filter(z=>(z.a===T)===(z.s[0]>z.s[1])&&z.s[0]!==z.s[1]).length;return{ok:w>0,x:z.length?w+'-'+(z.length-w):'Not played'}}
   case'off':{const r=rk('pf',1);return{ok:n>0&&r<=g.v,x:n?'No. '+r:'Not started'}}case'def':{const r=rk('pa',-1);return{ok:n>0&&r<=g.v,x:n?'No. '+r:'Not started'}}}return{ok:false,x:''}},
 // Season review. Two misses in a row on the big one, with trust already low, ends it
 review(S){const L=S.goals||[];if(!L.length){S.rev=null;return 0}let d=0;const l=L.map(g=>{const r=LF.goal(S,g);d+=g.w===3?(r.ok?12:-13):r.ok?5:-5;return{t:g.t,ok:r.ok?1:0,x:r.x}});S.gm=l[0].ok?0:(S.gm||0)+1;S.rev={y:S.year,l,d};S.goals=[];return d},
 // ---- scouting. The true ceiling always sits inside the range, but not in the middle
 rng(c){const k=c.rk,w=clamp(5.5+k/30,5.5,11)*[1,.55,.3,.12][c.sct||0],m=c.q+hx(c.n,3)*w*.78;return[clamp(m-w,Math.min(c.o,c.q),97),clamp(m+w,70,99),m]},
 read(c){const v=c.sct||0;if(!v)return'Your scouts have only seen film. Send someone.';const e=97-9*Math.log10(c.rk)/Math.log10(60),m=LF.rng(c)[2]-e,r=[['Your scouts are much higher on him than the league is.',4],['Your scouts like him more than the league does.',1.6],['Your scouts see him about where the league does.',-1.6],['Your scouts like him less than the league does.',-4]].find(x=>m>x[1]);return(r?r[0]:'Your scouts think he is a bust waiting to happen.')+(v>=3?' They are sure of it.':v===2?' They are fairly confident.':' It is an early read.')},
 look(S,c){if(S.scout<1||(c.sct||0)>=3)return 0;S.scout--;c.sct=(c.sct||0)+1;return 1},
 sweep(S,q){if(S.scout<5)return 0;S.scout-=5;let n=0;S.cls.filter(c=>c.p===q&&!c.gone&&!(c.sct>0)).slice(0,14).forEach(c=>{c.sct=1;n++});return n},
 // Young players you hold or face: nobody knows their ceiling exactly until they are 25 or so
 ceil(S,p){const q=rt(p.q,p.p);if(p.a>=26)return String(q);const w=({19:6,20:6,21:6,22:5,23:4,24:2.6,25:1.3})[p.a]*(p.t===S.team?.62:1)*[1,.75,.55,.4][p.sv||0];if(w<1)return String(q);const m=p.q+hx(p.n,3)*w*.78,a=rt(Math.max(p.o,m-w),p.p),b=rt(Math.min(99,m+w),p.p);return a>=b?String(b):a+'\u2013'+b},
 ceilV(S,p){return p.a>=26?p.q:p.q+hx(p.n,3)*2},
 // A new class member can blow up or never arrive. Real players already have their real path
 swing(S,p){if(p.real||!p.dr||p.x>2||p.a>25)return;const r=Math.random();if(r<.085){p.q=Math.max(p.o,p.q-rnd(5,11));if(p.t===S.team)G.say(S,'Coaches are worried about '+p.n+' ('+p.p+'). He has not picked it up.',3)}else if(r<.16){p.q=Math.min(99,p.q+rnd(3,8));if(p.t===S.team)G.say(S,p.n+' ('+p.p+') is turning heads. His ceiling looks higher than anyone thought.',2)}},
};
