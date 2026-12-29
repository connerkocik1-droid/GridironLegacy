const COL={QB:'var(--QB)',RB:'var(--RB)',WR:'var(--WR)',TE:'var(--TE)',OT:'var(--OL)',IOL:'var(--OL)',EDGE:'var(--DL)',IDL:'var(--DL)',LB:'var(--LB)',CB:'var(--DB)',S:'var(--DB)',K:'var(--ST)',P:'var(--ST)',PK:'var(--a3)'};
const oc=o=>o>=90?'o9':o>=80?'o8':'';
// Tabs grouped the way Pylon groups its own; on a phone the groups are the bottom bar
const GROUPS=[['Home',['office'],'M4 11l8-7 8 7v9h-5v-6H9v6H4z'],['Team',['roster','depth','staff'],'M8 4l4 2 4-2 5 4-3 4v8H6v-8L3 8z'],['GM',['con','cap','trade','fa'],'M4 8h16v11H4zM9 8V5h6v3M4 13h16'],['Draft',['draft'],'M4 5h16v14H4zM9.3 5v14M14.6 5v14M4 10h16'],['Games',['game','league'],'M4 20C3 11 11 3 20 4c1 9-7 17-16 16zM9 15l6-6M10 11l3 3']];
const TABS=[['office','War room'],['roster','Roster'],['depth','Depth and scheme'],['staff','Staff'],['con','Contracts'],['cap','Salary cap'],['trade','Trade desk'],['fa','Free agents'],['draft','Draft board'],['game','Game day'],['league','League']];
// Photos. data/faces.json keys players by name, side of the ball and birth year, because names repeat.
// A number is an ESPN id, "~" stands for nfl.com's image host. No photo, or one that fails, shows initials.
let FACES={p:{},c:{}};const SIDE={QB:'QB',RB:'RB',WR:'WR',TE:'TE',OT:'OL',IOL:'OL',EDGE:'F',IDL:'F',LB:'F',CB:'DB',S:'DB',K:'SPEC',P:'SPEC'},noPic=new Set;
const pic=v=>{if(!v)return'';const u=typeof v==='number'?'https://a.espncdn.com/combiner/i?img=/i/headshots/nfl/players/full/'+v+'.png&w=400&h=291':v.replace(/^~/,'https://static.www.nfl.com/image/').replace('/f_auto,q_auto/','/f_auto,q_auto,w_400/');return noPic.has(u)?'':u};
const faceOf=(p,year)=>{const k=p.n+'|'+SIDE[p.p]+'|',b=year-p.a;return pic(FACES.p[k+b]||FACES.p[k+(b-1)]||FACES.p[k+(b+1)])};
const who=n=>{const ln=last(n),fn=n.split(' ')[0];return{fn,ln,ini:fn[0]+ln[0],w:String(Math.max(ln.length,8))}};
const nf=n=>Math.round(n).toLocaleString('en-US');
const pl=(n,w)=>n+' '+w+(n===1?'':'s');
function stat(p){const s=p.s;if(!s||!s.length)return'';if(p.p==='QB')return s[0]?nf(s[0])+' yd, '+s[1]+' TD, '+s[2]+' INT':'No snaps';if(p.p==='RB')return s[0]||s[2]?nf(s[0])+' rush, '+nf(s[2])+' rec, '+s[1]+' TD':'No touches';if(p.p==='WR'||p.p==='TE')return s[0]?s[0]+' rec, '+nf(s[1])+' yd, '+s[2]+' TD':'No catches';if(p.p==='OT'||p.p==='IOL')return s[0]?s[0]+'% of snaps':'';if(p.p==='K')return s[1]?s[0]+' of '+s[1]+' FG':'';if(p.p==='P')return s[0]?s[0]+' punts':'';return s[0]?s[0]+' tkl, '+s[1]+' sk, '+s[2]+' INT':'No tackles'}
const inj=p=>p.j?(p.j.w>=30?p.j.n+', season':p.j.w>0?p.j.n+', '+pl(p.j.w,'week'):p.j.n+', questionable'):'';

let VIEW=null;
class Safe extends React.Component{constructor(p){super(p);this.state={e:null}}static getDerivedStateFromError(e){return{e}}
 render(){return this.state.e?h('div',{className:'gm',style:{padding:40,gap:16}},h('h1',null,'Something broke on this screen'),h('p',null,'Your franchise is saved up to your last move. Go back to the menu and open it again.'),h('div',null,h('button',{className:'go',onClick:()=>this.setState({e:null})},'Main menu'))):this.props.children}}
