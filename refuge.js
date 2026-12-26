'use strict';
const D = require('./refuge-cards.json');
const boards = require('./refuge-tracks.json');
module.exports = function refuge({shuffle,rnd,L,adj,owns,restoreWill,drawSurv,drawHunt,moveAssim,doEffect,pickRet,useSurv,HUNT,SURV,LOCD,NOCOPY,star}) {
  // Physical copies need independent IDs in the hand, discard and fresh list.
  for(const [k,def] of Object.entries(D)){
    if(k.startsWith('e')&&def.copies>1){
      for(let i=2;i<=def.copies;i++)D[k+'_'+i]={...def,copyOf:k};
    }
  }
  const keys = type => Object.keys(D).filter(k=>k.startsWith(type));
  for(const k of keys('h')) HUNT[k]=D[k];
  for(const k of keys('s')) SURV[k]=D[k];
  for(const k of keys('l')) LOCD[k]=[D[k].name,D[k].text];
  NOCOPY.push('l10');
  const spaces=[1,2,3,4,5,6,7,8,9,10], high=spaces.slice(5);
  const active=(g,n)=>!!g.r && !g.flags.serum && g.r.shown.some(k=>(D[k].copyOf||k)==='e'+n&&!g.r.fresh.includes(k));
  const avatar=(g,id,n)=>!!g.r && !g.flags.exhaust && g.P[id]?.avatar==='a'+n;
  const crew=g=>g.order.filter(id=>!g.P[id].left);
  const name=k=>D[k].name;
  const remove=(a,x)=>{const i=a.indexOf(x);if(i>=0)a.splice(i,1)};
  const stock=r=>10-r.dna-r.traps.length-r.drops.length-r.predator;
  function dna(g,n){
    const r=g.r, change=Math.max(-r.dna,Math.min(stock(r),n));
    r.dna+=change;
    if(change)L(g,'ДНК Істоти '+(change>0?'+':'')+change+' · разом '+r.dna);
  }
  function* ask(g,pid,title,values,label=String,optional=false,preview=null){
    if(!values.length||g.over||g.P[pid]?.left)return optional?null:values[0];
    const options=values.map(x=>{
      const item=label(x);
      if(item?.hunt||item?.survival)return item;
      return {label:item,card:Object.hasOwn(D,x)?x:null,...(preview?{place:preview(x)}:{})};
    });
    if(optional)options.push({label:'Пропустити'});
    const seq=g.nid++;
    for(;;){
      const a=yield {kind:'refuge',pid,title,options,seq};
      if(a?.seq===seq && Number.isInteger(a.i)&&a.i>=0&&a.i<options.length)return values[a.i]??null;
    }
  }
  // The prompt (including its preview) is scoped to the answering player by view().
  function* withCard(step,context){
    let result=step.next();
    while(!result.done){
      result=step.next(yield {...result.value,context});
    }
    return result.value;
  }
  // Attach context only to prompts caused by the current avatar.
  function* avatarChoice(g,id,step){
    let result=step.next();
    while(!result.done){
      const prompt=result.value;
      if(prompt.pid===id)prompt.avatarKey=g.P[id].avatar;
      result=step.next(yield prompt);
    }
    return result.value;
  }
  const survivalOption=x=>({survival:x.k,label:SURV[x.k].name+' · '+SURV[x.k].text});
  const huntOption=x=>({hunt:x.k,label:HUNT[x.k].name+' · '+HUNT[x.k].text});
  const yes=function*(g,id,title){return yield* ask(g,id,title,[true],()=> 'Так',true)};
  const location=(g,id,t,opts,optional=false)=>ask(g,id,t,opts,x=>g.ids[x]==='sealed'?'Під «'+g.locs[x-5][0]+'»':(g.maze?.numbers[x]??x)+' · '+g.locs[x][0],optional,x=>({slot:x}));
  const player=(g,id,t,opts)=>ask(g,id,t,opts,x=>g.names[x]);
  const supply=(g,p)=>high.filter(x=>g.reserve[x]&&!owns(p,x)&&!p.extra.includes(x));
  function* rover(g,id,optional=false){
    const p=g.P[id],c=yield* location(g,id,'Взяти з запасу',supply(g,p),optional);
    if(c){g.reserve[c]--;g.taken[c]=true;p.hand.push(c)}
  }
  function init(g,promos={},variant=false){
    const n=g.order.length+1,b=n<5?boards.small:boards.large;
    const people=shuffle(keys('v')),avatars=shuffle(keys('a'));
    g.r={dna:Math.ceil((n-1)/2),pos:1+rnd(5),track:b.track,starts:b.starts,index:b.starts[n],open:false,
      people,visible:people.splice(0,2),shown:[],fresh:[],hand:[],decks:{},predator:0,traps:[],drops:[]};
    for(const level of [1,2])g.r.decks[level]=shuffle(keys('e').filter(k=>D[k].level===level));
    for(const id of g.order)Object.assign(g.P[id],{saved:[],offer:avatars.splice(0,2)});
    if(variant){
      g.r.variant=true;
      const base=shuffle(keys('a').slice(0,6));
      for(const id of g.order){g.P[id].avatar=base.pop();delete g.P[id].offer}
      return;
    }
    for(const x of high)g.ids[x]='l'+x;
    if(promos.drone)g.ids[6]='lDrone';
    if(promos.fog){
      g.ids[9]='lFog';
      g.fog=shuffle(['swamp','shelter','rubble','spring','artefact']);
    }
    g.reserve[10]=3;g.rescue=5;
  }
  function* setup(g){
    const r=g.r;
    if(r.variant){
      const options=[[4,5,6],[11,8,13],[16,15,14]][r.dna-1].map(n=>'e'+n);
      const k=yield* ask(g,g.cid,'Оберіть постійну еволюцію',options,name);
      r.shown.push(k);L(g,'Істота обрала «'+name(k)+'».');return;
    }
    // Everyone has an independent prompt. Keep a stable sequence until its owner replies.
    const n=r.dna+2, pending=g.setupChoices=new Map(), selected=new Map();
    const levelPrompt=()=>({kind:'refuge',pid:g.cid,seq:g.nid++,
      title:'Стартові еволюції · '+(r.hand.length+1)+' / '+n,
      options:[{label:'Рівень 1'},{label:'Рівень 2'}]});
    pending.set(g.cid,levelPrompt());
    for(const id of g.order)pending.set(id,{kind:'refuge',pid:id,seq:g.nid++,
      title:'Оберіть аватара',options:g.P[id].offer.map(card=>({card,label:name(card)}))});
    while(pending.size){
      // The first outstanding prompt also drives autopilot for departed players.
      const reply=yield pending.values().next().value;
      const prompt=Array.from(pending.values()).find(x=>x.seq===reply?.seq);
      if(!prompt||!Number.isInteger(reply.i)||!prompt.options[reply.i])continue;
      const id=prompt.pid;
      if(id===g.cid){
        r.hand.push(r.decks[reply.i+1].pop());
        if(r.hand.length<n){pending.set(id,levelPrompt());continue}
      }else selected.set(id,prompt.options[reply.i].card);
      pending.delete(id);
    }
    delete g.setupChoices;
    for(const id of g.order){
      const p=g.P[id];
      p.avatar=selected.get(id);delete p.offer;
      L(g,g.names[id]+' · '+name(p.avatar));
    }
    // The initial two-player survivor is taken face down, without using its skill.
    if(g.order.length===1)g.P[g.order[0]].saved.push(r.people.shift());
  }
  function view(g,id){
    const {people,decks,hand,...pub}=g.r;
    return {...pub,stock:stock(g.r),remaining:people.length,levels:[decks[1].length,decks[2].length],
      hand:id===g.cid?hand:[],count:hand.length,avatars:Object.fromEntries(g.order.map(i=>[i,g.P[i].avatar])),
      saved:Object.fromEntries(g.order.map(i=>[i,g.P[i].saved.length])),serum:g.flags.serum,exhaust:g.flags.exhaust,
      abilities:id===g.cid?abilities(g):[]};
  }
  function drop(g,k){
    remove(g.r.shown,k);remove(g.r.fresh,k);
    if(k==='e17')g.r.predator=0;
    if(k==='e20')g.r.drops=[];
    L(g,'Скинуто еволюцію «'+name(k)+'».');
  }
  function* destroy(g,id,list=g.r.shown){
    const k=yield* ask(g,id,'Скинути еволюцію',list,name);
    if(k)drop(g,k);return k;
  }
  function* draw(g,id){
    if(g.flags.despair)return;
    const cards=[drawSurv(g)];
    if(avatar(g,id,14))cards.push(drawSurv(g));
    const opts=cards.filter(Boolean);
    const c=opts.length>1?yield* avatarChoice(g,id,ask(g,id,'Залиште одну карту',opts,survivalOption)):opts[0];
    if(c)g.P[id].surv.push(c);
    g.surv.disc.push(...opts.filter(x=>x!==c));
  }
  function* advance(g,id){
    const r=g.r;
    if(g.over||g.flags.cnt.h3)return;
    const bonuses=[r.track[++r.index]].flat();
    L(g,'Захист +1 · до перемоги '+(r.track.length-1-r.index));
    while(r.traps.includes(r.index)){remove(r.traps,r.index);dna(g,1)}
    if(bonuses.includes('win')){g.over='astro';g.phase='over';L(g,'Притулок повністю укріплено!');return}
    if(g.flags.cnt.h14)return;
    if(bonuses.includes('open')){r.open=true;L(g,'Притулок тепер переміщується локаціями 1–10.')}
    if(bonuses.includes('dna'))dna(g,-1);
    if(bonuses.includes('remove'))yield* destroy(g,id===g.cid?crew(g)[0]:id);
    for(const i of crew(g)){
      const p=g.P[i];
      if(bonuses.includes('will'))yield* restoreWill(g,i);
      if(bonuses.includes('return'))yield* pickRet(g,i,1);
      if(bonuses.includes('draw')||(bonuses.includes('empty')&&!p.surv.length&&!g.flags.despair&&(yield* yes(g,i,'Взяти карту виживання?'))))yield* draw(g,i);
      if(bonuses.includes('reserve')&&!high.some(x=>owns(p,x)||p.extra.includes(x)))yield* rover(g,i,true);
    }
  }
  const card=(g,id,n)=>!g.flags.despair&&!g.P[id].survPlayed&&g.P[id].surv.find(x=>x.k==='s'+n);
  function* react(room,id,ns){
    const g=room.g,opts=ns.filter(n=>card(g,id,n)).map(n=>'s'+n);
    const k=yield* ask(g,id,'Зіграти карту виживання?',opts,name,true);
    if(k)useSurv(g,room,id,card(g,id,+k.slice(1)).id);
    return k;
  }
  function* fortify(room,id){
    const g=room.g,p=g.P[id];
    if(g.flags.cnt.h3)return;
    yield* advance(g,id);
    if(avatar(g,id,10)&&p.will>1&&(yield* avatarChoice(g,id,yes(g,id,'Витратити 1 волю на додаткове укріплення?')))){
      p.will--;g.flags.lost=(g.flags.lost||0)+1;yield* advance(g,id);
    }
    if(p.saved.length&&(yield* yes(g,id,'Прихистити всіх уцілілих ('+p.saved.length+') за +1 захисту?'))){
      p.saved=[];yield* advance(g,id);
      if(yield* react(room,id,[14]))yield* advance(g,id);
    }
  }
  function* heal(g,id){
    const target=yield* player(g,id,'Повернути 1 волю',crew(g).filter(i=>g.P[i].will<3));
    if(target)yield* restoreWill(g,target);
  }
  function* skill(room,e,k){
    const g=room.g,id=e.pid,p=g.P[id];
    L(g,g.names[id]+' · '+name(k));
    switch(k){
      case 'v0':case 'v1':dna(g,-2);break;
      case 'v2':case 'v16':case 'v19':{
        const c=yield* location(g,id,'Повернути зіграну карту',p.played.concat(p.extra).filter(x=>!p.ret.includes(x)));
        if(c)p.ret.push(c);break;
      }
      case 'v3':case 'v15':yield* draw(g,id);break;
      case 'v4':case 'v14':yield* pickRet(g,id,2);break;
      case 'v5':yield* rover(g,id);break;
      case 'v6':yield* destroy(g,id,g.r.shown.filter(x=>D[x].level===1));break;
      case 'v7':case 'v8':case 'v9':yield* advance(g,id);break;
      case 'v10':case 'v11':{
        const opts=[g.tokens.creature,g.tokens.second,...(g.flags.cnt.klon?g.tokens.target||[]:[])].filter(x=>x&&!NOCOPY.includes(g.ids[x]));
        const c=opts.length>1?yield* location(g,id,'Скопіювати локацію',opts):opts[0];
        if(c)yield* doEffect(g,room,e,c);break;
      }
      case 'v12':case 'v13':g.flags.block=true;break;
      case 'v17':case 'v18':yield* restoreWill(g,id);break;
    }
  }
  function* rescue(room,e,extra=false){
    const g=room.g,id=e.pid,p=g.P[id],r=g.r;
    if(!r.visible.length)return;
    const extraChoice=avatar(g,id,7)&&r.people.length;
    if(extraChoice)r.visible.push(r.people.shift());
    const rescueChoice=ask(g,id,'Врятувати вцілілого',r.visible,name);
    const k=yield* (extraChoice?avatarChoice(g,id,rescueChoice):rescueChoice);
    remove(r.visible,k);
    if(avatar(g,id,9)&&crew(g).some(i=>g.P[i].will<3)&&(yield* avatarChoice(g,id,yes(g,id,'Повернути волю замість уміння?'))))yield* heal(g,id);
    else yield* skill(room,e,k);
    p.saved.push(k);
    const opts=[6,10];
    if(extra)opts.push(5);
    if(p.hand.length&&supply(g,p).length)opts.push(7);
    switch(yield* react(room,id,opts)){
      case 's5':yield* doEffect(g,room,e,e.loc);break;
      case 's6':while(p.will<3&&(yield* restoreWill(g,id))){}break;
      case 's7':yield* discard(g,id);yield* rover(g,id);break;
      case 's10':yield* advance(g,id);break;
    }
  }
  function actions(g,e){
    const a={},r=g.r,id=e.pid;
    if(!r||r.variant)return a;
    if(!e.t&&!e.c&&!e.a){
      if(e.loc===r.pos&&!g.flags.fort&&!g.flags.cnt.h3)a.fort='Укріпити Притулок';
      if(adj(e.loc,r.pos)&&r.visible.length)a.save='Врятувати вцілілого';
    }
    if(avatar(g,id,11)&&r.visible.length)a.copy='Фізикиня · скопіювати й скинути вцілілого';
    if(card(g,id,11)&&r.visible.length)a.s11=name('s11')+' · врятувати';
    if(card(g,id,13)&&!g.flags.cnt.h3)a.s13=name('s13')+' · захист +1';
    return a;
  }
  function* effect(room,e,k){
    const g=room.g,id=e.pid,p=g.P[id],r=g.r;
    if(k==='s11'||k==='s13')useSurv(g,room,id,card(g,id,+k.slice(1)).id);
    switch(k){
      case 'fort':g.flags.fort=true;yield* fortify(room,id);break;
      case 's13':yield* advance(g,id);break;
      case 'copy':case 'cryo':{
        const copyChoice=ask(g,id,'Скопіювати вміння',r.visible,name);
        const v=yield* (k==='copy'?avatarChoice(g,id,copyChoice):copyChoice);
        if(v){if(k==='copy')remove(r.visible,v);yield* skill(room,e,v)}break;
      }
      case 's11':case 'save':yield* rescue(room,e,true);break;
      case 'lDrone':{
        const copies=(g.tokens.target||[]).filter(x=>!NOCOPY.includes(g.ids[x])&&g.ids[x]!=='lDrone'&&!e.drone);
        const x=yield* location(g,id,'Скопіювати ціль або пропустити й повернути карту',copies,true);
        if(x)yield* doEffect(g,room,{...e,drone:true},x);
        else p.ret.push(e.card);
        break;
      }
      case 'lFog':{
        const source=g.fog.shift();
        const [name,description]=LOCD[source];
        const text=source==='swamp'?(e.opened?'Поверніть у руку до 2 карт зі скиду.':'Поверніть у руку зіграну карту локації та до 2 карт зі скиду.'):description;
        L(g,'Тумани · '+name);
        yield* ask(g,id,'Тумани · '+name,[source],()=> 'Застосувати ефект',false,
          key=>({fog:true,key,name,text}));
        yield* doEffect(g,room,e,9,source);
        g.fog.push(source);break;
      }
      case 'l6':p.ret.push(e.card);yield* pickRet(g,id,r.shown.length);break;
      case 'l7':yield* draw(g,id);if(r.people.length)p.saved.push(r.people.shift());break;
      case 'l8':if(!g.flags.arch){g.flags.arch=true;yield* fortify(room,id)}break;
      case 'l9':if(r.visible.length&&(!crew(g).some(i=>g.P[i].will<3)||(yield* yes(g,id,'Врятувати вцілілого замість повернення волі?'))))yield* rescue(room,e);
        else yield* heal(g,id);break;
      case 'l10':if(yield* destroy(g,id))p.removed=true;break;
    }
  }

  function* learn(g,level){
    const deck=g.r.decks[level];
    if(!deck.length)return;
    const opts=deck.splice(0,active(g,3)?2:1);
    g.r.hand.push(opts.length===1?opts[0]:yield* ask(g,g.cid,'Тямовитість · залиште одну',opts,name));
  }
  const price=(g,k)=>Math.max(1,D[k].cost-Number(active(g,2)));
  function* show(room,k,cost){
    const g=room.g,r=g.r;
    if(r.shown.length===4)yield* destroy(g,g.cid);
    remove(r.hand,k);
    L(g,'Істота демонструє «'+name(k)+'».');
    if(g.phase==='evolution')for(const id of crew(g))if(yield* react(room,id,[12]))cost++;
    if(cost>r.dna){L(g,'Недостатньо ДНК · еволюцію скинуто.');return}
    dna(g,-cost);r.shown.push(k);r.fresh.push(k);
  }
  function* evolution(room){
    const g=room.g,r=g.r,c=g.cid;
    if(r.variant){
      for(const id of crew(g))if(avatar(g,id,2)&&g.P[id].will===1)yield* avatarChoice(g,id,pickRet(g,id,1));
      return;
    }
    r.pos=r.pos%(r.open?10:5)+1;
    while(r.visible.length<2&&r.people.length)r.visible.push(r.people.shift());
    L(g,'Фаза 5 · Притулок перемістився у «'+g.locs[r.pos][0]+'».');
    for(const id of crew(g)){
      if(g.rescue===star-1&&(yield* react(room,id,[0]))){r.index=r.track.length-1;g.over='astro';return}
      if(avatar(g,id,2)&&g.P[id].will===1)yield* avatarChoice(g,id,pickRet(g,id,1));
    }
    if(active(g,32)){
      for(const id of crew(g)){
        const p=g.P[id];
        if(!p.disc.length&&p.hand.length){
          L(g,'Мерлятник · скиньте одну карту локації.');
          yield* discard(g,id);
        }
      }
    }
    if(active(g,20)&&stock(r)){
      const x=yield* location(g,c,'Амфібія · залишити ДНК',spaces.filter(x=>!r.drops.includes(x)),true);
      if(x)r.drops.push(x);
    }
    if(g.flags.block){L(g,'Уцілілий заблокував дію Істоти.');return}
    if(g.flags.free){
      const k=yield* ask(g,c,'Вибіркова еволюція',r.hand.filter(x=>D[x].level===1),name,true);
      if(k)yield* show(room,k,0);
    }
    const a=yield* ask(g,c,'Оберіть дію',['Еволюціонувати · +1 ДНК','Зачаїтися · +'+(active(g,19)?4:3)+' ДНК і +1 захисту']);
    if(a?.startsWith('З')){
      dna(g,active(g,19)?4:3);yield* advance(g,c);
      for(const id of crew(g))if(yield* react(room,id,[15]))yield* advance(g,id);
      return;
    }
    dna(g,1);
    let free=active(g,10)&&g.rescue>=star-3;
    while(!g.over){
      const choices=['Завершити фазу'];
      if(r.dna)for(const lv of [1,2])if(r.decks[lv].length)choices.push(lv);
      choices.push(...r.hand.filter(k=>free||price(g,k)<=r.dna));
      if(choices.length===1)return;
      const k=yield* ask(g,c,'Еволюція · '+r.dna+' ДНК',choices,x=>typeof x==='number'?'Взяти карту рівня '+x+' · 1 ДНК':D[x]?name(x)+' · '+(free?0:price(g,x))+' ДНК':x);
      if(k===choices[0])return;
      if(typeof k==='number'){dna(g,-1);yield* learn(g,k)}
      else {
        const useFree=free&&(price(g,k)>r.dna||(yield* withCard(yes(g,c,'Гнучкість · продемонструвати безплатно?'),{ref:k})));
        yield* show(room,k,useFree?0:price(g,k));if(useFree)free=false;
      }
    }
  }
  function* discard(g,id,n=1){
    const p=g.P[id];
    while(n-->0&&p.hand.length){
      const x=yield* location(g,id,'Скиньте карту локації',p.hand);remove(p.hand,x);p.disc.push(x);
    }
  }
  const adjacent=x=>spaces.filter(y=>adj(x,y));
  function* hunt(room,k){
    const g=room.g,r=g.r,c=g.cid;
    switch(k){
      case 'h0':{
        const symbiosis=active(g,22);
        const old=yield* destroy(g,c,r.shown.filter(x=>r.hand.some(y=>D[x].level===D[y].level)));
        if(old)yield* show(room,yield* ask(g,c,'Мінливість',r.hand.filter(y=>D[y].level===D[old].level),name),0);
        if(symbiosis&&!active(g,22)&&!g.flags.artemiaCard&&!g.flags.artemiaRepeat)g.hunt.need.artemia=0;
        break;
      }
      case 'h4':r.visible=[];break;
      case 'h5':case 'h7':{
        const id=yield* player(g,c,name(k),crew(g));
        if(!id)return;
        if(k==='h5')yield* discard(g,id,g.P[id].saved.length);else g.flags.select=id;break;
      }
      case 'h8':{
        const x=yield* location(g,c,'Стрибок',spaces.filter(x=>[g.tokens.creature,g.tokens.second].some(y=>y&&adj(x,y))&&x!==g.tokens.creature&&x!==g.tokens.second&&!g.flags.shelter.flat().includes(x)&&(!g.flags.jam||x<=5)));
        if(x){g.tokens.creature=x;delete g.tokens.second}break;
      }
      case 'h9':{
        const n=yield* ask(g,c,'Крок назад · скинути еволюції',[2,4].filter(n=>n<=r.shown.length&&g.assim-n/2>star));
        if(n){for(let i=0;i<n;i++)yield* destroy(g,c);moveAssim(g,n/2)}break;
      }
      case 'h11':for(let i=1;i<=3&&stock(r)&&r.index+i<r.track.length;i++)r.traps.push(r.index+i);break;
      case 'h12':g.flags.exhaust=true;break;
    }
  }
  function* survival(room,id,k){
    const g=room.g,r=g.r;
    if(k==='s1')g.P[id].toxin=true;
    if(k==='s2')g.flags.serum=true;
    if(k==='s8'){g.P[id].saved.pop();yield* advance(g,id)}
    if(k==='s9'&&r.hand.length)r.hand.splice(rnd(r.hand.length),1);
  }
  function abilities(g){
    const opts=[],f=g.flags;
    if(g.await||g.over)return opts;
    if(g.phase==='recon'&&g.hunt.hand.length)opts.push(8);
    if(['hunt','recon','end'].includes(g.phase)&&!f.cnt.h3&&!f.noHunt)opts.push(9);
    if(g.phase==='hunt'&&!g.tokensSet){
      if(g.hunt.hand.some(x=>HUNT[x.k].sym==='T'))opts.push(7);
      if(stock(g.r)||g.r.predator>=3)opts.push(17);
      if(crew(g).some(i=>g.P[i].hand.length))opts.push(13);
    }
    return opts.filter(n=>active(g,n)&&!f['used'+n]);
  }
  function* ability(g,n){
    const c=g.cid,h=g.hunt,r=g.r;
    g.flags['used'+n]=true;
    if(n===8||n===7){
      const x=yield* ask(g,c,name('e'+n),h.hand.filter(x=>n===8||HUNT[x.k].sym==='T'),x=>({...huntOption(x),ability:n}));
      remove(h.hand,x);
      if(n===8){h.deck.push(x);h.hand.push(drawHunt(g));return}
      h.disc.push(x);
    }
    if(n===9){yield* advance(g,c);g.huntLimit++}
    if(n===13||n===7||n===15){
      const id=yield* withCard(player(g,c,name('e'+n),crew(g).filter(i=>g.P[i].hand.length)),{ref:'e'+n});
      if(!id)return;
      if(n===13){
        const x=yield* location(g,id,'Покажіть Істоті карту',g.P[id].hand);
        g.clog.push(g.names[id]+' · '+g.locs[x][0]);
      }else yield* discard(g,id);
    }
    if(n===17){
      if(r.predator>=3&&(yield* yes(g,c,'Витратити 3 ДНК Хижака за +1 асиміляції?'))){r.predator-=3;moveAssim(g,1)}
      else if(stock(r))r.predator++;
    }
  }
  function surrender(g){
    if(active(g,25)&&!g.flags.scary){moveAssim(g,1);g.flags.scary=true}
    g.flags.surrender=true;
  }
  function* beforeTokens(g){
    const t=g.tokens,r=g.r,c=g.cid;
    if(active(g,13)&&!g.flags.used13)yield* ability(g,13);
    if(active(g,23)||(active(g,26)&&g.flags.surrender)){
      t.second=yield* location(g,c,'Друга локація Істоти',adjacent(t.creature).filter(x=>!g.flags.shelter.flat().includes(x)&&(!g.flags.jam||x<=5)));
    }
    if(active(g,24))for(const x of t.artemia.slice(0,g.singles)){
      t.artemia.push(yield* location(g,c,'Заразність · суміжна локація',adjacent(x)));
    }
    for(const x of [t.creature,t.second].filter(Boolean)){
      if(active(g,1)&&x===1)dna(g,1);
      if(active(g,20)&&r.drops.includes(x)){remove(r.drops,x);dna(g,1)}
    }
  }
  function* reveal(room,HZ){
    const g=room.g,t=g.tokens,c=g.cid,r=g.r;
    if(active(g,9)&&!g.flags.used9&&!g.flags.noHunt&&!g.flags.cnt.h3&&g.hunt.hand.some(x=>HUNT[x.k].phase===3)&&(yield* yes(g,c,'Різнобічність · +1 захисту за додаткову карту полювання?')))yield* ability(g,9);
    if(active(g,23)&&t.second){t.creature=yield* location(g,c,'Повсюдність',[t.creature,t.second]);delete t.second}
    if(active(g,30)&&!t.second&&t.artemia.length===1&&!HZ.blocked(g,t.artemia[0])&&(yield* yes(g,c,'Поміняти жетони Істоти й Артемії?'))){[t.creature,t.artemia[0]]=[t.artemia[0],t.creature];delete t.groups}
    if(active(g,16)&&g.assim<30){
      const x=yield* location(g,c,'Швидкість · асиміляція −1',HZ.destinations(g),true);
      if(x){g.assim++;HZ.moveBeast(g,x)}
    }
    if(active(g,21)&&r.dna&&t.target?.length===1&&!g.targetFixed){
      const x=yield* location(g,c,'Енергійність · 1 ДНК',adjacent(t.target[0]),true);
      if(x){dna(g,-1);t.target=[x]}
    }
    for(const id of crew(g)){
      const p=g.P[id];
      if(!p.played.length||p.left)continue;
      if(p.surv.length&&(avatar(g,id,0)||(avatar(g,id,4)&&p.hand.some(x=>!g.flags.forbidden.includes(x))))){
        const cost=yield* avatarChoice(g,id,ask(g,id,'Оберіть карту виживання для скидання',p.surv,survivalOption,true));
        if(cost){
          remove(p.surv,cost);g.surv.disc.push(cost);
          if(avatar(g,id,4)){
            const x=yield* avatarChoice(g,id,location(g,id,'Додаткова локація',p.hand.filter(x=>!g.flags.forbidden.includes(x))));
            remove(p.hand,x);p.played.push(x);
          }else{
            const target=yield* avatarChoice(g,id,player(g,id,'Перемістити астронавта',crew(g).filter(i=>g.P[i].played.length))),q=g.P[target];
            if(!q)continue;
            const x=yield* avatarChoice(g,id,location(g,id,'Зіграна карта',q.played));
            q.at[x]=yield* avatarChoice(g,id,location(g,id,'Куди перемістити?',adjacent(q.at[x]||x)));q.disabled=x;
          }
        }
      }
      if(yield* react(room,id,[...(r.visible.length?[3]:[]),16])){
        const k=g.flags.sl.at(-1).k;
        if(k==='s16')r.pos=yield* location(g,id,'Перемістити Притулок',adjacent(r.pos).filter(x=>r.open||x<=5));
        else yield* effect(room,{pid:id,card:p.played[0],loc:p.played[0]},'cryo');
      }
    }
  }

  function* classify(room,E){
    const g=room.g,t=g.tokens,f=g.flags;
    for(const e of E){
      const id=e.pid,p=g.P[id];
      if(e.a&&avatar(g,id,3)&&p.will>1&&(yield* avatarChoice(g,id,yes(g,id,'Уникнути Артемії за 1 волю?')))){p.will--;f.lost=(f.lost||0)+1;e.a=0}
      if((e.c||e.t||e.a)&&p.saved.length&&(yield* react(room,id,[4]))){
        const key=yield* ask(g,id,'Уникнути жетона',['c','t','a'].filter(x=>e[x]),x=>({c:'Істота',t:'Ціль',a:'Артемія'})[x]);
        p.saved.pop();e[key]=0;
      }
    }
    const hit=crew(g).filter(id=>E.some(e=>e.pid===id&&(e.c||e.t||e.a)));
    for(const id of hit){
      if(avatar(g,id,8))dna(g,-1);
      if(f.cnt.h2)dna(g,g.P[id].saved.length);
    }
    if(f.cnt.h1&&t.target?.length){
      const x=yield* location(g,g.cid,'Кокони · оберіть одну локацію',[...new Set(t.target.flatMap(x=>[x,...adjacent(x)]))]);
      dna(g,new Set(E.filter(e=>e.loc===x).map(e=>e.pid)).size*f.cnt.h1);
    }
  }
  function* damage(g,id,n,lose){
    const p=g.P[id],f=g.flags;
    if(avatar(g,id,6)&&p.saved.length&&!p.protected&&(yield* avatarChoice(g,id,yes(g,id,'Скинути вцілілого, щоб зберегти 1 волю?')))){
      p.saved.pop();p.protected=true;n--;
    }
    f.lost=(f.lost||0)+Math.min(p.will,n);lose(p,n);
  }
  function* artemia(g,e,lose){
    const p=g.P[e.pid];
    if(active(g,29))yield* damage(g,e.pid,1,lose);
    if(active(g,27)){
      const x=yield* location(g,e.pid,'Навіювання · повернути в запас',high.filter(x=>!(g.ids[x]==='l10'&&p.removed)&&owns(p,x)));
      if(x){remove(p.hand,x);remove(p.disc,x);remove(p.played,x);remove(p.extra,x);g.reserve[x]++}
    }
  }
  function* capture(g,e,lose,n){
    const p=g.P[e.pid],t=g.tokens;
    if(active(g,28))n++;
    if(active(g,4)&&[...t.artemia,...(t.target||[])].some(x=>adj(x,e.loc)))n++;
    const before=p.will;
    yield* damage(g,e.pid,n,lose);
    if(before&&!p.will&&active(g,18))g.flags.intimidate=true;
    if(active(g,11))yield* discard(g,e.pid);
    if(p.toxin){yield* destroy(g,e.pid);p.toxin=false}
    if(g.flags.select===e.pid)g.flags.free=true;
    return before-p.will;
  }
  function* finish(g,E,cap){
    const f=g.flags,t=g.tokens,art=E.some(e=>e.a);
    if(f.cnt.h10)dna(g,f.lost||0);
    if(cap&&active(g,0))dna(g,1);
    if(cap&&active(g,5)&&!f.huntPlayed)moveAssim(g,1);
    if(f.intimidate)moveAssim(g,1);
    if(art&&active(g,31))moveAssim(g,1);
    if(!art&&active(g,14)&&t.artemia.length)g.r.repeat=!!(yield* yes(g,g.cid,'Груба сила · зіграти Артемію наступного раунду?'));
    if(!cap&&active(g,15)&&!g.over)yield* ability(g,15);
    if(f.cnt.h13){
      // Paired spaces (Virus / Contagion) belong to a single token.
      const groups=t.artemia.slice(0,g.singles).map(x=>[x]);
      let cursor=g.singles;
      for(let i=0;i<g.hunt.need.virus;i++,cursor+=2)groups.push(t.artemia.slice(cursor,cursor+2));
      for(let i=0;cursor<t.artemia.length&&i<g.singles;i++)groups[i].push(t.artemia[cursor++]);
      const missed=Number(!cap)+Number(!!t.target&&!E.some(e=>e.t))+(t.groups||groups).filter(xs=>!E.some(e=>e.a&&xs.includes(e.loc))).length;
      for(let i=0;i<missed;i++){
        const lv=yield* ask(g,g.cid,'Приманка · взяти еволюцію',[1,2].filter(x=>g.r.decks[x].length));
        if(lv)yield* learn(g,lv);
      }
    }
  }
  return {ask,withCard,avatarChoice,huntOption,player,yes,rover,D,init,setup,view,active,avatar,actions,effect,evolution,hunt,survival,abilities,ability,surrender,beforeTokens,reveal,classify,artemia,capture,finish,dna,damage,location,draw};
};
