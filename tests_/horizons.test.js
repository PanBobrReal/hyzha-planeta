'use strict';
const assert=require('node:assert/strict');
const {api,rooms,view,HZ,doEffect,endTurn,resetTurn,autoAns}=require('../server');
const catalog=require('../horizons-cards.json');
let seed=123;
Math.random=()=>((seed=seed*16807%2147483647)/2147483647);
function table(slots=[1,2,3,4,5,6,7,8,9,10],draft=false){
 const c=api({a:'create',name:'Істота'}),b=api({a:'join',name:'Пілот',room:c.room});
 const room=rooms.get(c.room),id=b.pid;
 const send=(who,a,data={})=>api({...who,a,...data});
 function ok(who,a,data){const reply=send(who,a,data);assert(reply.ok,JSON.stringify([a,reply,room.g?.await]))}
 ok(c,'setCreature',{pick:c.pid});ok(c,'hz',{on:true,slots,draft});ok(c,'start');
 const g=room.g,p=g.P[id],h=g.hunt;
 assert.deepEqual(h.deck.concat(h.hand).filter(x=>catalog.hunt.some(([k])=>k===x.k)).map(x=>x.k).sort(),catalog.hunt.map(x=>x[0]).sort());
 assert.deepEqual(g.surv.deck.concat(p.surv).filter(x=>catalog.survival.some(([k])=>k===x.k)).map(x=>x.k).sort(),catalog.survival.map(x=>x[0]).sort());
 assert(!h.hand.concat(h.deck,p.surv,g.surv.deck).some(x=>['pereshkody','pidsyliuvach','dron','vynakhidlyvist'].includes(x.k)));
 h.hand=[];p.surv=[];
 const add=(k,dest)=>{const card={id:g.nid++,k};dest.push(card);return card.id};
 const hunt=k=>ok(c,'playHunt',{id:add(k,h.hand)});
 const surv=k=>ok(b,'surv',{id:add(k,p.surv)});
 const choose=(v=0)=>{
   const a=g.await;assert(a,'No pending decision');
   if(a.kind==='refuge'&&typeof v==='string')v=a.options.findIndex(x=>x.label.includes(v));
   ok(a.pid===c.pid?c:b,'answer',{v:a.kind==='refuge'?{seq:a.seq,i:v}:v});
 };
 const start=(x=2)=>{ok(b,'submit',{play:[x]});ok(c,'toHunt')};
 const place=(x=5,target=[2],artemia=Array(h.need.artemia).fill(4))=>ok(c,'tokens',{creature:x,target,artemia});
 const finish=()=>{
   for(let i=0;g.await&&i<40;i++){
     const a=g.await;
     if(a.kind==='window'||a.kind==='window2')ok(a.kind==='window'&&!g.cready?c:b,'ready');
     else choose(autoAns(g,a).i??autoAns(g,a));
   }
   assert(!g.await);
 };
 return {room,id,c,b,g,p,h,send,ok,hunt,surv,choose,start,place,add,finish};
}
function run(gen,indices=[]){
 let step=gen.next(),count=0;
 while(!step.done){
  assert(++count<30);
  const a=step.value;assert.equal(a.kind,'refuge');
  const i=indices.shift()??0;
  step=gen.next({seq:a.seq,i});
 }
}
for(let i=0;i<100;i++){
 const {g,room,p,id}=table(undefined,true);
 for(let j=0;j<5;j++){
   const gen=HZ.maze(room,{pid:id,card:5,loc:5});
   run(gen);assert.equal(g.maze.pile.length,8-j*2);
   assert.equal(new Set(Object.values(g.maze.numbers)).size,j+1);
   assert.equal(new Set(g.maze.discard.map(x=>x.n)).size,j+1);
 }
 assert.equal(p.hand.length,10);
}
{
 const {room,id,g,p}=table();
 const pub=JSON.stringify(view(room,id).g.horizons.maze);assert(!pub.includes('pile'));assert(!pub.includes('mangrove'));
 g.maze.pile[0]={key:'mangrove',n:6};p.hand=[1,2];p.disc=[3,4];p.played=[5];
 run(HZ.maze(room,{pid:id,card:5,loc:5}),[0,0,1]);
 assert.deepEqual(p.hand,[3,4]);assert.deepEqual(p.disc,[1,2]);assert.deepEqual(p.ret,[]);
 assert.equal(g.ids[6],'mangrove');assert.equal(g.reserve[6],1);
}
{
 const {g,id,room,surv,hunt,start,choose}=table();
 const assim=g.assim;surv('invent');assert.equal(g.shield,2);
 start();hunt('interference');choose();assert.equal(g.shield,1);
 run(doEffect(g,room,{pid:id,card:4},4));run(doEffect(g,room,{pid:id,card:4},4));assert.equal(g.shield,2);
 g.phase='end';g.P[id].survPlayed=false;surv('boost');assert.equal(g.shield,3);
 resetTurn(g);run(doEffect(g,room,{pid:id,card:4},4));assert.equal(g.assim,assim+1);assert.equal(g.shield,1);
}
{
 const {g,p,start,hunt,choose,h}=table();
 start();p.hand=[3];const prev=g.assim;
 hunt('telepathy');choose(2);choose();assert.equal(g.assim,prev-1);assert.deepEqual(p.disc,[3]);assert.equal(h.need.artemia,1);
}
{
 const {g,c,ok,h,hunt,choose,start}=table();
 h.deck=['torment','hunger','sand'].map((k,i)=>({k,id:i+500}));
 hunt('intuition');
 assert.deepEqual(g.await.options.map(o=>o.hunt).sort(),['hunger','sand','torment']);
 choose(1);assert.equal(h.hand.length,1);assert.equal(h.disc.length,3);
 start();ok(c,'playHunt',{id:h.hand[0].id});assert(g.flags.cnt.hunger);assert.equal(g.flags.huntPlayed,1);
}
{
 const {h,start,hunt,choose}=table();start();h.disc.push({k:'sand',id:566});
 hunt('memory');choose();assert.equal(h.hand[0].k,'sand');assert.equal(h.disc[0].k,'memory');
}
{
 const {g,p,h,start,place,hunt,choose,finish}=table();
 start();hunt('omni');assert(h.need.target&&h.need.artemia===1);place(5,[2],[1]);choose(0);assert.equal(g.tokens.creature,2);
 assert.deepEqual(g.tokens.target,[5]);finish();assert.equal(p.will,2);
}
{
 const {g,p,start,hunt,place,finish}=table();
 start();hunt('inertia');place(2);finish();assert(g.flags.inert);assert.equal(p.will,2);
}
{
 const {g,p,start,hunt,place,choose,finish}=table();
 start();hunt('hunger');place(1);choose(0);assert.equal(g.tokens.second,2);finish();assert.equal(p.will,2);
}
{
 const {g,hunt,start,place,finish}=table();
 start();g.assim=19;g.rescue=17;hunt('chasovyi');place();finish();assert.equal(g.over,'creature');assert.equal(g.rescue,17);
}
{
 const {g,p,h,add,c,ok,start,place,choose,finish}=table();
 const x=add('response',h.hand);start();place(1);const prev=g.assim;ok(c,'playHunt',{id:x});choose();finish();
 assert.equal(g.tokens.creature,2);assert.equal(g.assim,prev);assert.equal(p.will,2);
}
{
 const {b,send,hunt,p}=table();p.hand=[3,4,5];p.disc=[1,2];hunt('torment');
 assert(send(b,'submit',{action:'resist2',resist:[1,2],play:[1]}).err);
}
{
 const {room,g,p,h,hunt,choose,start}=table();start();hunt('domination');choose();assert(p.curse&&!h.disc.length);
 endTurn(room);assert.equal(g.turn,2);assert(!g.await);endTurn(room);assert(g.await);choose();
 assert.equal(g.turn,3);assert.equal(p.hand.length,3);HZ.release(g,p);assert(!p.curse&&h.disc.length===1);
}
{
 const {p,start,hunt,place,choose,finish}=table();start();hunt('sand');place();choose();choose();finish();assert.equal(p.hand.length,2);
}
{
 const {g,start,hunt,place,choose,finish}=table();start();hunt('tornado');place();
 assert.deepEqual(g.await.options[0].place.tokenSlots,[4]);
 choose();
 assert.deepEqual(g.await.options[0].place.fromSlots,[4]);
 assert.equal(g.await.options[0].place.slot,3);
 choose();finish();assert.deepEqual(g.tokens.artemia,[3]);
}
{
 const {g,room,p,start,place,finish,surv,choose}=table();
 start();place(2);finish();surv('rally');assert.equal(g.await.context.place.slot,2);choose();endTurn(room);assert(p.hand.includes(2));assert.equal(g.turn,2);
}
{
 const {g,room,id,p,surv,choose}=table();
 g.phase='end';
 const cards=g.surv.deck.slice(0,2);
 surv('stash');
 for(const card of cards){
   assert.equal(view(room,id).g.await.context.survival,card.k);
   assert.equal(view(room,g.cid).g.await.context,undefined);
   choose();
 }
 assert.equal(view(room,id).g.horizons.stashes[1],1);assert.equal(g.stashes[2].length,1);
 run(HZ.pickup(g,{pid:id,loc:1}));assert.equal(p.surv.length,1);assert(!g.stashes[1].length);
}
{
 const {g,surv}=table();g.phase='end';g.rescue=17;surv('shuttle');assert.equal(g.over,'astro');
}
{
 const {c,send,surv,start}=table();surv('jam');start();assert(send(c,'tokens',{creature:7}).err);
}
{
 const {p,b,ok,add,hunt,place,start,finish}=table();const x=add('resistance',p.surv);start();hunt('sand');place();ok(b,'surv',{id:x});finish();assert.equal(p.hand.length,4);
}
{
 const {p,g,add,start,place,choose}=table([4]);const id=add('drone',p.surv);start();place();choose({t:'surv',id});choose();assert(p.hand.includes(6));assert.equal(g.reserve[6],0);
}
{
 const {p,b,ok,add}=table();p.hand=[4,5];p.disc=[1,2,3];const special=add('zeal',p.surv);
 ok(b,'submit',{special,action:'resist2',resist:[1,2,3],play:[1]});assert.equal(p.will,2);assert(!p.disc.length);
}
{
 const {g,room,p,b,c,ok,add,place,choose,finish}=table();const special=add('escape',p.surv);
 ok(b,'submit',{special,play:[1,2,3]});ok(c,'toHunt');place();choose(1);finish();endTurn(room);
 assert(p.hand.includes(2));assert.deepEqual(p.disc,[1,3]);assert.equal(g.turn,2);
}
{
 const {p,surv}=table();p.hand=[5];p.disc=[1,2,3,4];surv('drugy');assert.equal(p.hand.length,5);
}
{
 const {g,p,surv,choose}=table();g.phase='end';g.surv.disc=[{id:999,k:'jam'}];surv('equipment');assert.deepEqual(g.await.context,{survival:'jam',discard:true});choose();assert.equal(p.surv[0].k,'jam');
}
{
 const {p,g,add,start,place,choose}=table();p.hand=[1,2,3,5];p.disc=[4];const id=add('regen',p.surv);
 start();place();choose({t:'surv',id,loc:4});assert.equal(g.shield,2);
}
{
 const {g,p,b,ok,add,start,place,choose,finish}=table();const id=add('retreat',p.surv);
 start();place(2);ok(b,'surv',{id});choose();choose();finish();assert.equal(p.will,3);assert(g.E[0].dead);
}
{
 const {p,g,b,c,ok,add,start,hunt,place,choose,finish}=table();p.disc=[3];p.hand=[1,2,4,5];const id=add('bait',p.surv);
 start();hunt('virus');ok(c,'tokens',{creature:5,virus:[[1,2]],artemia:[]});
 ok(b,'surv',{id});choose();assert.deepEqual([g.tokens.creature,g.tokens.second],[1,2]);assert.deepEqual(g.tokens.artemia,[5]);assert(p.hand.includes(3));finish();
}
{
 const {g,p,id,room,b,ok}=table([6,7,8,9,10]);
 p.will=1;
 const gen=doEffect(g,room,{pid:id,card:9},9),a=gen.next().value;
 assert.equal(a.maxT,2);
 const pos=a.free.slice(0,2);
 assert(!gen.next({m:'tokens',pos:[pos[0],pos[0]]}).done);
 assert(gen.next({m:'tokens',pos}).done);
 assert.deepEqual(g.track,pos);
 ok(b,'submit',{action:'surrender',play:[1]});
 while(g.await)ok(b,'answer',{v:{seq:g.await.seq,i:0}});
 assert.equal(p.will,3);assert.deepEqual(g.track,[]);
}
{
 const {g,p,id,room}=table([2,3,6,7,8,9,10]);
 p.will=1;p.disc=[1,3];p.hand=[4,5];p.played=[2];
 run(doEffect(g,room,{pid:id,card:2},2));assert.deepEqual(p.ret,[2]);assert.equal(p.hand.length,4);
 p.hand=[4,5];p.disc=[1,3];
 const gen=doEffect(g,room,{pid:id,card:7},7);assert.equal(gen.next().value.kind,'heal');
 assert(gen.next({target:id}).done);assert.equal(p.will,2);assert.equal(p.surv.length,1);
 const start=g.rescue;g.track=[start+2];
 run(doEffect(g,room,{pid:id,card:8},8));assert.equal(g.rescue,start+2);assert.equal(p.will,2);assert(!g.track.length);
}
{
 const {g,p,start,place,finish,choose}=table([10]);
 p.hand.push(10);g.reserve[10]=0;g.taken[10]=true;
 start(10);place(1);choose({t:'effect'});choose({c:1});finish();
 assert(p.disc.includes(10));assert.deepEqual(p.played,[1]);assert.equal(p.will,1);
}
for(const [action,will,stay] of [['surrender',2,true],['resist2',1,false]]) {
 const {p,g,b,ok,h}=table([]);
 p.hand=[1,2,3];p.disc=[4,5];p.will=will;
 const card={id:g.nid++,k:'domination'};p.curse={card,turn:0};
 ok(b,'submit',{action,play:[1],resist:[4,5]});
 assert.equal(!!p.curse,stay);assert.equal(h.disc.includes(card),!stay);
}
{
 const {g,p,hunt,start,place}=table([]);
 p.hand.push(8);g.reserve[8]=0;
 start(8);g.assim=19;g.rescue=17;hunt('chasovyi');place(5,[8]);
 assert.equal(g.over,'creature');assert.equal(g.rescue,17);assert(!g.await);
}
console.log('OK · Horizons · 13 hunt, 15 survival, 100 maze drafts');