class App extends React.Component{
 constructor(props){super(props);this.state={v:0,scr:'boot',bootT:'Loading the league',tab:'office',sel:null,pos:'ALL',sort:'o',desc:true,off:true,dp:'QB',tt:null,ma:[],th:[],lg:'st',lw:0,pr:null,po:0,note:'',cf:'',plan:{o:'bal',d:'bal'},live:null,deals:null,saves:[],set:{speed:850,real:true},ds:'need',dto:'',ny:2014,nm:'off',err:'',busy:false,gm:false,sm:false,sw:'',sync:'',ct:'sign',cm:'keep',cr:0,sk:{},ps:'even',pg:1,re:false,rf:1};this.S=null;this.id=null;this.mainRef=e=>{this.main=e}}
 async componentDidMount(){
  try{await BE.league()}catch(e){return this.setState({bootT:'The league data did not load. Reload the page to try again.'})}
  const show=async()=>{const set=await BE.settings();let saves=[];try{saves=await BE.list()}catch(e){}this.setState({saves,set})};
  await show();this.setState({scr:'home'});
  if(await BE.connect())await show();else this.setState({local:true});
  const hot=window.claude&&window.claude.hot;if(hot&&hot.snapshot){hot.snapshot(()=>({id:this.S?this.id:null,tab:this.state.tab}));const go=d=>{const m=d&&d.id&&this.state.saves.find(x=>x.id===d.id);if(m&&!this.S)this.resume(m,d.tab)};hot.ready?hot.ready(go):go(hot.data)}}
 componentWillUnmount(){clearInterval(this.tm);clearTimeout(this.sv)}
 photo(u){return{ph:u,noph:!u,bad:()=>{noPic.add(u);this.forceUpdate()}}}
 componentDidUpdate(){document.documentElement.dataset.skin=this.state.set.skin||'dark'}
 render(){return VIEW(this.renderVals())}
 // ---- saving
 meta(){const S=this.S;return{team:S.team,y:S.year,oy:G.ix(S)?S.year+1:S.year,ph:S.phase,wk:S.week,rec:G.rec(S,S.team),from:S.start.skip?2027:S.start.mode==='off'?S.start.y+1:S.start.y,ti:S.hist.filter(h=>h.x==='Champions').length}}
 save(){clearTimeout(this.sv);if(!this.S)return;this.dirty=true;this.sv=setTimeout(()=>this.flush(),1500)}
 async flush(){clearTimeout(this.sv);if(!this.S||!this.dirty)return;if(this.busy){return this.busy.then(()=>this.flush())}
  this.dirty=false;this.setState({sync:'Saving'});this.busy=BE.save(this.id,this.S,this.meta());
  try{const w=await this.busy;this.setState({sync:w==='account'?'Saved to your account':'Saved in this browser'})}catch(e){this.dirty=true;this.setState({sync:'Not saved'+(e&&e.message?': '+e.message:'')})}this.busy=null}
 async home(){clearInterval(this.tm);this.setState({busy:true,gm:false});await this.flush();this.S=null;this.id=null;this.R=null;let saves=this.state.saves;try{saves=await BE.list()}catch(e){}this.setState({saves,scr:'home',sel:null,live:null,note:'',cf:'',busy:false,sync:''})}
 async resume(m,tab){this.setState({scr:'boot',bootT:'Opening '+TM[m.team].name});try{const S=G.fine(await BE.load(m));this.S=S;this.id=m.id;era(S.year);this.R=null;this.setState({scr:'game',tab:tab||'office',sel:null,live:null,note:'',cf:'',gm:false,ma:[],th:[],tt:S.team?0:1,sync:m.where==='account'?'Saved to your account':'Saved in this browser'})}catch(e){this.setState({scr:'home',note:'',err:'That save could not be opened. '+(e.message||'')})}}
 async drop(id){this.setState({cf:''});try{await BE.remove(id)}catch(e){}let saves=[];try{saves=await BE.list()}catch(e){}this.setState({saves})}
 async toTeam(){const{ny,nm}=this.state;this.setState({busy:true,err:''});try{const F=await BE.season(nm==='off'&&ny<2027?ny-1:ny===2027?2026:ny);this.F=F;this.mode=ny===2027?'now':nm;this.D0=null;this.setState({busy:false,scr:'team'})}catch(e){this.setState({busy:false,err:'That season did not load. Try again.'})}}
 start(t,cfg){const c=cfg||{F:this.F,mode:this.mode,skip:this.state.ny===2027,real:this.state.set.real},S=G.fresh(c.F,t,c.mode,c.real);S.start.skip=c.skip;if(c.skip){G.toOff(S);S.over=0}
  this.S=S;if(!cfg)this.id=Date.now().toString(36)+Math.floor(Math.random()*1296).toString(36);this.up({scr:'game',tab:S.phase==='STAFF'?'staff':'office',tt:t?0:1,ma:[],th:[],sel:null,live:null,note:'',cf:'',gm:false,plan:{o:'bal',d:'bal'}})}
 async restart(){const s=this.S.start;const y=s.y;clearInterval(this.tm);const F=await BE.season(y);this.start(s.team,{F,mode:s.mode,skip:s.skip,real:s.real})}
 copy(){this.flush().then(()=>{this.id=Date.now().toString(36)+'c';this.dirty=true;return this.flush()}).then(()=>this.setState({gm:false,note:'Copied. You are now playing the copy.'}))}
 up(x){if(this.main&&x.tab&&x.tab!==this.state.tab)this.main.scrollTop=0;this.R=null;this.setState(s=>({v:s.v+1,...x}));this.save()}
 ly(){const S=this.S;return['FA','DRAFT','CAMP'].includes(S.phase)?S.year-1:S.year}
 idx(){return this.R||(this.R=G.idx(this.S))}
 go(tab,x){if(this.main)this.main.scrollTop=0;this.setState({tab,sel:null,cf:'',deals:null,note:'',...x})}
 open(i,x){const p=this.S.p[i],S=this.S;let pr=0,o=null;if(p){o=S.offers[i];pr=o?o.a:G.ask(S,p)}this.setState({sel:{k:'p',i},pr,po:p?(o?o.y:G.yrs(p)):0,ps:o&&o.s||'even',pg:o&&o.g!=null?o.g:1,re:false,rf:1,cf:'',deals:null,...x})}
 mark(ids,label){const S=this.S;this.un={S,label,at:S.phase+S.year+S.week,p:ids.map(i=>[i,JSON.stringify(S.p[i])]),dead:JSON.stringify(S.dead),news:S.news.slice(),owner:S.owner}}
 undo(){const u=this.un,S=this.S;this.un=null;if(!u||u.S!==S)return;u.p.forEach(([i,j])=>{S.p[i]=JSON.parse(j)});S.dead=JSON.parse(u.dead);S.news=u.news;this.up({note:u.label+' undone.'})}
 re(i,f){const S=this.S,p=S.p[i];this.mark([i],'Restructure');const r=G.restr(S,p,f);G.say(S,p.n+' restructured, '+$M(r.save)+' saved this year.',1);this.up({re:false,note:p.n+' restructured. '+$M(r.save)+' freed now, '+$M(r.later)+' added to each of the next four years.'})}
 vm(p,x){return{i:p.i,n:p.n,p:p.p,col:COL[p.p],o:rt(p.o,p.p),oc:oc(rt(p.o,p.p)),a:p.a,st:stat(p),j:inj(p),go:()=>this.open(p.i),...x}}
 advance(){
  const S=this.S,ph=S.phase,b=G.block(S);if(b){const tab=ph==='STAFF'?'staff':ph==='RESIGN'?'con':'roster';return this.up({note:b+'.',tab,sel:null,ct:'cap'})}
  if(ph==='REG'||ph==='PO'){const m=G.myGame(S);if(m&&PB.live(S)&&S.pg.ph==='over')return this.go('game',{}),this.pbEnd();if(m)return this.go('game',{live:null});G.week(S);return this.up({live:null,tab:S.phase==='STAFF'?'staff':this.state.tab==='game'?'office':this.state.tab,sel:null,note:''})}
  if(ph==='DRAFT'){const k=G.pk(S);if(k&&k.t===S.team)return this.go('draft',{note:'You are on the clock. Pick a player from the board.'});return this.simTo(1)}
  G.next(S);const tab={RESIGN:'con',FA:'fa',DRAFT:'draft',REG:'office'}[S.phase]||'office';if(this.main)this.main.scrollTop=0;this.up({tab,ct:'sign',sk:{},sel:null,note:'',pos:'ALL',ma:[],th:[],live:null})}
 // Runs the draft to a pick number in S.dr, the AI picking for you on the way
 simDraft(to){const S=this.S,R=G.idx(S),b=S.dl.length;while(S.phase==='DRAFT'&&S.cur<to){if(G.pk(S).t===S.team)G.autoPick(S,R,this.state.ds);else G.aiPick(S,R)}
  const m=S.dl.slice(b).filter(d=>d.mine).map(d=>S.p[d.p].n+' ('+S.p[d.p].p+') at '+d.n),end=S.phase==='CAMP';this.offK=null;this.up({sel:null,tab:end?'roster':'draft',note:(m.length?'The AI picked for you: '+m.join(', ')+'.':'')+(end?' The draft is over. Undrafted rookies are in the free agent pool.':'')})}
 simTo(all){const S=this.S,R=G.idx(S);let n=0;do{const k=G.pk(S);if(!k||k.t===S.team)break;G.aiPick(S,R);n++}while(all&&S.phase==='DRAFT');this.up({sel:null,off_:null,tab:S.phase==='CAMP'?'roster':'draft',note:S.phase==='CAMP'?'The draft is over. Undrafted rookies are in the free agent pool.':''})}
 kick(){const S=this.S,r=G.week(S,this.state.plan);if(!r)return this.up({});let rm=false;try{rm=matchMedia('(prefers-reduced-motion: reduce)').matches}catch(e){}this.R=null;this.save();clearInterval(this.tm);this.setState({live:{r,k:rm?r.log.length:0,run:!rm},sel:null,note:''});if(!rm)this.tick()}
 // Play by play: PB does the football, these move it along and save
 pbc(){return PB.cx(this.S,this.idx(),this.S.pg,this.state.plan)}
 pbGo(f){const S=this.S,g=S.pg,c=this.pbc();if(f)f(S,c,g);let n=0;while(g.ph!=='over'&&!PB.yours(g,c.me)&&n++<400)PB.step(S,c,g);this.setState(s=>({v:s.v+1,note:''}));this.save()}
 pbStart(){clearInterval(this.tm);PB.start(this.S,this.idx(),G.myGame(this.S));if(this.main)this.main.scrollTop=0;this.setState({live:null});this.pbGo()}
 pbEnd(){const r=G.week(this.S,this.state.plan);clearInterval(this.tm);this.R=null;this.save();if(this.main)this.main.scrollTop=0;this.setState({live:r?{r,k:r.log.length,run:false}:null,sel:null,note:''})}
 tick(){clearInterval(this.tm);this.tm=setInterval(()=>{const L=this.state.live;if(!L||!L.run){clearInterval(this.tm);return}const k=L.k+1;this.setState({live:{...L,k,run:k<L.r.log.length}})},this.state.set.speed)}
 step(d){const S=this.S,p=S.p[this.state.sel.i],a=G.ask(S,p),q=Math.max(a>300?10:a>80?5:a>25?2:1,1);this.setState(s=>({pr:clamp(s.pr+d*q,minPay(p.x),1500)}))}
 send(x){const S=this.S,st=this.state,p=S.p[x?x.i:st.sel.i],a=x?x.a:st.pr,y=x?x.y:st.po,o=x?{s:x.s,g:x.g}:{s:st.ps,g:st.pg};
  if(p.t===S.team){const n=G.roomIf(S,p,G.planExt(S,p,a,y,o));if(n<0&&n<G.space(S)&&S.phase!=='RESIGN'&&S.phase!=='STAFF')return this.setState({note:'That deal puts you '+$M(-n)+' over the cap.'});
   const r=G.extend(S,p,a,y,o),k=S.ctr&&S.ctr[p.i];return this.up({note:r==='yes'?p.n+' signs: '+pl(y,'year')+', '+$M(a)+' a year.'+(n<0?' You are now '+$M(-n)+' over the '+G.capY(S)+' cap.':''):r==='walk'?p.n+' is done talking and will test the market.':p.n+' says no, but he would take '+$M(k.a)+' a year for '+pl(k.y,'year')+'.'})}
  if(S.phase==='FA'){const h=G.deal(a,y,o)[0][0],w=S.offers[p.i];if(this.left()-h+(w?G.deal(w.a,w.y,w)[0][0]:0)<0)return this.setState({note:'You do not have the cap room for that offer.'});S.offers[p.i]={a,y,...o};return this.up({note:'Offer in to '+p.n+'. He decides when you end the day.'})}
  const n=G.count(S,S.team),lim=S.phase==='REG'||S.phase==='PO'?53:90;if(n>=lim)return this.setState({note:'Your roster is full at '+n+'. Release someone first.'});
  const d=G.deal(a,y,o);if(G.space(S)<d[0][0])return this.setState({note:'You do not have the cap room.'});if(G.will(S,p,a,y,o)<.985)return this.setState({note:p.n+' wants more than that.'});
  p.c=d;p.v=0;p.t=S.team;G.say(S,'Signed '+p.n+' ('+p.p+').',2);this.up({note:p.n+' signs.'})}
 left(){const S=this.S;let s=G.space(S);for(const i in S.offers){const o=S.offers[i];s-=G.deal(o.a,o.y,o)[0][0]}return s}
 cutP(i){const S=this.S;this.mark([i],'Release');G.cut(S,S.p[i]);this.up({sel:null,cf:'',note:S.p[i].n+' is released.'})}
 tog(k,x){this.setState(s=>({[k]:s[k].includes(x)?s[k].filter(y=>y!==x):s[k].concat([x])}))}
 res(k){return typeof k==='number'?this.S.p[k]:this.S.picks.find(p=>p.id===k)}
 asset(x,key,tid){const S=this.S,on=this.state[key].includes(x.y?x.id:x.i),id=x.y?x.id:x.i;const b={sel:on?'on':'',on:on?'true':'false',go:()=>this.tog(key,id)};
  if(x.y){const n=G.slot(S,x);return{...b,p:'PICK',col:COL.PK,n:x.y+' round '+x.r,sub:(x.n?'No. '+x.n:'Around No. '+n)+(x.o!==tid?', from '+TM[x.o].id:''),o:'',oc:''}}
  const ix=G.ix(S),c=x.c[ix];return{...b,p:x.p,col:COL[x.p],n:x.n,sub:'Age '+x.a+(c?', '+$M(x.c.slice(ix).reduce((q,c)=>q+c[0]-c[1],0)/(x.c.length-ix))+' a year, '+pl(x.c.length-ix,'year'):''),o:rt(x.o,x.p),oc:oc(rt(x.o,x.p))}}
 assets(t){const S=this.S,ix=G.ix(S);return S.picks.filter(k=>k.t===t&&!k.u).sort((a,b)=>a.y-b.y||a.r-b.r)
  .slice(0,21).concat(S.p.filter(p=>p.t===t&&p.c[ix]).sort((a,b)=>b.o-a.o))}
 doTrade(t,a,b){const S=this.S;if(!G.open(S))return this.setState({note:'The trade deadline has passed.'});const c=G.tcap(S,a,b,t);if(c.me<0&&c.me<G.space(S))return this.setState({note:'That trade puts you '+$M(-c.me)+' over the cap.'});if(c.it<0&&c.it<G.space(S,t))return this.setState({note:TM[t].name+' cannot fit that under their cap.'});G.trade(S,t,a,b);this.up({ma:[],th:[],sel:null,deals:null,note:'Trade done with '+TM[t].name+'.'})}

