'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm');
const {api,rooms,view,R,autoAns,doEffect,endTurn}=require('../server');
let seed=17;
Math.random=()=>((seed=seed*16807%2147483647)/2147483647);
const pick=a=>a[Math.floor(Math.random()*a.length)];
const html=fs.readFileSync(require.resolve('../public/index.html'),'utf8');
const app={scrollIntoView(){}};
let click;
const browser=vm.createContext({document:{querySelector:()=>app,addEventListener(type,handler){if(type==='click')click=handler}},localStorage:{},location:{search:''},URLSearchParams,setTimeout(){}});
vm.runInContext(html.split('<script>')[1].split('</script>')[0]+';globalThis.paint=data=>{S=data;render()}',browser);
function create(n,refuge=true,hz=false,promos=false,variant=false){
  const host=api({a:'create',name:'C'});
  const r=rooms.get(host.room);
  for(let i=1;i<n;i++)api({a:'join',room:r.code,name:'A'+i});
  r.send=(pid,a,m={})=>{
    const reply=api({a,room:r.code,pid,tk:r.players.find(x=>x.id===pid).tk,...m});
    assert.equal(reply.err,undefined,JSON.stringify([a,m,reply,r.g?.await]));
  };
  r.send(host.pid,'setCreature',{pick:host.pid});
  r.send(host.pid,'refuge',{v:refuge});
  if(variant)r.send(host.pid,'variant',{v:true});
  if(promos)r.send(host.pid,'promos',{drone:true,fog:true});
  if(hz)r.send(host.pid,'hz',{on:true,draft:hz==='draft'});
  browser.paint(view(r,host.pid));
  r.send(host.pid,'start');
  const g=r.g;
  if(refuge){
    assert.equal(g.rescue,5);if(g.maze){assert(g.maze.pile.some(x=>x.key==='l10'));assert.equal(g.reserve[10],0)}else assert.equal(g.reserve[10],3);
    assert.equal(g.r.dna,Math.ceil((n-1)/2));
    assert.equal(g.r.visible.length,2);
    assert(g.r.decks[1].includes("e32"));
    assert.equal(g.r.decks[1].length+g.r.decks[2].length,33);
    assert.equal(g.r.decks[1].filter(k=>R.D[k].name==='Розум').length,1);
    assert.equal(g.r.decks[1].filter(k=>R.D[k].name==='Кмітливість').length,1);
    assert.equal(g.await.pid,g.cid);
    for(const id of g.order){
      const prompt=view(r,id).g.await;
      assert.equal(prompt.pid,id);
      assert.deepEqual(prompt.options.map(o=>o.card),g.P[id].offer);
    }
    assert.equal(g.hunt.deck.concat(g.hunt.hand).filter(x=>R.D[x.k]).length,17);
    assert.equal(g.surv.deck.concat(...Object.values(g.P).map(p=>p.surv)).filter(x=>R.D[x.k]).length,17);
    assert(api({...host,pid:g.order[0],tk:r.players[1].tk,a:'answer',v:{seq:g.await.seq,i:0}}).err);
  }else if(variant){
    assert.equal(g.rescue,7-n);assert.equal(g.await.pid,g.cid);assert.equal(g.await.options.length,3);
    assert(g.order.every(id=>/^a[0-5]$/.test(g.P[id].avatar)));
    assert(!g.hunt.deck.concat(g.hunt.hand,g.surv.deck).some(x=>R.D[x.k]));
  }else assert(!g.hunt.deck.concat(g.hunt.hand,g.surv.deck).some(x=>R.D[x.k]));
  return r;
}
function answer(r,i=0){
  const a=r.g.await;r.send(a.pid,'answer',{v:{seq:a.seq,i}});
}
function setup(r){while(r.g.phase==='setup')answer(r);return r.g}
for(const fresh of [true,false]){
  const room=create(3),g=setup(room),[a,b]=g.order;
  g.r.shown=['e32'];g.r.fresh=fresh?['e32']:[];
  g.P[b].disc.push(g.P[b].hand.pop());
  const turn=R.evolution(room);
  let prompt=turn.next().value;
  if(!fresh){
    assert.equal(prompt.pid,a);
    prompt=turn.next({seq:prompt.seq,i:0}).value;
  }
  assert.equal(prompt.pid,g.cid);
  assert.equal(g.P[a].disc.length,fresh?0:1);
  assert.equal(g.P[b].disc.length,1);
}
function rules(){
  const r=create(3),g=setup(r),id=g.order[0],p=g.P[id],e={pid:id,card:10,loc:10};
  assert.equal(g.r.hand.length,3);assert.deepEqual(view(r,id).g.r.hand,[]);
  assert.equal(doEffect(g,r,e,10).next().done,true);assert(!p.removed);
  g.r.shown=['e0'];const gen=doEffect(g,r,e,10),a=gen.next().value;
  gen.next({seq:a.seq,i:0});assert(p.removed);assert(!g.r.shown.length);
  g.r.pos=5;g.r.visible=['v0'];g.r.dna=2;p.avatar='a8';p.surv=[];
  assert(!R.actions(g,{...e,loc:1}).save);
  assert(!R.actions(g,{...e,loc:4,t:true}).save);
  assert(R.actions(g,{...e,loc:4}).save);
  const save=R.effect(r,e,'save'),v=save.next().value;save.next({seq:v.seq,i:0});
  assert.equal(g.r.dna,0);assert.equal(g.r.visible.length,0);assert.equal(p.saved.length,1);
  p.saved=[];g.flags.fort=true;assert(!R.actions(g,{...e,loc:5}).fort);
  const index=g.r.index;doEffect(g,r,e,8).next();doEffect(g,r,e,8).next();assert.equal(g.r.index,index+1);
  g.tokensSet=true;g.tokens.creature=3;
  endTurn(r);assert.equal(g.tokensSet,false);assert.equal(g.tokens.creature,null);assert.equal(g.r.pos,1);assert.equal(g.r.visible.length,2);
  answer(r,1);assert.equal(g.turn,2);assert.equal(g.r.dna,g.r.track[g.r.index]==='dna'?2:3);
  g.r.index=g.r.track.length-2;R.effect(r,e,'fort').next();assert.equal(g.over,'astro');
  const b=create(2),z=setup(b);z.r.hand=['e0'];z.r.dna=1;
  endTurn(b);answer(b);answer(b,z.await.options.findIndex(x=>x.card==='e0'));
  assert(!R.active(z,0));answer(b);assert(R.active(z,0));
  const w=create(4);while(w.g.await.pid===w.g.cid)answer(w);w.send(w.g.await.pid,'leave');setup(w);
}
function play(n,mode,paint){
  const r=create(n,mode>0&&mode<4,mode===6?'draft':mode===5||mode===2,mode===3,mode===4),g=r.g,c=g.cid;
  for(let step=0;step<1200;step++){
    const a=g.await;
    if(paint)for(const id of new Set([c,a?.pid||g.order[0]]))browser.paint(view(r,id));
    if(g.r){
      const pub=R.view(g,c);
      assert(pub.stock>=0&&pub.dna>=0&&pub.shown.length<=4);
      assert.equal(pub.stock+pub.dna+pub.drops.length+pub.traps.length+pub.predator,10);
      for(const p of Object.values(g.P)){
        const cards=p.played.concat(p.hand,p.disc,p.extra);
        assert.equal(new Set(cards).size,cards.length);
      }
    }
    if(g.over)return;
    if(a){
      if(a.kind==='refuge'){
        let i=Math.floor(Math.random()*a.options.length);
        if(a.title.startsWith('Еволюція ·')&&a.options.some(o=>o.card))i=a.options.findIndex(o=>o.card);
        answer(r,i);
      }else if(a.kind==='window'||a.kind==='window2'){
        r.send(g.order.find(id=>!g.P[id].ready)||c,'ready');
      }else{
        const v=a.kind==='choose'?{t:pick([...Object.keys(a.more),a.canEffect?'effect':'skip'])}:autoAns(g,a);
        r.send(a.pid,'answer',{v});
      }
    }else if(g.phase==='recon'){
      const id=g.order.find(i=>!g.P[i].locked);
      if(!id)r.send(c,'toHunt');
      else{
        const p=g.P[id],hand=p.hand.length?p.hand:p.disc;
        const play=hand.slice().sort(()=>Math.random()-.5).slice(0,p.mode&&p.mode!=='fjord'?2:1);
        r.send(id,'submit',{action:p.hand.length?'none':'surrender',play});
      }
    }else if(g.phase==='hunt'){
      const ca=g.hunt.hand.find(x=>R.D[x.k]?.phase===2&&x.k!=='h0');
      const act=g.r&&R.abilities(g)[0];
      if(act)r.send(c,'ability',{n:act});
      else if(ca&&g.flags.huntPlayed<g.huntLimit)r.send(c,'playHunt',{id:ca.id});
      else r.send(c,'tokens',{creature:pick([1,2,3,4,5]),target:[2],artemia:Array.from({length:g.hunt.need.artemia},()=>pick([1,2,3,4,5]))});
    }else if(g.phase==='end')r.send([c,...g.order].find(i=>!g.endReady.includes(i)),'endready');
    else throw Error(g.phase);
  }
  throw Error('stall '+JSON.stringify(g.await));
}
function interactions(){
  const r=create(2),g=setup(r),id=g.order[0],p=g.P[id],s=g.r;
  p.avatar='a8';p.surv=[{id:100,k:'s12'}];s.dna=0;s.hand=['e0'];
  endTurn(r);answer(r);answer(r,g.await.options.findIndex(o=>o.card==='e0'));
  assert.equal(g.await.pid,id);answer(r);
  assert.equal(s.dna,1);assert.deepEqual(s.shown,[]);assert(!s.hand.length);answer(r);
  p.surv=[];s.pos=10;s.open=true;g.flags.block=true;
  endTurn(r);assert.equal(s.pos,1);assert.equal(s.dna,1);assert.equal(g.phase,'recon');
  g.flags.cnt.h3=1;const index=s.index;R.effect(r,{pid:id},'fort').next();assert.equal(s.index,index);
  R.dna(g,100);assert.equal(s.dna,10);R.dna(g,-100);assert.equal(s.dna,0);
  s.shown=['e5','e9','e11','e28'];s.hand=['e0'];g.flags.cnt.h3=0;
  endTurn(r);answer(r);answer(r,g.await.options.findIndex(o=>o.card==='e0'));
  assert.equal(g.await.options.length,4);answer(r);assert.equal(s.shown.length,4);assert(!s.shown.includes('e5'));
  p.avatar='a13';p.will=1;g.hunt.hand=[];p.surv=[];
  const prev=g.assim;
  r.send(id,'submit',{play:[2]});r.send(g.cid,'toHunt');r.send(g.cid,'tokens',{creature:2});
  while(g.await)r.send(g.await.pid,'answer',{v:autoAns(g,g.await)});
  assert.equal(p.will,3);assert.equal(g.assim,prev-1);
  p.avatar='a12';p.disc=[];p.played=[4];p.hand=[1,2,3,5];s.shown=[];g.flags.block=true;
  endTurn(r);assert.deepEqual(view(r,g.cid).g.P[id].disc,[]);assert.deepEqual(view(r,id).g.P[id].disc,[4]);
  g.rescue=16;p.surv=[{id:101,k:'s0'}];endTurn(r);answer(r);assert.equal(g.over,'astro');
  const five=create(7),f=setup(five);
  assert.equal(f.r.hand.length,5);assert.equal(f.r.dna,3);
  const promo=create(2,true,false,true),m=setup(promo);
  assert.equal(m.ids[6],'lDrone');assert.equal(m.ids[9],'lFog');
  const pe={pid:m.order[0],card:9,loc:9};
  for(const key of ['swamp','shelter','rubble','spring','artefact']){
    m.fog=[key,'lair'];
    const effect=doEffect(m,promo,pe,9),prompt=effect.next().value;
    assert.equal(prompt.pid,pe.pid);
    const place=prompt.options[0].place;
    assert(place.fog&&place.name&&place.text);
    assert.equal(place.key,key);
    assert.deepEqual(m.fog,['lair']);
    if(key==='swamp')assert(!m.P[pe.pid].ret.includes(9));
    let next=effect.next(autoAns(m,prompt));
    for(let i=0;!next.done&&i<10;i++)next=effect.next(autoAns(m,next.value));
    assert(next.done);
    assert.deepEqual(m.fog,['lair',key]);
  }
  assert(m.P[pe.pid].ret.includes(9));
}
function photographedTracks(){
  for(const [n,distance] of [[2,6],[3,8],[4,10],[5,10],[6,13],[7,16]]){
    const room=create(n),g=setup(room),r=g.r,id=g.order[0];
    const small=n<=4;
    const saved=g.order.flatMap(pid=>g.P[pid].saved);
    assert.equal(saved.length,n===2?1:0);
    assert.equal(new Set([...r.visible,...r.people,...saved]).size,20);
    assert.equal(r.visible.length,2);
    assert.equal(r.dna,Math.ceil((n-1)/2));
    assert.equal(r.track.length,small?11:17);
    assert.equal(r.track.length-1-r.index,distance);
    assert.equal(r.track[r.index],'');
    assert.deepEqual(r.track,small?
      ['','return','','return','','draw',['open','reserve'],'remove','will','','win']:
      ['','dna','return','','dna','return','','','return','open','remove','','empty','','will','','win']);
    for(const p of Object.values(g.P)){p.avatar='a8';p.surv=[];p.saved=[];p.will=2}
    const step=()=>R.effect(room,{pid:id},'fort');
    function advance(){
      const gen=step();let res=gen.next();
      while(!res.done){
        const a=res.value;
        assert.equal(a.kind,'refuge');
        res=gen.next({seq:a.seq,i:0});
      }
    }
    const gate=small?6:9;
    while(r.index<gate-1)advance();
    assert(!r.open);
    if(small)assert(g.order.every(i=>g.P[i].surv.length===1));
    else assert.equal(r.dna,Math.ceil((n-1)/2)-(n-5));
    g.flags.cnt.h14=1;advance();
    assert(!r.open);assert(g.order.every(i=>g.P[i].hand.length===5));
    delete g.flags.cnt.h14;r.index--;
    if(n===4){g.P[id].hand.push(6);g.reserve[6]--}
    advance();assert(r.open);
    assert(g.order.every(i=>g.P[i].hand.length===(small?6:5)));
    r.shown=['e0'];advance();assert.equal(r.shown.length,0);
    while(r.index<r.track.length-2)advance();
    assert(!g.over);
    assert(g.order.every(i=>g.P[i].will===3&&g.P[i].surv.length===1));
    advance();assert.equal(g.over,'astro');
  }
}
function artefactLobby(){
 const c=api({a:'create',name:'Host'}),b=api({a:'join',room:c.room,name:'Guest'}),room=rooms.get(c.room);
 for(const key of ['artefact','artefactMove','artefactWard','artefactCopy','random']){
   assert(api({...c,a:'baseTen',key}).ok);
   browser.paint(view(room,c.pid));
   assert.equal((app.innerHTML.match(/name="baseTen"/g)||[]).length,5);
   assert(app.innerHTML.includes('value="'+key+'" checked'));
   browser.paint(view(room,b.pid));
   assert(!app.innerHTML.includes('name="baseTen"'));
   assert(app.innerHTML.includes('relics'));
 }
 const baseCount=()=>((app.innerHTML.split('class="bay sectors baseview"')[1]||'').split('</section>')[0].match(/class="sitecard"/g)||[]).length;
 assert.equal(baseCount(),10);
 assert(api({...c,a:'refuge',v:true}).ok);
 for(const player of [b,c]){
   browser.paint(view(room,player.pid));
   assert.match(app.innerHTML,/id="variant" checked disabled/);
   assert.equal(baseCount(),5);
 }
 assert(api({...c,a:'refuge',v:false}).ok);
 browser.paint(view(room,c.pid));
 assert.doesNotMatch(app.innerHTML,/id="variant" checked/);
 assert.equal(baseCount(),10);
 assert(api({...c,a:'hz',on:true,slots:[1,8]}).ok);
 browser.paint(view(room,c.pid));
 assert.equal(baseCount(),8);
 assert(api({...c,a:'hz',on:true}).ok);
 browser.paint(view(room,c.pid));assert(!app.innerHTML.includes('name="baseTen"'));
 assert(api({...c,a:'hz',on:true,draft:true}).ok);
 browser.paint(view(room,c.pid));assert(app.innerHTML.includes('value="random" checked'));
 rooms.delete(c.room);
}
async function boardSelection(){
 const room=create(2,false),g=room.g,id=g.order[0],p=g.P[id];
 const press=(a,v)=>click({preventDefault(){},target:{closest:()=>({dataset:{a,v}})}});
 p.hand=[1,2,3];p.disc=[4,5];
 browser.paint(view(room,id));
 assert.doesNotMatch(app.innerHTML,/class="handplace"|data-a="play"/);
 assert.match(app.innerHTML,/Маршрут · 0\/1/);
 await press('tile',1);
 assert.match(app.innerHTML,/Маршрут · 1\/1/);
 assert.match(app.innerHTML,/aria-pressed="true" data-v="1"/);
 await press('act','resist2');
 await press('res',4);await press('res',5);await press('tile',5);
 assert.match(app.innerHTML,/aria-pressed="true" data-v="5"/);
 await press('act','surrender');await press('tile',4);
 assert.match(app.innerHTML,/aria-pressed="true" data-v="4"/);
 room.send(id,'submit',{play:[1]});
 browser.paint(view(room,id));await press('swopen');await press('tile',3);
 assert.match(app.innerHTML,/aria-pressed="true" data-v="3"/);
 assert.doesNotMatch(app.innerHTML,/class="handplace"|data-a="swsel"/);
 await press('swcancel');
 rooms.delete(room.code);
}
function checkTrackSides(){
 const expected={classic:[12,13,14,15,16,17],alternating:[7,9,11,13,15,17]};
 const rolls=new Set();
 for(const key of ['classic','alternating','random'])for(let n=2;n<=7;n++){
   const host=api({a:'create',name:'C'}),r=rooms.get(host.room);
   let guest;
   for(let i=1;i<n;i++)guest=api({a:'join',room:r.code,name:'A'+i});
   const set=(player,key)=>api({...player,a:'trackSide',key});
   assert.equal(view(r,guest.pid).trackSide,'classic');
   assert(set(guest,key).err);assert(set(host,'other').err);assert(set(host,key).ok);
   browser.paint(view(r,guest.pid));
   assert.equal((app.innerHTML.match(/name="trackSide"[^>]*disabled/g)||[]).length,3);
   assert(app.innerHTML.includes('name="trackSide" value="'+key+'" checked'));
   api({...host,a:'setCreature',pick:host.pid});
   assert(api({...host,a:'start'}).ok);assert(set(host,'classic').err);
   const g=r.g,side=g.trackSide;
   if(key==='random')rolls.add(side);else assert.equal(side,key);
   assert.equal(g.rescue,7-n);assert.equal(g.assim,23+n);
   assert.deepEqual(view(r,host.pid).g.artemiaSpaces,expected[side]);
   for(let i=0;i<18;i++){
     g.rescue=i;
     const v=view(r,guest.pid).g;
     assert.equal(v.trackSide,side);assert.equal(v.bonus,expected[side].includes(i));
   }
   browser.paint(view(r,guest.pid));
   assert.equal((app.innerHTML.match(/class="seg A"/g)||[]).length,6);
   if(n===2){
     g.rescue=7;g.hunt.hand=[];g.P[guest.pid].surv=[];
     assert(api({...guest,a:'submit',play:[1]}).ok);assert(api({...host,a:'toHunt'}).ok);
     const result=api({...host,a:'tokens',creature:2,artemia:[3]});
     assert.equal(!!result.ok,side==='alternating');
   }
   rooms.delete(r.code);
 }
 assert.equal(rolls.size,2);
}
async function locationPrompts(){
 const room=create(2,false),g=room.g,id=g.order[0];
 const v=view(room,id);
 v.my.hand=[2,3,4,5];
 browser.paint(v);
 const show=a=>browser.prompt(a);
 const zone=show({kind:'zona'});
 for(const key of Object.keys(v.defs.SURV)){
   assert(browser.cardInfo({survival:key}).includes(v.defs.SURV[key].text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')));
 }
 for(const kind of ['dsurv','shelter']){
   const choice=show({kind,cards:[{id:1,k:'hybnyi'}]});
   assert(choice.includes(v.defs.SURV.hybnyi.text));
 }
 v.g.hunt.top='fobia';
 assert(browser.copyPreview(v.defs.HUNT.spohad).includes(v.defs.HUNT.fobia.text));
 v.g.hunt.top=null;
 assert.equal((zone.match(/class="placePick"/g)||[]).length,4);
 for(const n of v.my.hand){
   assert(zone.includes('data-a="ans-dl" data-v="'+n+'"'));
   assert(zone.includes(v.defs.LOC[n][0]));
 }
 assert.match(show({kind:'nexus',opts:[2]}),/data-j="{&quot;loc&quot;:2}"/);
 assert.match(show({kind:'lair',copyLocs:[4]}),/class="placePick"/);
 const supply=R.location(g,id,'Взяти з запасу',[6,7,8,9,10],true).next().value;
 const supplyHTML=show(supply);
 for(const n of [6,7,8,9,10])assert(supplyHTML.includes('<span class="placeText">'+v.defs.LOC[n][1]+'</span>'));
 const opts=R.location(g,id,'Виберіть',[4,3],true).next().value;
 assert.equal(opts.options[0].place.slot,4);
 assert.match(show(opts),/Пропустити/);
 g.await=opts;assert.equal(view(room,g.cid).g.await.options,undefined);g.await=null;
 const sealed=structuredClone(v);sealed.g.ids[6]='sealed';
 browser.paint(sealed);
 assert.equal(browser.cardInfo({place:{slot:6}}),'');
 const hidden=show({...opts,options:[{place:{slot:6}}]});
 assert.match(hidden,/Під «Лігво»/);assert(!hidden.includes('Болото'));assert(!hidden.includes(v.defs.LOC[6][1]));
 browser.paint(v);
 await click({preventDefault(){},target:{closest:()=>({dataset:{a:'keep',v:'3'}})}});
 assert.match(show({kind:'krik'}),/data-v="3" aria-pressed="true"/);
 rooms.delete(room.code);
}
async function epidemic(){
 const r=create(3,false),g=r.g,[first,second]=g.order;
 const card={id:g.nid++,k:'epidemia'};
 g.hunt.hand=[card];
 const paint=()=>browser.paint(view(r,g.cid));
 const press=(a,v)=>click({preventDefault(){},target:{closest:()=>({dataset:{a,v:String(v)}})}});
 for(const id of g.order){g.P[id].surv=[];r.send(id,'submit',{play:[2]})}
 paint();
 assert.match(app.innerHTML,/disabled>Доступно у фазі 2/);
 r.send(g.cid,'toHunt');paint();
 await press('hunt',card.id);
 assert.equal((app.innerHTML.match(/data-a="hp-astro"/g)||[]).length,2);
 await press('pcancel');
 assert(!app.innerHTML.includes('data-a="hp-astro"'));
 assert.equal(g.hunt.hand.length,1);
 await press('hunt',card.id);
 browser.fetch=async(_,opts)=>({json:()=>api({...JSON.parse(opts.body),room:r.code,pid:g.cid,tk:r.players.find(p=>p.id===g.cid).tk})});
 try{assert((await press('hp-astro',first)).ok)}finally{delete browser.fetch}
 assert.deepEqual(g.flags.epidemic,[first]);
 r.send(g.cid,'tokens',{creature:4,artemia:[],target:[]});
 assert.equal(g.phase,'end');
 assert.equal(g.P[first].will,3);
 assert.equal(g.P[second].will,2);
 paint();assert.match(app.innerHTML,/class="roundSummary"/);
 rooms.delete(r.code);
}
function simultaneousSetup(){
  const room=create(4),g=room.g,[a,b,c]=g.order;
  const current=id=>view(room,id).g.await;
  const first=current(g.cid),early=current(c),last=current(a);
  const pick=(id,p,i)=>room.send(id,'answer',{v:{seq:p.seq,i}});
  pick(c,early,1);
  assert.equal(current(c).options,undefined);
  assert(!view(room,b).g.r.avatars[c]);
  assert.equal(current(g.cid).seq,first.seq);
  pick(g.cid,first,1);
  assert.equal(current(a).seq,last.seq);
  const stale=(id,p)=>api({room:room.code,pid:id,tk:room.players.find(x=>x.id===id).tk,a:'answer',v:{seq:p.seq,i:0}});
  assert(stale(c,early).err&&stale(a,early).err&&stale(g.cid,first).err);
  pick(b,current(b),0);
  while(g.await.pid===g.cid)answer(room);
  assert.equal(g.phase,'setup');
  assert.equal(g.r.hand.length,g.r.dna+2);
  pick(a,last,0);
  assert.equal(g.phase,'recon');
  assert.equal(g.P[c].avatar,early.options[1].card);
  assert.equal(g.setupChoices,undefined);
  rooms.delete(room.code);
}
function avatarPrompts(){
for(const avatar of ['a0','a4']){
  const room=create(2),g=setup(room),[id]=g.order,p=g.P[id];
  g.r.shown=[];
  p.avatar=avatar;p.played=[p.hand.pop()];p.surv=[{id:501,k:'s12'}];
  const reveal=R.reveal(room),choice=reveal.next().value;
  assert.equal(choice.avatarKey,avatar);
  assert.equal(choice.options[0].survival,'s12');
  const v=view(room,id);
  browser.paint(v);
  const html=browser.prompt(choice);
  assert(html.includes(v.defs.SURV.s12.text));
  assert(html.includes('data-v="'+choice.seq+'-0"'));
  assert.equal(choice.options[1].label,'Пропустити');
  const next=reveal.next({seq:choice.seq,i:0}).value;
  assert.equal(next.avatarKey,avatar);
  assert.equal(p.surv.length,0);
}
}
function clevernessPrompt(){
  const room=create(2),g=setup(room),h=g.hunt;
  g.r.shown=['e8'];g.r.fresh=[];
  const keys=['kataklizm','fobia','h4'];
  h.hand=keys.map(k=>({k,id:g.nid++}));
  const exchanged=h.hand[1],replacement=h.deck[0];
  room.send(g.cid,'ability',{n:8});
  const state=view(room,g.cid),a=state.g.await;
  assert.deepEqual(a.options.map(o=>o.hunt),keys);
  assert(a.options.every(o=>o.ability===8&&state.defs.HUNT[o.hunt].text));
  answer(room,1);
  assert.equal(h.deck.at(-1),exchanged);
  assert.equal(h.hand.at(-1),replacement);
  assert.equal(h.hand.length,3);
  assert(!R.abilities(g).includes(8));
  rooms.delete(room.code);
}
async function intimidation(){
  for(const cost of [1,2])for(const will of [3,2,1]){
    const room=create(2,false),g=room.g,[id]=g.order,p=g.P[id];
    const card={id:g.nid++,k:'zaliak'};
    g.hunt.hand=[card];
    Object.assign(p,{will,hand:[5],disc:[1,2,3,4]});
    const paint=()=>browser.paint(view(room,g.cid));
    paint();
    assert.match(app.innerHTML,/disabled>Очікуємо підтвердження опору/);
    room.send(id,'submit',{action:'resist'+cost*2,resist:p.disc.slice(0,cost*2),play:[2]});
    paint();
    assert.equal(p.hand.length,will>cost?cost*2:4);
    assert.equal(view(room,g.cid).g.P[id].exhaustedByResistance,will<=cost);
    if(will>cost){
      assert.equal(p.will,will-cost);
      await click({preventDefault(){},target:{closest:()=>({dataset:{a:'hunt',v:String(card.id)}})}});
      assert(app.innerHTML.includes('data-a="hp-astro" data-v="'+id+'"'));
      room.send(g.cid,'playHunt',{id:card.id,target:id});
      assert.equal(g.hunt.hand.length,0);
    }else{
      assert.match(app.innerHTML,/disabled>Останню волю витрачено · автоматична поступка/);
      assert.equal(g.hunt.hand.length,1);
    }
    assert.equal(p.action,'surrender');
    assert.equal(p.will,3);
    rooms.delete(room.code);
  }
}
function undoReconTests(){
 const room=create(3,false),g=room.g,[a,b]=g.order,p=g.P[a];
 const undoId=id=>view(room,id).my.undoId;
 const reject=(pid,id)=>assert(api({a:'undoRecon',id,room:room.code,pid,tk:room.players.find(x=>x.id===pid).tk}).err);
 p.hand=[1];p.disc=[2,3,4,5];p.hidden=[2];
 const before=g.assim;
 room.send(a,'submit',{action:'resist4',resist:[2,3,4,5],play:[4]});
 const first=undoId(a);
 assert(first);
 browser.paint(view(room,a));assert(app.innerHTML.includes('data-a="undoRecon"'));
 room.send(b,'submit',{play:[3]});
 reject(b,first);reject(g.cid,first);
 room.send(a,'swap',{play:[5]});
 room.send(a,'undoRecon',{id:first});
 assert.deepEqual(p.hand,[1]);assert.deepEqual(p.disc,[2,3,4,5]);assert.deepEqual(p.hidden,[2]);
 assert.equal(p.will,3);assert.equal(p.action,null);assert(!p.actionDone&&!p.locked);
 assert.deepEqual(g.P[b].played,[3]);assert(g.P[b].locked);
 reject(a,first);
 assert(api({a:'toHunt',room:room.code,pid:g.cid,tk:room.players.find(x=>x.id===g.cid).tk}).err);
 const zeal={id:g.nid++,k:'zeal'};
 p.surv=[zeal];
 room.send(a,'submit',{action:'resist2',special:zeal.id,resist:[2,3,4],play:[4]});
 assert(p.survPlayed&&g.surv.disc.includes(zeal));
 room.send(a,'undoRecon',{id:undoId(a)});
 assert.deepEqual(p.surv,[zeal]);assert(!p.survPlayed&&!g.surv.disc.includes(zeal));
 assert(!g.flags.sl.some(x=>x.pid===a));
 room.send(a,'submit',{action:'surrender',play:[2]});
 reject(a,first);
 room.send(a,'undoRecon',{id:undoId(a)});
 assert.equal(g.assim,before);
 room.send(a,'submit',{action:'resist2',resist:[2,3],play:[2]});
 const last=undoId(a);
 g.hunt.hand=[{id:999,k:'zaliak'}];
 room.send(g.cid,'playHunt',{id:999,target:a});
 reject(a,last);assert.equal(p.action,'surrender');
 rooms.delete(room.code);
 const r=create(2,true),game=setup(r),[id]=game.order,q=game.P[id];
 game.r.shown=['e12','e25'];game.r.fresh=[];game.r.dna=1;
 q.avatar='a8';q.will=1;q.hand=[1,2,3];q.disc=[4,5];
 const start=game.assim;
 r.send(id,'submit',{action:'resist2',resist:[4,5],play:[4]});
 assert.equal(game.r.dna,2);
 r.send(id,'undoRecon',{id:view(r,id).my.undoId});
 assert.equal(game.assim,start);assert.equal(game.r.dna,1);assert.equal(q.will,1);
 assert(!game.flags.surrender&&!game.flags.agile&&!game.flags.scary);
 r.send(id,'submit',{play:[1]});
 const old=view(r,id).my.undoId;
 r.send(game.cid,'toHunt');
 assert(!view(r,id).my.undoId);
 assert(api({a:'undoRecon',room:r.code,pid:id,tk:r.players.find(x=>x.id===id).tk,id:old}).err);
 rooms.delete(r.code);
}
async function main(){
simultaneousSetup();
await epidemic();
rules();interactions();photographedTracks();artefactLobby();
for(let n=2;n<=7;n++)for(let mode=0;mode<7;mode++)for(let j=0;j<10;j++)play(n,mode,j===0);
await boardSelection();
await locationPrompts();
checkTrackSides();
avatarPrompts();
clevernessPrompt();
await intimidation();
undoReconTests();
console.log('OK · 420 games, 2–7 players · base / refuge / refuge + horizons / promos / variant / horizons / draft');

}
function singleArtemia(){
 for(const combo of ['field','card','both','virus','stack','symbiosis','contagion']){
  const refuge=['symbiosis','contagion'].includes(combo);
  const r=create(2,refuge),g=setup(r),c=g.cid;
  g.rescue=combo==='card'?6:12;
  if(refuge){g.r.shown=combo==='contagion'?['e24']:['e22'];g.r.fresh=[];g.r.repeat=true}
  r.send(g.order[0],'submit',{play:[1]});
  r.send(c,'toHunt');
  const paint=()=>browser.paint(view(r,c));
  paint();
  if(combo!=='card')vm.runInContext("ui.d.a=[3];ui.mode='a'",browser);
  const hunt=k=>{const id=g.nid++;g.hunt.hand.push({id,k});r.send(c,'playHunt',{id})};
  if(combo!=='field')hunt(combo==='virus'?'virus':'mutatsiia');
  if(combo==='stack'){g.huntLimit=2;hunt('virus')}
  paint();
  const pair=combo==='virus'||combo==='stack';
  assert.equal(view(r,c).g.bonus,combo==='field');
  assert.equal(g.hunt.need.artemia,combo==='field'?0:1);
  assert.equal(vm.runInContext("tokenPlan(S.g).filter(x=>x[0]==='a'||x[0]==='v').reduce((n,x)=>n+x[5],0)",browser),1);
  if(pair)assert.equal(vm.runInContext('ui.d.a.length',browser),0);
  const send=data=>api({a:'tokens',room:r.code,pid:c,tk:r.players.find(p=>p.id===c).tk,creature:5,...data});
  const virus=pair?[[2,3]]:[];
  assert(send({artemia:pair?[4]:[3,4],virus}).err);
  if(combo!=='field')assert(send({artemia:[]}).err);
  if(pair)assert(send({virus:[[1,3]]}).err);
  r.send(c,'tokens',{creature:5,artemia:pair?[]:[2],virus});
  if(combo==='contagion')answer(r);
  const groups=require('../server').HZ.group(g);
  assert.equal(groups.length,1,combo);
  assert.equal(groups[0].length,pair||combo==='contagion'?2:1,combo);
 }
}
singleArtemia();
main().catch(err=>{console.error(err);process.exitCode=1});
