'use strict';
(() => {
 // Render once. Independent phrase lengths keep the music moving across rounds.
 function compose(make,seed){
   const rate=16000,beat=12000,pi=Math.PI,sin=Math.sin;
   function random(){
     seed=(Math.imul(seed,1664525)+1013904223)>>>0;
     return seed/4294967296;
   }
   const layers=[];
   let data;
   function layer(beats){
     data=new Float32Array(beats*beat);
     layers.push(data);
   }
   // Wrap every release into the beginning, including echoes and long bow tails.
   function voice(at,duration,note,level,shape){
     const start=Math.round(at*beat),length=Math.round(duration*rate);
     const step=2*pi*55*2**(note/12)/rate;
     for(let i=0;i<length;i++){
       const edge=Math.min(1,i/128,(length-i)/320);
       data[(start+i)%data.length]+=level*edge*shape(i*step,i/rate,i/length);
     }
   }
   layer(28);
   for(let i=0;i<28;i+=4){
     const n=[0,0,1,0,-5,-4,0][i/4];
     for(const detune of [-.055,.04]){
       voice(i,6.6,n+detune,.046,(p,t,x)=>{
         const q=p+.28*sin(3*t);
         return sin(pi*x)**2*(sin(q)+.54*sin(q*2)+.36*sin(q*3)+.17*sin(5*q)+.09*sin(8*q));
       });
     }
     voice(i+1,5,19+random()*.08,.017,(p,t,x)=>sin(pi*x)**2*sin(p+.6*sin(t*4)));
   }
   layer(16);
   for(let i=0;i<16;i++){
     const amp=.135*(i%4===0?1:.7+random()*.23);
     for(const [offset,v] of [[0,1],[.31,.49]]){
       voice(i+offset,.46,offset?3:0,amp*v,(p,t)=>{
         const q=p+6*(1-Math.exp(-23*t));
         return Math.exp(-13*t)*(sin(q)+.48*sin(2*q)+.23*sin(3*q));
       });
     }
   }
   layer(44);
   for(let i=0;i<44;i+=4){
     const root=[0,0,0,1,0,0,-5,0,0,1,0][i/4];
     for(const [at,n] of [[0,12],[.75,19],[1.5,12],[2,12],[2.5,13],[3.5,19]]){
       if(random()<.22&&at!==0)continue;
       voice(i+at,.7,n+root,.046+random()*.019,(p,t)=>{
         const q=p+.14*sin(24*t);
         return (1-Math.exp(-38*t))*Math.exp(-7*t)*(sin(q)+.55*sin(2*q)+.31*sin(3*q)+.18*sin(5*q));
       });
     }
   }
   layer(52);
   for(const [at,n] of [[0,31],[3.5,32],[5,31],[11,24],[16,25],[18,24],[23,19],[31,36],[32.5,37],[36,31],[42,25],[45,24]]){
     for(const [delay,gain] of [[0,1],[.75,.33],[1.5,.13]]){
       voice(at+delay,5,n,.027*gain,(p,t,x)=>{
         const q=p+.32*sin(19*t);
         return (1-Math.exp(-6*t))*Math.exp(-.9*t)*(1-x)*(sin(q)+.6*sin(q*1.003)+.3*sin(q*2.005)+.2*sin(q*3.99));
       });
     }
   }
   layer(36);
   for(const [at,n] of [[0,24],[6,25],[12,24],[17,19],[24,24],[30,25]]){
     for(const d of [-.085,.018,.055]){
       voice(at,7,n+d,.009,(p,t,x)=>{
         const q=p+.6*sin(27*t)+.11*sin(60*t);
         const swell=.66+.34*sin(16.755*t);
         return sin(pi*x)**2*swell*(sin(q)+.68*sin(2*q)+.48*sin(3*q)+.29*sin(5*q)+.2*sin(7*q)+.12*sin(10*q)+.08*sin(11*q));
       });
     }
   }
   layer(37);
   for(const at of [0,9,15,26]){
     let wind=0,low=0;
     voice(at,6,12,.055,(p,t,x)=>{
       wind+=.14*(random()*2-1-wind);
       low+=.042*(wind-low);
       return sin(pi*x)**3*((wind-low)*(.48+.32*sin(t*2))+.34*sin(p*(1.06-.05*x)+2*sin(6*t)));
     });
   }
   // Diffuse the melodic parts with short, offset reflections.
   for(const part of layers.slice(2)){
     for(const lag of [1309,2377,4121]){
       const dry=part.slice();
       for(let i=0;i<part.length;i++)part[i]+=.24*dry[(i+part.length-lag)%part.length];
     }
   }
   return layers.map(samples=>make(samples,rate));
 }
 // The same script runs as a worker so rendering never stalls the board.
 if(typeof document==='undefined'){
   const layers=compose((samples,rate)=>({samples,rate}),Math.floor(Math.random()*4294967296));
   self.postMessage(layers,layers.map(l=>l.samples.buffer));
   return;
 }
 let menu,worker,voices=[],scene='';
 function seamless(buffer){
   // Equal-power overlap. The last sample now leads directly into the first.
   const fade=Math.floor(Math.min(7*buffer.sampleRate,buffer.length/4));
   const length=buffer.length-fade;
   const out=ctx.createBuffer(buffer.numberOfChannels,length,buffer.sampleRate);
   for(let c=0;c<buffer.numberOfChannels;c++){
     const input=buffer.getChannelData(c),dest=out.getChannelData(c);
     dest.set(input.subarray(fade,length));
     for(let i=0;i<fade;i++){
       const theta=i*Math.PI/(2*(fade-1));
       dest[length-fade+i]=input[length+i]*Math.cos(theta)+input[i]*Math.sin(theta);
     }
   }
   return out;
 }
 function loop(buffer,when){
   const source=ctx.createBufferSource(),bus=ctx.createGain();
   source.buffer=buffer;source.loop=true;bus.gain.value=0;
   source.connect(bus).connect(music);source.start(when);
   return bus.gain;
 }
 function mix(){
   if(!ctx)return;
   const active=!!last&&voices.length>0;
   const next=active?(last.phase==='hunt'?'hunt':'game'):'menu';
   if(scene===next)return;
   scene=next;
   const now=ctx.currentTime;
   menu?.setTargetAtTime(active?0:1,now,.78);
   const weights=next==='hunt'?[1,1.45,1.38,.86,1.22,1]:[1,.75,.66,1,.79,.86];
   voices.forEach((gain,i)=>gain.setTargetAtTime(active?weights[i]:0,now,.85));
 }
 function prepareScore(){
   if(worker||voices.length)return;
   function ready(layers){
     worker?.terminate();worker=null;
     const buffers=layers.map(({samples,rate})=>{
       const b=ctx.createBuffer(1,samples.length,rate);
       b.getChannelData(0).set(samples);
       return b;
     });
     const when=ctx.currentTime+.06;
     voices=buffers.map(b=>loop(b,when));
     scene='';mix();
   }
   function fallback(){
     worker?.terminate();worker=null;
     ready(compose((samples,rate)=>({samples,rate}),Date.now()>>>0));
   }
   try{
     worker=new Worker('/sound.js');
     worker.onmessage=e=>ready(e.data);
     worker.onerror=fallback;
   }catch{fallback()}
 }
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
 let ctx,music,effects,last,ending=false;
 const clips={},loading=new Set();
 function levels(){
   const quiet=prefs.muted||!(prefs.music||prefs.effects);
   document.body.classList.toggle('quiet',quiet);
   panel.querySelector('button[data-mute]').textContent=quiet?'Увімкнути звук':'Вимкнути звук';
   if(!ctx)return;
   mix();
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
     if(name==='orbit'&&!menu){
       menu=loop(seamless(clips.orbit),ctx.currentTime);
       clips.orbit=true;
       scene='';mix();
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
     if(prefs.music){
       if(!last)load('orbit');
       prepareScore();
     }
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
   if(document.hidden)ctx?.suspend().catch(()=>{});
   else start();
 });
 // Autoplay may be blocked until a trusted gesture, including a tap in the name field.
 function unlock(){
   if(ctx?.state!=='running')start();
 }
 for(const event of ['pointerdown','touchend','keydown']){
   document.addEventListener(event,unlock,{capture:true,passive:true});
 }
 document.addEventListener('click',e=>{
   const b=e.target.closest('button');
   if(!b||b.disabled||panel.contains(b))return unlock();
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
     if(ctx&&!last&&prefs.music&&!prefs.muted)load('orbit');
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
 start();
})();