 renderVals(){
  const S=this.S,s=this.state,V={mn:{},gm:{},sim:{},on:!!S&&s.scr==='game',is:{},pl:{on:false},over:{on:false},mainRef:this.mainRef,note:s.note,clear:()=>this.setState({note:''}),canUndo:!!(s.note&&this.un&&this.un.S===S&&S&&this.un.at===S.phase+S.year+S.week&&/restructured|released|freed/.test(s.note)),undo:()=>this.undo(),con:{},of:{},ro:{},dc:{},ca:{},tr:{},fa:{},dr:{},sf:{},lg:{},ga:{},pb:{},me:{},adv:{}};
  if(s.scr!=='game'||!S){this.menu(V,s);return V}
  const T=S.team,me=TM[T],my=S.t[T],R=this.idx(),ix=G.ix(S),live=s.live,cy=G.capY(S);
  const sd=G.seeds(S,me.conf),dv=TM.filter(t=>t.conf===me.conf&&t.div===me.div).map(t=>t.i).sort(G.cmp(S)),ord=['1st','2nd','3rd','4th'];
  const space=G.space(S),hide=live&&live.k<live.r.log.length;
  V.me={id:me.id,col:me.col,full:me.full,sub:hide?'Game in progress':G.rec(S,T)+', '+ord[dv.indexOf(T)]+' in '+me.conf+' '+me.div,cap:$M(space),capL:cy+' cap room',capC:space<0?'led':'',own:Math.round(S.owner),ownC:S.owner<25?'l':''};
  V.phases=PH.map(p=>({t:PHN[p],cls:p===S.phase?'on':''}));
  const mg=G.myGame(S),blk=G.block(S),clock=S.phase==='DRAFT'&&G.pk(S)&&G.pk(S).t===T;
  const at=mg&&PB.live(S)?S.pg.ph==='over'?'Finish the week':'Back to the game':S.phase==='REG'?(mg?'Go to Week '+S.week:'Sim Week '+S.week+(S.week<S.wks?' (bye)':'')):S.phase==='PO'?(mg?'Go to '+S.po.names[S.po.r].toLowerCase().replace('super bowl','the Super Bowl'):'Sim '+S.po.names[S.po.r].toLowerCase().replace('super bowl','the Super Bowl')):S.phase==='STAFF'?'Go to re-signings':S.phase==='RESIGN'?'Open free agency':S.phase==='FA'?'End day '+S.wave+' of free agency':S.phase==='DRAFT'?(clock?'You are on the clock':'Sim to my pick'):'Start the '+S.year+' season';
  V.adv={t:hide?'Watching':at,cls:'go'+(blk||hide?' off':''),go:()=>hide?0:this.advance()};
  const gp=GROUPS.find(g=>g[1].includes(s.tab))||GROUPS[0];V.groups=GROUPS.map(g=>({t:g[0],d:g[2],cls:g===gp?'on':'',go:()=>this.go(g===gp?s.tab:g[1][0],{})}));
  V.tabs=TABS.map(t=>({t:t[1],cls:'tab'+(s.tab===t[0]?' on':'')+(gp[1].length<2?' one':'')+(gp[1].includes(t[0])?' gon':'')+(t[0]!=='office'&&GROUPS.some(g=>g[1][0]===t[0])?' gs':''),cur:s.tab===t[0]?'page':'false',go:()=>this.go(t[0],t[0]==='game'&&live&&!hide&&mg?{live:null}:{})}));
  V.is[s.tab]=true;
  V.posF=['ALL',...POS].map(p=>({t:p==='ALL'?'All':p,cls:'btn sm'+(s.pos===p?' on':''),on:s.pos===p?'true':'false',go:()=>this.setState({pos:p})}));
  this['r_'+s.tab](V,S,s,R,T,ix);
  if(s.sel)this.card(V,S,s,R,T,ix);
  if(S.over)V.over={on:true,x:S.over2,h:S.hist.slice(-8).reverse().map(h=>({y:h.y,t:TM[h.t].id,r:h.r,x:h.x})),go:()=>this.newJob(),menu:()=>this.home(),stay:()=>{S.over=0;S.owner=35;this.up({tab:'staff'})}};
  this.simBar(V,S,s);const A=(t,go)=>({t,go});V.gm={on:s.gm,open:s.gm?'true':'false',tog:()=>this.setState({gm:!s.gm,sm:false,cf:''}),t:'Started in '+(S.start.skip?2027:S.start.mode==='off'?S.start.y+1:S.start.y)+', '+(S.real?'real careers':'shuffled careers'),s:s.sync||'Saves by itself',a:[A('Main menu',()=>this.home()),A('Save now',()=>{this.dirty=true;this.flush()}),A('Save as a copy',()=>this.copy()),A(s.cf==='re'?'Start over for sure?':'Restart franchise',()=>s.cf==='re'?this.restart():this.setState({cf:'re'})),A(s.cf==='de'?'Delete this save for good?':'Delete franchise',async()=>{if(s.cf!=='de')return this.setState({cf:'de'});const id=this.id;clearTimeout(this.sv);this.dirty=false;if(this.busy)try{await this.busy}catch(e){}await this.drop(id);this.home()})]};
  return V}

 sim(run,where){const S=this.S,a=S.t[S.team],b=[a.w,a.l,a.d],reg=S.phase==='REG',f=S.week;clearInterval(this.tm);run();
  const r=[a.w-b[0],a.l-b[1],a.d-b[2]],n=r[0]+r[1]+r[2],rec=n?' You went '+r[0]+'-'+r[1]+(r[2]?'-'+r[2]:'')+'.':reg&&S.week-f===1?' You had the bye.':'';
  this.up({live:null,sel:null,sm:false,tab:S.phase==='STAFF'?'staff':'office',note:where()+(reg?rec:'')})}
 simBar(V,S,s){
  const reg=S.phase==='REG',po=S.phase==='PO',at=()=>S.phase==='REG'?'Week '+S.week+' is next.':S.phase==='PO'?'The regular season is over.':'The season is over.',M=V.sim={can:reg||po,on:s.sm&&(reg||po),open:s.sm?'true':'false',tog:()=>this.setState({sm:!s.sm,gm:false}),a:[]};if(!M.on)return;
  const add=(t,run,where)=>M.a.push({t,go:()=>this.sim(run,where||at)}),D=G.deadline;
  const pg=PB.live(S)?'. Finishes the game you are playing first':'';if(reg){M.t='Week '+S.week+' of '+S.wks;M.x=S.week<D?'Trades stay open through Week '+D:S.week===D?'Last week to make trades':'The trade deadline has passed';M.x+=pg;
   add('Sim this week',()=>G.week(S,s.plan));
   if(S.week<D)add('Sim to trade deadline',()=>G.toWeek(S,D,s.plan),()=>'Week '+D+' is next, your last chance to trade.');
   add('Sim to playoffs',()=>G.toWeek(S,0,s.plan));
   const L=[];for(let w=S.week+1;w<=S.wks;w++)L.push({v:String(w),n:'Week '+w});const v=L.some(x=>x.v===s.sw)?s.sw:L.length?L[0].v:'';
   Object.assign(M,{wk:L.length>0,weeks:L,v,set:e=>this.setState({sw:e.target.value}),go:()=>this.sim(()=>G.toWeek(S,+v,s.plan),at)})}
  else{M.t=S.po.names[S.po.r];M.x='Playoffs'+pg;const nx=()=>S.phase==='PO'?S.po.names[S.po.r]+' is next.':TM[S.po.ch].full+' won the Super Bowl.';
   add('Sim this round',()=>G.week(S,s.plan),nx);if(S.po.r<3)add('Sim to the Super Bowl',()=>{while(S.phase==='PO'&&S.po.r<3)G.week(S,s.plan);S.last=null},nx)}
  add('Sim to the offseason',()=>G.toOff(S),()=>'You finished '+S.hist[S.hist.length-1].r+'. '+S.hist[S.hist.length-1].x+'.')}
 newJob(){const S=this.S,bad=TM.map(t=>t.i).filter(t=>t!==S.team).sort((a,b)=>G.pct(S.t[a])-G.pct(S.t[b])).slice(0,8);S.team=pick(bad);S.over=0;S.owner=52;S.depth={};S.offers={};S.inst={o:0,d:0};S.tries={};S.tagged=0;G.cands(S);G.say(S,'You are hired by '+TM[S.team].full+'.',1);this.up({tab:'staff',sel:null,ma:[],th:[],tt:S.team?0:1,note:TM[S.team].full+' hire you to turn it around.'})}
 menu(V,s){
  const M=V.mn,P={REG:'Week ',PO:'Playoffs',STAFF:'Coaching changes',RESIGN:'Re-signings',FA:'Free agency',DRAFT:'Draft',CAMP:'Camp'},B=(on)=>'btn'+(on?' on':'');
  M.boot=s.scr==='boot';M.bootT=s.bootT;M[s.scr]=true;if(M.boot)return;
  const back=()=>this.setState({scr:'home',cf:'',err:''}),nm=m=>{era(m.y);return TM[m.team].full},ago=t=>{const d=(Date.now()-t)/6e4;return d<1.5?'Saved just now':d<60?'Saved '+Math.round(d)+' minutes ago':d<1440?'Saved '+pl(Math.round(d/60),'hour')+' ago':'Saved '+new Date(t).toLocaleDateString()};
  if(s.scr==='home'){const d=m=>(m.oy||m.y)+', '+P[m.ph]+(m.ph==='REG'?m.wk:'')+', '+m.rec+(m.ti?', '+pl(m.ti,'title'):''),l=s.saves[0];
   Object.assign(M,{last:!!l,cont:()=>this.resume(l),lastT:l?nm(l)+', '+d(l):'',newC:'go hero'+(l?' alt':''),fresh:()=>this.setState({scr:'year',err:'',cf:''}),none:!s.saves.length,count:s.saves.length?pl(s.saves.length,'save'):'',where:BE.cloud?'Franchises save to your Claude account, so they follow you to any device.':s.local?'Franchises save on this device, in this browser.':'Connecting to your saves.',
    looks:[['Dark','dark'],['Light','light'],['16-bit','retro'],['Vice','vice']].map(x=>({t:x[0],cls:B((s.set.skin||'dark')===x[1]),on:(s.set.skin||'dark')===x[1]?'true':'false',go:()=>{const set={...s.set,skin:x[1]};BE.settings(set);this.setState({set})}})),
    speeds:[['Slow',1500],['Normal',850],['Fast',300]].map(x=>({t:x[0],cls:B(s.set.speed===x[1]),on:s.set.speed===x[1]?'true':'false',go:()=>{const set={...s.set,speed:x[1]};BE.settings(set);this.setState({set})}})),
    saves:s.saves.map(m=>{const t=nm(m);return{key:m.id,tid:TM[m.team].id,col:TM[m.team].col,t,x:d(m)+'. Started '+m.from,at:ago(m.at)+(BE.cloud&&m.where==='browser'?', this browser only':''),load:()=>this.resume(m),delT:s.cf===m.id?'Delete for good?':'Delete',del:()=>s.cf===m.id?this.drop(m.id):this.setState({cf:m.id})}})})}
  if(s.scr==='year'){const y=s.ny,ln=n=>last(n),O=(k,v,t,x,go)=>({t,x,cls:'sch'+(k===v?' on':''),on:k===v?'true':'false',go});
   const live=Math.min(...LG.games[2026].filter(g=>g.length<4).map(g=>g[0])),nmode=y===2027?'off':s.nm==='now'&&y!==2026?'off':s.nm;
   Object.assign(M,{y,back,years:Array.from({length:14},(_,i)=>2014+i).map(v=>({y:v,cap:$M(capOf(v)).replace('.0M','M'),d:CLS[v].slice(0,3).map(c=>ln(c[0])).join(', '),cls:'yr'+(v===y?' on':''),on:v===y?'true':'false',go:()=>this.setState({ny:v,nm:v===2027||(s.nm==='now'&&v!==2026)?'off':s.nm})})),
    modes:[O('off',nmode,'The offseason',y===2027?'The rest of 2026 is simmed first. Then coaches, free agency and the 2027 draft':'Right after the '+(y-1)+' Super Bowl: coaches, free agency, the '+y+' draft',()=>this.setState({nm:'off'}))].concat(y<2027?[O('wk1',nmode,'Week 1','Opening day rosters and the real '+y+' schedule',()=>this.setState({nm:'wk1'}))]:[]).concat(y===2026?[O('now',nmode,'Right now, Week '+live,'Today\'s rosters, injuries and standings',()=>this.setState({nm:'now'}))]:[]),
    careers:[O(true,s.set.real,'Real careers','Players grow into who they became. Late-round steals are out there, if you know the names',()=>{const set={...s.set,real:true};BE.settings(set);this.setState({set})}),O(false,s.set.real,'Shuffled','Same names and starting ratings, but nobody\'s future is known, including draft picks',()=>{const set={...s.set,real:false};BE.settings(set);this.setState({set})})],
    sum:y+', '+(nmode==='off'?'offseason':nmode==='wk1'?'Week 1':'Week '+live),sumx:'The cap is '+$M(capOf(y)).replace('.0M','M')+(y===2027?', the middle of the league\'s estimate.':'.')+' Every later draft through 2027 uses the real class, and the cap follows its real path.',goT:s.busy?'Loading '+y:'Choose a team',toTeam:()=>{if(!s.busy)this.setState({nm:nmode},()=>this.toTeam())},err:s.err})}
  if(s.scr==='team'){const F=this.F,m=this.mode;if(!this.D0){const Z=G.fresh(F,8,m,true),R=G.idx(Z),ny=m==='off'?Z.year+1:Z.year;this.D0=[];for(const c of ['AFC','NFC'])for(const d of ['East','North','South','West'])this.D0.push({n:c+' '+d,t:TM.filter(t=>t.conf===c&&t.div===d).map(t=>{const sp=G.space(Z,t.i),o=rt(G.ovr(Z,R,t.i)),rec=m==='wk1'?Z.t[t.i].hc.n:G.rec(Z,t.i);return{id:t.id,col:t.col,name:t.name===t.city?t.name:t.name,o,oc:oc(o),pc:G.pct(Z.t[t.i]),sub:rec+', '+(sp<0?$M(-sp)+' over cap':$M(sp)+' room'),go:()=>this.start(t.i)}}).sort((a,b)=>b.pc-a.pc||b.o-a.o)});this.TH=(s.ny===2027?'2027 offseason':ny+(m==='off'?' offseason':m==='wk1'?', Week 1':', Week '+Z.week))}
   V.divs=this.D0;M.teamH='Pick your team';M.teamX=this.TH+(s.ny===2027?'. Records and cap room are from today. The rest of 2026 is simmed when you start.':m==='off'?'. Records are from last season, cap room is for the new one.':m==='wk1'?'. Head coach and cap room shown.':'. Record and cap room today.');M.backY=()=>this.setState({scr:'year'})}}

