'use strict';
const assert=require('node:assert/strict');
const {api,rooms,view}=require('../server');
for(const key of ['first','wake','unknown','hunt','haven','price','duel']){
 const h=api({a:'create',name:'A'}),guest=api({a:'join',room:h.room,name:'B'}),room=rooms.get(h.room);
 const act=(a,data={})=>assert.equal(api({...h,a,...data}).ok,1,a);
 assert(api({...guest,a:'scenario',key}).err);
 assert(api({...h,a:'scenario',key:'__proto__'}).err);
 act('setCreature',{pick:h.pid});
 act('scenario',{key});
 assert.equal(view(room,guest.pid).scenario,key);
 act('expert',{v:true});
 assert.equal(view(room,h.pid).scenario,'custom');
 act('scenario',{key});
 assert.equal(room.expert,false);
 act('start');
 assert.equal(room.g.cid,h.pid);
 assert(api({...h,a:'scenario',key:'first'}).err);
 assert.equal(!!room.g.shield,['unknown','hunt','duel'].includes(key));
 assert.equal(!!room.g.maze,['unknown','hunt'].includes(key));
 assert.equal(!!room.g.maze?.draft,key==='unknown');
 assert.deepEqual(room.g.flags.shelter,[]);
 if(key==='duel')assert.equal(room.g.ids[5],'rover');
 if(key==='wake')assert.equal(room.g.ids[10],'artefactCopy');
 if(key==='price')assert.equal(room.g.ids[8],'pole');
}
const h=api({a:'create',name:'A'}),room=rooms.get(h.room);
for(let n=1;n<=7;n++){
 if(n>1)api({a:'join',room:h.room,name:'B'+n});
 for(let i=0;i<30;i++){
  const prev=room.scenario;
  assert.equal(api({...h,a:'scenario',key:'random'}).ok,1);
  const p=view(room,h.pid).defs.scenarios[room.scenario];
  assert.notEqual(prev,room.scenario);
  assert(n===1||(p.min<=n&&p.max>=n));
 }
}
console.log('OK: 7 scenarios, 210 random picks');