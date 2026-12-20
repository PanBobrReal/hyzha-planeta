'use strict';
const assert=require('node:assert/strict');
const {api,rooms,resolve,view,resetTurn}=require('../server');
function table(key='artefact'){
 const host=api({a:'create',name:'C'});
 const join=name=>api({a:'join',name,room:host.room});
 const a=join('А'),b=join('Б');
 const send=(who,act,m={})=>api({...who,a:act,...m});
 assert(send(a,'baseTen',{key}).err);
 assert(send(host,'baseTen',{key:'portal'}).err);
 assert(send(host,'baseTen',{key}).ok);
 send(host,'setCreature',{pick:host.pid});send(host,'start');
 assert(send(host,'baseTen',{key}).err);
 const room=rooms.get(host.room),g=room.g,p=g.P[a.pid],q=g.P[b.pid];
 if(key!=='random')assert.equal(g.ids[10],key);
 assert.deepEqual(p.hand,[1,2,3,4,5]);
 p.surv=[];q.surv=[];g.hunt.hand=[];g.phase='payoff';
 let gen=resolve(g,room),step;
 function start(cards,other=[],creature=5,artemia=[]){
  for(const [x,list] of [[p,cards],[q,other]]){
   x.played=list;x.hand=x.hand.filter(n=>!list.includes(n)&&!x.disc.includes(n));
  }
  g.tokens={creature,artemia,target:[]};step=gen.next();
 }
 function answer(kind,value){
  assert.equal(step.value?.kind,kind,JSON.stringify(step.value));
  step=gen.next(kind==='refuge'?{seq:step.value.seq,i:value}:value);
 }
 return {room,g,p,q,a,b,start,answer,act:()=>answer('choose',{t:'effect'}),prompt:()=>step.value,done:()=>assert(step.done)};
}
{
 const {p,start,done}=table();start([1],[],1);done();assert.equal(p.will,1);
}
const variants=['artefact','artefactMove','artefactWard','artefactCopy'];
for(const key of variants){
 const {p,start,act,answer,prompt,done}=table(key);p.disc=[4];start([1],[],10);act();
 assert.deepEqual(prompt().copyLocs,[]);answer('lair',{m:'all'});done();assert(!p.hand.includes(1));assert(p.hand.includes(4));
}
for(const n of [2,6]){
 const {p,start,act,done}=table();p.disc=n===2?[1]:[1,2];start([n]);act();done();
 assert.deepEqual(p.ret,[n]);assert.equal(p.disc.length,0);
}
{
 const {p,start,act,answer,prompt,done}=table();p.mode='river';start([3,4]);
 answer('river',{keep:3});assert(p.hand.includes(4));assert.equal(prompt().loc,3);act();done();assert.equal(p.nextTwo,'river');
}
for(const n of [4,8]){
 const {g,p,q,start,act,prompt,answer,done}=table();g.transmitter=true;q.disc=[3];const before=g.rescue;
 start([n],[n]);act();assert(!prompt().canEffect&&prompt().canReturn);
 answer('choose',{t:'return',c:3});done();assert(q.hand.includes(3));assert.equal(g.rescue,before+1);
}
{
 const {g,start,act,done}=table();const before=g.rescue;g.transmitter=true;start([4],[8]);act();act();done();assert.equal(g.rescue,before+2);
}
{
 const {p,g,start,act,answer,prompt,done}=table();p.disc=[7];p.hand.push(8);g.reserve[9]=0;
 start([5],[],1);act();assert.deepEqual(prompt().opts,[6,10]);answer('rover',{c:10});done();assert(p.hand.includes(10));
}
{
 const {g,p,start,act,prompt,answer,done}=table();g.surv.deck=[{id:100,k:'dron'}];g.surv.disc=[{id:101,k:'adrenalin'}];
 start([7]);act();assert.equal(prompt().cards.length,2);answer('shelter',{keep:101});done();
 assert.equal(p.surv[0].id,101);assert.equal(g.surv.disc[0].id,100);
}
for(const mode of ['card','will']){
 const {p,q,b,start,act,answer,prompt,done}=table();q.will=2;start([9]);act();assert.deepEqual(prompt().targets,[b.pid]);
 answer('spring',{mode,target:b.pid});done();assert.equal(q.will,mode==='will'?3:2);
 assert.equal(p.surv.length,mode==='card'?1:0);assert(!q.surv.length);
}
for(const first of [0,1]){
 const {p,start,act,answer,prompt,done}=table();p.mode='artefact';p.disc=[4];start([3,10]);
 answer('refuge',first);assert.equal(prompt().loc,first?10:3);act();assert(!prompt().canEffect&&prompt().canReturn);
 answer('choose',{t:'return',c:4});done();assert.equal(p.nextTwo,first?'artefact':'river');
}
{
 const {p,q,g,start,act,answer,prompt,done}=table('artefactMove');start([10],[5],4);act();
 answer('refuge',0);answer('refuge',1);assert.deepEqual(prompt().options.map(x=>x.label.split(' ')[0]),['4','10']);
 answer('refuge',0);done();assert.deepEqual(p.disc,[1]);assert.equal(q.at[5],4);assert.equal(q.will,2);
}
{
 const {p,start,prompt,done}=table('artefactMove');p.hand=[];start([10]);done();
}
{
 const {g,p,q,start,act,answer,done}=table('artefactWard');
 g.singles=0;g.hunt.need.virus=1;start([10],[2],5,[2,3]);act();answer('refuge',0);act();done();
 assert.deepEqual(g.tokens.artemia,[]);assert.deepEqual(q.ret,[2]);
}
{
 const {p,start,act,answer,done}=table('artefactWard');p.disc=[1,2,3];start([10]);act();answer('refuge',0);
 answer('pickret',{cards:[1,3]});done();assert.deepEqual(p.disc,[2]);
}
{
 const {p,g,start,act,answer,prompt,done}=table('artefactCopy');
 p.disc=[4,8];g.flags.coast=true;const prev=g.rescue;start([10]);act();
 assert.equal(prompt().options.length,1);answer('refuge',0);done();
 assert.equal(g.rescue,prev+1);assert.deepEqual(p.disc,[4,8]);
}
{
 const {p,start,prompt,done}=table('artefactCopy');start([10]);done();
}
{
 const seen=new Set(),random=Math.random;
 try{
   for(let i=0;i<4;i++){
     Math.random=()=>(i+.1)/4;
     const {g,room,a,b}=table('random'),key=g.ids[10];
     assert(variants.includes(key));seen.add(key);
     assert.equal(view(room,a.pid).g.ids[10],view(room,b.pid).g.ids[10]);
     resetTurn(g);assert.equal(g.ids[10],key);
   }
 }finally{Math.random=random}
 assert.equal(seen.size,4);
}
console.log('OK · 10 base locations, 4 artefacts, host selection and random mode');