 r_office(V,S,s,R,T,ix){
  const mg=G.myGame(S),ex=S.p.filter(p=>p.t===T&&p.c.length===1);let t='',x='',todo=[];const td=(t,tab,e)=>todo.push({t,go:()=>this.go(tab,e||{})});
  if(S.phase==='REG'||S.phase==='PO'){if(mg){const o=mg.a===T?mg.h:mg.a;t=(mg.a===T?'At the ':'Hosting the ')+TM[o].full;x='They are '+G.rec(S,o)+' and rate '+rt(G.ovr(S,R,o))+' to your '+rt(G.ovr(S,R,T))+'. '+S.t[o].hc.n+' runs '+OSC[S.t[o].os][0]+' on offense and '+DSC[S.t[o].ds][0]+' on defense.';td('Set the game plan','game',{live:null})}else{t=S.phase==='PO'?'You are watching from home':'Bye week';x=S.phase==='PO'?'Your season is done. Sim the bracket to reach the offseason.':'No game this week. Players heal.'}
   if(S.week<=G.deadline&&S.phase==='REG')td('Trades are open through Week '+G.deadline,'trade');else td('Scout the '+(S.year+1)+' draft class','draft');td(pl(ex.length,'contract')+' expiring after this season','con',{ct:'sign'})}
  else if(S.phase==='STAFF'){t='Decide on your coaches';x='Fire or keep your head coach and coordinators. A new coach can bring a new scheme, and it costs you for six games.';td('Open staff','staff');td('Trades are open','trade')}
  else if(S.phase==='RESIGN'){t='Keep who you can';x='These deals expire when free agency opens. You also need to be under the '+(S.year+1)+' cap.';td(pl(ex.length,'expiring player')+' to decide on','con',{ct:'sign'});td(G.space(S)<0?'Get under the cap':'Find more cap room','con',{ct:'cap'})}
  else if(S.phase==='FA'){t='Free agency, day '+S.wave+' of 4';x='Put in offers, then end the day. Prices drop as the days go by, and so does the talent.';td('Open the market','fa')}
  else if(S.phase==='DRAFT'){t='Draft night';x='You hold '+pl(S.picks.filter(k=>k.t===T&&k.y===S.year&&!k.u).length,'pick')+'.';td('Go to the board','draft')}
  else{const n=S.p.filter(p=>p.t===T).length;t='Camp: '+n+' players, 53 make it';x='Cut down, sign cheap depth and set the depth chart before Week 1.';td('Go to the roster','roster');td('Sign depth','fa')}
  const need=POS.slice(0,11).map(q=>{const a=TM.map(t=>G.avg(R,t.i,q)),r=1+a.filter(v=>v>a[T]+1e-9).length;return{p:q,col:COL[q],a:rt(a[T],q),r:'#'+r,w:Math.round((33-r)/32*100),c:r>24?'l':''}});
  const o=S.owner,hurt=S.p.filter(p=>p.t===T&&p.j).sort((a,b)=>b.o-a.o).slice(0,8);
  V.of={h:G.capY(S)+(S.phase==='REG'?' season, Week '+S.week:', '+PHN[S.phase].toLowerCase()),t,x,todo,need,
   owner:o>=75?'Thrilled. You have room to take a swing.':o>=50?'On your side. Keep winning the games you should.':o>=28?'Patient, for now. Another bad stretch changes that.':'Out of patience. Win or you are gone.',
   hist:S.hist.slice(-5).reverse().map(h=>({y:h.y,t:TM[h.t].id,r:h.r,x:h.x})),news:S.news.slice(0,12).map(n=>({x:n.x,w:n.w,c:n.k===2?'ok':n.k===3?'led':''})),
   noInj:!hurt.length,inj:hurt.map(p=>this.vm(p)),skip:S.phase==='REG'||S.phase==='PO',skipGo:()=>{G.toOff(S);this.up({tab:'staff',live:null,note:'Season simmed. You finished '+S.hist[S.hist.length-1].r+'.'})},
   }}

 r_roster(V,S,s,R,T,ix){
  const L=S.p.filter(p=>p.t===T&&(s.pos==='ALL'||p.p===s.pos)),k={n:p=>last(p.n),p:p=>POS.indexOf(p.p),a:p=>p.a,o:p=>rt(p.o,p.p)+p.o/1000,q:p=>rt(p.q,p.p)+p.q/1000,hit:p=>p.c[ix]?p.c[ix][0]:0,thru:p=>p.c.length*1000-p.o}[s.sort]||(p=>rt(p.o,p.p)+p.o/1000),d=s.desc?-1:1;
  L.sort((a,b)=>{const x=k(a),y=k(b);return(x<y?-1:x>y?1:0)*d||b.o-a.o});const all=S.p.filter(p=>p.t===T).length;
  const c=(t,key,r)=>({t:t+(s.sort===key?(s.desc?' ↓':' ↑'):''),r:r?'r':'',go:()=>this.setState({sort:key,desc:s.sort===key?!s.desc:key==='o'||key==='q'||key==='hit'})});
  V.ro={n:all+' players, '+G.count(S,T)+' counting toward 53',cols:[c('Player','n'),c('Pos','p'),c('Age','a',1),c('Rating','o',1),c('Ceiling','q',1),{t:this.ly()+' line',r:'',go:()=>{}},c(G.capY(S)+' cap hit','hit',1),c('Signed through','thru',1),{t:'Health',r:'',go:()=>{}}],
   rows:L.map(p=>this.vm(p,{q:p.a<26?rt(p.q,p.p):'',hit:p.c[ix]?$M(p.c[ix][0]):'Unsigned',thru:S.year+p.c.length-1})),camp:S.phase==='CAMP'&&(all!==53||POS.some(q=>S.p.filter(p=>p.t===T&&p.p===q).length<NEED[q])),autoT:all<53?'Fill to 53 for me':'Cut to 53 for me',auto:()=>{if(all<53){G.fill(S,T);return this.up({note:'Depth signed on minimum deals.',sel:null})}const o=G.trim(S,T);o.forEach(p=>G.cut(S,p,1));G.fill(S,T);G.say(S,'Final cuts: '+o.length+' players released.',1);this.up({note:pl(o.length,'player')+' released.',sel:null})}}}

 r_depth(V,S,s,R,T,ix){
  const t=S.t[T],F=s.off?[[['WR',0],['OT',0],['IOL',0],['IOL',1],['IOL',2],['OT',1],['TE',0],['WR',1]],[0,['WR',2],0,['QB',0],0,0,0,0],[0,0,0,['RB',0],0,0,['K',0],['P',0]]]:[[0,0,['S',0],0,0,['S',1],0,0],[['CB',0],0,['LB',0],0,['LB',1],0,['CB',2],['CB',1]],[0,['EDGE',0],0,['IDL',0],['IDL',1],0,['EDGE',1],0]];
  const u=G.unit(S,R,T),W=s.off?OW:DW,C=s.off?OSC:DSC,cur=s.off?t.os:t.ds;
  const B=R[T][s.dp],mv=i=>{const a=B.map(p=>p.i);if(i>0){const x=a[i-1];a[i-1]=a[i];a[i]=x}S.depth[s.dp]=a;this.up({})};const fits=Object.keys(C).map(k=>({k,f:G.side(R,T,W,C[k][1])})),mx=Math.max(...fits.map(f=>f.f));
  V.dc={or:rt(u.o),dr:rt(u.d),oc:'btn'+(s.off?' on':''),dcl:'btn'+(s.off?'':' on'),og:()=>this.setState({off:true,dp:'QB'}),dg:()=>this.setState({off:false,dp:'EDGE'}),
   lines:F.map(l=>({s:l.map(x=>{if(!x)return{on:false,gc:'gap'};const p=G.st(R,T,x[0])[x[1]];return{on:true,gc:'',p:x[0],col:COL[x[0]],n:p?last(p.n):'Empty',o:p?rt(p.o,p.p):'',oc:p?oc(rt(p.o,p.p)):'',sel:s.dp===x[0]?'on':'',go:()=>this.setState({dp:x[0]})}})})),
   bt:s.dp+' depth',bench:B.map((p,i)=>this.vm(p,{k:s.dp+(i+1),sub:p.j&&p.j.w?inj(p):'Age '+p.a+(i<NEED[s.dp]?', starter':''),up:()=>mv(i),lab:'Move '+p.n+' up'})),
   st:(s.off?'Offensive':'Defensive')+' scheme',sch:fits.map(f=>({n:C[f.k][0]+(f.f===mx?' (best fit)':''),x:C[f.k][2],e:C[f.k][1].join(', '),f:rtf(f.f).toFixed(1),cls:'sch'+(f.k===cur?' on':''),on:f.k===cur?'true':'false',go:()=>{if(f.k===cur)return;if(s.off){t.os=f.k;S.inst.o=6}else{t.ds=f.k;S.inst.d=6}G.say(S,'Switched to '+C[f.k][0]+'.',1);this.up({note:C[f.k][0]+' is in. Expect a rough six games while it installs.'})}}))}}

