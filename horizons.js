'use strict';
const catalog=require('./horizons-cards.json');

module.exports=function horizons({R,HUNT,SURV,LOCD,LOC_BASE,LOC_HZ,NOCOPY,TRK,shuffle,rnd,L,adj,owns,drawHunt,drawSurv,moveAssim,moveRescue,doEffect,pickRet,effAvail}){
  for(const [k,name,phase,sym,text] of catalog.hunt)HUNT[k]={name,phase,sym,text,hz:true};
  for(const [k,name,phase,text,late=false] of catalog.survival)SURV[k]={name,phase,text,late,hz:true};
  Object.assign(LOCD,{
    dome:['Купол','Посуньте щит до Купола. На поділці 4 асиміляція відступає на 1, а щит повертається на 1. Раз за раунд.'],
    maze:['Лабіринт','Відкрийте локацію й активуйте її ефект або візьміть її копію. Також можна взяти копію вже відкритої локації.'],
    sealed:['Закрита локація','Відкрийте через Лабіринт. Жетони полювання діють.']
  });
  const all=[1,2,3,4,5,6,7,8,9,10],high=all.slice(5),crew=g=>g.order.filter(i=>!g.P[i].left);
  const {ask,location,player,yes,withCard}=R;
  const take=(a,x)=>a.splice(a.indexOf(x),1)[0];
  const enabled=(room,k,d)=>room.hz?.on?!['pereshkody','vynakhidlyvist','dron','pidsyliuvach'].includes(k):!d.hz;
  function init(g,settings){
    g.stashes={};
    if(g.ids[4]==='dome')g.shield=1;
    if(g.ids[5]!=='maze')return;
    // Keys stay attached to physical spaces. Printed numbers become known only on reveal.
    const draft=!!settings.draft&&(!g.r||g.r.variant);
    const cards=high.flatMap(n=>(draft?[n===10?g.baseTen:LOC_BASE[n],LOC_HZ[n]]:[g.ids[n]]).map(key=>({n,key})));
    g.maze={draft,pile:shuffle(cards),discard:[],numbers:{}};
    for(const i of high){g.reserve[i]=0;g.ids[i]='sealed'}
  }
  const available=(g,p)=>high.filter(i=>g.reserve[i]>0&&!owns(p,i));
  const revealable=g=>high.filter(i=>g.ids[i]==='sealed');
  function give(g,p,i){g.reserve[i]--;g.taken[i]=true;p.hand.push(i)}
  function* maze(room,e){
    const g=room.g,m=g.maze,id=e.pid,p=g.P[id],slots=revealable(g);
    const choice=yield* ask(g,id,'Лабіринт',[...(slots.length?['open']:[]),...available(g,p)],i=>i==='open'?'Відкрити нову локацію':'Взяти «'+g.locs[i][0]+'»',false,i=>i==='open'?null:{slot:i,caption:'Взяти'});
    if(!choice)return;
    if(choice!=='open'){give(g,p,choice);return}
    let slot,card,discard;
    if(m.draft){
      const options=m.pile.splice(0,3),used=Object.values(m.numbers),out=m.discard.map(x=>x.n);
      const valid=options.filter(x=>!used.includes(x.n)&&options.some(y=>x!==y&&!out.includes(y.n)));
      // If the top three all belong on the same side, cycle to the next legal pair.
      if(!valid.length){
        const pool=options.concat(m.pile);
        const pair=pool.find(x=>!used.includes(x.n)&&pool.some(y=>y!==x&&!out.includes(y.n)));
        const other=pool.find(y=>y!==pair&&!out.includes(y.n));
        take(pool,pair);take(pool,other);m.pile=pool;
        options.splice(0,options.length,pair,other);valid.push(pair);
      }
      const label=x=>x.n+' · '+LOCD[x.key][0]+' — '+LOCD[x.key][1];
      const preview=x=>({number:x.n,key:x.key,name:LOCD[x.key][0],text:LOCD[x.key][1]});
      card=yield* ask(g,id,'Відкрийте локацію без повтору номера на полі',valid,label,false,preview);
      take(options,card);
      discard=yield* ask(g,id,'Скиньте локацію без повтору номера у скиді',options.filter(x=>!out.includes(x.n)),label,false,preview);
      take(options,discard);m.pile.push(...options);
      slot=yield* withCard(ask(g,id,'Розмістіть відкриту локацію',slots,x=>'Під «'+g.locs[x-5][0]+'»',false,x=>({slot:x})),{place:preview(card)});
    }else{
      slot=yield* ask(g,id,'Яку карту відкрити?',slots,x=>'Під «'+g.locs[x-5][0]+'»',false,x=>({slot:x}));
      card=m.pile[slot-6];m.pile[slot-6]=null;
    }
    m.numbers[slot]=card.n;g.ids[slot]=card.key;g.locs[slot]=LOCD[card.key];
    g.reserve[slot]=card.key==='pole'?1:card.key==='l10'?3:g.copies;
    if(discard)m.discard.push(discard);
    L(g,'Лабіринт відкрив «'+g.locs[slot][0]+'» під «'+g.locs[slot-5][0]+'».');
    const choices=['Взяти копію'];
    if(effAvail(g,p,slot))choices.push('Активувати ефект');
    if(m.draft)choices.push('Пропустити');
    const action=yield* withCard(ask(g,id,'Лабіринт · оберіть дію',choices),{place:{slot}});
    if(action===choices[0])give(g,p,slot);
    if(action==='Активувати ефект')yield* doEffect(g,room,{...e,opened:true},slot);
  }
  function shield(g){
    if(++g.shield===4){
      g.assim=Math.min(TRK.LEN-1,g.assim+1);g.shield=1;
      L(g,'Щит досяг Купола. Асиміляція відступає, щит повернувся на старт.');
    }else L(g,'Щит перемістився на локацію '+g.shield+'.');
  }
  const blocked=(g,x)=>g.flags.shelter.flat().includes(x)||(g.flags.jam&&x>5);
  const near=(xs)=>all.filter(y=>!xs.includes(y)&&xs.some(x=>adj(x,y)));
  const beast=g=>[g.tokens.creature,g.tokens.second].filter(Boolean);
  const destinations=g=>near(beast(g)).filter(x=>!blocked(g,x));
  function moveBeast(g,x){g.tokens.creature=x;delete g.tokens.second}
  function group(g,cache=true){
    const t=g.tokens;
    if(t.groups)return t.groups;
    const a=t.artemia;
    const single=g.singles??a.length;
    const groups=a.slice(0,single).map(x=>[x]);
    let pos=single;
    for(let i=0;i<g.hunt.need.virus;i++,pos+=2)groups.push(a.slice(pos,pos+2));
    for(let i=0;pos<a.length&&i<single;i++)groups[i].push(a[pos++]);
    if(cache)t.groups=groups;
    return groups;
  }
  function setArt(g,index,xs){
    const list=group(g);list[index]=xs;g.tokens.artemia=list.flat();
  }
  function swaps(g){
    const t=g.tokens,sets=[beast(g),t.target||[],...group(g)];
    const names=['Істота','Ціль',...group(g).map((_,i)=>'Артемія '+(i+1))];
    const opts=[];
    sets.forEach((xs,i)=>sets.forEach((ys,j)=>{
      if(i>=j||!xs.length||!ys.length||(!i&&ys.some(x=>blocked(g,x))))return;
      opts.push({i,j,xs,ys,label:names[i]+' ('+xs.map(x=>g.locs[x][0]).join(', ')+') ↔ '+names[j]+' ('+ys.map(x=>g.locs[x][0]).join(', ')+')'});
    }));
    return opts;
  }
  function* swap(g,id,optional){
    const a=yield* ask(g,id,'Поміняти жетони місцями',swaps(g),x=>x.label,optional);
    if(!a)return;
    function put(i,xs){
      if(i===0){moveBeast(g,xs[0]);if(xs.length===2)g.tokens.second=xs[1]}
      else if(i===1)g.tokens.target=xs;
      else setArt(g,i-2,xs);
    }
    put(a.i,a.ys);put(a.j,a.xs);L(g,a.label);
  }
  function* placement(g){
    if(g.flags.cnt.hunger&&!g.tokens.second)g.tokens.second=yield* location(g,g.cid,'Голод · друга локація Істоти',destinations(g));
  }
  function* reveal(g){
    const f=g.flags,c=g.cid;
    if(f.cnt.inertia&&crew(g).some(i=>g.P[i].played.some(x=>g.tokens.target?.includes(g.P[i].at[x]||x)))){
      f.inert=true;L(g,'Інерція · усі локації неактивні. Жетони діють.');
    }
    if(f.cnt.omni)yield* swap(g,c,true);
    if(f.cnt.tornado){
      const groups=group(g);
      const index=yield* ask(g,c,'Торнадо · оберіть жетон Артемії',groups.map((_,i)=>i),
        i=>groups[i].map(x=>g.locs[x][0]).join(' + '),true,
        i=>({slot:groups[i][0],tokenSlots:groups[i]}));
      if(index!=null){
        const from=groups[index];
        const x=yield* ask(g,c,'Торнадо · куди перемістити жетон?',near(from),
          slot=>g.locs[slot][0],false,slot=>({slot,fromSlots:from}));
        if(x)setArt(g,index,[x]);
      }
    }
  }
  function invalidHunt(g,k){
    if(k==='telepathy'&&!crew(g).some(i=>g.P[i].hand.length))return 'В астронавтів немає карт на руці';
    if(k==='memory'&&!g.hunt.disc.length)return 'Скид полювання порожній';
    if(k==='response'&&(g.assim>=TRK.LEN-1||!destinations(g).length))return 'Неможливо відступити або перемістити Істоту';
    if(k==='torment'&&crew(g).some(i=>g.P[i].action?.startsWith('resist')))return 'Зіграйте Мордування до першого опору';
    if(k==='intuition'&&g.hunt.deck.length+g.hunt.disc.length<3)return 'Недостатньо карт полювання';
    if(k==='domination'&&!crew(g).some(i=>!g.P[i].curse))return 'Усі вже під дією Домінування';
  }
  function* hunt(g,k,card){
    const c=g.cid,h=g.hunt;
    switch(k){
      case 'telepathy':{
        const guess=yield* location(g,c,'Телепатія · назвіть локацію',all.filter(x=>g.ids[x]!=='sealed'));
        L(g,'Істота назвала «'+g.locs[guess][0]+'».');
        const id=yield* player(g,c,'Оберіть астронавта',crew(g).filter(i=>g.P[i].hand.length));
        if(!id)return;
        const p=g.P[id],x=p.hand.splice(rnd(p.hand.length),1)[0];p.disc.push(x);
        L(g,g.names[id]+' скидає «'+g.locs[x][0]+'».'+(x===guess?' Асиміляція +1.':''));
        if(x===guess)moveAssim(g,1);break;
      }
      case 'intuition':{
        take(h.disc,card);
        const options=[drawHunt(g),drawHunt(g),drawHunt(g)];
        const selected=yield* ask(g,c,'Інтуїція · оберіть карту на цей раунд',options,R.huntOption);
        take(options,selected);h.disc.push(card,...options);
        selected.intuition=true;h.hand.push(selected);break;
      }
      case 'memory':{
        const old=yield* ask(g,c,'Пам’ять · поверніть карту',h.disc.filter(x=>x!==card),R.huntOption);
        if(old)h.hand.push(take(h.disc,old));break;
      }
      case 'interference':{
        if(g.shield>1&&(yield* ask(g,c,'Перешкоди',['Відсунути щит на крок','Заблокувати Узбережжя й Уламки']))==='Відсунути щит на крок'){
          g.shield--;L(g,'Перешкоди · щит на локації '+g.shield);
        }else g.flags.cnt.pereshkody=1;
        break;
      }
      case 'response':{
        const x=yield* location(g,c,'Реагування · перемістіть Істоту',destinations(g));
        g.assim++;moveBeast(g,x);break;
      }
      case 'domination':{
        const id=yield* player(g,c,'Домінування',crew(g).filter(i=>!g.P[i].curse));
        take(h.disc,card);g.P[id].curse={card,turn:g.turn};L(g,'Домінування · '+g.names[id]);break;
      }
    }
  }
  function release(g,p){
    if(!p.curse)return;
    g.hunt.disc.push(p.curse.card);delete p.curse;L(g,'Дію Домінування завершено.');
  }
  function* cleanup(g){
    for(const id of g.order){
      const p=g.P[id];
      if(p.left||p.lost3)release(g,p);
      if(p.curse&&p.curse.turn<g.turn&&p.hand.length){
        const x=yield* location(g,id,'Домінування · скиньте локацію',p.hand);
        p.disc.push(take(p.hand,x));
      }
    }
    for(const x of [...g.hunt.hand])if(x.intuition){delete x.intuition;g.hunt.disc.push(take(g.hunt.hand,x))}
  }

  function invalidSurv(g,id,k){
    if(k==='shuttle'&&g.rescue!==TRK.STAR-1)return 'Шатл доступний за крок до перемоги';
    if(k==='boost'&&!g.shield&&(!g.transmitter||g.flags.cnt.stazys))return 'Немає передавача або діє Стазис';
    if(k==='invent'&&!g.shield&&g.transmitter)return 'Передавач уже розміщено';
    if(k==='bait'&&!swaps(g).length)return 'Потрібно два жетони';
    if(k==='equipment'&&!g.surv.deck.length&&!g.surv.disc.length)return 'Немає карт виживання';
    if(k==='stash'&&g.surv.deck.length+g.surv.disc.length<2)return 'Потрібні дві карти виживання';
    if(k==='rally'&&!g.E?.some(e=>e.c&&g.P[e.pid].played.includes(e.loc)&&g.ids[e.loc]!=='pole'))return 'Немає спійманих із відповідною картою';
  }
  function* survival(room,id,card){
    const g=room.g,p=g.P[id],s=g.surv,k=card.k;
    switch(k){
      case 'invent':case 'boost':
        if(g.shield)shield(g);
        else{g.transmitter=k==='invent';if(k==='boost')moveRescue(g,1)}
        break;
      case 'jam':g.flags.jam=true;break;
      case 'shuttle':moveRescue(g,1);break;
      case 'resistance':p.ignoreTarget=true;break;
      case 'bait':yield* swap(g,id,false);yield* pickRet(g,id,1);break;
      case 'retreat':{
        const who=yield* player(g,id,'Відступ · кого перемістити?',crew(g).filter(i=>g.P[i].played.length));
        if(!who)return;
        const q=g.P[who],x=q.played.length===1?q.played[0]:yield* location(g,id,'Виберіть карту',q.played);
        q.at[x]=yield* location(g,id,'Відступ · суміжна локація',near([q.at[x]||x]));
        q.retreat.push(x);break;
      }
      case 'rally':
        for(const e of g.E||[]){
          const q=g.P[e.pid];
          if(e.c&&q.played.includes(e.loc)&&!q.ret.includes(e.loc)&&g.ids[e.loc]!=='pole'&&(yield* withCard(yes(g,e.pid,'Загальний збір · повернути карту?'),{place:{slot:e.loc}})))q.ret.push(e.loc);
        }break;
      case 'equipment':{
        take(s.disc,card);
        const top=s.disc.at(-1);
        const fromDiscard=top&&(yield* withCard(ask(g,id,'Обладнання',['Взяти зі скиду','Взяти карту з колоди']),{survival:top.k,discard:true}))!=='Взяти карту з колоди';
        const found=fromDiscard?s.disc.pop():drawSurv(g);
        if(found)p.surv.push(found);s.disc.push(card);break;
      }
      case 'stash':{
        take(s.disc,card);
        const cards=[drawSurv(g),drawSurv(g)],slots=all.slice();s.disc.push(card);
        for(const item of cards){
          const x=yield* withCard(location(g,id,'Схованка · оберіть локацію',slots),{survival:item.k});
          take(slots,x);(g.stashes[x]??=[]).push(item);
        }break;
      }
    }
  }
  function* pickup(g,e){
    const list=g.stashes?.[e.loc];
    if(!list?.length||g.flags.despair||g.over)return;
    if(yield* yes(g,e.pid,'Забрати приховану карту виживання?'))g.P[e.pid].surv.push(list.shift());
  }
  function* sand(g,id){
    const p=g.P[id];
    while(p.hand.length>2){
      const x=yield* location(g,id,'Сипкий пісок · скидайте до двох карт',p.hand);
      p.disc.push(take(p.hand,x));
    }
  }
  function* willAward(g){
    const i=g.track.indexOf(g.rescue);
    if(i<0||g.over)return;
    g.track.splice(i,1);
    const choices=crew(g).filter(id=>g.P[id].will<3);
    const id=choices.length>1?yield* player(g,crew(g)[0],'Грибниця · кому передати волю за рішенням команди?',choices):choices[0];
    if(id){g.P[id].will++;L(g,'Грибниця · '+g.names[id]+' отримує 1 волю.')}
  }
  function publicState(g){
    return {shield:g.shield,maze:g.maze&&{numbers:g.maze.numbers,draft:g.maze.draft,discard:g.maze.discard.map(x=>LOCD[x.key][0])},
      stashes:Object.fromEntries(Object.entries(g.stashes||{}).map(([k,v])=>[k,v.length])),
      cursed:g.order.filter(i=>g.P[i].curse),jam:g.flags.jam,torment:!!g.flags.cnt.torment,inert:g.flags.inert,
      groups:g.tokensSet?group(g,false):undefined};
  }
  return {enabled,init,available,maze,shield,blocked,near,group,setArt,destinations,moveBeast,placement,reveal,invalidHunt,hunt,release,cleanup,invalidSurv,survival,pickup,sand,willAward,publicState};
};
