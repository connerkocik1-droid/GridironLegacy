// On the field: the snap itself, played in real time. No drawing here, so it can be tested without a screen.
// Yards throughout. x runs from the offense's own goal line (0) to the end zone (100), y across the field (0 to 53.3).
const FW=53.3,MID=26.65,LV={e:{n:'Easy',v:.955,tk:.92,rx:1.35,sh:1.3},n:{n:'Normal',v:.992,tk:.98,rx:1.08,sh:1.06},h:{n:'Hard',v:1.015,tk:1.04,rx:.9,sh:.92}};
// The same three levels when you are on defense: lv is how your teammates play, sk how well their quarterback reads it
const LD={e:{v:1.02,tk:1.02,rx:.95,sh:.92,sk:.2},n:{v:.99,tk:.97,rx:1.06,sh:1,sk:.65},h:{v:.972,tk:.94,rx:1.15,sh:1.08,sk:.95}},LR={e:{v:.985,tk:.87,rx:1.1,sh:1.2},n:{v:1,tk:.92,rx:1,sh:1.1},h:{v:1.03,tk:1,rx:.9,sh:.95}};
const rat=p=>clamp(((p?p.o:66)-78)/18,-1,1),hyp=Math.hypot,expo=m=>-Math.log(1-Math.random())*m;
// Routes: steps from the line, x downfield and y toward the middle. After the last step a receiver keeps going, or settles if it ends with 0.
const RT={quick:{x:[[2,0],[9,8]],z:[[2,0],[9,8]],s:[[3,0],[4,-9]],t:[[6,0],[5,1],0],b:[[-1,-9],[4,-13]]},
 screen:{x:[[14,0]],z:[[14,0]],s:[[9,3]],t:[[8,6]],b:'scr'},
 cross:{x:[[12,0],[13,24]],z:[[14,0],[11,-3],0],s:[[4,0],[7,24]],t:[[8,0],[9,-9]],b:[[2,-5],[3,-8],0]},
 pa:{x:[[13,0],[34,11]],z:[[14,0],[27,-5]],s:[[5,-1],[20,-4]],t:[[4,0],[12,20]],b:[[0,3],[2,-6],0]},
 deep:{x:[[40,0]],z:[[40,0]],s:[[11,2],[40,4]],t:[[8,0],[7,2],0],b:'blk'}};