 // Offer shape, year-by-year preview, counteroffer and the restructure slider on the player card
 terms(S,s,p,mine,can,O,ix){
  const cy=G.capY(S),B=(k,v,t,go)=>({t,cls:'btn sm'+(k===v?' on':''),on:k===v?'true':'false',go}),o={};
  if(can){const x=mine?G.planExt(S,p,s.pr,s.po,O):{c:Array(ix).fill([0,0,0]).concat(G.deal(s.pr,s.po,O)),v:0},L=x.c.slice(ix),mx=Math.max(...L.map(c=>c[0]),1),old=p.t>=0?p.c.length-ix:0,rm=G.roomIf(S,p,x),k=mine&&S.ctr&&S.ctr[p.i],tr=S.tries[p.i]||0;
   Object.assign(o,{shapes:[B(s.ps,'front','Pay early',()=>this.setState({ps:'front'})),B(s.ps,'even','Even',()=>this.setState({ps:'even'})),B(s.ps,'back','Pay later',()=>this.setState({ps:'back'}))],gts:[B(s.pg,0,'Low',()=>this.setState({pg:0})),B(s.pg,1,'Normal',()=>this.setState({pg:1})),B(s.pg,2,'High',()=>this.setState({pg:2}))],
    prev:L.map((c,i)=>({y:cy+i,w:Math.max(3,c[0]/mx*100),v:$M(c[0]),c:i<old?'':'b'})),room:'Leaves '+(rm<0?'you '+$M(-rm)+' over the '+cy+' cap':$M(rm)+' of '+cy+' cap room')+'.',roomC:rm<0?'warn':'mu',match:()=>this.setState({pr:G.ask(S,p),po:G.yrs(p),ps:'even',pg:1}),
    hasK:!!k,kt:k?$M(k.a)+' a year for '+pl(k.y,'year'):'',takeK:()=>this.send({i:p.i,...k}),left:mine&&tr?(tr>=3?'One more bad offer and he walks.':'He is getting impatient.'):''})}
  if(mine&&s.re&&G.canRe(S,p)){const x=G.planRe(S,p,s.rf),t=G.reTip(S,p),n=Math.max(5,p.c.length-ix),rows=[],mx=Math.max(...p.c.slice(ix).map(c=>c[0]),...x.c.slice(ix).map(c=>c[0]));for(let i=0;i<n;i++){const a=p.c[ix+i]?p.c[ix+i][0]:0,b=x.c[ix+i]?x.c[ix+i][0]:0;if(!a&&!b)continue;rows.push({y:cy+i,a:a/mx*100,b:b/mx*100,v:$M(b),d:(b>=a?'+':'-')+$M(Math.abs(b-a)),dc:b>a?'warn':'good'})}
   Object.assign(o,{re:true,fs:[[.25,'25%'],[.5,'50%'],[.75,'75%'],[1,'Max']].map(q=>B(s.rf,q[0],q[1],()=>this.setState({rf:q[0]}))),rows,reT:t.k+'. '+t.x+'.',save:$M(x.save),tail:x.tail?$M(x.tail)+' of it lands as dead money once his deal ends.':'',reRoom:G.space(S)+x.save<0?'you '+$M(-G.space(S)-x.save)+' over the cap':$M(G.space(S)+x.save)+' of room',reGo:()=>this.re(p.i,s.rf),reNo:()=>this.setState({re:false})})}
  return o}
 r_con(V,S,s,R,T,ix){
  const cy=G.capY(S),sp=G.space(S),M=V.con={h:'Contracts',room:(sp<0?$M(-sp)+' over the ':$M(sp)+' under the ')+cy+' cap',rc:sp<0?'led':'ok',sub:[['sign','Re-sign and extend'],['re','Restructure'],['cap','Cap planner']].map(x=>({t:x[1],cls:'btn'+(s.ct===x[0]?' on':''),on:s.ct===x[0]?'true':'false',go:()=>this.setState({ct:x[0],sel:null})}))};M[s.ct]=true;
  const mine=S.p.filter(p=>p.t===T),walk=S.walk||(S.walk={});
  if(s.ct==='sign'){const now=mine.filter(p=>p.c.length===1).sort((a,b)=>b.o-a.o),nx=mine.filter(p=>p.c.length===2).sort((a,b)=>b.o-a.o);
   const row=(p,early)=>{const a=G.ask(S,p),y=G.yrs(p),ad=G.advice(S,p),tr=S.tries[p.i]||0,done=tr>=4,w=!!walk[p.i],k=S.ctr&&S.ctr[p.i],po=S.phase==='PO',x=G.planExt(S,p,a,y,{s:'even',g:1});return this.vm(p,{ask:$M(a),y:pl(y,'yr'),hit:$M(x.c[ix]?x.c[ix][0]:0),ad:done?'Done talking':w?'Walking':ad.k,ac:done||w?'mu':ad.c,ax:done?'He will test the market':w?'You let him go':k?'Countered at '+$M(k.a):ad.x,can:!done&&!w&&!po,meet:()=>this.send({i:p.i,a,y,s:'even',g:1}),talk:()=>this.open(p.i),wk:!early&&!done&&!po,wt:w?'Bring back':'Let walk',wgo:()=>{w?delete walk[p.i]:walk[p.i]=1;this.up({})},tag:!early&&S.phase==='RESIGN'&&!S.tagged&&!w&&p.o>=85,tgo:()=>{if(s.cf!=='tag'+p.i)return this.setState({cf:'tag'+p.i});G.tag(S,p);this.up({cf:'',note:p.n+' is tagged for one year.'})},tt:s.cf==='tag'+p.i?'Tag at '+$M(G.tagCost(p))+'?':'Tag'})};
   const keep=now.filter(p=>!walk[p.i]&&(S.tries[p.i]||0)<4&&G.advice(S,p).c==='ok'),cost=keep.reduce((q,p)=>{const x=G.planExt(S,p,G.ask(S,p),G.yrs(p),{s:'even',g:1});return q+(x.c[1]&&!ix?x.c[1][0]:x.c[ix]?x.c[ix][0]:0)},0);
   Object.assign(M,{now:now.filter(p=>p.o>=70||!walk[p.i]).slice(0,40).map(p=>row(p)),none:!now.length,nt:S.phase==='STAFF'||S.phase==='RESIGN'?'Expiring now':'Expiring after '+S.year,early:nx.slice(0,20).map(p=>row(p,1)),hasE:nx.length>0&&S.phase!=='PO',et:'One year left',
    x:!now.length?'Nobody is in the last year of his deal.':keep.length?'Worth keeping: '+keep.slice(0,6).map(p=>last(p.n)).join(', ')+(keep.length>6?' and '+(keep.length-6)+' more':'')+'. At their asking prices that is '+$M(cost)+' of '+(ix?cy:S.year+1)+' cap.':'Nobody here is a must-keep.',yy:ix?cy:cy,lw:now.some(p=>!walk[p.i]&&G.advice(S,p).k==='Let him walk')&&S.phase!=='PO',lgo:()=>{now.forEach(p=>{if(G.advice(S,p).k==='Let him walk')walk[p.i]=1});this.up({})}})}
  if(s.ct==='re'){const L=mine.filter(p=>G.canRe(S,p)).sort((a,b)=>G.reSave(S,b)-G.reSave(S,a)).slice(0,30);Object.assign(M,{rows:L.map(p=>{const x=G.planRe(S,p,1),t=G.reTip(S,p);return this.vm(p,{hit:$M(p.c[ix][0]),sv:$M(x.save),lt:'+'+$M(x.later),thru:S.year+p.c.length-1,k:t.k,kc:t.c,kx:t.x,go2:()=>this.open(p.i,{re:true})})}),noRe:!L.length,rx:'A restructure turns this year\'s salary into a bonus and spreads it over five years. You gain room now and pay it back later. Each player can do it once a year.',yy:cy})}
  if(s.ct==='cap'){const goal=s.cr*Math.round(100*G.infl),P=G.planCap(S,s.cm,goal,s.sk),B=(on,t,go)=>({t,cls:'btn'+(on?' on':''),on:on?'true':'false',go});
   Object.assign(M,{modes:[B(s.cm==='keep','Keep the team together',()=>this.setState({cm:'keep',sk:{}})),B(s.cm==='clean','Protect future caps',()=>this.setState({cm:'clean',sk:{}}))],goals:[0,1,2,4].map(g=>B(s.cr===g,g?$M(g*Math.round(100*G.infl)).replace('.0M','M')+' of room':'Just get under',()=>this.setState({cr:g,sk:{}}))),mx:s.cm==='keep'?'Restructures first. More of the bill comes due in later years.':'Cuts first. You lose depth now and keep later years open.',
    st:P.st.map(q=>this.vm(S.p[q.i],{w:q.k==='r'?'Restructure':'Release',wc:q.k==='r'?'':'led',sv:$M(q.save),x:q.x,no:()=>this.setState({sk:{...s.sk,[q.k+q.i]:1}})})),
    pt:!P.st.length?(P.ok?'You already have that much room.':'No moves left that free up cap.'):P.ok?pl(P.st.length,'move')+(P.st.length>1?' take':' takes')+' you from '+(P.from<0?$M(-P.from)+' over':$M(P.from)+' of room')+' to '+$M(P.to)+' of room.':'Even with every move below you end up '+(P.to<0?$M(-P.to)+' over.':'at '+$M(P.to)+'.')+(Object.keys(s.sk).length?' Bring back a move you skipped.':' Trades are the next step.'),
    has:P.st.length>0,sk:Object.keys(s.sk).length>0,skT:'Bring back '+pl(Object.keys(s.sk).length,'skipped move'),skgo:()=>this.setState({sk:{}}),gt:s.cf==='plan'?'Yes, make '+pl(P.st.length,'move'):'Make these moves',go:()=>{if(s.cf!=='plan')return this.setState({cf:'plan'});this.mark(P.st.map(q=>q.i),'Cap plan');P.st.forEach(q=>q.k==='r'?G.restr(S,S.p[q.i]):G.cut(S,S.p[q.i],1));G.say(S,'Cap moves: '+P.st.map(q=>S.p[q.i].n+(q.k==='r'?' restructured':' released')).join(', ')+'.',1);this.up({cf:'',sk:{},sel:null,note:$M(P.to-P.from)+' freed. You have '+$M(G.space(S))+' of '+cy+' room.'})}})}}

 r_cap(V,S,s,R,T,ix){
  const cy=G.capY(S),L=S.p.filter(p=>p.t===T&&p.c[ix]).sort((a,b)=>b.c[ix][0]-a.c[ix][0]).slice(0,30),yrs=[0,1,2,3,4].map(i=>{const cap=capOf(cy+i),h=S.p.filter(p=>p.t===T&&p.c[ix+i]).map(p=>p.c[ix+i][0]).sort((a,b)=>b-a).slice(0,ix===0&&i===0&&(S.phase==='REG'||S.phase==='PO')?70:51).reduce((a,b)=>a+b,0),d=S.dead[T][ix+i]||0,sp=cap-h-d;return{y:cy+i,w:Math.min(100,h/cap*100),d:Math.min(100,d/cap*100),t:sp<0?$M(-sp)+' over':$M(sp)+' of '+$M(cap).replace('.0M','M')+' free',c:sp<0?'led':''}});
  V.ca={y:cy,note:cy<2027?'Real '+cy+' cap: '+$M(capOf(cy)):cy===2027?'2027 cap set at $320M, the middle of the league estimate':'Cap grows 6.5% a year from 2027',yrs,rows:L.map(p=>{const d=G.deadIf(p,ix).all,v=p.c[ix][0]-d,can=G.canRe(S,p);return this.vm(p,{hit:$M(p.c[ix][0]),dead:$M(d),save:$M(v),sc:v<0?'led':'',rsv:can?$M(G.reSave(S,p)):p.rs===cy?'Done':'',can,rs:()=>this.open(p.i,{re:true})})})}}

