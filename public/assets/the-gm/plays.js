// Play by play. A game lives in S.pg as plain data, so it saves mid-game and picks up where it stopped.
// Both coordinators commit to a call before every snap (g.ai). Your call replaces your coordinator's.
const OP={in:['run','Inside run','Between the guards. Steady, rarely loses yards.'],out:['run','Outside zone','Stretch it wide. More big gains, more losses.'],draw:['run','Draw','Show pass, hand it off. Beats a blitz or two deep.'],sneak:['run','QB sneak','For a yard, no more.'],
 quick:['pass','Quick slants','Out fast and safe. Beats a blitz.'],screen:['pass','Screen','Let them rush, throw behind it. Beats a blitz.'],cross:['pass','Crossers','Ten to fifteen yards over the middle.'],pa:['pass','Play action','Fake the run. Best when they load the box.'],deep:['pass','Deep shot','Big play or nothing. Bad into two deep.']};
const DP={base:['Base','Sound against everything.'],box:['Load the box','Stops the run. Open to play action.'],blitz:['Blitz','Sacks and picks, or a big play against you.'],shell:['Two deep','Takes away the deep ball. Gives up runs.'],press:['Press the sticks','Smothers short throws. Can get beat deep.'],prev:['Prevent','Nothing deep. They get the short stuff.']};
// Against each defense: run yards, short, middle, deep completion, sack, interception
const DM={base:[0,0,0,0,0,0],box:[-1.8,.02,.06,.07,0,-.003],blitz:[-.2,-.03,-.03,.04,.065,.009],shell:[1,.04,-.03,-.15,-.01,.01],press:[.2,-.12,-.06,.09,.01,.009],prev:[2.1,.1,.03,-.19,-.02,.004]};
const PM={quick:[.71,4.8,2.2,3.3,.03,.013,1],screen:[.8,-.5,1.5,5.6,.02,.007,1],cross:[.59,10.4,3,2.8,.068,.023,2],pa:[.59,12.5,5.5,3.1,.075,.022,2],deep:[.35,26,8,4,.09,.038,3]};
const RM={in:[3.5,2.4,.065],out:[3.3,3.9,.1],draw:[3.2,3.4,.08],sneak:[1.7,1,0]};
const TEMPO={n:[33,41],h:[12,18],b:[39,42]};
const ord=n=>['','1st','2nd','3rd','4th'][n];
const wpk=o=>{const k=Object.keys(o);return wpick(k,x=>o[x])};
const PB={
 start(S,R,m){const po=S.phase==='PO',nu=po&&S.po.r===3,g={a:m.a,h:m.h,po:po?1:0,nu:nu?1:0,at:PB.key(S),sc:[0,0],q:1,t:900,pos:0,dn:1,tg:10,yl:25,to:[3,3],first:ri(0,1),cr:0,tp:'n',you:'both',log:[],box:{},line:[[0,0,0,0,0],[0,0,0,0,0]],pl:[],cnt:[[0,0,0],[0,0,0]],rec:[[],[]],seen:[[],[]],otd:0,ph:'snap'};
  const c=PB.cx(S,R,g);g.base=(c.U[1].o+c.U[1].d-c.U[0].o-c.U[0].d)*.45;S.pg=g;PB.drive(S,c,g,g.first,ri(22,32));return g},
 key(S){return S.year+S.phase+(S.phase==='PO'?S.po.r:S.week)},
 live(S){return S.pg&&S.pg.at===PB.key(S)?S.pg:null},
 // Everything about the two teams a snap needs
 cx(S,R,g,plan){const T=[g.a,g.h],U=T.map(t=>G.unit(S,R,t)),nu=g.nu;if(!nu){U[1].o+=.9;U[1].d+=.9}const E=[G.edges(R,T[0],T[1]),G.edges(R,T[1],T[0])];
  const L=T.map(t=>({qb:G.st(R,t,'QB')[0],rb:G.st(R,t,'RB',2),wr:G.st(R,t,'WR').concat(G.st(R,t,'TE')),df:['EDGE','IDL','LB','CB','S'].flatMap(q=>G.st(R,t,q)),k:G.st(R,t,'K')[0],p:G.st(R,t,'P')[0]}));
  const run=T.map(t=>{const o=S.t[t].os;return .42+(o==='PW'?.08:o==='WZ'?.04:o==='VT'?-.05:o==='SP'?-.04:0)+(t===S.team&&plan?plan.o==='run'?.12:plan.o==='pass'?-.12:0:0)});
  return{T,U,E,L,run,ds:T.map(t=>S.t[t].ds),plan,me:T.indexOf(S.team),R}},
 clk(g){return Math.floor(g.t/60)+':'+(g.t%60<10?'0':'')+g.t%60},
 wp(g){const rem=g.ph==='over'?0:Math.max(.0006,(g.q<=4?(4-g.q)*900+g.t:g.t*.25)/3600),d=g.sc[1]-g.sc[0];if(g.ph==='over')return d>0?1:d<0?0:.5;
  const s=g.pos?1:-1,m=d+g.base*rem+(g.ph==='snap'?s*((g.yl-25)*.05+.8)*Math.min(1,rem*22):0);return 1/(1+Math.exp(-m/(7.4*Math.sqrt(rem)+.12)))},
 add(g,p,k,v){if(!p)return;const b=g.box[p.i]||(g.box[p.i]={});b[k]=(b[k]||0)+v},
 pts(g,i,n){g.sc[i]+=n;g.line[i][Math.min(4,g.q-1)]+=n},
 say(g,x,y,k,v){g.pl.unshift({q:g.q,c:PB.clk(g),i:g.pos,d:g.ph==='snap'?ord(g.dn)+' & '+(g.yl+g.tg>=100?'goal':g.tg):'',x,y:y==null?'':y,k:k||'',v:v||''});if(g.pl.length>24)g.pl.length=24},
 // ---- coordinators
 late(g,i){const d=g.sc[i]-g.sc[1-i];return g.q>=4&&d<0&&g.t<420||g.q>4&&!g.po&&d===0&&g.t<330||g.q===2&&g.t<110},
 ahead(g,i){return g.q===4&&g.sc[i]>g.sc[1-i]&&g.t<330},
 beat:{base:[],box:['pa','deep'],blitz:['screen','quick','draw'],shell:['in','draw'],press:['deep','out'],prev:['in','quick']},
 callO(g,c){const sn=g.seen[1-g.pos],top=Object.keys(DP).find(k=>sn.filter(z=>z===k).length>=5);if(top&&PB.beat[top].length&&Math.random()<.5&&!(g.tg>8&&g.dn>=3)&&100-g.yl>12)return pick(PB.beat[top]);const i=g.pos,tg=g.tg,dn=g.dn;let r=c.run[i]+(dn===1?.07:dn===2?(tg>=8?-.06:tg<=3?.16:0):tg<=2?.2:tg<=4?-.16:-.31);if(PB.late(g,i))r-=.26;if(PB.ahead(g,i))r+=.3;if(100-g.yl<=5)r+=.12;r=clamp(r,.04,.88);
  if(Math.random()<r)return tg<=1&&Math.random()<.4?'sneak':wpk({in:tg<=3?.62:.46,out:tg<=3?.3:.4,draw:tg>=7?.26:.06});
  const n=dn>=3,x=100-g.yl;return wpk({quick:n&&tg>8?.13:tg<=5?.46:.3,screen:tg>=8?.14:.09,cross:n&&tg>4?.5:.3,pa:n&&tg>4?.04:PB.late(g,i)?.05:.2,deep:x<22?.02:n&&tg>12?.24:.12})},
 callD(g,c){const i=g.pos,j=1-i,tg=g.tg,n=g.cnt[i],k=n[0]+n[1],w={base:.36,box:.15,blitz:.15,shell:.17,press:.13,prev:0},s=c.ds[j],P=c.T[j]===undefined?0:c.me===j?c.plan&&c.plan.d:0;
  if(tg<=2)w.box+=.3;if(g.dn>=3&&tg>=4&&tg<=8){w.press+=.14;w.blitz+=.12;w.box=.03}if(g.dn>=2&&tg>=9){w.shell+=.2;w.box=.03}if(100-g.yl<18){w.shell*=.4;w.press+=.1}
  if(s==='MB'||s==='OP')w.blitz+=.1;if(s==='TH')w.shell+=.1;if(s==='C3')w.box+=.05;if(P==='box')w.box+=.2;if(P==='shell')w.shell+=.2;if(P==='blitz')w.blitz+=.2;
  // It watches what you keep calling
  if(k>=6){const r=n[0]/k-.42;w.box=Math.max(.02,w.box+r*.9);w.press=Math.max(.02,w.press-r*.35);w.shell=Math.max(.02,w.shell-r*.4+(n[2]/k-.12)*1.3)}
  if((g.q===4||g.q===2)&&g.t<60&&g.yl<60&&g.sc[j]>=g.sc[i]&&(g.q===2||g.sc[j]>g.sc[i]))w.prev=.5;return wpk(w)},
 fg(g,c,i){return clamp(1.13-(100-g.yl+17)*.0072+((c.L[i].k?c.L[i].k.o:66)-80)*.004,.02,.99)},
 fourth(g,c){const i=g.pos,d=100-g.yl+17,df=g.sc[i]-g.sc[1-i],tg=g.tg,last=g.q>=4&&(g.t<260||g.q>4&&g.otd>0)&&df<0;
  if(last){if(df>=-3&&d<=57&&(tg>1||g.t<60))return'fg';return 'go'}
  if(g.q===2&&g.t<25&&d>62)return'go';if(tg<=1&&g.yl>=42&&Math.random()<.6)return'go';if(tg<=2&&g.yl>=50&&d>30&&Math.random()<.42)return'go';if(d<=(g.q>4?60:55))return'fg';if(g.q>4&&!g.po&&df===0&&g.t<150&&g.yl>=45)return'go';if(g.yl>=58&&tg<=5&&Math.random()<.5)return'go';if(g.yl>=66)return tg<=8?'go':'punt';return'punt'},
 auto(g,c){const i=g.pos,df=g.sc[i]-g.sc[1-i],d=100-g.yl+17;
  if(g.ph==='pat')return[-2,-5,-10,-16,1,4,5].includes(df)&&(g.q>=4||df===-10&&g.q===3)&&df!==4?'two':'xp';
  if(g.ph==='ko')return df<0&&g.q===4&&g.t<(df<-8?240:110)&&!(g.t>60&&g.to[i]>=2&&df>=-3)?'onside':'kick';
  if(g.q===4&&df>0&&g.t<(4-g.dn)*40-g.to[1-i]*36)return'kneel';
  if((g.q===2||g.q>=4&&df<=0&&df>=-3)&&g.t<=(g.cr&&!g.to[i]?22:9)&&d<=60&&g.dn<4)return'fg';
  return g.dn===4&&g.ai.f&&g.ai.f!=='go'?g.ai.f:g.ai.o},
 // ---- flow
 ready(S,c,g){g.ai={o:PB.callO(g,c),d:PB.callD(g,c)};if(g.dn===4)g.ai.f=PB.fourth(g,c);const mine=g.pos===c.me,q=c.L[g.pos].qb;let k;
  if(mine){k=Math.random()<clamp(.56+((q?q.o:70)-85)*.008,.45,.72)?g.ai.d:pick(Object.keys(DP).slice(0,5));g.look={base:'They show an even front with one safety deep.',box:'A safety has walked down near the line.',blitz:'Linebackers are creeping toward the gaps.',shell:'Both safeties are backing up.',press:'Corners are up in your receivers\' faces.',prev:'Everyone is playing way off.'}[k]}
  else{const r=OP[g.ai.o][0]==='run';k=Math.random()<.68?r:!r;g.look=k?pick(['Two tight ends and a back in tight.','They come out heavy, quarterback under center.']):pick(['Three wide, quarterback in the shotgun.','Four receivers spread the field.'])}},
 drive(S,c,g,p,yl){g.pos=p;g.yl=clamp(Math.round(yl),1,99);g.dn=1;g.tg=Math.min(10,100-g.yl);g.cr=0;g.ph='snap';g.dr={q:g.q,c:g.q>4?'OT':PB.clk(g),i:p,f:g.yl,n:0};PB.ready(S,c,g)},
 // A kick or a punt is coming down to you. Only on the field, and only if nobody sims past it
 rcv(c,g,k){if(g.md==='arc'&&g.you!=='def'&&g.pos===c.me&&g.ph==='snap'&&g.t>0)g.ret={k,fc:k==='ko'?25:g.yl}},
 ret(S,c,g,r){const w=g.ret,i=g.pos;g.ret=0;if(!w||!g.dr||g.ph!=='snap')return;const n=r.car?last(r.car.n):'',ty=w.k==='ko'?'kickoff':'punt';
  const at=y=>{g.yl=clamp(Math.round(y),1,99);g.dn=1;g.tg=Math.min(10,100-g.yl);g.dr.f=g.yl};if(r.fair){at(w.fc);return PB.ready(S,c,g)}g.t=Math.max(0,g.t-ri(4,8));g.dr.f=r.from;
  if(r.td){const x=n+' returns the '+ty+' '+(100-r.from)+' yards for a touchdown';PB.say(g,x,'+'+(100-r.from),'td');return PB.td(S,c,g,i,x,100)}
  at(r.from+r.y);if(r.fum){const x=n+' fumbles the '+ty+' return';PB.say(g,x,'','bad');g.dr.f=g.yl;PB.end(g,'FUM',x);if(PB.won(g))return PB.over(g);return PB.then(S,c,g,()=>PB.drive(S,c,g,1-i,100-g.yl))}
  PB.say(g,n+' returns the '+ty+' '+r.y+(r.y===1?' yard':' yards'),r.y,r.y>=(w.k==='ko'?40:20)?'big':'');if(g.t<=0)PB.clockOut(S,c,g);if(g.ph==='snap')PB.ready(S,c,g)},
 end(g,r,x,e){const d=g.dr;if(!d)return;e=clamp(e==null?g.yl:e,1,100);g.log.push({q:d.q,c:d.c,i:d.i,f:d.f,e,r,x,n:pl(d.n,'play')+', '+(e-d.f)+' yds',s:[g.sc[0],g.sc[1]],wp:0});g.dr=null;if(g.q>4)g.otd++;g.log[g.log.length-1].wp=PB.wp({...g,ph:'x'})},
 over(g){g.ph='over';if(g.log.length)g.log[g.log.length-1].wp=PB.wp(g)},
 // Overtime: both teams get the ball, then the next lead wins
 won(g){return g.q>4&&g.otd>=2&&g.sc[0]!==g.sc[1]},
 kick(S,c,g,i,on){if(on){g.t=Math.max(0,g.t-ri(3,6));const got=Math.random()<.09;PB.say(g,got?'Onside kick, and '+TM[c.T[i]].name+' recover it':'Onside kick. '+TM[c.T[1-i]].name+' fall on it','',got?'big':'bad');return PB.drive(S,c,g,got?i:1-i,got?ri(45,52):ri(52,58))}
  PB.drive(S,c,g,1-i,Math.random()<.04?ri(40,62):ri(22,33));PB.rcv(c,g,'ko')},
 // Start what comes after a score or a change of possession, unless the half is over
 then(S,c,g,go){if(g.t<=0&&(g.q===2||g.q===4||g.q>4&&!g.po))return PB.clockOut(S,c,g);go();if(g.t<=0)PB.clockOut(S,c,g)},
 clockOut(S,c,g){ // the quarter ran out
  if(g.q===1||g.q===3){g.q++;g.t=900;g.cr=0;return}
  if(g.q===2){if(g.dr)PB.end(g,'END','Half ends');g.q=3;g.t=900;g.to=[3,3];g.tp='n';PB.say(g,'Halftime','','');PB.drive(S,c,g,1-g.first,ri(22,32));return PB.rcv(c,g,'ko')}
  if(g.q===4){if(g.dr)PB.end(g,'END','Clock runs out');if(g.sc[0]!==g.sc[1])return PB.over(g);g.q=5;g.t=g.po?900:600;g.to=[2,2];g.otd=0;g.tp='n';PB.say(g,'Overtime. Both teams get the ball','','');return PB.drive(S,c,g,ri(0,1),30)}
  if(g.po){g.t=900;g.cr=0;return}if(g.dr)PB.end(g,'END','Overtime runs out');PB.over(g)},
 td(S,c,g,i,x,e){PB.pts(g,i,6);g.tdx=x;g.tde=e;const dec=g.q>4&&(g.otd+1>=2&&g.sc[i]>g.sc[1-i]||g.dr&&g.dr.i!==i)||g.q===4&&g.t<=0&&g.sc[i]>g.sc[1-i];if(dec){PB.end(g,'TD',x,e);return PB.over(g)}g.pos=i;g.ph='pat';g.cr=0},
 timeout(g,i){if(g.to[i]>0&&g.cr&&g.ph==='snap'){g.to[i]--;g.cr=0;g.pl.length&&(g.pl[0].v=(g.pl[0].v?g.pl[0].v+' ':'')+'Timeout.');return true}return false},
 // The clock between plays. False if the half or the game ran out before the ball was snapped
 wait(S,c,g,k,hum){const i=g.pos,j=1-i;if(g.cr){const lt=PB.late(g,i),tp=k==='spike'?'h':hum?g.tp:lt?'h':PB.ahead(g,i)?'b':'n',half=g.q===2||g.q>=4;if(half&&g.t<150&&g.to[j]>0&&g.sc[j]<g.sc[i]&&g.q>=4&&j!==c.me)PB.timeout(g,j);else if(!hum&&half&&lt&&g.t<75&&g.t>4&&g.to[i]>0&&i!==c.me)PB.timeout(g,i);
   if(g.cr){const b=g.t,x=k==='fg'?Math.min(12,Math.max(1,b-3)):ri(...TEMPO[tp]);g.t=half&&b>120&&b-x<120?120:b-x;g.cr=0;if(g.t<=0){g.t=0;const go=g.q===1||g.q===3||g.q>4&&g.po;PB.clockOut(S,c,g);if(!go)return false}}}return true},
 // One event: a snap, a try after a touchdown or a kickoff
 // res is what happened when you played the snap yourself; without it the engine rolls the result
 step(S,c,g,co,cd,res){
  const i=g.pos,j=1-i,me=c.L[i],op=c.L[j],qb=me.qb,nm=p=>p?last(p.n):'';
  if(g.ph==='over')return;g.ret=0;
  if(g.ph==='pat'){const k=co||PB.auto(g,c);let ok;if(res)ok=res.ok;if(res){if(ok)PB.pts(g,i,k==='two'?2:1)}else if(k==='two'){ok=Math.random()<clamp(.47+(c.U[i].o-c.U[j].d)*.008,.3,.65);if(ok)PB.pts(g,i,2)}else{ok=Math.random()<clamp(.945+((me.k?me.k.o:66)-85)*.0015,.88,.99);if(ok)PB.pts(g,i,1)}
   PB.say(g,k==='two'?(ok?'Two-point try is good':'Two-point try fails'):(ok?'Extra point is good':'Extra point is no good'),'',ok?'':'bad');PB.end(g,'TD',g.tdx+(k==='two'?ok?', two-point try good':', two-point try fails':ok?'':', extra point missed'),g.tde);if(PB.won(g))return PB.over(g);
   if(g.q===4&&g.t<300&&g.t>0&&g.sc[i]<g.sc[j]){g.ph='ko';return}return PB.then(S,c,g,()=>PB.kick(S,c,g,i))}
  if(g.ph==='ko'){const k=co||PB.auto(g,c);PB.kick(S,c,g,i,k==='onside');if(g.t<=0)PB.clockOut(S,c,g);return}
  let k=co||PB.auto(g,c);const d=cd||g.ai.d,hum=!!co,dv=(i===c.me?'They called ':'You called ')+DP[d][0].toLowerCase()+'.';
  // An offense goes looking for the counter when you sit in one defense
  g.seen[j].push(d);if(g.seen[j].length>8)g.seen[j].shift();
  if(!PB.wait(S,c,g,k,hum))return;
  g.dr.n++;const use=(s,run)=>{const b=g.t;g.t=Math.max(0,g.t-s);if((g.q===2||g.q===4)&&b>120&&g.t<=120)run=0;g.cr=run?1:0};
  const fin=()=>{if(g.ph==='over')return;if(g.ph==='snap'&&g.t<=0)PB.clockOut(S,c,g);if(g.ph==='snap')PB.ready(S,c,g)};
  const turn=(r,x,yl,p)=>{const at=g.yl;g.dn=Math.min(4,g.dn);PB.end(g,r,x,at);if(g.q>4&&g.otd>=2&&g.sc[0]!==g.sc[1])return PB.over(g);PB.then(S,c,g,()=>PB.drive(S,c,g,p==null?j:p,yl))};
  if(k==='punt'){g.dr.n--;const net=Math.round(rnd(36,48)+((me.p?me.p.o:66)-80)*.1),y=100-g.yl-net,x=nm(me.p)+' punts '+(y<=0?'into the end zone':net+' yards');PB.add(g,me.p,'pu',1);PB.say(g,x,'','');use(ri(6,10));turn('PUNT',g.dr.n<=3?'Three and out, punt':'Drive stalls, punt',y<=0?20:clamp(y,3,80));if(y>7&&y<75&&g.ph==='snap'&&g.dr&&!g.dr.n&&!g.ret&&g.pos===j)PB.rcv(c,g,'punt');return}
  if(k==='fg'){g.dr.n--;const ds=100-g.yl+17,ok=res?res.ok:Math.random()<PB.fg(g,c,i);PB.add(g,me.k,'fa',1);use(5);const y=g.yl;if(ok){PB.add(g,me.k,'fm',1);PB.pts(g,i,3);PB.say(g,nm(me.k)+' is good from '+ds,'+3','big');PB.end(g,'FG',nm(me.k)+' good from '+ds,y);if(PB.won(g))return PB.over(g);if(g.q===4&&g.t<300&&g.t>0&&g.sc[i]<g.sc[j]){g.ph='ko';return}return PB.then(S,c,g,()=>PB.kick(S,c,g,i))}
   PB.say(g,nm(me.k)+' misses from '+ds,'','bad');return turn('MISS',nm(me.k)+' misses from '+ds,Math.max(20,100-y+7))}
  if(k==='kneel'){PB.say(g,nm(qb)+' takes a knee',-1);use(2,1);g.tp=hum?'b':g.tp;g.yl=Math.max(1,g.yl-1);g.tg++;if(++g.dn>4)return turn('DOWNS','Takes a knee',100-g.yl);return fin()}
  if(k==='spike'){PB.say(g,nm(qb)+' spikes it','');use(2);if(++g.dn>4)return turn('DOWNS','Turned over on downs',100-g.yl);return fin()}
  // Flags
  const pen=Math.random();if(!res&&pen<.05){const L=pen<.016?['False start',-5]:pen<.027?['Holding on the offense',-10]:pen<.037?['Offside, defense',5]:OP[k][0]==='pass'?['Pass interference',ri(7,22),1]:['Defensive holding',5,1];let y=L[1];if(y<0)y=-Math.min(-y,Math.floor(g.yl/2));else y=Math.min(y,99-g.yl);PB.say(g,'Flag. '+L[0],y,y<0?'bad':'');g.dr.n--;g.yl+=y;g.tg-=y;if(L[2]||g.tg<=0){g.dn=1;g.tg=Math.min(10,100-g.yl)}use(L[1]===-10||L[2]?5:0);return fin()}
  const M=DM[d],O=OP[k],E=c.E[i],D=(c.U[i].o-c.U[j].d),n=g.cnt[i],tot=n[0]+n[1];n[O[0]==='run'?0:1]++;if(k==='deep')n[2]++;
  // Defenses sit on a play they have seen too often in your last eight calls
  const rc=g.rec[i],stale=Math.max(0,rc.filter(z=>z===k).length-2);rc.push(k);if(rc.length>8)rc.shift();const room=100-g.yl;
  let y=0,x='',run=1,car=null,big='';const df=(w)=>wpick(op.df,w);
  const tack=()=>PB.add(g,res&&res.df||df(p=>p.p==='LB'?1.9:p.p==='S'?1.7:p.p==='CB'?1.1:.8),'tk',1);
  if(res){y=res.y;car=res.car||null;const live=!res.ob;
   if(res.k==='sack'){const w=res.df||op.df[0];PB.add(g,w,'sk',1);PB.add(g,qb,'sx',1);use(ri(5,8),1);x=nm(w)+' sacks '+nm(qb);car=null;if(Math.random()<.05&&g.yl+y>0){g.yl=clamp(g.yl+y,1,99);PB.say(g,x+', and strips the ball',y,'bad',dv);return turn('FUM',nm(qb)+' strip-sacked by '+nm(w),100-g.yl)}big='bad'}
   else if(res.k==='inc'){use(ri(4,7));x=nm(qb)+(res.w?' misses '+nm(res.w):' throws it away');y=0;run=2}
   else if(res.k==='int'){const z=res.df,ret=ri(0,14),sp=clamp(100-g.yl-Math.min(res.air,room+8),-9,99);PB.add(g,z,'in',1);PB.add(g,qb,'ix',1);use(ri(6,10));x=nm(z)+' intercepts '+nm(qb);PB.say(g,x,'','bad',dv);return turn('INT',x,sp<=0?20:clamp(sp+ret,1,95))}
   else{use(ri(5,8),live);if(res.k==='comp'){PB.add(g,car,'re',1);PB.add(g,car,'rv',y);PB.add(g,qb,'py',y);x=nm(qb)+' to '+nm(car)}else x=res.k==='scr'?nm(qb)+' scrambles':nm(car)+(k==='sneak'?' sneaks':k==='out'?' outside':k==='draw'?' on the draw':' up the middle');
    if(res.fum&&y<room&&g.yl+y>0){const w=res.df;if(res.k!=='comp')PB.add(g,car,'ry',y);PB.say(g,nm(car)+' fumbles, '+nm(w)+' recovers','','bad',dv);g.yl=clamp(g.yl+y,1,99);return turn('FUM',nm(car)+' fumbles, '+nm(w)+' recovers',100-g.yl)}}}
  else if(O[0]==='run'){const A=E.run*.25+D*.85,m=RM[k];car=k==='sneak'?qb:wpick(me.rb.length?me.rb:me.wr,p=>Math.pow(Math.max(1,p.o-55),1.3)*(p===me.rb[0]?1.3:1));
   let b=m[0]-stale*.32+A*.07+(k==='sneak'?0:M[0])+(k==='draw'?d==='blitz'?2.6:d==='shell'||d==='prev'?.6:d==='box'?-.6:0:0)+(k==='in'&&g.tg<=2?-.3:0);y=Math.round(b+gauss()*m[1]);if(Math.random()<m[2]*(1+A*.03)*(d==='box'?.75:d==='blitz'?1.5:1))y+=Math.round(5-Math.log(1-Math.random())*8.5);if(k==='sneak')y=clamp(y,-1,4);y=Math.max(y,-6);
   use(ri(5,8),Math.random()>.1);if(Math.random()<.0085&&y<room){const w=df(p=>Math.max(1,p.o-55));PB.add(g,car,'ry',y);PB.say(g,nm(car)+' fumbles, '+nm(w)+' recovers','','bad',dv);g.yl=clamp(g.yl+y,1,99);return turn('FUM',nm(car)+' fumbles, '+nm(w)+' recovers',100-g.yl)}
   x=nm(car)+(k==='sneak'?' sneaks':k==='draw'?' on the draw':k==='out'?' outside':' up the middle')}
  else{const A=E.pass*.25+D*.85,rush=c.E[j].rush,m=PM[k],t=m[6];
   const sk=clamp(m[4]+M[4]*(t===1?.35:1)+rush*.0022-(k==='screen'?.01:0),.004,.24),r=Math.random();
   if(r<sk){y=-ri(4,9);const w=df(p=>['EDGE','IDL','LB'].includes(p.p)?Math.pow(Math.max(1,p.o-58),2)*(p.p==='EDGE'?1.6:p.p==='LB'?d==='blitz'?1.1:.4:1):.02);PB.add(g,w,'sk',1);PB.add(g,qb,'sx',1);use(ri(5,8),1);x=nm(w)+' sacks '+nm(qb);if(Math.random()<.055){g.yl=clamp(g.yl+y,1,99);PB.say(g,x+', and strips the ball',y,'bad',dv);return turn('FUM',nm(qb)+' strip-sacked by '+nm(w),100-g.yl)}big='bad'}
   else if(r<sk+.028){y=ri(1,9)+(Math.random()<.12?ri(5,15):0);car=qb;use(ri(5,8),Math.random()>.3);x=nm(qb)+' scrambles'}
   else{const air=Math.min(room+4,Math.max(t===1&&k==='screen'?-3:1,Math.round(m[1]+gauss()*m[2]))),tight=room<14?.03:0;
    let cp=m[0]+M[t]+A*.009-tight-stale*.03;if(k==='pa')cp+=clamp((tot>5?n[0]/tot-.4:0)*.35,-.07,.07)+(d==='box'?.03:0);if(k==='screen'&&d==='blitz')cp+=.03;
    const ip=clamp(m[5]+M[5]-A*.0009+(g.dn===4||PB.late(g,i)&&g.q>3?.008:0),.002,.09),q=Math.random(),w=wpick(k==='screen'&&me.rb.length?me.rb.concat(me.wr.slice(0,1)):me.wr.concat(me.rb.slice(0,1)),p=>Math.pow(Math.max(1,p.o-58),2)*(p.p==='RB'?k==='screen'?1.6:.3:p.p==='TE'?k==='deep'?.25:.75:1));
    if(q<ip){const z=df(p=>Math.pow(Math.max(1,p.o-55),1.6)*(p.p==='CB'?2:p.p==='S'?1.8:p.p==='LB'?.6:.12)),ret=Math.random()<.09?99:ri(0,18),sp=clamp(100-g.yl-Math.min(air,room-1),1,99);PB.add(g,z,'in',1);PB.add(g,qb,'ix',1);use(ri(6,10));
     if(sp+ret>=100&&Math.random()<.8){x=nm(z)+' intercepts '+nm(qb)+' and takes it all the way';PB.say(g,x,'','bad',dv);return PB.td(S,c,g,j,x,g.yl)}
     x=nm(z)+' intercepts '+nm(qb);PB.say(g,x,'','bad',dv);return turn('INT',x,sp+Math.min(ret,99)>99?80:sp+Math.min(ret,25))}
    if(q<ip+cp){let yac=Math.round(-Math.log(1-Math.random())*m[3]*(1+A*.012)*(d==='shell'||d==='prev'?.8:1)+(k==='screen'?d==='blitz'?4.5:d==='press'||d==='box'?-1.5:0:0));y=Math.min(room,air+yac);car=w;PB.add(g,w,'re',1);PB.add(g,w,'rv',y);PB.add(g,qb,'py',y);use(ri(5,8),Math.random()>(g.tp==='h'||PB.late(g,i)?.3:.13));x=nm(qb)+' to '+nm(w)+(k==='screen'?' on the screen':k==='deep'?' down the field':k==='pa'?' off play action':'')}
    else{use(ri(4,7));x=nm(qb)+(Math.random()<.3?' throws it away':' misses '+nm(w)+(k==='deep'?' deep':''));y=0;run=2}}}
  y=Math.min(y,room);if(car&&run!==2&&(res?res.k!=='comp':O[0]==='run'||car===qb)){PB.add(g,car,'ry',y)}
  if(run!==2&&big!=='bad')tack();
  if(y>=room){const ps=res?res.k==='comp':O[0]==='pass'&&car!==qb;PB.add(g,car,ps?'ct':'rt',1);if(ps)PB.add(g,qb,'pt',1);const tx=ps?nm(qb)+' to '+nm(car)+', '+y+'-yard touchdown':nm(car)+' runs it in from '+y;PB.say(g,tx,'+'+y,'td',dv);return PB.td(S,c,g,i,tx,100)}
  if(g.yl+y<=0){PB.pts(g,j,2);PB.say(g,x+'. Safety','','bad',dv);PB.end(g,'SAF','Safety',1);if(g.q>4)return PB.over(g);return PB.then(S,c,g,()=>PB.drive(S,c,g,j,ri(35,45)))}
  PB.say(g,x+(run===2?', incomplete':''),run===2?'':y,big||(y>=15?'big':''),dv);
  if(g.pos!==c.me)g.pl[0].v=O[1]+'. '+g.pl[0].v;
  g.yl+=y;g.tg-=y;if(g.tg<=0){g.dn=1;g.tg=Math.min(10,100-g.yl)}else if(++g.dn>4)return turn('DOWNS','Turned over on downs',100-g.yl);
  fin()},
 // Whose decision is next, given what you chose to call
 yours(g,me){if(g.ph==='over')return true;const o=g.pos===me;return o?g.you!=='def':g.ph==='snap'&&g.you!=='off'},
 run(S,c,g,stop){let n=0;const r=g.log.length,q=g.q,h=g.q<=2?0:g.q<=4?1:2,p=g.pos;while(g.ph!=='over'&&n++<700){PB.step(S,c,g);if(stop==='play')break;if(stop==='drive'&&g.ph==='snap'&&g.log.length>r)break;if(stop==='ball'&&g.ph==='snap'&&g.pos===c.me&&g.log.length>r)break;if(stop==='q'&&g.q!==q)break;if(stop==='half'&&(g.q<=2?0:g.q<=4?1:2)!==h)break;if(stop==='two'&&(g.q>4||g.q===4&&g.t<=120))break}},
 // What G.week needs from a finished game
 close(S,R,plan){const g=S.pg,c=PB.cx(S,R,g,plan);PB.run(S,c,g,'final');G.book(S,g.box);S.pg=0;return{s:g.sc,log:g.log,box:g.box,line:g.line,hurt:G.hurts(R,c.T),ot:g.q>4?1:0}},
};