const FS={
 make(c,g,call,def,lv,dm){const i=g.pos,L=c.L[i],D=c.L[1-i],E=c.E[i],los=g.yl,run=OP[call][0]==='run',f=Math.random()<.5?1:-1,at=y=>f>0?y:FW-y,L0=(dm?LD:LV)[lv]||(dm?LD:LV).n,old=Math.max(0,(g.rec?g.rec[i]:[]).filter(z=>z===call).length-2),l={...L0,v:L0.v*(1+old*.012),rx:L0.rx*(1-old*.09)},edge=(E.pass*.25+(c.U[i].o-c.U[1-i].d)*.85)/10,re=(E.run*.25+(c.U[i].o-c.U[1-i].d)*.85)/10;
  const W={los,call,def,run,f,lv:l,room:100-los,t:0,snap:false,O:[],D:[],ball:null,car:null,done:null,kind:null,edge,re,press:0,msg:'',jk:0,jc:0,dive:0,thr:0,moves:0,spd:1,used:new Set,tg:g.tg,ev:[],dm:dm?1:0,lg:0,lc:0,idle:9};
  const P=(r,p,x,y,v,o)=>{const q={r,p,x,y,vx:0,vy:0,v,h:0,st:0,...o};return q},O=W.O,used=new Set,get=(l,ps)=>{const p=l.find(z=>!used.has(z.i)&&ps.includes(z.p))||l.find(z=>!used.has(z.i))||l[0];if(p)used.add(p.i);return p};
  const qb=L.qb,rb=L.rb[0]||L.wr[4]||L.wr[0],wr=L.wr.filter(p=>p.p==='WR'),te=L.wr.find(p=>p.p==='TE')||L.wr[3]||L.wr[0],sneak=call==='sneak',tight=sneak||call==='in'&&g.tg<=2;
  W.qb=P('QB',qb,los-(sneak?1.3:5),MID,6.5+rat(qb)*.4);O.push(W.qb);
  for(let k=0;k<5;k++)O.push(P('OL',null,los-1,MID+(k-2)*2.15,4.9,{slot:k}));
  const rec=(k,p,x,y)=>{const o=P('R',p,x,at(y),(p&&p.p==='TE'?6.9:p&&p.p==='RB'?7:7.7)+rat(p)*.65,{k,side:Math.sign(MID-at(y))||1,leg:0});const rt0=run?null:RT[call][k];o.rt=rt0;o.x0=o.x;o.y0=o.y;O.push(o);return o};
  W.x=rec('x',wr[0]||L.wr[0],los-.6,tight?14:6);W.z=rec('z',wr[1]||L.wr[1]||L.wr[0],los-1.2,tight?39:47);W.s=rec('s',wr[2]||L.wr[2]||L.wr[0],los-1.2,tight?21:13.5);W.te=rec('t',te,los-.8,MID+6.8);W.rb=rec('b',rb,los-(tight?5.5:5.3),MID+(run&&call!=='draw'?.2:2.6));
  W.rb.v=7.35+rat(rb)*.6;W.rec=[W.x,W.z,W.s,W.te,W.rb];
  // Defense
  const Dq=(r,ps,x,y,v,job,o)=>{const p=get(D.df,ps),q=P(r,p,los+x,at(y),(v+rat(p)*.55)*l.v,{job,...o});W.D.push(q);return q},cu={base:5.5,box:4.5,blitz:5.5,shell:7,press:1.6,prev:9}[def];
  Dq('DL',['EDGE'],1,MID-5.3,5.7,'rush');Dq('DL',['IDL'],1,MID-1.8,5,'rush');Dq('DL',['IDL'],1,MID+1.8,5,'rush');Dq('DL',['EDGE'],1,MID+5.3,5.7,'rush');
  const bl=def==='blitz',lb=def==='box'?3:bl?1.8:def==='prev'?8:4.6;
  Dq('LB',['LB'],lb,MID-3,6.7,bl?'rush':'zone',{zx:def==='prev'?11:6.5,zy:at(MID-6)});Dq('LB',['LB'],lb,MID+3.5,6.7,bl?'rush':'man',{man:bl?null:W.rb});
  Dq('CB',['CB'],cu,tight?14:6.5,7.75,'man',{man:W.x,cu});Dq('CB',['CB'],cu,tight?39:46.5,7.75,'man',{man:W.z,cu});Dq('CB',['CB'],Math.min(cu,5.5),tight?21:14,7.6,'man',{man:W.s,cu:Math.min(cu,5.5)});
  const two=def==='shell'||def==='prev';Dq('S',['S'],Math.min(two?15:def==='box'?14:13,W.room+6),two?15:MID,7.6,'deep',{lane:at(two?14:MID)});
  Dq('S',['S'],Math.min(two?15:def==='box'?4:def==='press'?8:7.5,W.room+6),two?39:MID+7,7.4,two?'deep':'man',{lane:at(39),man:two?null:W.te,cu:3});
  // Line of scrimmage: who blocks whom and how long it holds
  const ols=O.filter(o=>o.r==='OL'),front=W.D.filter(d=>d.job==='rush').sort((a,b)=>(a.r==='LB')-(b.r==='LB'));front.forEach((d,n)=>{let b=null;if(n<5)b=ols.filter(o=>!o.bk).sort((a,b)=>Math.abs(a.y-d.y)-Math.abs(b.y-d.y))[0];else if(!run&&RT[call].b==='blk')b=W.rb;if(b){b.bk=d;d.by=b;d.shed=(run?Math.max(.3,.72+re*.25)+expo(2+re*.7):(dm?1.35:1.75)+expo(Math.max(1,(dm?1.75:2.4)+edge*1.1)))*l.sh;if(call==='screen')d.shed*=.55}else d.free=1});
  if(dm)W.me=W.D[4];
  W.aim=call==='out'?at(MID+13):call==='in'?MID+f*(Math.random()<.5?1.6:-1.6):MID;return W},
 snap(W){W.snap=true;if(W.ret){W.ev.push('catch');return}W.ev.push('snap');W.t=0;if(W.run)W.hand=W.call==='draw'?.95:W.call==='sneak'?.05:.42;if(W.call==='pa')W.fake=.75},
 // ---- returns. The ball has just come down to your man at the spot; everybody else is on the way
 mkRet(c,g,lv,k){const i=g.pos,l=LR[lv]||LR.n,L=c.L[i],ko=k==='ko',los=ko?ri(1,7):clamp(g.yl-4,2,90),far=L.wr.slice(2).concat(L.rb.slice(1)).filter(p=>p),car=far.sort((a,b)=>b.o-a.o)[0]||L.wr[0];
  const W={los,call:'ret',def:'',run:true,ret:k,f:1,lv:l,room:100-los,t:0,snap:false,O:[],D:[],ball:null,done:null,edge:0,re:(c.U[i].o-c.U[1-i].o)/12,press:0,msg:'',jk:0,jc:0,dive:0,thr:0,moves:0,spd:1,tg:10,ev:[],rec:[],aim:MID,dm:0};
  const P=(r,p,x,y,v,o)=>({r,p,x,y,vx:0,vy:0,v,h:0,st:0,...o}),y0=ri(20,33);W.qb=W.rb=W.car=P('R',car,los,y0,7.75+rat(car)*.5,{k:'r'});W.O.push(W.car);W.aim=y0+(Math.random()<.5?-4:4);
  const n=9;for(let q=0;q<n;q++){const y=5+q*5.4;W.D.push(P('CV',null,Math.min(108,los+(ko?31:q===0||q===n-1?5.5:11.5)+rnd(-3,4)),clamp(y+rnd(-2,2),2,51),(7.15+rnd(-.35,.45))*l.v,{job:'cv',slot:q}));W.D[q].vx=-5;W.O.push(P('B',null,Math.min(106,los+(ko?19:q%3?7.5:4)+rnd(-2,2)),clamp(y+rnd(-2,2),2,51),6.2,{slot:q+2}))}
  W.D.push(P('CV',null,Math.min(108,los+(ko?46:24)),MID+rnd(-5,5),6.6*l.v,{job:'cv',slot:9}));return W},
 // ---- the other team's hands when you are on defense: throws, cuts and dives by what it sees
 brain(W,dt){const s=W.bs||(W.bs={rx:0,y:0,d:0,w:(W.call==='deep'||W.call==='pa'?1.5:W.call==='cross'?1.2:.75)+Math.random()*.75}),sk=W.lv.sk==null?.5:W.lv.sk;s.rx-=dt;
  if(W.car){if(s.rx<=0){s.rx=.12+(1-sk)*.14;const q=W.car;let y=0,near=9,nd=null;for(const d of W.D){if(d.by||d.st>0||d.x<q.x-.5)continue;const e=hyp(d.x-q.x,d.y-q.y),w=Math.max(0,1-e/9);y+=(q.y>=d.y?1:-1)*w;if(e<near){near=e;nd=d}}
    if(q.y<4)y=Math.max(y,.6);if(q.y>FW-4)y=Math.min(y,-.6);if(W.run&&W.t<1.1)y=0;s.y=clamp(y*1.3,-1,1);if(nd&&near<2.4&&Math.random()<(.35+sk*.35)*(nd===W.me?.7:1))FS.juke(W,q.y>=nd.y?1:-1);const go=q.x-W.los;if(nd&&near<2&&(W.room-go<2.2||W.tg-go<1.6&&W.tg-go>0))FS.jump(W)}return{x:0,y:s.y}}
  if(!W.run&&!W.ball&&FS.canThrow(W)&&W.t>s.w){s.d-=dt;if(s.d<=0){s.d=.12+(1-sk)*.1;let best=null,bm=-9;const op=W.D.filter(d=>!d.by),pr=Math.min(9,...op.map(d=>hyp(d.x-W.qb.x,d.y-W.qb.y)));
    for(const r of W.rec){if(r.rt==='blk'||r.rt==='scr'&&W.t<1.3)continue;const z=FS.lead(W,r);if(hyp(z.x-W.qb.x,z.y-W.qb.y)>FS.maxd(W)||z.x>108||z.y<1.5||z.y>FW-1.5)continue;const m=(W.call==='screen'&&r.rt!=='scr'?-1.5:0)+(W.call==='deep'&&z.x-W.los<18?-1:0)+Math.min(...op.map(d=>hyp(d.x-z.x,d.y-z.y)-Math.max(0,z.t-.4)*4.2))+Math.min(2,(z.x-W.los)*.07)+gauss()*(1.3-sk*.7);if(m>bm){bm=m;best=z}}
    const th=2.6-Math.max(0,W.t-1.4)*.9;if(best&&(bm>th||pr<2.6&&bm>-.2))FS.throw(W,best.x+gauss()*(.9-sk*.5),best.y+gauss()*(.9-sk*.5));else if(pr<2.2&&Math.random()<.5)Math.random()<.5?FS.away(W):FS.tuck(W);else if(W.t>4.6)FS.tuck(W)}}
  return{x:0,y:0}},
 // ---- your defender
 act(W){const d=W.me;if(!d||!W.snap||W.done)return'';if(d.by){d.shed-=.42;W.ev.push('juke');return'shed'}if(d.st>0||W.lc>0)return'';W.lc=.95;W.lg=.3;if(W.ball&&!W.car)W.gob=W.t;const s=hyp(d.vx,d.vy),a=W.car||(W.ball?{x:W.ball.tx,y:W.ball.ty}:null);let x=d.vx,y=d.vy;if(a&&hyp(a.x-d.x,a.y-d.y)<4.5){x=a.x-d.x;y=a.y-d.y}const n=hyp(x,y);if(n>.1){const v=Math.max(s,d.v)*1.22;d.vx=x/n*v;d.vy=y/n*v}W.ev.push('dive');return'dive'},
 sw(W,p){if(p){W.me=p}else if(!W.snap){const L=W.D.filter(d=>d.r!=='DL');W.me=L[(L.indexOf(W.me)+1)%L.length]}else{const a=W.car||(W.ball?{x:W.ball.tx,y:W.ball.ty}:W.qb),L=W.D.filter(d=>d!==W.me&&!d.by&&d.st<=0).sort((m,n)=>hyp(m.x-a.x,m.y-a.y)-hyp(n.x-a.x,n.y-a.y));if(L[0])W.me=L[0]}W.lg=0;W.idle=9},
 // Moves him for one tick. False when your hands are off him, so he plays his own assignment
 mine(W,d,dt,inp){const on=Math.abs(inp.x)+Math.abs(inp.y)>.15,c=W.car,q=W.qb;W.lc=Math.max(0,W.lc-dt);W.idle=on?0:W.idle+dt;if(W.lg>0){W.lg-=dt;if(W.lg<=0&&!c)d.st=W.ball?.3:.5;else if(W.lg<=0)d.st=.55}else if(on)FS.go(d,d.x+inp.x*4,d.y+inp.y*4,d.v*1.05,7,dt);else if(W.idle<.12){d.vx*=.9;d.vy*=.9}else return false;
  FS.mv(d,dt);d.x=Math.min(d.x,109.5);d.y=clamp(d.y,0,FW);if(c)FS.hit(W,d,c,1);else if(!W.ball&&(!W.run||W.t<(W.hand||0))&&hyp(q.x-d.x,q.y-d.y)<(W.lg>0?1.6:1.05)){W.car=q;FS.down(W,d)}return true},
 // Where a receiver will be in s seconds if he runs his route
 ahead(W,r,s){const q={...r};for(let t=0;t<s;t+=.05)FS.route(W,q,.05,t);return q},
 go(q,tx,ty,v,a,dt){const dx=tx-q.x,dy=ty-q.y,d=hyp(dx,dy)||1,s=Math.min(v,d*4),k=Math.min(1,a*dt);q.vx+=(dx/d*s-q.vx)*k;q.vy+=(dy/d*s-q.vy)*k},
 mv(q,dt){q.x+=q.vx*dt;q.y+=q.vy*dt;q.h+=hyp(q.vx,q.vy)*dt},
 route(W,q,dt,plus){const T=W.t+(plus||0),R=q.rt;if(R==='blk'){FS.go(q,W.qb.x+1.3,W.qb.y+(q.y<W.qb.y?-1:1)*1.4,4,5,dt)}
  else if(R==='scr'){if(T<.85)FS.go(q,W.los-5,q.y0,3,5,dt);else FS.go(q,W.los-3.2,clamp(q.y0+W.f*13,5,48.3),7,5,dt)}
  else if(R){const n=R.filter(z=>z).length,hold=R[R.length-1]===0;let w=R[Math.min(q.leg,n-1)],tx=W.los+w[0],ty=q.y0+w[1]*q.side;if(q.leg>=n){if(hold){FS.go(q,tx,ty,3,6,dt)}else{const a=n>1?R[n-2]:[0,0],dx=w[0]-a[0],dy=(w[1]-a[1])*q.side,d=hyp(dx,dy)||1;FS.go(q,clamp(q.x+dx/d*9,-9,107.5),clamp(q.y+dy/d*9,2,51.3),q.v,6,dt)}}
   else{FS.go(q,tx,ty,q.v,6.5,dt);if(hyp(tx-q.x,ty-q.y)<1.1||q.x>tx+.6&&Math.abs(ty-q.y)<1.2)q.leg++}}
  FS.mv(q,dt);q.y=clamp(q.y,1,FW-1)},
 // ---- the quarterback
 maxd:W=>47+rat(W.qb.p)*8,
 fly:d=>.32+d/25,
 lead(W,r){let t=.7,s=r;for(let n=0;n<4;n++){s=FS.ahead(W,r,t);t=FS.fly(hyp(s.x-W.qb.x,s.y-W.qb.y))}return{x:s.x,y:s.y,t}},
 canThrow:W=>W.snap&&!W.run&&!W.car&&!W.ball&&!W.done&&W.t>.25&&W.qb.x<W.los+.5&&!(W.fake>0),
 throw(W,x,y,tap){if(!FS.canThrow(W))return false;const q=W.qb,m=FS.maxd(W);let dx=x-q.x,dy=y-q.y,d=hyp(dx,dy);if(d>m){dx*=m/d;dy*=m/d;d=m}
  const r=rat(q.p),near=Math.min(...W.D.map(e=>hyp(e.x-q.x,e.y-q.y))),er=(.22+.034*d)*(1-.38*r)*(near<2.6?1.55:1)*(tap?1.12:1);
  W.ball={x0:q.x,y0:q.y,x:q.x,y:q.y,tx:q.x+dx+gauss()*er,ty:q.y+dy+gauss()*er,t:0,T:FS.fly(d),d};const b=W.ball;W.thr=W.t;
  let best=null,bt=99;for(const o of W.rec){if(o.rt==='blk')continue;const s=FS.ahead(W,o,b.T),e=hyp(s.x-b.tx,s.y-b.ty);if(e<bt){bt=e;best=o}}b.to=best;b.gap=bt;W.ev.push('throw');return true},
 away(W){if(!FS.canThrow(W))return false;FS.end(W,{k:'inc',w:null,x:W.los});W.msg='Thrown away';return true},
 tuck(W){if(!W.snap||W.run||W.car||W.ball||W.done)return false;W.car=W.qb;W.scr=1;return true},
 juke(W,dir){if(!W.car||W.done||W.jc>0||W.dive)return false;W.jk=.34;W.jc=1.15;W.car.vy+=dir*8.2;W.car.vx*=.86;W.moves++;W.ev.push('juke');return true},
 jump(W){if(!W.car||W.done||W.dive)return false;W.dive=.32;W.car.vx=Math.max(W.car.vx,6.2)+1.1;W.ev.push('dive');return true},
 end(W,r){if(W.done)return;r.y=r.y==null?0:r.y;W.done=r},
 down(W,by,how){const c=W.car,t=Math.round(c.x-W.los),pass=!W.run&&c!==W.qb;let y=clamp(t,-(W.los),W.room-1);const r={k:c===W.qb&&!W.run?(c.x<W.los-.4&&!how?'sack':'scr'):pass?'comp':'run',car:c.p,y,df:by&&by.p,ob:how==='ob'};W.tk=by||null;if(by)W.ev.push('hit');if(r.k==='sack')r.y=Math.min(-1,y);
  if(by&&r.k!=='sack'&&Math.random()<.0085*(W.dive?.3:1))r.fum=1;FS.end(W,r)},
 // ---- one tick. inp: {x,y} from -1 to 1 is where you steer
 tick(W,dt,inp){if(!W.snap||W.done)return;inp=inp||{x:0,y:0};const di=W.dm?inp:null;if(di)inp=FS.brain(W,dt);W.t+=dt;const q=W.qb,l=W.lv,run=W.run;W.jk=Math.max(0,W.jk-dt);W.jc=Math.max(0,W.jc-dt);if(W.fake>0)W.fake-=dt;
  // Handoff
  if(run&&!W.car){if(W.call==='sneak'){if(W.t>W.hand)W.car=q}else{FS.go(q,W.los-5.5,MID+(W.call==='draw'?-1:1),3,5,dt);FS.mv(q,dt);if(W.call==='draw'&&W.t<.6){FS.go(W.rb,W.los-5,W.rb.y0,1.5,4,dt)}else FS.go(W.rb,W.los-3.6,MID+(W.aim-MID)*.3,5.6,6,dt);FS.mv(W.rb,dt);if(W.t>W.hand)W.car=W.rb}}
  // Quarterback in the pocket
  if(!run&&!W.car&&!W.ball){const ix=inp.x,iy=inp.y;if(Math.abs(ix)+Math.abs(iy)>.15)FS.go(q,q.x+ix*3,q.y+iy*3,q.v*.8,6,dt);else{let e=null,m=W.t<3.2?4.2:2;for(const d of W.D){if(d.by||d.st>0)continue;const z=hyp(d.x-q.x,d.y-q.y);if(z<m){m=z;e=d}}if(e)FS.go(q,q.x-.6,q.y+(q.y>=e.y?3:-3),2.1,5,dt);else FS.go(q,Math.min(q.x,W.los-6.8),q.y,3.6,4,dt)}FS.mv(q,dt);q.x=Math.max(q.x,W.los-16);q.y=clamp(q.y,2,FW-2);if(q.x>W.los+.4){W.car=q;W.scr=1}}
  // The carrier
  const c=W.car;if(c){const jk=W.jk>0,ix=inp.x<-.4?-.25:1,run0=W.cx==null?(W.cx=c.x):W.cx,sp=c.v*(c.r==='R'&&c!==W.rb?.93:1)*(1-clamp((c.x-run0-10)/22,0,1)*.1)*(W.dive?1:jk?.93:1);if(W.dive){W.dive-=dt;if(W.dive<=0){FS.mv(c,dt);if(c.x>=100)return FS.score(W);return FS.down(W,null,'dive')}}
   else{let wx=ix*sp,wy=inp.y*sp*.86;const auto=!inp.x&&!inp.y&&run&&W.t<1.2;if(auto)wy=clamp((W.aim-c.y)*1.4,-5.5,5.5);const n=hyp(wx,wy);if(n>sp){wx*=sp/n;wy*=sp/n}const k=Math.min(1,(jk?1.4:7)*dt);c.vx+=(wx-c.vx)*k;c.vy+=(wy-c.vy)*k}
   FS.mv(c,dt);if(c.x>=100)return FS.score(W);if(c.y<.3||c.y>FW-.3){c.y=clamp(c.y,.3,FW-.3);return FS.down(W,null,'ob')}}
  // The ball
  const b=W.ball;if(b&&!c){b.t+=dt;const u=Math.min(1,b.t/b.T);b.x=b.x0+(b.tx-b.x0)*u;b.y=b.y0+(b.ty-b.y0)*u;b.z=Math.sin(Math.PI*u)*Math.min(9,1.2+b.d*.17)+1.4*(1-u)}
  // Blockers and receivers
  const lead=c&&c.x>W.los-6;for(const o of W.O){if(o===c||o===q)continue;if(o.st>0){o.st-=dt;continue}
   if(o.r==='R'){if(run&&o===W.rb&&!c)continue;if(b&&!c&&o===b.to){FS.go(o,b.tx,b.ty,o.v*1.05,7,dt);if(hyp(b.tx-o.x,b.ty-o.y)<.35){o.vx*=.6;o.vy*=.6}FS.mv(o,dt);continue}
    if(!c&&!run){FS.route(W,o,dt);continue}}
   else if(o.bk&&o.bk.by===o){const d=o.bk;const push=run?.9+W.re*.5:-(.55-W.edge*.2);if(run)FS.go(o,o.x+3,o.y+(W.aim-MID)*.04,Math.max(.4,push),4,dt);else FS.go(o,Math.min(o.x,q.x+2.4)-1,o.y+(q.y-o.y)*.12,.75,4,dt);FS.mv(o,dt);d.x=o.x+1.05;d.y=o.y;d.vx=d.vy=0;d.h+=dt*3;d.shed-=dt*(!run&&!c&&W.t>2.6?2.4:1);if(d.shed<=0){d.by=null;o.bk=null;o.st=!run&&!c&&W.t>2.6?1.4:.5;d.free=1}continue}
   // Nobody in front of him: find the most dangerous man
   const at=c||q;let m=null,mb=99;for(const d of W.D){if(d.by||d.st>0)continue;if(c&&d.x<at.x-1)continue;const e=hyp(d.x-o.x,d.y-o.y)+hyp(d.x-at.x,d.y-at.y)*.6;if(e<mb&&!d.tg0){mb=e;m=d}}
   if(m&&(mb<(W.ret?60:o.r==='R'?13:17))&&(run||c||o.r==='OL')){const gx=m.x+(at.x-m.x)*.22,gy=m.y+(at.y-m.y)*.22;FS.go(o,gx,gy,o.r==='OL'?5.1:5.8,5,dt);if(hyp(m.x-o.x,m.y-o.y)<1.15&&(o.bc||0)<=W.t){o.bk=m;m.by=o;m.shed=(.35+expo(.75+W.re*.25))*l.sh;o.bc=W.t+1.4}}
   else if(c)FS.go(o,o.x+4,o.y+(c.y-o.y)*.2,o.v*.7,4,dt);else FS.go(o,o.x,o.y,0,4,dt);FS.mv(o,dt);if(o.r!=='OL'&&o.bk&&o.bk.by===o){o.bk.x=o.x+.9;o.bk.y=o.y}}
  // Defenders
  const see=run?.28*l.rx+(W.call==='draw'?.95:0):0;for(const d of W.D){if(di&&d===W.me&&!d.by&&d.st<=0&&W.t>.08&&FS.mine(W,d,dt,di)){if(W.done)return;continue}if(d.by){if(d.by.r!=='OL'){d.shed-=dt;d.x=d.by.x+.95;d.y=d.by.y;d.h+=dt*3;if(d.shed<=0){const o=d.by;d.by=null;o.bk=null;o.st=.45}}if(c)FS.hit(W,d,c,.33);if(W.done)return;continue}
   if(d.st>0){d.st-=dt;d.vx*=.9;d.vy*=.9;FS.mv(d,dt);continue}
   if(c){const dd=hyp(c.x-d.x,c.y-d.y),T=clamp(dd/(d.v+2),0,1.5),lz=(d.r==='LB'||d.r==='S'||d.r==='CB')&&W.t<see+(d.r==='CB'?.55:d.r==='S'?.35:.12);if(!lz){const tx=c.x+c.vx*T*.85,ty=c.y+c.vy*T*.8;FS.go(d,tx+(dd>6&&d.job==='deep'?2:0),ty,d.v*(d.r==='DL'?.98:1.05),4.6/Math.sqrt(l.rx),dt)}FS.mv(d,dt);FS.hit(W,d,c,1);if(W.done)return;continue}
   if(b){const e=hyp(b.tx-d.x,b.ty-d.y),left=b.T-b.t;if(b.t>.24*l.rx&&e<d.v*left+3&&d.job!=='rush'){FS.go(d,b.tx-.35,b.ty,d.v*1.04,5.5,dt);FS.mv(d,dt);continue}if(b.t>.42*l.rx&&d.job!=='rush'){FS.go(d,Math.max(b.tx+2.5,d.x-4),b.ty,d.v*.95,4,dt);FS.mv(d,dt);continue}}
   if(d.job==='rush'){if(W.t<.1)continue;const v=d.v*(d.r==='LB'?.86:.84);FS.go(d,q.x,q.y,v,4,dt);FS.mv(d,dt);if(!b&&hyp(q.x-d.x,q.y-d.y)<1){if(Math.random()<.8){W.car=q;return FS.down(W,d)}d.st=.7}continue}
   if(W.call==='pa'&&W.t<1.15*l.rx&&(d.r==='LB'||W.def==='box'&&d.r==='S')){FS.go(d,W.los+1.5,d.y,4,4,dt);FS.mv(d,dt);continue}
   if(run){if(W.t>see){FS.go(d,Math.max(W.los+(d.r==='LB'?1.5:4),d.x-2),d.y+(W.rb.y-d.y)*.3,3,4,dt)}FS.mv(d,dt);continue}
   if(d.job==='deep'){let tx=Math.max(W.los+13,...W.rec.filter(r=>W.def!=='shell'&&W.def!=='prev'||Math.abs(r.y-d.lane)<15).map(r=>r.x+(W.def==='prev'?7:4))),ty=d.lane,m=null;for(const r of W.rec)if(r.x>W.los+9&&Math.abs(r.y-d.lane)<17&&(!m||r.x>m.x))m=r;if(m)ty=d.lane+(m.y-d.lane)*(m.x>W.los+15?.75:.5);FS.go(d,Math.min(tx,108),ty,d.v*1.02,4,dt);FS.mv(d,dt);continue}
   if(d.job==='zone'){let m=null,mb=9;for(const r of W.rec){const e=hyp(r.x-W.los-d.zx,r.y-d.zy);if(e<mb){mb=e;m=r}}if(m)FS.go(d,(W.los+d.zx+m.x)/2,(d.zy+m.y)/2,d.v*.85,3,dt);else FS.go(d,W.los+d.zx,d.zy,d.v*.8,3,dt);FS.mv(d,dt);continue}
   const r=d.man;if(r){if(W.t<.12){continue}const cu=Math.max(.6,(d.cu||2)-Math.max(0,r.x-W.los)*.42),lag=.17*l.rx*(1-.3*rat(d.p));d.gx=d.gx==null?r.x:d.gx+(r.x-d.gx)*Math.min(1,dt/lag);d.gy=d.gy==null?r.y:d.gy+(r.y-d.gy)*Math.min(1,dt/lag);FS.go(d,Math.max(d.gx+cu,r===W.rb?W.los+(W.call==='screen'?(W.def==='blitz'?4:2.4):1.5):W.los+1),d.gy+(MID-d.gy)*.04,d.v,W.def==='press'&&W.t<.9?7:5+rat(d.p),dt);if(W.def==='press'&&W.t<.55&&d.r==='CB'){r.vx*=.93}}FS.mv(d,dt)}
  for(const T of [W.O,W.D])for(let i=0;i<T.length;i++)for(let j=i+1;j<T.length;j++){const a=T[i],e=T[j];if(a.by||a.bk||e.by||e.bk||a===q||e===q)continue;const dx=e.x-a.x,dy=e.y-a.y,z=hyp(dx,dy);if(z<1.25&&z>.01){const p=(1.25-z)*.5*Math.min(1,dt*9);if(a!==c&&a!==(b&&b.to)){a.x-=dx/z*p;a.y-=dy/z*p}if(e!==c&&e!==(b&&b.to)){e.x+=dx/z*p;e.y+=dy/z*p}}}
  if(b&&!c&&b.t>=b.T)FS.land(W);
  if(W.t>(W.ret?22:14))c?FS.down(W,null,'dive'):FS.end(W,{k:'inc',w:null})},
 score(W){const c=W.car;W.td=1;FS.end(W,{k:c===W.qb&&!W.run?'scr':!W.run?'comp':'run',car:c.p,y:W.room})},
 hit(W,d,c,m){const lg=d===W.me&&W.lg>0;if(hyp(c.x-d.x,c.y-d.y)>(lg?1.95:m<1?1.25:1.2)||(d.nx||0)>W.t)return;d.nx=W.t+.45;const r=c===W.qb&&!W.ret?-.5:rat(c.p),p=(m<1?m:.8)*W.lv.tk*(1+(rat(d.p)-r)*.16)*(W.jk>0?lg?.3:.16:1)*(lg?1.16:1)*(W.dive?.55:1)*(c.vx<2&&W.run?1.05:1);
  if(Math.random()<p){c.x+=clamp(c.vx,0,7)*.13;if(c.x>=100)return FS.score(W);return FS.down(W,d)}d.st=.75;W.broke=(W.broke||0)+1;W.ev.push(W.jk>0?'miss':'broke');W.last=d;c.vx*=.72},
 land(W){const b=W.ball,o=b.to,near=W.D.filter(d=>!d.by&&d.st<=0).map(d=>[hyp(d.x-b.tx,d.y-b.ty),d]).sort((a,z)=>a[0]-z[0])[0],dr=o?hyp(o.x-b.tx,o.y-b.ty):9,dd=near?near[0]:9,out=b.ty<.6||b.ty>FW-.6||b.tx>109.6;
  if(out)return W.msg='Out of bounds',FS.end(W,{k:'inc',w:o&&o.p});
  const me=W.me,md=me&&!me.by?hyp(me.x-b.tx,me.y-b.ty):9,tm=W.gob!=null&&W.t-W.gob<.55;
  if(md<2.5&&tm){const p=clamp(.17+rat(me.p)*.05-md*.035-(dr<1?.05:0),.04,.3);if(Math.random()<p)return FS.pick(W,me);if(Math.random()<(dr<1?.34:.5)){W.msg='Broken up';W.pbu=1;W.ev.push('drop');return FS.end(W,{k:'inc',w:o&&o.p})}}
  if(dr<2.1){const r=rat(o.p);let p=(dr<1?.955:.82)+r*.035-(dd<2.2?(2.2-dd)*(b.d>19?.36:.22)*(1-r*.2):0);p-=clamp((b.d-16)*.023,0,.56);if(b.d<3)p-=.04;if(Math.random()<p){o.x+=(b.tx-o.x)*.5;o.y+=(b.ty-o.y)*.5;W.car=o;o.vx*=.55;o.vy*=.55;W.caught=1;W.ev.push('catch');W.air=b.tx-W.los;W.ball=null;if(o.x>=100)return FS.score(W);W.D.forEach(d=>{if(hyp(d.x-o.x,d.y-o.y)<2.4)d.nx=W.t+.12});return}
   if(dd<1.3&&Math.random()<.085+rat(near[1].p)*.05)return FS.pick(W,near[1]);W.msg=dd<1.8?'Broken up':'Dropped';W.ev.push('drop');return FS.end(W,{k:'inc',w:o.p})}
  if(dd<1.5&&Math.random()<.2+rat(near[1].p)*.1)return FS.pick(W,near[1]);W.msg='Nobody there';FS.end(W,{k:'inc',w:o&&o.p})},
 pick(W,d){W.picked=d;W.ev.push('pick');FS.end(W,{k:'int',df:d.p,air:Math.round(W.ball.tx-W.los)})},
};