 r_trade(V,S,s,R,T,ix){
  let t=s.tt==null||s.tt===T?(T?0:1):s.tt;const f=x=>x&&(x.y?!x.u:x.c.length>ix),a=s.ma.map(k=>this.res(k)).filter(x=>f(x)&&x.t===T),b=s.th.map(k=>this.res(k)).filter(x=>f(x)&&x.t===t),j=G.judge(S,R,t,a,b),c=G.tcap(S,a,b,t),n=TM[t].name,op=G.open(S);
  const nd=POS.slice(0,11).map(q=>({q,v:G.needOf(R,t,q)})).sort((x,y)=>y.v-x.v).slice(0,3).map(x=>x.q);
  const say=!a.length&&!b.length?'Pick what you want from each side.':!b.length?'You are giving this away. Ask for something back.':!a.length?'They want something in return.':j.ok?(j.r>1.35?n+' would take this before you finish the sentence. You may be overpaying.':n+' would accept this.'):j.r>.85?n+' are close. Add a little.':j.r>.55?n+' want a good deal more.':n+' are not interested in this.';
  V.tr={t:String(t),teams:TM.filter(x=>x.i!==T).sort((x,y)=>x.full<y.full?-1:1).map(x=>({v:String(x.i),n:x.full})),set:e=>this.setState({tt:+e.target.value,th:[]}),closed:!op,mt:'Your players and picks',tt:TM[t].full,needs:G.rec(S,t)+'. Looking for '+nd.join(', ')+'.',
   mine:this.assets(T).map(x=>this.asset(x,'ma',T)),their:this.assets(t).map(x=>this.asset(x,'th',t)),a:a.map(x=>this.asset(x,'ma',T)),b:b.map(x=>this.asset(x,'th',t)),w:Math.min(100,Math.round(j.r*62)),mc:j.ok?'b':'l',say,cap:'Your cap room after: '+$M(c.me)+'. Theirs: '+$M(c.it)+'.',pc:'go'+(j.ok&&op?'':' off'),
   go:()=>{if(!a.length||!b.length)return this.setState({note:'Put something on both sides first.'});if(!op)return this.setState({note:'The trade deadline has passed. Trades reopen after the Super Bowl.'});if(!j.ok)return this.setState({note:n+' say no.'});this.doTrade(t,a,b)},
   ask:()=>{if(!b.length)return this.setState({note:'Pick something you want from them first.'});if(j.ok)return this.setState({note:n+' would already say yes.'});const w=G.want(S,R,t,a,b);if(!w)return this.setState({note:'No single player or pick of yours closes the gap. Add something yourself first.'});const id=w.y?w.id:w.i;this.setState({ma:s.ma.concat([id]),note:n+' ask for '+(w.y?'your '+w.y+' round '+w.r+' pick':w.n)+'.'})},clr:()=>this.setState({ma:[],th:[],note:''})}}

 r_fa(V,S,s,R,T,ix){
  const fa=S.phase==='FA',L=G.fas(S).filter(p=>s.pos==='ALL'||p.p===s.pos).slice(0,70),sp=TM.map(t=>G.space(S,t.i));
  const heat=p=>{const b=G.mk(p);let n=0;for(const t of TM){if(t.i===T||sp[t.i]<b*.75+15)continue;const l=G.st(R,t.i,p.p),lo=l[NEED[p.p]-1]?l[NEED[p.p]-1].o:62;if(p.o>=lo+1)n++}return n};
  const no=Object.keys(S.offers).length;
  V.fa={h:fa?'Free agency, day '+S.wave+' of 4':'Free agents',sub:fa?pl(no,'offer')+' in, '+$M(this.left())+' left to spend':'',x:fa?'Click a player to make an offer. When you end the day, each one takes the best deal on the table. Matching his price is no sure thing when many teams are in.':S.phase==='CAMP'||S.phase==='REG'||S.phase==='DRAFT'?'Players still looking for a team. They sign on the spot if you meet the price.':'The market opens after re-signings. These players are out of work now.',
   none:!L.length,bh:fa?'Teams in':'',hasOut:fa&&S.out&&S.out.length>0,ot:'Day '+(S.wave-1)+' answers',out:(S.out||[]).map(o=>({k:o.ok?'Signed':'Lost',c:o.ok?'ok':'led',n:S.p[o.p].n,x:o.x})).map(o=>o.x.startsWith('turned')?{...o,k:'No deal'}:o),
   rows:L.map(p=>{const o=S.offers[p.i],h=fa?heat(p):0;return this.vm(p,{from:p.lt!=null&&p.lt>=0?TM[p.lt].id:p.sc||'',ask:$M(G.ask(S,p)),bid:fa?(h?h:'Quiet'):'',of:o?$M(o.a)+' x '+o.y:''})})}}

 r_draft(V,S,s,R,T,ix){
  const on=S.phase==='DRAFT',k=on?G.pk(S):null,mine=k&&k.t===T,y=on?S.year:G.nextDraft(S);
  const by={};(S.dl||[]).forEach(d=>{if(on)by[d.c]=d});
  const next=on?S.dr.slice(S.cur+1,S.cur+9).map(id=>S.picks.find(p=>p.id===id)):[];
  const wall=POS.slice(0,11).map(q=>({p:q,col:COL[q],l:S.cls.filter(c=>c.p===q).map(c=>{const d=by[c.i];return{n:c.n,s:d?'No. '+d.n+' '+TM[d.t].id:'#'+c.rk,v:d?'':c.sct?String(rt(c.q,c.p)):rt(c.lo,c.p)+'\u2013'+rt(c.hi,c.p),cls:'pm'+(d?' gone':'')+(s.sel&&s.sel.k==='c'&&s.sel.i===c.i?' on':''),go:()=>d?this.open(d.p):this.setState({sel:{k:'c',i:c.i},cf:'',deals:null})}})}));
  let off=[];if(mine){if(this.offK!==k.id){this.offK=k.id;this.off=G.downs(S,R)}off=this.off.filter(o=>o.g.every(x=>x.t===o.t&&!x.u)).map(o=>({t:TM[o.t].name,x:'For your pick: '+o.g.map(x=>G.kname(S,{...x,t:x.o})).join(', '),go:()=>{G.trade(S,o.t,[k],o.g);this.offK=null;this.up({note:'You move down with '+TM[o.t].name+'.'})}}))}
  const mp=S.picks.filter(p=>p.t===T&&p.y===y&&!p.u).map(p=>'R'+p.r+(p.n?' No. '+p.n:''));
  const cr=k?k.r:0,opts=[];if(on){for(let r=cr+1;r<=7;r++){const n=S.dr.findIndex((id,x)=>x>S.cur&&S.picks.find(p=>p.id===id).r===r);if(n>0)opts.push({v:String(n),n:'Round '+r})}opts.push({v:String(S.dr.length),n:'End of the draft'})}
  const dv=opts.some(o=>o.v===s.dto)?s.dto:opts.length?opts[0].v:'',mn=on?S.dr.slice(S.cur,+dv).filter(id=>S.picks.find(p=>p.id===id).t===T).length:0,draft=c2=>{G.take(S,k,c2,null);this.offK=null;this.up({sel:null,note:c2.n+' is yours.',tab:S.phase==='CAMP'?'roster':'draft'})};
  const sug=mine?G.rank(S,R,s.ds).slice(0,3).map(({c:p,nd})=>({n:p.n,p:p.p,col:COL[p.p],x:nd>.5?'Fills a need at '+p.p:p.rk<k.n-5?'He slid. Board rank '+p.rk:'Board rank '+p.rk,sc:p.sc,open:()=>this.setState({sel:{k:'c',i:p.i},cf:'',deals:null}),go:()=>draft(p)})):[];
  const cls=on?S.dl.filter(d=>d.t===T).map(d=>this.vm(S.p[d.p],{no:'No. '+d.n})):[];
  V.dr={mine,sug,ai:()=>this.simDraft(S.cur+1),st:[['need','Team needs'],['best','Best available']].map(x=>({t:x[1],cls:'btn sm'+(s.ds===x[0]?' on':''),on:s.ds===x[0]?'true':'false',go:()=>this.setState({ds:x[0]})})),opts,dv,set:e=>this.setState({dto:e.target.value}),goTo:()=>this.simDraft(+dv),mx:mn?'The AI makes '+pl(mn,'pick')+' for you on the way.':'None of your picks fall before then.',cls,hasCls:cls.length>0,h:y+' draft',live:on&&!mine,one:()=>this.simTo(0),all:()=>this.simTo(1),on:!!k,no:k?k.n:'',col:k?TM[k.t].col:'',id:k?TM[k.t].id:'',who:mine?'You are on the clock':k?TM[k.t].full+' are on the clock':'',sub:k?'Round '+k.r+'. '+(S.dl.length?'Last pick: '+S.p[S.dl[S.dl.length-1].p].n+' to '+TM[S.dl[S.dl.length-1].t].id:'First pick of the night'):'',
   next:next.map(p=>({id:TM[p.t].id,col:TM[p.t].col,n:p.n,ring:p.t===T?'nx':''})),hasOff:off.length>0,off,x:'Your picks: '+(mp.join(', ')||'none left')+'. The range on each card is his projected ceiling.',visits:pl(S.scout,'private workout')+' left',wall}}

 r_staff(V,S,s,R,T,ix){
  const t=S.t[T],op=S.phase==='STAFF',N={hc:'Head coach',oc:'Offensive coordinator',dc:'Defensive coordinator'};
  const fit=c=>c.k==='D'?(DSC[c.s]?G.side(R,T,DW,DSC[c.s][1]):null):OSC[c.s]?G.side(R,T,OW,OSC[c.s][1]):DSC[c.s]?G.side(R,T,DW,DSC[c.s][1]):null;
  V.sf={x:op?'Open now. Fire first, then hire.':'You can make changes right after the season.',cur:['hc','oc','dc'].map(k=>{const c=t[k];return{...this.photo(c.n?pic(FACES.c[c.n]):''),role:N[k],n:c.n||'Open',r:c.n?c.r:'',oc:oc(c.n?c.r:0),x:!c.n?'Pick a candidate below.':k==='oc'?'Runs '+OSC[t.os][0]:k==='dc'?'Runs '+DSC[t.ds][0]:'Lifts the whole roster and how fast it develops',can:op&&!!c.n,ft:s.cf===k?'Fire him for sure?':'Fire',fire:()=>{if(s.cf!==k)return this.setState({cf:k});G.fire(S,k);this.up({cf:''})}}}),
   rows:S.pool.filter(c=>!c.me).slice(0,60).map(c=>{const f=fit(c),at=G.sitting(S,c.n)>=0,b=[];if(op){if(!t.hc.n)b.push({t:'HC',go:()=>{G.hire(S,'hc',c.n);this.up({note:c.n+' is your head coach.'})}});if(!at&&c.k==='O'&&!t.oc.n)b.push({t:'OC',go:()=>{G.hire(S,'oc',c.n);this.up({note:c.n+' is your offensive coordinator.'})}});if(!at&&c.k==='D'&&!t.dc.n)b.push({t:'DC',go:()=>{G.hire(S,'dc',c.n);this.up({note:c.n+' is your defensive coordinator.'})}})}return{n:c.n,job:c.job,r:c.r,oc:oc(c.r),s:(OSC[c.s]||DSC[c.s]||[''])[0],f:f?rtf(f).toFixed(1):'',b}}).sort((a,b)=>b.b.length-a.b.length)}}

