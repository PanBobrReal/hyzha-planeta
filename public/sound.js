'use strict';
(() => {
 const panel=document.getElementById('mixer');
 const status=panel.querySelector('small');
 const key='hp.audio';
 const defaults={music:24,effects:52};
 const prefs={...defaults,muted:false};
 try {
   const saved=JSON.parse(localStorage.getItem(key));
   for(const name of ['music','effects'])if(Number.isFinite(saved?.[name]))
     prefs[name]=Math.min(100,Math.max(0,saved[name]));
   prefs.muted=saved?.muted===true;
 }catch{}
 let ctx,music,effects,track,last,ending=false;
 const clips={},loading=new Set();
 function levels(){
   const quiet=prefs.muted||!(prefs.music||prefs.effects);
   document.body.classList.toggle('quiet',quiet);
   panel.querySelector('button[data-mute]').textContent=quiet?'Увімкнути звук':'Вимкнути звук';
   if(!ctx)return;
   const silent=prefs.muted||document.hidden;
   music.gain.setTargetAtTime(silent?0:prefs.music/100*(ending ? .12 : 1),ctx.currentTime,.12);
   effects.gain.setTargetAtTime(silent?0:prefs.effects/100,ctx.currentTime,.015);
 }
 function play(name,rate=1,delay=0,volume=1){
   if(!clips[name]||prefs.muted||!prefs.effects||document.hidden||ctx.state!=='running')return;
   const src=ctx.createBufferSource(),gain=ctx.createGain();
   src.buffer=clips[name];src.playbackRate.value=rate;gain.gain.value=volume;
   src.connect(gain).connect(effects);
   src.start(ctx.currentTime+delay);
 }
 async function load(name){
   if(clips[name]||loading.has(name))return;
   loading.add(name);
   try{
     const res=await fetch('/'+name+'.mp3');
     if(!res.ok)throw Error();
     clips[name]=await ctx.decodeAudioData(await res.arrayBuffer());
     if(name==='orbit'&&!track){
       track=ctx.createBufferSource();track.buffer=clips.orbit;
       track.loop=true;track.connect(music);track.start();
     }
   }catch{status.textContent='Частина звуків не завантажилася. Перевірте з’єднання.'}
   finally{loading.delete(name)}
 }
 function start(){
   if(prefs.muted||document.hidden||!(prefs.music||prefs.effects))return;
   try{
     if(!ctx){
       ctx=new (window.AudioContext||window.webkitAudioContext)();
       music=ctx.createGain();effects=ctx.createGain();
       for(const node of [music,effects]){node.gain.value=0;node.connect(ctx.destination)}
       levels();
     }
     if(ctx.state!=='running')ctx.resume().catch(()=>{});
     if(prefs.music)load('orbit');
     if(prefs.effects)for(const name of ['slide','ping','beast'])load(name);
   }catch{status.textContent='Браузер не підтримує відтворення звуку.'}
 }
 function change(){
   try{localStorage.setItem(key,JSON.stringify(prefs))}catch{}
   levels();start();
 }
 for(const input of panel.querySelectorAll('input')){
   const label=input.parentElement.querySelector('output');
   input.value=prefs[input.name];label.value=input.value+'%';
   input.oninput=()=>{
     prefs[input.name]=+input.value;label.value=input.value+'%';
     prefs.muted=false;change();
   };
   if(input.name==='effects')input.onchange=()=>play('ping',1,0,.58);
 }
 panel.querySelector('[data-mute]').onclick=()=>{
   if(!prefs.music&&!prefs.effects){
     Object.assign(prefs,defaults,{muted:false});
     for(const input of panel.querySelectorAll('input')){
       input.value=prefs[input.name];
       input.parentElement.querySelector('output').value=input.value+'%';
     }
   }else prefs.muted=!prefs.muted;
   change();
   if(!prefs.muted)play('ping',1,0,.5);
 };
 panel.onclick=e=>{if(e.target===panel)panel.close()};
 document.addEventListener('visibilitychange',()=>{
   levels();
   if(!ctx)return;
   if(document.hidden)ctx.suspend().catch(()=>{});
   else start();
 });
 document.addEventListener('click',e=>{
   const b=e.target.closest('button');
   if(!b||b.disabled||panel.contains(b))return;
   start();
   if(b.hasAttribute('data-sound')){panel.showModal();return}
   if(['refpick','tile','act','evoPick','swopen','res','keep','mode','pr','ans-keep','ans-dl','ans-rov'].includes(b.dataset.a)||b.classList.contains('placePick'))play('slide',1.04);
   else if(['submit','ready','endready','confirmChoice','tokens','swconfirm'].includes(b.dataset.a))play('ping',1.16,0,.48);
 },true);
 window.gameSound={
   update(s){
     const g=s?.g,prev=last;
     last=g?{room:s.room,turn:g.turn,phase:g.phase,over:g.over,rescue:g.rescue,assim:g.assim,
       cards:g.hunt.played.length+g.fx.sl.length}:null;
     ending=!!last?.over;
     levels();
     if(!last||!prev||prev.room!==last.room||document.hidden||prev.over)return;
     if(last.over==='astro'){
       [1,1.25,1.5,2].forEach((rate,i)=>play('ping',rate,.23*i,.62));
     }else if(last.over==='creature'){
       play('beast',.75);play('beast',.52,.6,.45);
     }else if(last.phase==='hunt'&&prev.phase!=='hunt')play('beast',1,.05,.76);
     else if(last.assim<prev.assim)play('beast',1.3,0,.56);
     else if(last.rescue>prev.rescue)play('ping',1.32,0,.62);
     else if(last.cards>prev.cards)play('slide',.84);
   }
 };
 levels();
})();