 r_league(V,S,s,R,T,ix){
  const L={sub:[['st','Standings'],['sc','Scores'],['br','Playoffs'],['ld','Leaders']].map(x=>({t:x[1],cls:'btn'+(s.lg===x[0]?' on':''),on:s.lg===x[0]?'true':'false',go:()=>this.setState({lg:x[0]})}))};L[s.lg]=true;const g=(g)=>({a:TM[g.a].id,h:TM[g.h].id,an:TM[g.a].name,hn:TM[g.h].name,ac:TM[g.a].col,hc:TM[g.h].col,as:g.s?g.s[0]:'',hs:g.s?g.s[1]:'',aw:g.s&&g.s[0]<g.s[1]?'mu':'',hw:g.s&&g.s[0]>g.s[1]?'mu':''});
  if(s.lg==='st'){const sd={AFC:G.seeds(S,'AFC'),NFC:G.seeds(S,'NFC')};L.div=[];for(const c of ['AFC','NFC'])for(const d of ['East','North','South','West'])L.div.push({n:c+' '+d,t:TM.filter(t=>t.conf===c&&t.div===d).sort((a,b)=>G.cmp(S)(a.i,b.i)).map(t=>{const x=S.t[t.i],k=sd[c].indexOf(t.i)+1,p=x.pf-x.pa;return{id:t.id,col:t.col,n:t.name,c:t.i===T?'ok':'',r:G.rec(S,t.i),pd:(p>0?'+':'')+p,s:k<=(S.year<2020?6:7)?k:''}})})}
  if(s.lg==='sc'){const w=clamp(s.lw||(S.phase==='REG'?Math.max(1,S.week-1):S.wks),1,S.wks);L.wt=S.year+' Week '+w;L.prev=()=>this.setState({lw:Math.max(1,w-1)});L.nxt=()=>this.setState({lw:Math.min(S.wks,w+1)});L.games=S.g.filter(x=>x.w===w).map(g)}
  if(s.lg==='br'){L.rounds=[];if(S.po){const P=S.po;P.h.forEach((r,i)=>L.rounds.push({n:P.names[i],g:r.map(g)}));if(S.phase==='PO')L.rounds.push({n:P.names[P.r],g:P.g.map(g)});L.brx=P.ch!=null?TM[P.ch].full+' won it all.':S.year<2020?'Six seeds a side. The top two rest in the first round.':'Seven seeds a side. The top seed rests in the first round.'}else{L.brx='If the season ended today.';for(const c of ['AFC','NFC']){const q=G.seeds(S,c);L.rounds.push({n:c+' wild card',g:(S.year<2020?[[5,2],[4,3]]:[[6,1],[5,2],[4,3]]).map(x=>g({a:q[x[0]],h:q[x[1]]}))})}}}
  if(s.lg==='ld'){const f=(n,q,k,u)=>({n,p:S.p.filter(p=>q.includes(p.p)&&p.s&&p.t!==-2).sort((a,b)=>b.s[k]-a.s[k]).slice(0,7).map(p=>({n:p.n,t:p.t>=0?TM[p.t].id:'FA',tc:p.t>=0?TM[p.t].col:'#44534D',v:nf(p.s[k]*10)/10>999?nf(p.s[k]):p.s[k]>999?nf(p.s[k]):p.s[k],go:()=>this.open(p.i)}))});L.lead=[f('Passing yards',['QB'],0),f('Passing touchdowns',['QB'],1),f('Rushing yards',['RB'],0),f('Receiving yards',['WR','TE'],1),f('Sacks',['EDGE','IDL','LB'],1),f('Interceptions',['CB','S','LB'],2)]}
  V.lg=L}

 drives(log,r){return log.map(l=>{const h=l.i===1,a=h?100-Math.max(l.e,l.f):Math.min(l.f,l.e);return{c:l.q>4?'OT':'Q'+l.q+' '+l.c,t:TM[h?r.h:r.a].id,col:TM[h?r.h:r.a].col,k:l.r,l:a,w:Math.max(1.5,Math.abs(l.e-l.f)),x:l.x,n:l.n,s:l.s[0]+'-'+l.s[1],tc:l.r==='TD'?'acc':''}}).reverse()}

 r_game(V,S,s,R,T,ix){
  const L=s.live;if(!L&&PB.live(S)&&G.myGame(S))return this.r_plays(V,S,s,R,T);
  if(L){const r=L.r,n=r.log.length,k=Math.min(L.k,n),done=k>=n,A=TM[r.a],H=TM[r.h],us=r.a===T?0:1,cur=k?r.log[k-1]:null,sc=done?r.s:cur?cur.s:[0,0],wp=x=>us?x:1-x,W=[.5,...r.log.slice(0,k).map(l=>l.wp)].map(wp);
   const box=(t)=>Object.keys(r.box).map(i=>({p:S.p[i],b:r.box[i]})).filter(x=>x.p.t===t).map(({p,b})=>{const z=k=>b[k]||0;let v=0,u='';if(p.p==='QB'){v=60+z('py')/8+z('pt')*18-z('ix')*14;u=nf(z('py'))+' yd, '+z('pt')+' TD, '+z('ix')+' INT'}else if(p.p==='RB'){v=z('ry')+z('rv')*.7+(z('rt')+z('ct'))*22;u=z('ry')+' rush, '+z('rv')+' rec, '+(z('rt')+z('ct'))+' TD'}else if(p.p==='WR'||p.p==='TE'){v=z('rv')+z('ct')*22;u=z('re')+' catches, '+z('rv')+' yd, '+z('ct')+' TD'}else if(z('tk')||z('sk')||z('in')){v=z('tk')*3+z('sk')*26+z('in')*42;u=z('tk')+' tkl, '+z('sk')+' sk, '+z('in')+' INT'}return{p,v,u}}).sort((a,b)=>b.v-a.v).slice(0,5).map(x=>this.vm(x.p,{sub:x.u}));
   const dr=this.drives(r.log.slice(0,k),r);
   const hu=r.hurt.filter(h=>h.t===T).map(h=>this.vm(S.p[h.p],{sub:h.n+', '+(h.w>=30?'season':pl(h.w,'week'))}));
   V.ga={live:true,lab:r.lab+': '+A.name+' at '+H.name,a:A.id,ac:A.col,hh:H.id,hc:H.col,as:sc[0],hs:sc[1],clk:done?'Final'+(r.ot?', overtime':''):cur?(cur.q>4?'Overtime':'Q'+cur.q+' '+cur.c):'Kickoff',line:done?'By quarter '+[0,1,2,3].map(q=>r.line[0][q]+'-'+r.line[1][q]).join(', '):'',wp:Math.round(W[W.length-1]*100)+'%',pts:W.map((w,i)=>(W.length<2?0:i/Math.max(n,1)*300).toFixed(1)+','+(57-w*54).toFixed(1)).join(' '),run:!done,pt:L.run?'Pause':'Resume',pause:()=>{const run=!L.run;this.setState({live:{...L,run}});if(run)setTimeout(()=>this.tick(),0)},skip:()=>{clearInterval(this.tm);this.setState({live:{...L,k:n,run:false}})},done,top:done?box(T):[],top2:done?box(us?r.a:r.h):[],hurt:hu,ok:!hu.length,dr};return}
  const m=G.myGame(S);if(!m){V.ga={none:true,nx:S.phase==='REG'?'You have a bye this week. Sim it and your injured players get a week closer.':S.phase==='PO'?'You are not playing this round.':'No games in the offseason. The next kickoff is Week 1.'};return}
  const o=m.a===T?m.h:m.a,e=G.edges(R,T,o),u=G.unit(S,R,T),v=G.unit(S,R,o),sg=x=>(x>0?'+':'')+x.toFixed(1),B=(a,x)=>({a,v:sg(x),c:x<-1.5?'led':x>1.5?'ok':'',x:clamp(50+x*4,4,100),y:clamp(50-x*4,4,100)}),A=q=>rt(G.avg(R,o,q),q);
  const p=1/(1+Math.exp(-(((u.o+u.d)-(v.o+v.d))*.11+(m.h===T?.2:-.2)))),P=(g,k,t,x)=>({t,x,cls:'sch'+(s.plan[g]===k?' on':''),on:s.plan[g]===k?'true':'false',go:()=>this.setState({plan:{...s.plan,[g]:k}})});
  V.ga={pre:true,h:(S.phase==='PO'?S.po.names[S.po.r]:'Week '+S.week)+': '+(m.a===T?'at ':'vs ')+TM[o].full,kick:()=>this.kick(),play:()=>this.pbStart(),sim:()=>this.pbEnd(),cmp:[B('Your offense against their defense',u.o-v.d),B('Your defense against their offense',u.d-v.o),B('Your run game against their front',e.run),B('Your passing game against their coverage',e.pass),B('Your rush against their line',e.rush)],odds:'Your chance to win: '+Math.round(p*100)+'%.',
   oh:'Their front rates '+A('IDL')+' inside and '+A('LB')+' at linebacker. Corners rate '+A('CB')+'.',op:[P('o','bal','Balanced','No lean, no risk'),P('o','run','Lean on the run','Pays off if your line and backs beat their front'),P('o','pass','Throw early','Pays off if your passing game beats their coverage')],
   dh:'Quarterback '+(G.st(R,o,'QB')[0]?last(G.st(R,o,'QB')[0].n):'')+' rates '+A('QB')+', receivers '+A('WR')+', backs '+A('RB')+'.',dp:[P('d','bal','Base defense','Play it straight'),P('d','box','Load the box','For teams that live on the ground'),P('d','shell','Two deep, no big plays','For a dangerous passer'),P('d','blitz','Bring pressure','More sacks and turnovers, more big plays allowed')]}}

 r_plays(V,S,s,R,T){
  const g=S.pg,c=this.pbc(),me=c.me,A=TM[g.a],H=TM[g.h],opp=TM[c.T[1-me]],over=g.ph==='over',off=g.pos===me,snap=g.ph==='snap',i=g.pos,X=(y,k)=>8+(k===1?100-y:y)*.84,mineUp=PB.yours(g,me),half=g.q===2||g.q>=4;
  const W=[.5,...g.log.map(l=>l.wp),PB.wp(g)].map(w=>me?w:1-w),pct=x=>Math.round(x*100)+'%',best=over?null:off?PB.auto(g,c):g.ai.d,ds=100-g.yl+17;
  const B=(k,t,x,go)=>({t,x,cls:'pc'+(k===best?' rec':''),rec:k===best,go:()=>this.pbGo(go||((S,c,g)=>off?PB.step(S,c,g,k):PB.step(S,c,g,null,k)))}),grp=[];
  if(!over){if(g.ph==='pat')grp.push({h:'After the touchdown',l:[B('xp','Kick the extra point','One point, almost always good'),B('two','Go for two','About a coin flip from the 2')]});
   else if(g.ph==='ko')grp.push({h:'Kickoff',l:[B('kick','Kick deep','Trust your defense to get it back'),B('onside','Onside kick','Recovered about one time in eleven')]});
   else if(off){const sp=[];if(g.dn===4||half&&g.t<40){if(ds<=66)sp.push(B('fg','Field goal, '+ds+' yards',pct(PB.fg(g,c,i))+' from here'))}if(g.dn===4)sp.push(B('punt','Punt','Give them a long field'));
    if(g.q===4&&g.sc[me]>g.sc[1-me]||g.q===2&&g.t<60)sp.push(B('kneel','Take a knee','Run the clock, risk nothing'));if(g.cr&&half&&g.t<90&&g.dn<4)sp.push(B('spike','Spike it','Stop the clock, lose the down'));
    if(sp.length)grp.push({h:g.dn===4?'Fourth down':'Clock',l:sp});const O=k=>B(k,OP[k][1],OP[k][2]);
    grp.push({h:g.dn===4?'Go for it: run':'Run',l:['in','out','draw'].concat(g.tg<=2?['sneak']:[]).map(O)},{h:g.dn===4?'Go for it: pass':'Pass',l:['quick','screen','cross','pa','deep'].map(O)})}
   else grp.push({h:'Your defense',l:Object.keys(DP).map(k=>B(k,DP[k][0],DP[k][1]))})}
  const seg=(v,k,t,f)=>({t,cls:'btn sm'+(v===k?' on':''),on:v===k?'true':'false',go:f}),lp=g.pl[0],spot=g.yl===50?'midfield':'the '+(g.yl<50?TM[c.T[i]].id:TM[c.T[1-i]].id)+' '+(g.yl<50?g.yl:100-g.yl),tp=TEMPO[off?g.tp:'n'],sim=(t,k)=>({t,go:()=>this.pbGo((S,c,g)=>PB.run(S,c,g,k))}),q=g.q>4?'Overtime':'Q'+g.q;
  V.pb={on:true,lab:(S.phase==='PO'?S.po.names[S.po.r]:'Week '+S.week)+': '+A.name+' at '+H.name,a:A.id,ac:A.col,hh:H.id,hc:H.col,as:g.sc[0],hs:g.sc[1],ap:!over&&i===0,hp:!over&&i===1,clk:over?'Final'+(g.q>4?', overtime':''):q+' '+PB.clk(g),to:'Timeouts: you '+g.to[me]+', '+opp.name+' '+g.to[1-me],wp:pct(W[W.length-1]),pts:W.map((w,n)=>(n/Math.max(W.length-1,1)*300).toFixed(1)+','+(57-w*54).toFixed(1)).join(' '),
   over,end:()=>this.pbEnd(),won:g.sc[me]>g.sc[1-me]?'You win':g.sc[me]<g.sc[1-me]?'You lose':'It ends in a tie',play:!over,
   sit:over?'':g.ph==='pat'?(off?'Touchdown. Your call.':'Touchdown, '+opp.name):g.ph==='ko'?'You are kicking off':ord(g.dn)+' & '+(g.yl+g.tg>=100?'goal':g.tg)+' at '+spot,who:off?'You have the ball':opp.name+' have the ball',look:snap?g.look:'',
   ball:X(g.ph==='pat'?98:g.yl,i).toFixed(2),fd:X(Math.min(100,g.yl+g.tg),i).toFixed(2),hasFd:snap&&g.yl+g.tg<100,tl:Math.min(X(g.dr?g.dr.f:g.yl,i),X(g.yl,i)).toFixed(2),tw:(Math.abs(g.yl-(g.dr?g.dr.f:g.yl))*.84).toFixed(2),dir:i===0?'ball r':'ball',bc:TM[c.T[i]].col,
   grp,lp:lp&&!over?{x:lp.x,y:lp.y===''?'':typeof lp.y==='number'?(lp.y>0?'+':'')+lp.y:lp.y,v:lp.v,cls:'lp '+((lp.k==='td'||lp.k==='big'||lp.k==='bad')?((lp.i===me)===(lp.k!=='bad')?'good':'worse'):'')}:null,hasLp:!!lp&&!over,
   tempo:off&&snap?[['n','Normal'],['h','Hurry up'],['b','Burn clock']].map(x=>seg(g.tp,x[0],x[1],()=>this.pbGo((S,c,g)=>{g.tp=x[0]}))):[],hasT:off&&snap,run:g.cr&&snap,rx:g.cr&&snap?'Clock is running'+(half&&g.t<=tp[1]+3?'. The next snap takes about '+tp[1]+' seconds, so time may run out':''):'',canTo:!!(g.cr&&snap&&g.to[me]),tot:'Timeout ('+g.to[me]+' left)',tout:()=>this.pbGo((S,c,g)=>{PB.timeout(g,me)}),
   you:[['both','Both sides'],['off','Offense only'],['def','Defense only']].map(x=>seg(g.you,x[0],x[1],()=>this.pbGo((S,c,g)=>{g.you=x[0]}))),
   sims:[sim('Coordinator calls this one','play'),sim('Sim this drive','drive'),sim('Sim to my next drive','ball')].concat(g.q<=2?[sim('Sim to halftime','half')]:g.q===3||g.q===4&&g.t>120?[sim('Sim to the 2-minute warning','two')]:[]).concat([{t:'Sim to the final',go:()=>this.pbGo((S,c,g)=>PB.run(S,c,g,'final'))}]),
   hasLog:g.pl.length>0,log:g.pl.slice(0,10).map(l=>({c:(l.q>4?'OT':'Q'+l.q)+' '+l.c,t:TM[c.T[l.i]].id,col:TM[c.T[l.i]].col,d:l.d,x:l.x,v:l.v,y:l.y===''?'':typeof l.y==='number'?(l.y>0?'+':'')+l.y:l.y,yc:l.k==='td'||l.k==='big'?'acc':typeof l.y==='number'&&l.y<0?'led':''})),dr:this.drives(g.log,g),hasDr:g.log.length>0}}

 card(V,S,s,R,T,ix){
  const close=()=>this.setState({sel:null,cf:'',deals:null});
  if(s.sel.k==='c'){const c=S.cls.find(x=>x.i===s.sel.i);if(!c||c.gone)return;const k=S.phase==='DRAFT'?G.pk(S):null,mine=k&&k.t===T;
   V.pl={on:true,close,...who(c.n),...this.photo(''),tc:'var(--a6)',n:c.n,sub:c.sc+', age '+c.a+', board rank '+c.rk,p:c.p,col:COL[c.p],o:c.sct?rt(c.o,c.p):'?',pot:c.sct?'today, ceiling '+rt(c.q,c.p):'Ceiling '+rt(c.lo,c.p)+' to '+rt(c.hi,c.p),st:'You rate '+rt(G.avg(R,T,c.p),c.p)+' at '+c.p+' now. '+(G.needOf(R,T,c.p)>.5?'This is a need.':G.needOf(R,T,c.p)<0?'You are set here.':'He would push for snaps.'),scout:!c.sct,vt:S.scout>0?'Private workout ('+S.scout+' left)':'No workouts left',visit:()=>{if(S.scout<1)return;S.scout--;c.sct=1;this.up({})},canDraft:mine,dt:k?'Draft him at No. '+k.n:'',draft:()=>{G.take(S,k,c,null);this.offK=null;this.up({sel:null,note:c.n+' is yours.',tab:S.phase==='CAMP'?'roster':'draft'})}};return}
  const p=S.p[s.sel.i];if(!p||p.t===-2)return;const mine=p.t===T,free=p.t===-1,d=G.deadIf(p,ix),mx=Math.max(1,...p.c.slice(ix).map(c=>c[0])),cy=G.capY(S),fa=S.phase==='FA',n=p.c.length-ix;
  const can=!s.re&&(mine&&n<=2&&(S.tries[p.i]||0)<4&&S.phase!=='PO')||(free&&S.phase!=='PO'&&S.phase!=='RESIGN'&&S.phase!=='STAFF'),O={s:s.ps,g:s.pg},w=can?G.will(S,p,s.pr,s.po,O):0,act=[],A=(t,go)=>act.push({t,go});
  if(mine){
   if(S.phase==='RESIGN'&&n<=0&&!S.tagged)A('Franchise tag, '+$M(G.tagCost(p)),()=>{G.tag(S,p);this.up({note:p.n+' is tagged.'})});
   if(G.canRe(S,p)&&!s.re)A('Restructure, up to '+$M(G.reSave(S,p)),()=>this.setState({re:true,rf:1,cf:''}));
   if(n>0){A('Shop him',()=>{if(!G.open(S))return this.setState({note:'The trade deadline has passed.'});this.setState({deals:G.shop(S,R,p)})});
    A('Add to a trade',()=>this.go('trade',{ma:s.ma.includes(p.i)?s.ma:s.ma.concat([p.i])}));
    A(s.cf==='cut'?'Confirm release, '+$M(d.all)+' dead':'Release',()=>s.cf==='cut'?this.cutP(p.i):this.setState({cf:'cut'}))}}
  else if(!free&&n>0)A('Trade for him',()=>this.go('trade',{tt:p.t,th:[p.i]}));
  V.pl={on:true,close,...who(p.n),...this.photo(faceOf(p,S.year)),tc:p.t>=0?TM[p.t].col:'var(--a6)',n:p.n,sub:(free?'Free agent':TM[p.t].full)+', age '+p.a+(p.dr?', No. '+p.dr+' pick in '+p.dy:''),p:p.p,col:COL[p.p],o:rt(p.o,p.p),pot:p.a<26&&rt(p.q,p.p)>rt(p.o,p.p)?'Ceiling '+rt(p.q,p.p):'',inj:inj(p),st:stat(p)?this.ly()+': '+stat(p):'',why:!!p.k&&s.tab!=='con',k:p.k?[{n:'Production',v:p.k[0]},{n:'Playing time',v:p.k[1]},{n:'Pay and pedigree',v:p.k[2]}]:[],
   hasC:!free,c:p.c.slice(ix).map((c,i)=>({y:cy+i,w:Math.max(3,c[0]/mx*100),v:$M(c[0])})),dead:n<=0?'His deal expires when free agency opens.':'Cut him now: '+$M(d.all)+' dead money.',
   ...this.terms(S,s,p,mine,can,O,ix),offer:can,ot:mine?(n<=0?'Re-sign him':'Extend him'):fa?'Make an offer':'Sign him',av:$M(s.pr),yv:s.po,am:()=>this.step(-1),ap:()=>this.step(1),ym:()=>this.setState({po:Math.max(1,s.po-1)}),yp:()=>this.setState({po:Math.min(5,s.po+1)}),mood:w>=1.08?'Loves it.':w>=.985?'Likes it.':w>=.92?'Close.':'Far apart.',moodx:'He is asking '+$M(G.ask(S,p))+' for '+pl(G.yrs(p),'year')+'. '+['He follows the money.','He wants security: years and guarantees.',G.pct(S.t[T])>=.5?'He wants to win, and you do.':'He wants to win, so losing costs you extra.'][G.cares(p)],sendT:mine?(n<=0?'Offer the deal':'Offer the extension'):fa?(S.offers[p.i]?'Update offer':'Put in offer'):'Sign him',send:()=>this.send(),has:!!S.offers[p.i],pull:()=>{delete S.offers[p.i];this.up({note:'Offer withdrawn.'})},
   acts:act.length>0,act,shop:!!s.deals,nodeal:!!s.deals&&!s.deals.length,deals:(s.deals||[]).map(o=>({t:TM[o.t].full,x:o.g.map(k=>k.y+' round '+k.r+(k.n?' (No. '+k.n+')':'')).join(', '),go:()=>this.doTrade(o.t,[p],o.g)}))}}
}

VIEW=makeView(document.getElementById('view').textContent);
ReactDOM.createRoot(document.getElementById('app')).render(h(Safe,null,h(App)));
