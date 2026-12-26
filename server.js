'use strict';
// «Хижа Планета» — онлайн. Без залежностей: лише Node.js 18+.
// Сервер — єдине джерело правди: усі правила перевіряються тут.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;

// ===== НАЛАШТУВАННЯ — звірте з вашою фізичною коробкою =====
const CFG = {
  HUNT_LIMIT: 1,                // карт Полювання за хід (правила: «лише одну, якщо не зазначено протилежне»)
  COPIES: 3,                    // копій кожної карти Полювання в колоді (точний склад колоди Полювання в PDF не вказаний)
  SURV_COPIES: 1                // колода Виживання: по 1 карті кожного з 19 видів (за фото карт)
};

// Трек за фото поля: одна смуга з 31 комірки. Ліворуч Порятунок (нумеровані 7…2, далі 6 порожніх і 6 «Артемій» поспіль або через одну),
// посередині зірка «Перемога», праворуч Асиміляція (6 порожніх, далі нумеровані 2…7). Фішки рухаються назустріч до зірки.
const TRK = { LEN: 31, STAR: 18 };
const TRACK_SIDES = { classic: [12,13,14,15,16,17], alternating: [7,9,11,13,15,17] };
const inA = g => TRACK_SIDES[g.trackSide].includes(g.rescue);
const LOCD = { // усі локації (базова гра та «За обріями»); ефекти прив'язані до ідентифікатора, а не до номера
  lair: ['Лігво', 'Поверніть в руку всі карти Локацій з відбою АБО скопіюйте ефект локації з жетоном Істоти. Схоплені Істотою в Лігві — втрачаєте ще 1 Волю.'],
  jungle: ['Джунглі', 'Поверніть в руку цю карту Локації та ще 1 з відбою.'],
  river: ['Річка', 'У наступний хід зіграйте 2 карти Локацій. Перед розкриттям виберіть одну, іншу поверніть в руку.'],
  coast: ['Узбережжя', 'Покладіть Передавач на Узбережжя АБО зніміть його, щоб Порятунок +1. Раз за хід.'],
  rover: ['Планетохід', 'Візьміть з резерву 1 карту Локації, якої у вас ще немає.'],
  swamp: ['Болото', 'Поверніть в руку цю карту та ще 2 карти з відбою.'],
  shelter: ['Укриття', 'Візьміть 2 карти Виживання, одну залиште в руці, другу скиньте.'],
  rubble: ['Уламки', 'Порятунок +1. Раз за хід.'],
  spring: ['Джерело', 'Поверніть 1 фішку волі собі або іншому астронавту АБО візьміть 1 карту виживання собі.'],
  artefact: ['Артефакт', 'У наступному раунді зіграйте 2 карти локацій. Розвідайте обидві по черзі. Ефект не можна скопіювати.'],
  artefactMove: ['Артефакт · П', 'Скиньте 1 карту локації з руки, щоб перемістити себе або іншого астронавта в суміжну локацію. Ефект не можна скопіювати.'],
  artefactWard: ['Артефакт · П', 'Скасуйте дію одного жетона Артемії АБО поверніть на руку 2 карти локацій зі свого скиду. Ефект не можна скопіювати.'],
  artefactCopy: ['Артефакт · П','Скопіюйте ефект карти локації зі свого скиду. Ефект «Артефакту» не можна скопіювати.'],
  nexus: ['Нексус', 'Скопіюйте ефект будь-якої локації з номером 2–5. Асиміляція рухається на 2 поділки замість 1, якщо Істота спіймала тут Астронавта.'],
  oasis: ['Оаза', 'Поверніть цю карту та по 1 карті з відбою за кожну втрачену вами Волю.'],
  fjord: ['Фіорд', 'У Фазі 1 наступного ходу можете додатково зіграти горілиць 1 карту зі скиду. У Фазі 3 розвідайте одну з двох. У Фазі 4 скиньте обидві.'],
  mangrove: ['Мангри', 'Поміняйте всі карти Локацій з руки на карти зі скиду. Потім поверніть цю карту в руку.'],
  archipelago: ['Архіпелаг', 'Візьміть 1 карту Виживання. Якщо в руці 0–2 карти Локацій, будь-який Астронавт повертає 1 Волю.'],
  pole: ['Полюс', 'Втратьте 1 Волю, щоб Порятунок +2. У Фазі 4 повертається в резерв. Не копіюється.'],
  mycelium: ['Грибниця', 'Візьміть 1 карту Виживання АБО покладіть до 2 фішок Волі на вільні поділки треку Порятунку.'],
  portal: ['Портал', 'Скиньте «Портал», зіграйте іншу карту Локації з руки й розвідайте її.']
};
const LOC_BASE = { 1: 'lair', 2: 'jungle', 3: 'river', 4: 'coast', 5: 'rover', 6: 'swamp', 7: 'shelter', 8: 'rubble', 9: 'spring', 10: 'artefact' };
const LOC_HZ = { 1: 'nexus', 2: 'oasis', 3: 'fjord', 4:'dome', 5:'maze', 6: 'mangrove', 7: 'archipelago', 8: 'pole', 9: 'mycelium', 10: 'portal' };
const SLOTS_HZ = Object.keys(LOC_HZ).map(Number);
const artefacts=['artefact','artefactMove','artefactWard','artefactCopy'];
const NOCOPY = [...artefacts, 'pole']; // ефект цих локацій копіювати не можна
const mkLocs = ids => Object.fromEntries(Object.entries(ids).map(([n, id]) => [n, LOCD[id]]));
const LOC = mkLocs(LOC_BASE);
const HUNT = { // колода Істоти: 25 карт за фото (Токсин — 2 копії, див. HUNT_COPIES)
  zaliak: { name: 'Залякування', phase: 1, sym: null, text: 'Оберіть Астронавта, що чинить опір: він повинен поступитися.' },
  vidchaj: { name: 'Відчай', phase: 1, sym: 'A', text: 'До кінця раунду не можна грати і брати карти Виживання.' },
  sylove: { name: 'Силове поле', phase: 1, sym: 'T', text: 'Жетон Цілі на 2 суміжні локації. У цьому раунді карти цих локацій не можна грати.' },
  marevo: { name: 'Марево', phase: 2, sym: 'T', text: 'Жетон Цілі на 2 суміжні локації. Обидві локації неактивні.' },
  toksyn: { name: 'Токсин', phase: 2, sym: 'T', text: 'Кожен Астронавт у локації з жетоном Цілі скидає 1 карту Виживання. Ефект локації неактивний.' },
  klon: { name: 'Клон', phase: 2, sym: 'T', text: 'Вважайте жетон Цілі другим жетоном Істоти.' },
  prytiah: { name: 'Притягання', phase: 2, sym: 'T', text: 'Після відкриття карт (Фаза 3) перемістіть у локацію з жетоном Цілі всіх Астронавтів із суміжних локацій.' },
  krik: { name: 'Крик', phase: 2, sym: 'T', text: 'Кожен Астронавт у локації з жетоном Цілі скидає з руки 2 карти Локацій або втрачає 1 Волю.' },
  zhaha: { name: 'Жага крові', phase: 2, sym: 'T', text: 'Астронавти в локації з жетоном Цілі повертають 1 Волю. Астронавти в суміжних локаціях втрачають 1 Волю.' },
  pereshkody: { name: 'Перешкоди', phase: 2, sym: null, text: 'Ефекти локацій «Узбережжя» та «Уламки» неактивні.' },
  prymus: { name: 'Примус', phase: 2, sym: null, text: 'Оберіть Астронавта: він скидає з руки всі карти Локацій, окрім 2.' },
  mutatsiia: { name: 'Мутація', phase: 2, sym: 'A', text: 'Жетон Артемії має додатковий ефект: Астронавт втрачає 1 Волю.' },
  fobia: { name: 'Фобія', phase: 2, sym: 'A', text: 'Оберіть Астронавта: він показує вам усі карти Локацій в руці, окрім двох.' },
  virus: { name: 'Вірус', phase: 2, sym: 'A', text: 'Жетон Артемії на 2 суміжні локації: його ефект діє на обидві.' },
  pereslid: { name: 'Переслідування', phase: 2, sym: null, text: 'Коли Астронавти активують ефект локації, вони повертають з відбою лише 1 карту.' },
  zona: { name: 'Заборонена зона', phase: 2, sym: null, text: 'Усі Астронавти одночасно скидають по 1 карті Локації з руки.' },
  peredchuttia: { name: 'Передчуття', phase: 2, sym: null, text: 'Оберіть Астронавта: якщо спіймаєте його жетоном Істоти, Асиміляція ще +1.' },
  zhorstokist: { name: 'Жорстокість', phase: 2, sym: null, text: 'Астронавт, спійманий жетоном Істоти, втрачає 1 додаткову Волю.' },
  epidemia: { name: 'Епідемія', phase: 2, sym: null, text: 'Оберіть Астронавта: ефекти його локації неактивні, інші Астронавти там втрачають по 1 Волі.' },
  kataklizm: { name: 'Катаклізм', phase: 3, sym: null, text: 'Оберіть локацію: її ефект стає неактивним.' },
  obkhid: { name: 'Обхідний шлях', phase: 3, sym: null, text: 'Після відкриття карт перемістіть 1 Астронавта в суміжну локацію.' },
  vystezh: { name: 'Вистежування', phase: 4, sym: null, text: 'У наступному раунді можете зіграти до 2 карт Полювання.' },
  stazys: { name: 'Стазис', phase: 4, sym: null, text: 'У Фазі 4 Порятунок не можна посунути вперед.' },
  chasovyi: { name: 'Часовий зсув', phase: 2, sym: 'T', hz: true, text: 'За кожного Астронавта в локації з жетоном Цілі: Асиміляція +1, потім Порятунок на стільки ж.' },
  spohad: { name: 'Спогад', phase: 0, copy: true, sym: null, text: 'Скопіюйте ефект верхньої карти Полювання у вашому відбої (фаза — як у копійованої).' }
};
const HUNT_COPIES = { toksyn: 2 };
const SURV = {
  dymova: { name: 'Димова завіса', phase: 1, text: 'Усі Астронавти ховають свої відбої карт Локацій від Істоти до кінця раунду.' },
  adrenalin: { name: 'Адреналін', phase: 1, text: 'Поверніть собі 1 фішку Волі.' },
  udar: { name: 'Удар у відповідь', phase: 1, text: 'Візьміть 2 випадкові карти Полювання з руки Істоти й покладіть їх під низ колоди Полювання.' },
  manevr: { name: 'Маневр', phase: 4, text: 'Візьміть на руку карту Локації, яку ви зіграли в цьому раунді.' },
  shoste: { name: 'Шосте чуття', phase: 1, text: 'Поверніть на руку 2 карти Локацій зі свого відбою.' },
  mimikriya: { name: 'Мімікрія', phase: 1, text: 'У Фазі 3, якщо ви в одній локації з жетоном Істоти: Порятунок +1, а дію жетона Істоти ігноруйте.' },
  holohrama: { name: 'Голограма', phase: 3, text: 'Перемістіть жетон Артемії в суміжну локацію.' },
  detektor: { name: 'Детектор', phase: 3, text: 'Ігноруйте дію жетона Артемії.' },
  tryvoha: { name: 'Тривога', phase: 3, text: 'Оберіть локацію: жетони Полювання в ній не діють, ефект цієї локації неактивний.' },
  brama: { name: 'Брама', phase: 3, late: true, text: 'Замість ефекту своєї локації скопіюйте ефект суміжної локації. Грається під час розрахунку вашої локації.' },
  hytrist: { name: 'Хитрість', phase: 3, text: 'Ігноруйте дію жетона Істоти.' },
  zhertva: { name: 'Жертва', phase: 1, text: 'Скиньте 1 карту Локації з руки. До кінця раунду Істота не може грати карти Полювання.' },
  vaktsyna: { name: 'Вакцина', phase: 1, text: 'Перемістіть жетон Асиміляції на 1 поділку назад.' },
  dron: { name: 'Дрон', phase: 3, late: true, text: 'Замість ефекту своєї локації скопіюйте ефект «Планетохід». Грається під час розрахунку вашої локації.' },
  pidsyliuvach: { name: 'Підсилювач', phase: 4, text: 'Приберіть Передавач з Узбережжя, щоб негайно посунути Порятунок на 1 поділку вперед.' },
  kryivka: { name: 'Криївка', phase: 1, text: 'Покладіть жетон Цілі на 2 суміжні локації: там не можна ставити жетон Істоти, а Істота не може грати карти Полювання з символом Цілі.' },
  vykhor: { name: 'Вихор', phase: 2, text: 'Поміняйте карту Локації, яку ви зіграли, на одну з карт Локацій зі свого відбою.' },
  vynakhidlyvist: { name: 'Винахідливість', phase: 1, text: 'Розмістіть Передавач на локації «Узбережжя».' },
  drugy: { name: 'Друге дихання', phase: 1, hz: true, text: 'Якщо в руці 0–1 карта Локації, поверніть у руку всі карти зі скиду.' },
  hybnyi: { name: 'Хибний слід', phase: 3, text: 'Перемістіть жетон Істоти в суміжну локацію.' }
};
const WIN3 = ['hytrist', 'hybnyi', 'holohrama', 'detektor', 'tryvoha','retreat','bait','resistance']; // карти Фази 3, які грають у вікні перед розрахунком
const shelterLocs = g => [].concat(...g.flags.shelter);

const rooms = new Map();
const rnd = n => Math.floor(Math.random() * n);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rid = n => crypto.randomBytes(n).toString('hex');
const newCode = () => { let s; do { s = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[rnd(24)]).join(''); } while (rooms.has(s)); return s; };
const adj = (a, b) => Math.abs(((a - 1) / 5 | 0) - ((b - 1) / 5 | 0)) + Math.abs((a - 1) % 5 - (b - 1) % 5) === 1;
const okLoc = x => Number.isInteger(x) && x >= 1 && x <= 10;
const nm = (room, id) => (room.players.find(p => p.id === id) || {}).name || '?';
const L = (g, t) => { g.log.push(t); if (g.log.length > 120) g.log.shift(); };

// ===== Ініціалізація =====



// A nested choice pauses the current generator and resumes exactly where it left off.
function interrupt(room,gen,done){
  const previous=room.gen, waiting=room.g.await;
  room.resume=()=>{room.gen=previous;room.g.await=waiting;if(done)done()};
  room.gen=gen;run(room);
}
function startGame(room) {
  const ps = room.players;
  const cid = (room.creaturePick && ps.some(p => p.id === room.creaturePick)) ? room.creaturePick : ps[rnd(ps.length)].id;
  const ci = ps.findIndex(p => p.id === cid), order = [];
  for (let i = 1; i < ps.length; i++) order.push(ps[(ci + i) % ps.length].id); // починаючи з гравця ліворуч від Істоти
  const n = ps.length, na = n - 1, c = na <= 1 ? 1 : na <= 3 ? 2 : 3;
  const g = {
    turn: 1, phase: 'recon', rescue: 7 - n, assim: 23 + n, over: null, cid, order, expert: room.expert,
    hunt: { hand: [], deck: [], disc: [], played: [], via: [], need: {} }, q: [], nextLimit: 0, huntLimit: CFG.HUNT_LIMIT, targetFixed: false, surv: { deck: [], disc: [] },
    reserve: { 6: c, 7: c, 8: c, 9: c, 10: c }, copies: c, transmitter: false, tokens: { creature: null, target: null, artemia: [] },
    flags: {}, P: {}, log: [], clog: [], await: null, revealed: false, nid: 1
  };
  const mk = (D, n) => shuffle(Object.keys(D).filter(k => HZ.enabled(room,k,D[k])&&(!D[k].refuge||room.refuge)&&(!D[k].hz || (room.hz && room.hz.on))).flatMap(k => Array.from({ length: n }, () => ({ id: g.nid++, k }))));
  g.hunt.deck = shuffle(Object.keys(HUNT).filter(k => HZ.enabled(room,k,HUNT[k])&&(!HUNT[k].refuge||room.refuge)&&(!HUNT[k].hz || (room.hz && room.hz.on))).flatMap(k => Array.from({ length: HUNT[k].copies || HUNT_COPIES[k] || 1 }, () => ({ id: g.nid++, k })))); g.surv.deck = mk(SURV, CFG.SURV_COPIES);
  g.hunt.hand = g.hunt.deck.splice(0, 3);
  for (const pid of order) g.P[pid] = { will: 3, hand: [1, 2, 3, 4, 5], disc: [], surv: [g.surv.deck.shift()], nextTwo: null };
  room.g = g; room.gen = null;
  const sides=Object.keys(TRACK_SIDES);
  g.trackSide=room.trackSide==='random'?sides[rnd(sides.length)]:room.trackSide||'classic';
  g.baseTen=room.baseTen==='random'?artefacts[rnd(artefacts.length)]:room.baseTen||'artefact';
  g.ids = {...LOC_BASE,10:g.baseTen}; g.hz = !!(room.hz && room.hz.on);
  if (g.hz) for (const sl of room.hz.slots) if (LOC_HZ[sl]) g.ids[sl] = LOC_HZ[sl];
  room.resume=null;
  if(room.refuge||room.variant)R.init(g,room.promos,room.variant);
  if(g.hz)HZ.init(g,room.hz);
  g.locs = mkLocs(g.ids); g.taken = {}; g.track = []; g.names = Object.fromEntries(ps.map(q => [q.id, q.name]));
  if (g.ids[8] === 'pole') g.reserve[8] = 1; // «Полюс»: у запасі лише 1 копія
  resetTurn(g);
  L(g,'Поле · '+(g.trackSide==='classic'?'Класична сторона':'Чергування')+' (Артемія '+(g.trackSide==='classic'?'поспіль':'через одну')+').');
  if(g.r){
    g.phase='setup';L(g,g.r.variant?'Базова гра з аватарами та еволюцією.':'Притулок · Порятунок на поділці «2».');
    interrupt(room,R.setup(g),()=>{g.phase='recon'});return;
  }
  L(g, `Гра почалась. Істота — ${nm(room, cid)}. Фішки Порятунку й Асиміляції стоять на комірках «${n}».`);
}
function resetTurn(g) {
  g.reconUndo=new Map();
  for (const id of g.order.filter(id => g.P[id].left)) delete g.P[id];
  g.order = g.order.filter(id => g.P[id]); g.endReady = [];
  g.phase = 'recon'; g.revealed = false;
  g.flags = { despair: false, coast: false, rubble: false, huntPlayed: 0, noHunt: false, smoke: false, shelter: [], alarm: [], cnt: {}, forbidden: [], cataclysm: [], epidemic: [], premonition: null, sl: [] };
  g.q = []; g.targetFixed = false; g.huntLimit = g.nextLimit || CFG.HUNT_LIMIT; g.nextLimit = 0; g.cready = true;
  g.tokensSet = false;
  g.tokens = { creature: null, target: null, artemia: [] };
  g.hunt.played = []; g.hunt.via = []; g.hunt.need = { artemia: 0, virus: 0, target: false, pair: false };
  for (const pid of g.order) {
    const p = g.P[pid];
    p.hidden=(p.hidden||[]).filter(x=>p.disc.includes(x));
    Object.assign(p, { retreat:[],ignoreTarget:false,removed:false, protected:false,disabled:null,toxin:false, mode: p.nextTwo || null, nextTwo: null, locked: false, played: [], action: null, exhaustedByResistance: false, survPlayed: false, cunning: false, mimic: false, detector: false, at: {}, extra: [], faceUp: [], actionDone: false, twoSet: false, ready: false, ret: [], lost3: false });
  }
}
const drawSurv = g => { const s = g.surv; if (!s.deck.length && s.disc.length) { s.deck = shuffle(s.disc); s.disc = []; } return s.deck.shift() || null; };
const drawHunt = g => { const h = g.hunt; if (!h.deck.length && h.disc.length) { h.deck = shuffle(h.disc); h.disc = []; } return h.deck.shift() || null; };
const supplyWill = g => 3 * g.order.length - g.order.reduce((a, id) => a + g.P[id].will, 0) - g.track.length; // фішки Волі в запасі
function healWill(g, p) { // повернути 1 Волю; якщо запас порожній — взяти фішку з треку Порятунку
  if (p.will >= 3) return false;
  if (supplyWill(g) <= 0) { if (!g.track.length) return false; g.track.pop(); }
  p.will++; return true;
}
function moveRescue(g, n) {
  if (g.over) return;
  g.rescue = Math.min(TRK.STAR, g.rescue + n);
  if (g.rescue >= TRK.STAR) { g.over = 'astro'; g.phase = 'over'; return; }

}
function* rescueSteps(g,n){
  moveRescue(g,n);
  if(!g.over&&g.track.includes(g.rescue))yield* HZ.willAward(g);
}
function* restoreWill(g,id){
  const p=g.P[id];
  if(p.will>=3)return false;
  if(!g.track.length)return healWill(g,p);
  const options=supplyWill(g)>0?[null,...g.track]:g.track.slice();
  const pos=options.length===1?options[0]:yield* R.ask(g,id,'Звідки взяти фішку волі?',options,x=>x===null?'Із запасу':'З треку · до перемоги '+(TRK.STAR-x));
  if(pos!=null)g.track.splice(g.track.indexOf(pos),1);
  p.will++;return true;
}
function* refillWill(g,id,limit=3){
  const p=g.P[id];
  if(p.will>limit)p.will=limit;
  while(p.will<limit){
    if(g.over||p.left){if(!healWill(g,p))break}
    else if(!(yield* restoreWill(g,id)))break;
  }
}
function moveAssim(g, n) { if (g.over) return; g.assim = Math.max(TRK.STAR, g.assim - n); if (g.assim <= TRK.STAR) { g.over = 'creature'; g.phase = 'over'; } }
function owns(p,x){return p.hand.includes(x)||p.disc.includes(x)||p.played?.includes(x)||p.extra?.includes(x)}

// ===== Фаза 1: Розвідка =====
const legal = (g, hand) => hand.filter(c => !g.flags.forbidden.includes(c)); // Силове поле: карти заборонених локацій грати не можна
// Only the owner may reopen a confirmed route. Keep the player's private
// cards on the server and reverse only changes made by this submission.
function rememberRecon(g,pid,act,special,surrender){
  const p=g.P[pid];
  if(p.actionDone||p.left)return;
  if(surrender&&(R.avatar(g,pid,5)||p.curse)){
    g.reconUndo.clear();return;
  }
  if(!g.reconUndo.size)g.undoBase={dna:g.r?.dna,agile:g.flags.agile,scary:g.flags.scary,surrender:g.flags.surrender};
  const saved={};
  for(const k of ['hand','disc','hidden','will','action','actionDone','exhaustedByResistance','locked','played','faceUp','mode','surv','survPlayed'])
    saved[k]=Array.isArray(p[k])?p[k].slice():p[k];
  g.reconUndo.set(p,{
    id:g.nid++,saved,act,surrender,special,track:g.track.slice()
  });
}
function finishRecon(g,p){
  const record=g.reconUndo.get(p);
  if(!record)return;
  const remaining=g.track.slice();
  record.returnTokens=record.track.filter(x=>{
    const i=remaining.indexOf(x);
    if(i<0)return true;
    remaining.splice(i,1);return false;
  });
}
function undoAvailable(g,p){
  const r=g.reconUndo?.get(p);
  if(!r||!r.returnTokens||g.phase!=='recon'||g.over||g.await||!p.locked||p.left)return null;
  if(supplyWill(g)+p.will-r.saved.will<r.returnTokens.length)return null;
  return r.id;
}
function undoRecon(room,pid,id){
  const g=room.g,p=g?.P[pid];
  if(!p||!id||undoAvailable(g,p)!==id)return 'Цю дію вже не можна скасувати.';
  const r=g.reconUndo.get(p);
  g.reconUndo.delete(p);
  if(r.special){
    g.surv.disc=g.surv.disc.filter(c=>c.id!==r.special.id);
    g.flags.sl=g.flags.sl.filter(x=>x.pid!==pid||x.k!==r.special.k);
  }
  g.track.push(...r.returnTokens);
  Object.assign(p,r.saved);
  // Only undo once-per-round bonuses when no other choice still triggers them.
  const others=g.order.map(i=>g.P[i]).filter(q=>q!==p);
  if(r.surrender){
    g.assim++;
    if(!others.some(q=>q.action==='surrender')){
      if(g.flags.scary&&!g.undoBase.scary){g.assim++;g.flags.scary=false}
      g.flags.surrender=g.undoBase.surrender;
    }
  }
  if(r.act.startsWith('resist')&&g.flags.agile&&!g.undoBase.agile){
    const next=others.find(q=>q.action?.startsWith('resist')||q.exhaustedByResistance);
    if(!next){g.r.dna=g.undoBase.dna;g.flags.agile=false}

  }
  L(g,nm(room,pid)+' скасовує дію розвідки й обирає знову.');
  return null;
}
function submit(room, pid, m) {
  const g = room.g, p = g.P[pid];
  if (!p || g.phase !== 'recon' || p.locked) return 'Зараз не можна';
  let hand = p.hand.slice(), disc = p.disc.slice(), will = p.will, surrender = false;
  let act = m.action || 'none';
  if (p.actionDone && legal(g, p.hand).length > 0) act = 'none'; // дію вже виконано; після Силового поля обирають лише локацію
  const special=m.special&&p.surv.find(x=>x.id===m.special);
  if(m.special&&(!special||!['zeal','escape'].includes(special.k)||p.survPlayed||g.flags.despair))return 'Карта недоступна';
  if(special?.k==='zeal'&&!act.startsWith('resist'))return 'Завзятість потребує опору';
  if (act === 'resist2' || act === 'resist4') {
    if(g.flags.cnt.torment)return 'Мордування забороняє опиратися';
    const base=act==='resist2'?2:4,k=Math.min(disc.length,base+base/2*(Number(R.avatar(g,pid,1))+Number(special?.k==='zeal'))), cs = m.resist || [];
    if (disc.length<base||!Array.isArray(cs) || cs.length !== k || new Set(cs).size !== k || !cs.every(c => disc.includes(c))) return `Оберіть ${k} карти з відбою`;
    hand.push(...cs); disc = disc.filter(c => !cs.includes(c)); will -= base / 2;
    if (will <= 0) surrender = true; // втратив третю фішку Волі — повинен поступитися
  } else if (act === 'surrender') surrender = true;
  else if (act !== 'none') return 'Невідома дія';
  if (surrender) { hand = hand.concat(disc); disc = []; will = p.will; }
  const lg = legal(g, hand), cnt = special?.k==='escape'||p.mode==='escape'?Math.min(3,lg.length):Math.min(p.mode && p.mode !== 'fjord' ? 2 : 1, lg.length), play = m.play || [];
  if(special?.k==='escape'&&lg.length<3)return 'Втеча потребує трьох доступних карт';
  if (cnt === 0) return 'Немає карт, які можна зіграти — оберіть Опір або Поступитися';
  if (!Array.isArray(play) || play.length !== cnt || new Set(play).size !== cnt || !play.every(c => lg.includes(c))) return `Оберіть карт Локацій: ${cnt}${g.flags.forbidden.length ? ' (Силове поле: заборонені локації ' + g.flags.forbidden.join(' і ') + ')' : ''}`;
  let up = null; // Фіорд: додаткова карта зі скиду, яку кладуть горілиць
  if (special?.k!=='escape'&&p.mode === 'fjord' && m.up != null) { if (!disc.includes(m.up) || g.flags.forbidden.includes(m.up)) return 'Фіорд: оберіть карту зі скиду'; up = m.up; }
  rememberRecon(g,pid,act,special,surrender);
  p.hand = hand.filter(c => !play.includes(c)); p.disc = up != null ? disc.filter(c => c !== up) : disc; p.will = will; p.played = up != null ? play.concat([up]) : play; p.faceUp = up != null ? [up] : []; p.locked = true;
  if (surrender) {
    p.exhaustedByResistance = act === 'resist2' || act === 'resist4';
    p.action = 'surrender';
  } else if (act !== 'none') p.action = act; else if (!p.actionDone) p.action = 'none';
  if(special){useSurv(g,room,pid,special.id);if(special.k==='escape')p.mode='escape'}
  if(surrender&&act.startsWith('resist'))HZ.release(g,p);
  p.actionDone = true;
  if(act.startsWith('resist')&&R.active(g,12)&&!g.flags.agile){R.dna(g,1);g.flags.agile=true}
  if(surrender){
    if(g.r)R.surrender(g);
    interrupt(room,(function*(){
      yield* refillWill(g,pid);
      if(!R.avatar(g,pid,5)||!p.hand.length)return;
      const x=yield* R.avatarChoice(g,pid,R.location(g,pid,'Залиште одну карту у скиді',p.hand));
      p.hand.splice(p.hand.indexOf(x),1);p.disc.push(x);yield* R.draw(g,pid);
    })(),()=>finishRecon(g,p));
  } else finishRecon(g,p);
  if (surrender) { moveAssim(g, 1); L(g, `${nm(room, pid)} ${act.startsWith('resist')?'втрачає останню волю під час опору й ':''}поступається — Асиміляція +1.`); }
  else if (act !== 'none') L(g, `${nm(room, pid)} чинить опір (−${act === 'resist2' ? 1 : 2} Волі).`);
  return null;
}
// ===== Карти Полювання / Виживання =====
function startWindow2(room) { // Фаза 2: після жетонів Істоти Астронавти можуть зіграти карти Фази 2 (Вихор)
  const g = room.g;
  for (const id of g.order) { const p = g.P[id]; p.ready = p.left || g.flags.despair || !p.surv.some(c => SURV[c.k].phase === 2); }
  if (g.order.every(id => g.P[id].ready)) beginPayoff(room); else g.await = { kind: 'window2' };
}
function beginPayoff(room) {
  const g = room.g; g.await = null; g.phase = 'payoff'; L(g, 'Починається Розплата.');
  room.gen = resolve(g, room); run(room);
}
function swapPlay(g, p, play) {
  if ((p.faceUp || []).length) return 'Фіорд: змінити вибір не можна'; // вибір локації можна змінити, поки Істота не перейшла до Полювання (дія Опір/Поступитися не скасовується)
  const pool = p.hand.concat(p.played);
  if (!Array.isArray(play) || play.length !== p.played.length || new Set(play).size !== play.length || !play.every(c => pool.includes(c) && !g.flags.forbidden.includes(c))) return 'Некоректний вибір (Силове поле забороняє деякі локації)';
  p.hand = pool.filter(c => !play.includes(c)); p.played = play; return null;
}
const effKind = (g, c) => { if (!HUNT[c.k].copy) return c.k; const t = g.hunt.disc[g.hunt.disc.length - 1]; return t && !HUNT[t.k].copy ? t.k : null; };
function creatureCanAct3(g) { // чи має Істота ще карту Фази 3, яку може зіграти
  if (g.flags.noHunt) return false;
  return g.hunt.hand.some(c => { const k = effKind(g, c); return (c.intuition||g.flags.huntPlayed<g.huntLimit)&&k && HUNT[k].phase === 3; });
}
function afterCreature3(room) { // після карти Істоти у Фазі 3 Астронавти мають змогу відповісти
  const g = room.g;
  for (const id of g.order) { const p = g.P[id]; p.ready = !!p.left || g.flags.despair || !p.surv.some(c => WIN3.includes(c.k)); }
  g.cready = !creatureCanAct3(g);
  if (g.order.every(id => g.P[id].ready) && g.cready) run(room);
}
function forceSurrender(room, pid) {
  const g = room.g, p = g.P[pid];
  p.hand = p.hand.concat(p.disc); p.disc = []; interrupt(room,refillWill(g,pid)); p.action = 'surrender';
  if(g.r)R.surrender(g);
  moveAssim(g, 1); L(g, `${nm(room, pid)} змушений поступитися — Асиміляція +1.`);
}
function applyHunt(room, k, m) { // перевірка параметрів і ефект карти в момент гри; повертає текст помилки
  const g = room.g, need = g.hunt.need, tgt = g.P[m.target];
  switch (k) {
    case 'zaliak': if (!g.order.includes(m.target)||!tgt || tgt.left || (tgt.action !== 'resist2' && tgt.action !== 'resist4')) return 'Оберіть Астронавта, що чинить опір'; forceSurrender(room, m.target); break;
    case 'vidchaj': g.flags.despair = true; break;
    case 'sylove': {
      const ls = m.locs;
      if (!Array.isArray(ls) || ls.length !== 2 || !ls.every(okLoc) || !adj(ls[0], ls[1])) return 'Оберіть дві суміжні локації';
      if (g.targetFixed) return 'Жетон Цілі вже покладено';
      g.tokens.target = ls.slice(); g.targetFixed = true; g.flags.forbidden = ls.slice(); need.pair = true;
      for (const pid of g.order) { const p = g.P[pid]; if (p.played.some(c => ls.includes(c))) { const up = p.faceUp || []; p.hand = p.hand.concat(p.played.filter(c => !up.includes(c))); p.disc = p.disc.concat(up); p.faceUp = []; p.played = []; p.locked = false; } }
      break;
    }
    case 'marevo': need.pair = true; break;
    case 'virus': need.virus=1; break;
    case 'kataklizm': if (!okLoc(m.loc)) return 'Оберіть локацію'; g.flags.cataclysm.push(m.loc); break;
    case 'prymus': if (!tgt) return 'Оберіть Астронавта'; if (tgt.hand.length > 2) g.q.push({ kind: 'prymus', pid: m.target }); break;
    case 'fobia':
      if (!tgt) return 'Оберіть Астронавта';
      if (tgt.hand.length <= 2) g.clog.push(`Фобія → ${nm(room, m.target)}: карт ≤ 2, нічого не видно.`); else g.q.push({ kind: 'phobia', pid: m.target });
      break;
    case 'zona': { const pids = g.order.filter(id => g.P[id].hand.length > 0); if (pids.length) g.q.push({ kind: 'zona', pids }); break; }
    case 'peredchuttia': if (!tgt) return 'Оберіть Астронавта'; g.flags.premonition = m.target; break;
    case 'epidemia': if (!tgt) return 'Оберіть Астронавта'; g.flags.epidemic.push(m.target); break;
    case 'obkhid': {
      if (!tgt || !tgt.played.length) return 'Оберіть Астронавта';
      const card = tgt.played.length === 1 ? tgt.played[0] : m.card;
      if (!tgt.played.includes(card)) return 'Оберіть карту Астронавта';
      if (!okLoc(m.to) || !adj(tgt.at[card] || card, m.to)) return 'Оберіть суміжну локацію';
      tgt.at[card] = m.to; break;
    }
    case 'vystezh': g.nextLimit = 2; break;
    // решта карт діє під час розрахунку (Фаза 3) за лічильником g.flags.cnt
  }
  return null;
}
function playHunt(room, m) {
  const g = room.g, h = g.hunt, c = h.hand.find(x => x.id === m.id);
  if (!c) return 'Немає такої карти';
  const k = effKind(g, c);
  if (!k) return 'Спогад: у вашому відбої немає карти для копіювання';
  const d = HUNT[k], aw = g.await ? g.await.kind : null, ph = d.phase;
  if (g.flags.noHunt) return 'Жертва: до кінця раунду Істота не може грати карти Полювання';
  if (!c.intuition&&g.flags.huntPlayed >= g.huntLimit) return g.huntLimit > 1 ? 'Ви вже зіграли дозволену кількість карт Полювання' : 'Можна зіграти лише одну карту Полювання за хід';
  const ok = ph === 1 ? g.phase === 'recon' && !aw : ph === 2 ? g.phase === 'hunt' && !aw && !g.tokensSet : ph === 3 ? g.phase === 'payoff' && aw === 'window' : g.phase === 'end';
  if (!ok) return `Ця карта грається у Фазі ${ph}`;
  if (d.sym?.includes('T') && g.flags.shelter.length) return 'Криївка: карти Полювання з символом Цілі зараз не можна грати';
  if(k==='h9'&&(g.r.shown.length<2||g.assim<=TRK.STAR+1))return 'Немає двох еволюцій або до перемоги один крок';
  if(k==='h0'&&!g.r.shown.some(x=>g.r.hand.some(y=>R.D[x].level===R.D[y].level)))return 'Потрібні дві еволюції одного рівня';
  const err = HZ.invalidHunt(g,k)||applyHunt(room, k, m); if (err) return err;
  h.hand = h.hand.filter(x => x !== c); h.disc.push(c); h.played.push(k); h.via.push(c.k !== k); if(!c.intuition)g.flags.huntPlayed++;delete c.intuition;
  g.flags.cnt[k] = (g.flags.cnt[k] || 0) + 1;
  if (d.sym?.includes('A')) { h.need.artemia=1; g.flags.artemiaCard=true; }
  if (d.sym?.includes('T')) h.need.target = true;
  L(g, `Істота грає карту Полювання «${HUNT[c.k].name}»${c.k !== k ? ` (копіює «${d.name}»)` : ''}.`);
  if (!g.await && g.q.length) g.await = g.q.shift();
  if (g.over) { room.resume=null;room.gen = null; g.await = null; g.q = []; g.phase = 'over'; L(g, 'Планета асимілювала Астронавтів. Перемога Істоти.'); return null; }
  if(d.hz)interrupt(room,HZ.hunt(g,k,c),()=>{if(ph===3)afterCreature3(room)});
  else if(d.refuge)interrupt(room,R.hunt(room,k),()=>{if(ph===3)afterCreature3(room)});
  else if (ph === 3) afterCreature3(room);
  return null;
}
function answerHunt(room, pl, v) { // відповіді Астронавтів на Фобію / Примус / Заборонену зону
  const g = room.g, aw = g.await, p = g.P[pl.id]; v = v || {};
  if (aw.kind === 'phobia') {
    const hand = p.hand, keep = v.keep || [];
    if (!Array.isArray(keep) || keep.length !== 2 || new Set(keep).size !== 2 || !keep.every(c => hand.includes(c))) return 'Оберіть 2 карти, які залишаться прихованими';
    g.clog.push(`Фобія → ${nm(room, pl.id)} показує: ${hand.filter(c => !keep.includes(c)).map(c => g.locs[c][0]).join(', ')}.`);
    L(g, `${nm(room, pl.id)} показує Істоті карти (крім двох).`);
  } else if (aw.kind === 'prymus') {
    const keep = v.keep || [], k = Math.min(2, p.hand.length);
    if (!Array.isArray(keep) || keep.length !== k || new Set(keep).size !== k || !keep.every(c => p.hand.includes(c))) return `Оберіть ${k} карти, які залишите`;
    const dis = p.hand.filter(c => !keep.includes(c)); p.hand = p.hand.filter(c => keep.includes(c)); p.disc.push(...dis);
    L(g, `${nm(room, pl.id)} скидає ${dis.length} карт Локацій (Примус).`);
  } else if (aw.kind === 'zona') {
    if (!aw.pids.includes(pl.id)) return 'Ви вже відповіли';
    if (!p.hand.includes(v.c)) return 'Оберіть карту Локації з руки';
    p.hand = p.hand.filter(c => c !== v.c); p.disc.push(v.c); aw.pids = aw.pids.filter(x => x !== pl.id);
    L(g, `${nm(room, pl.id)} скидає карту Локації (Заборонена зона).`);
    if (aw.pids.length) return null;
  }
  g.await = g.q.length ? g.q.shift() : null; return null;
}
function playSurv(room, pid, m) {
  const g = room.g, p = g.P[pid], c = p && p.surv.find(x => x.id === m.id);
  if (!c) return 'Немає такої карти';
  const d = SURV[c.k], aw = g.await ? g.await.kind : null;
  if(aw&&aw!=='window'&&aw!=='window2')return 'Спершу завершіть поточний вибір';
  if (g.flags.despair) return 'Відчай: карти Виживання зараз не можна грати';
  if (p.survPlayed) return 'Лише одна карта Виживання за хід';
  if (d.late) return 'Ця карта грається під час розрахунку вашої локації: кнопка з\'явиться у виборі дії';
  const ok = d.phase === 1 ? g.phase === 'recon' && !aw
    : d.phase === 2 ? g.phase === 'hunt' && (!aw || aw === 'window2')
    : d.phase === 3 ? g.phase === 'payoff' && aw === 'window'
    : g.phase === 'end';
  if (!ok) return aw && aw !== 'window' && aw !== 'window2' ? 'Зачекайте' : `Ця карта грається у Фазі ${d.phase}`;
  if(d.hz&&c.k!=='drugy'){
    const err=HZ.invalidSurv(g,pid,c.k);if(err)return err;
    useSurv(g,room,pid,c.id);interrupt(room,HZ.survival(room,pid,c),()=>{if(g.track.includes(g.rescue))interrupt(room,HZ.willAward(g))});return null;
  }
  if(d.refuge){
    if(c.k==='s8'&&(!p.saved.length||g.flags.cnt.h3))return 'Немає вцілілого або діє Облога';
    useSurv(g,room,pid,c.id);interrupt(room,R.survival(room,pid,c.k));return null;
  }
  if(c.k==='adrenalin'&&p.will<3&&g.track.length){
    useSurv(g,room,pid,c.id);interrupt(room,restoreWill(g,pid));return null;
  }
  switch (c.k) {
    case 'dymova': g.flags.smoke = true; break;
    case 'adrenalin': if (p.will >= 3) return 'Воля вже максимальна'; healWill(g, p); break;
    case 'drugy': if (p.hand.length > 1) return 'Потрібно мати в руці 0–1 карту Локації'; p.hand = p.hand.concat(p.disc); p.disc = []; break;
    case 'udar': { const h = g.hunt; for (let i = 0; i < 2 && h.hand.length; i++) h.deck.push(h.hand.splice(rnd(h.hand.length), 1)[0]); break; }
    case 'manevr': {
      const loc = p.played.length === 1 ? p.played[0] : m.loc;
      if (!p.played.includes(loc)) return 'Оберіть карту, яку ви зіграли';
      if (p.ret.includes(loc)) return 'Ця карта й так повернеться в руку';
      p.ret.push(loc); break;
    }
    case 'shoste': {
      const k = Math.min(2, p.disc.length), cs = m.cards || [];
      if (!Array.isArray(cs) || cs.length !== k || new Set(cs).size !== k || !cs.every(x => p.disc.includes(x))) return `Оберіть карт з відбою: ${k}`;
      p.disc = p.disc.filter(x => !cs.includes(x)); p.hand.push(...cs); break;
    }
    case 'mimikriya': p.mimic = true; break;
    case 'holohrama': {
      const arr = g.tokens.artemia;
      const group=HZ.group(g).findIndex(xs=>xs.includes(m.from)&&HZ.near(xs).includes(m.to));
      if (group<0) return 'Оберіть жетон Артемії та сусідню локацію';
      HZ.setArt(g,group,[m.to]); break;
    }
    case 'detektor': p.detector = true; break;
    case 'tryvoha': if (!okLoc(m.loc)) return 'Оберіть локацію'; g.flags.alarm.push(m.loc); break;
    case 'hytrist': p.cunning = true; break;
    case 'hybnyi':
      if (!HZ.destinations(g).includes(m.loc)) return 'Оберіть сусідню локацію';
      if (shelterLocs(g).includes(m.loc)) return 'Криївка: сюди не можна перемістити жетон Істоти';
      HZ.moveBeast(g,m.loc); break;
    case 'zhertva':
      if (!p.hand.includes(m.c)) return 'Оберіть карту Локації з руки';
      p.hand = p.hand.filter(x => x !== m.c); p.disc.push(m.c); g.flags.noHunt = true; break;
    case 'vaktsyna': if (g.assim >= TRK.LEN - 1) return 'Асиміляція вже на самому початку треку'; g.assim++; break;
    case 'pidsyliuvach': if (g.flags.cnt.stazys) return 'Стазис: у Фазі 4 Порятунок не можна посунути'; if (!g.transmitter) return 'На Узбережжі немає Передавача'; g.transmitter = false; moveRescue(g, 1); break;
    case 'kryivka': {
      const ls = m.locs;
      if (!Array.isArray(ls) || ls.length !== 2 || !ls.every(okLoc) || !adj(ls[0], ls[1])) return 'Оберіть дві суміжні локації';
      if (new Set([...shelterLocs(g), ...ls]).size >= 10) return 'Криївка: Істота не зможе розмістити жетон — оберіть інші локації';
      g.flags.shelter.push(ls.slice()); break;
    }
    case 'vykhor': {
      const from = p.played.length === 1 ? p.played[0] : m.from;
      if (!p.played.includes(from) || !p.disc.includes(m.to)) return 'Оберіть карту, яку міняєте, і карту з відбою';
      if ((p.faceUp || []).includes(from)) return 'Фіорд: цю карту змінити не можна';
      if (g.flags.forbidden.includes(m.to)) return 'Силове поле: карту цієї локації зараз грати не можна';
      p.played = p.played.map(x => x === from ? m.to : x); p.disc = p.disc.filter(x => x !== m.to); p.disc.push(from); break;
    }
    case 'vynakhidlyvist': if (g.transmitter) return 'Передавач уже лежить на Узбережжі'; g.transmitter = true; break;
  }
  p.surv = p.surv.filter(x => x !== c); g.surv.disc.push(c); p.survPlayed = true; g.flags.sl.push({ pid, k: c.k });
  L(g, `${nm(room, pid)} грає карту Виживання «${d.name}».`);
  if (g.over) { room.resume=null;room.gen = null; g.await = null; g.phase = 'over'; L(g, 'Астронавти врятовані! Перемога Астронавтів.'); }
  else if(g.track.includes(g.rescue))interrupt(room,HZ.willAward(g));
  return null;
}

// ===== Фаза 2: жетони Полювання =====
function placeTokens(room, m) {
  const g = room.g, n = g.hunt.need, bonus = inA(g) && !n.artemia ? 1 : 0;
  if(g.flags.jam&&m.creature>5)return 'Завада · оберіть локацію 1–5';
  if(g.flags.cnt.hunger&&!HZ.near([m.creature]).some(x=>!HZ.blocked(g,x)))return 'Голод потребує вільної сусідньої локації';
  if (!okLoc(m.creature)) return 'Розмістіть жетон Істоти';
  if (shelterLocs(g).includes(m.creature)) return 'Криївка: у цій локації не можна розміщувати жетон Істоти';
  let target = null;
  if (n.target) {
    if (g.targetFixed) target = g.tokens.target.slice(); // покладений Силовим полем у Фазі 1; усі наступні карти Цілі діють на нього
    else {
      const t = Array.isArray(m.target) ? m.target : [];
      if (!t.every(okLoc)) return 'Некоректна локація';
      if (n.pair ? !(t.length === 2 && adj(t[0], t[1])) : t.length !== 1) return n.pair ? 'Жетон Цілі: оберіть дві суміжні локації' : 'Розмістіть жетон Цілі';
      target = t;
    }
  }
  const singles = Array.isArray(m.artemia) ? m.artemia : [], pairs = Array.isArray(m.virus) ? m.virus : [], sNeed = n.artemia - n.virus;
  if (!singles.every(okLoc)) return 'Некоректна локація';
  if (pairs.length !== n.virus || !pairs.every(q => Array.isArray(q) && q.length === 2 && q.every(okLoc) && adj(q[0], q[1]))) return `Вірус: оберіть пар суміжних локацій: ${n.virus}`;
  if (singles.length + pairs.length > 1) return 'У грі лише один жетон Артемії';
  if (singles.length < sNeed) return 'Розмістіть жетон Артемії';
  if (singles.length > sNeed + bonus) return 'Жетон Артемії недоступний';
  g.singles=singles.length;
  g.tokens = { creature: m.creature, target, artemia: singles.concat(...pairs) }; g.tokensSet = true;
  L(g, 'Істота розставила жетони.');
  return null;
}
// ===== Фаза 3: Розплата (генератор — зупиняється, коли потрібен вибір гравця) =====
const springTargets=g=>g.order.filter(id=>!g.P[id].left&&g.P[id].will<3);
const canDrawSurvival=g=>!g.flags.despair&&!!(g.surv.deck.length||g.surv.disc.length);
const mycFree = g => { const r = []; for (let x = g.rescue + 1; x < TRK.STAR; x++) if (!g.track.includes(x)) r.push(x); return r; };
const discardCopies=(g,p)=>p.disc.filter(l=>!NOCOPY.includes(g.ids[l])&&effAvail(g,p,l,true));
function effAvail(g, p, loc, copy) { // copy: ефект копіюють, тому неактивність локації не заважає
  const id = g.ids[loc];
  if(id==='sealed')return false;
  if (!copy && (g.flags.inert||g.flags.cataclysm.includes(loc))) return false;
  switch (id) {
    case 'artefactCopy':return discardCopies(g,p).length>0;
    case 'artefactMove':return p.hand.length>0;
    case 'artefactWard':return !!(g.tokens.artemia.length||p.disc.length);
    case 'spring':return springTargets(g).length>0||canDrawSurvival(g);
    case 'dome':return !g.flags.dome;
    case 'maze':return Object.values(g.ids).includes('sealed')||HZ.available(g,p).length>0;
    case 'l8':return !g.flags.arch&&!g.flags.cnt.h3;
    case 'river': case 'artefact': case 'fjord': return !p.twoSet;
    case 'coast': return !g.flags.coast && (copy||!g.flags.cnt.pereshkody);
    case 'rubble': return !g.flags.rubble && (copy||!g.flags.cnt.pereshkody);
    case 'rover': return [6, 7, 8, 9, 10].some(x => g.reserve[x] > 0 && !owns(p, x));
    case 'shelter': return !g.flags.despair && (g.surv.deck.length + g.surv.disc.length) > 0;
    case 'mycelium': return (!g.flags.despair && (g.surv.deck.length + g.surv.disc.length) > 0) || (supplyWill(g) > 0 && mycFree(g).length > 0);
    case 'portal': return p.hand.some(c => !g.flags.forbidden.includes(c));
    default: return true;
  }
}
function* pickRet(g, pid, n) {
  if (g.flags.cnt.pereslid&&g.phase==='payoff') n = Math.min(n, 1); // Переслідування: лише 1 карта з відбою
  const p = g.P[pid], k = Math.min(n, p.disc.length);
  if (!k) return;
  if (k === p.disc.length) { p.hand = p.hand.concat(p.disc); p.disc = []; return; }
  for (;;) {
    const a = yield { kind: 'pickret', pid, n: k }, cs = a && a.cards;
    if (Array.isArray(cs) && cs.length === k && new Set(cs).size === k && cs.every(c => p.disc.includes(c))) {
      p.disc = p.disc.filter(c => !cs.includes(c)); p.hand.push(...cs); return;
    }
  }
}
function* moveWithArtefact(g,id){
  const p=g.P[id],entries=g.E.filter(x=>!g.P[x.pid].left&&g.P[x.pid].played.includes(x.card));
  if(!p.hand.length||!entries.length)return;
  const cost=yield* R.location(g,id,'Артефакт · скиньте карту з руки',p.hand);
  const target=yield* R.ask(g,id,'Кого перемістити?',entries,x=>g.names[x.pid]+' · '+g.locs[x.loc][0],false,x=>({slot:x.loc,caption:g.names[x.pid]}));
  const to=yield* R.location(g,id,'Оберіть суміжну локацію',HZ.near([target.loc]));
  p.disc.push(p.hand.splice(p.hand.indexOf(cost),1)[0]);
  g.P[target.pid].at[target.card]=to;
  target.loc=to;g.classify(target);
  L(g,g.names[id]+' скидає «'+g.locs[cost][0]+'». '+g.names[target.pid]+' переміщується в «'+g.locs[to][0]+'».');
}
function* wardWithArtefact(g,id){
  const groups=HZ.group(g);
  const options=groups.map((_,i)=>i);
  if(g.P[id].disc.length)options.push('return');
  const index=yield* R.ask(g,id,'Артефакт · оберіть дію',options,i=>i==='return'?'Повернути до двох карт зі скиду':'Скасувати Артемію · '+groups[i].map(n=>g.locs[n][0]).join(' + '));
  if(index==='return')return yield* pickRet(g,id,2);
  if(index==null)return;
  const [cells]=groups.splice(index,1);
  g.tokens.artemia=groups.flat();
  for(const x of g.E)if(x.a&&cells.includes(x.loc))x.a--;
  L(g,'Артефакт скасовує жетон Артемії · '+cells.map(n=>g.locs[n][0]).join(' + '));
}
function* doEffect(g, room, e, loc, source) {
  const p = g.P[e.pid], who = nm(room, e.pid), id = source||g.ids[loc], LN = n => g.locs[n][0];
  if(id==='dome'){if(!g.flags.dome){g.flags.dome=true;HZ.shield(g)}return}
  if(id==='maze')return yield* HZ.maze(room,e);
  if(R.D[id]?.refuge)return yield* R.effect(room,e,id);
  switch (id) {
    case 'artefactCopy':{
      const copy=yield* R.location(g,e.pid,'Артефакт · скопіюйте ефект зі скиду',discardCopies(g,p));
      if(copy){
        L(g,who+' копіює ефект «'+LN(copy)+'» зі скиду.');
        yield* doEffect(g,room,e,copy);
      }
      return;
    }
    case 'artefactMove':return yield* moveWithArtefact(g,e.pid);
    case 'artefactWard':return yield* wardWithArtefact(g,e.pid);
    case 'lair': {
      const cls = [g.tokens.creature,g.tokens.second].concat(g.flags.cnt.klon ? (g.tokens.target || []) : []).filter(l => l != null && g.ids[l] !== 'lair' && !NOCOPY.includes(g.ids[l]) && effAvail(g, p, l, true));
      const canAll = p.disc.length > 0, canCopy = cls.length > 0;
      if (!canAll && !canCopy) return;
      for (;;) {
        const a = yield { kind: 'lair', pid: e.pid, canAll, canCopy, copyLocs: cls };
        if (a && a.m === 'all' && canAll) { L(g, `${who} (Лігво): повертає карти з відбою.`); if (g.flags.cnt.pereslid) yield* pickRet(g, e.pid, 1); else { p.hand = p.hand.concat(p.disc); p.disc = []; } return; }
        if (a && a.m === 'copy' && canCopy) { const cl = cls.includes(a.loc) ? a.loc : cls[0]; L(g, `${who} (Лігво): копіює «${LN(cl)}».`); yield* doEffect(g, room, e, cl); return; }
      }
    }
    case 'jungle': p.ret.push(e.card); yield* pickRet(g, e.pid, 1); return;
    case 'swamp': if(!e.opened)p.ret.push(e.card); yield* pickRet(g, e.pid, 2); return;
    case 'oasis': p.ret.push(e.card); yield* pickRet(g, e.pid, Math.max(0, 3 - p.will)); return; // по карті зі скиду за кожну втрачену Волю
    case 'mangrove': { const old = p.hand; p.hand = p.disc; p.disc = old; if(!e.opened)p.ret.push(e.card); L(g, `${who} (Мангри): міняє руку й відбій місцями.`); return; }
    case 'river': case 'artefact': case 'fjord':
      if (!p.twoSet) { p.twoSet = true; p.nextTwo = id === 'river' ? 'river' : id === 'artefact' ? 'artefact' : 'fjord'; L(g, `${who}: наступного ходу ${id === 'fjord' ? 'зможе додатково зіграти карту зі скиду' : 'зіграє 2 карти'}.`); } return;
    case 'coast':
      if (!g.flags.coast) {
        g.flags.coast = true;
        if (g.transmitter) { g.transmitter = false; yield* rescueSteps(g, 1); L(g, `${who}: Передавач знято — Порятунок +1.`); }
        else { g.transmitter = true; L(g, `${who}: Передавач покладено на Узбережжя.`); }
      } return;
    case 'rubble': if (!g.flags.rubble) { g.flags.rubble = true; yield* rescueSteps(g, 1); L(g, `${who} (Уламки): Порятунок +1.`); } return;
    case 'rover': {
      const opts = [6, 7, 8, 9, 10].filter(x => g.reserve[x] > 0 && !owns(p, x));
      if (!opts.length) return;
      for (;;) { const a = yield { kind: 'rover', pid: e.pid, opts }; if (a && opts.includes(a.c)) { g.reserve[a.c]--; g.taken[a.c] = true; p.hand.push(a.c); L(g, `${who} бере з резерву «${LN(a.c)}».`); return; } }
    }
    case 'shelter': {
      if (g.flags.despair) return;
      const cs = [drawSurv(g), drawSurv(g)].filter(Boolean);
      if(R.avatar(g,e.pid,14)){const extra=drawSurv(g);if(extra)cs.push(extra)}
      if (!cs.length) return;
      let keep = cs[0];
      if (cs.length >= 2) for (;;) { const a = yield { kind: 'shelter', pid: e.pid, cards: cs, avatarKey: R.avatar(g,e.pid,14)?p.avatar:undefined }; if (a && cs.some(c => c.id === a.keep)) { keep = cs.find(c => c.id === a.keep); break; } }
      p.surv.push(keep); for (const c of cs) if (c !== keep) g.surv.disc.push(c);
      L(g, `${who} (Укриття): отримує карту Виживання.`); return;
    }
    case 'spring': for (;;) {
      const targets=springTargets(g),canCard=canDrawSurvival(g);
      if(!targets.length&&!canCard)return;
      const a = yield { kind: 'spring', pid: e.pid,targets,canCard };
      if (!a) continue; if (a.skip) return;
      if (a.mode === 'will' && targets.includes(a.target) && (yield* restoreWill(g,a.target))) { L(g, `${who} (Джерело): ${nm(room, a.target)} повертає 1 Волю.`); return; }
      if (a.mode === 'card' && canCard) {
        if(g.r)yield* R.draw(g,e.pid);
        else p.surv.push(drawSurv(g));
        L(g,who+' бере карту виживання з Джерела.');return;
      }
    }
    case 'nexus': {
      const opts = [2, 3, 4, 5].filter(l => !NOCOPY.includes(g.ids[l]) && effAvail(g, p, l, true));
      if (!opts.length) return;
      for (;;) { const a = yield { kind: 'nexus', pid: e.pid, opts }; if (a && opts.includes(a.loc)) { L(g, `${who} (Нексус): копіює «${LN(a.loc)}».`); yield* doEffect(g, room, e, a.loc); return; } }
    }
    case 'archipelago': {
      if (!g.flags.despair) { const c = drawSurv(g); if (c) { p.surv.push(c); L(g, `${who} (Архіпелаг): отримує карту Виживання.`); } }
      if (p.hand.length <= 2) {
        const ts = g.order.filter(x => g.P[x].will < 3 && !g.P[x].left);
        if (ts.length) for (;;) {
          const a = yield { kind: 'heal', pid: e.pid, targets: ts };
          if (a && a.skip) return;
          if (a && ts.includes(a.target) && (yield* restoreWill(g,a.target))) { L(g, `${who} (Архіпелаг): ${nm(room, a.target)} повертає 1 Волю.`); return; }
        }
      }
      return;
    }
    case 'pole': if (p.will < 1) return; loseWill(p, 1); yield* rescueSteps(g, 2); L(g, `${who} (Полюс): втрачає 1 Волю, Порятунок +2.`); return;
    case 'mycelium': {
      const canCard = !g.flags.despair && (g.surv.deck.length + g.surv.disc.length) > 0, free = mycFree(g), maxT = Math.min(2, supplyWill(g), free.length);
      if (!canCard && maxT <= 0) return;
      for (;;) {
        const a = yield { kind: 'myc', pid: e.pid, canCard, maxT, free };
        if (a && a.skip) return;
        if (a && a.m === 'card' && canCard) { const c = drawSurv(g); if (c) { p.surv.push(c); L(g, `${who} (Грибниця): отримує карту Виживання.`); return; } }
        if (a && a.m === 'tokens' && maxT > 0 && Array.isArray(a.pos) && a.pos.length >= 1 && a.pos.length <= maxT && new Set(a.pos).size === a.pos.length && a.pos.every(x => free.includes(x))) {
          g.track.push(...a.pos); L(g, `${who} (Грибниця): кладе фішки Волі на трек Порятунку (${a.pos.length}).`); return;
        }
      }
    }
    case 'portal': {
      const opts = p.hand.filter(c => !g.flags.forbidden.includes(c));
      if (!opts.length) return;
      for (;;) {
        const a = yield { kind: 'portal', pid: e.pid, opts };
        if (a && opts.includes(a.c)) {
          p.hand = p.hand.filter(x => x !== a.c); p.played = p.played.filter(x => x !== e.card); p.disc.push(e.card); p.played.push(a.c); // Портал — у скид, нова карта — у Фазі 4
          const ne = { pid: e.pid, card: a.c, loc: a.c }; g.classify(ne); g.E.push(ne);
          L(g, `${who} (Портал): телепортується в «${LN(a.c)}».`);
          if (!ne.c && !ne.t && !ne.a && !ne.dead && !ne.inact) { ne.done1 = true; yield* choose(g, room, ne); }
          return;
        }
      }
    }
  }
}
function altSurv(g, p, e) { // карти Виживання, що замінюють ефект локації (Брама, Дрон)
  if (g.flags.despair || p.survPlayed) return [];
  const alts = [], roverLoc = +Object.keys(g.ids).find(k => g.ids[k] === 'rover');
  for (const c of p.surv) {
    if(c.k==='regen'){const opts=discardCopies(g,p);if(opts.length)alts.push({id:c.id,k:c.k,opts})}
    if(c.k==='drone'&&HZ.available(g,p).length)alts.push({id:c.id,k:c.k});
    if (c.k === 'brama') { const opts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter(l => adj(e.loc, l) && !NOCOPY.includes(g.ids[l]) && effAvail(g, p, l, true)); if (opts.length) alts.push({ id: c.id, k: 'brama', opts }); }
    if (c.k === 'dron' && effAvail(g, p, roverLoc, true)) alts.push({ id: c.id, k: 'dron' });
  }
  return alts;
}
function useSurv(g, room, pid, id) {
  const p = g.P[pid], c = p.surv.find(x => x.id === id);
  p.surv = p.surv.filter(x => x !== c); g.surv.disc.push(c); p.survPlayed = true; g.flags.sl.push({ pid, k: c.k });
  L(g, `${nm(room, pid)} грає карту Виживання «${SURV[c.k].name}».`);
}
function* choose(g, room, e) {
  const p = g.P[e.pid];
  for (;;) {
    const more=R.actions(g,e),av = p.disabled!==e.card&&effAvail(g, p, e.loc), cr = p.disabled!==e.card&&!e.inact&&!e.dead&&p.disc.length > 0, alts = av?altSurv(g, p, e):[];
    if (!av && !cr && !alts.length&&!Object.keys(more).length) return;
    const a = yield { kind: 'choose', more, pid: e.pid, loc: e.loc, canEffect: av, canReturn: cr, alts };
    if (!a) continue;
    if(Object.hasOwn(more,a.t)){yield* R.effect(room,e,a.t);return}
    if (a.t === 'skip') return;
    if (a.t === 'return' && cr && p.disc.includes(a.c)) { p.disc = p.disc.filter(x => x !== a.c); p.hand.push(a.c); return; }
    if (a.t === 'effect' && av) { const loc=e.loc;yield* doEffect(g, room, e, loc);yield* HZ.pickup(g,{...e,loc}); return; }
    if (a.t === 'surv') {
      const alt = alts.find(x => x.id === a.id); if (!alt) continue;
      if (['brama','regen'].includes(alt.k) && alt.opts.includes(a.loc)) { useSurv(g, room, e.pid, alt.id); yield* doEffect(g, room, e, a.loc); return; }
      if(alt.k==='drone'){useSurv(g,room,e.pid,alt.id);yield* R.rover(g,e.pid);return}
      if (alt.k === 'dron') { useSurv(g, room, e.pid, alt.id); yield* doEffect(g, room, e, +Object.keys(g.ids).find(k => g.ids[k] === 'rover')); return; }
    }
  }
}
const loseWill = (p, n) => { if (p.will <= 0) return; p.will = Math.max(0, p.will - n); if (p.will === 0) p.lost3 = true; };
function* toxinPrompt(g, room, pid) {
  const p = g.P[pid];
  if (p.surv.length === 1) { g.surv.disc.push(p.surv.pop()); L(g, `${nm(room, pid)} скидає карту Виживання (Токсин).`); return; }
  if (!p.surv.length) return;
  for (;;) {
    const a = yield { kind: 'dsurv', pid, cards: p.surv }, c = a && p.surv.find(x => x.id === a.id);
    if (c) { p.surv = p.surv.filter(x => x !== c); g.surv.disc.push(c); L(g, `${nm(room, pid)} скидає карту Виживання (Токсин).`); return; }
  }
}
function* hit(g,id,n=1){
  if(g.r)yield* R.damage(g,id,n,loseWill);
  else loseWill(g.P[id],n);
}
function* krikPrompt(g, room, pid) {
  const p = g.P[pid];
  if (p.hand.length < 2) { yield* hit(g,pid); L(g, `${nm(room, pid)} втрачає 1 Волю (Крик).`); return; }
  for (;;) {
    const a = yield { kind: 'krik', pid };
    if (a && a.t === 'will') { yield* hit(g,pid); L(g, `${nm(room, pid)} втрачає 1 Волю (Крик).`); return; }
    if (a && a.t === 'discard' && Array.isArray(a.cards) && a.cards.length === 2 && new Set(a.cards).size === 2 && a.cards.every(c => p.hand.includes(c))) {
      p.hand = p.hand.filter(c => !a.cards.includes(c)); p.disc.push(...a.cards); L(g, `${nm(room, pid)} скидає 2 карти Локацій (Крик).`); return;
    }
  }
}
function* resolve(g, room) {
  const P = g.P, cnt = g.flags.cnt, at = (p, c) => p.at[c] || c;
  for(const pid of g.order){
    const p=P[pid];
    if(p.mode==='escape'&&p.played.length){
      const keep=yield* R.location(g,pid,'Втеча · відкрийте одну карту',p.played);
      p.extra=p.played.filter(x=>x!==keep);p.played=[keep];p.ret.push(keep);
    }
  }
  for (const pid of g.order) { // Річка: вибір до розкриття
    const p = P[pid];
    if (p.mode === 'river' && p.played.length === 2) for (;;) {
      const a = yield { kind: 'river', pid, cards: p.played.slice() };
      if (a && p.played.includes(a.keep)) { p.hand.push(p.played.find(c => c !== a.keep)); p.played = [a.keep]; break; }
    }
  }
  for (const pid of g.order) { // Фіорд: серед двох зіграних карт розвідують одну, обидві підуть у скид
    const p = P[pid];
    if ((p.faceUp || []).length && p.played.length === 2) for (;;) {
      const a = yield { kind: 'fjord', pid, cards: p.played.slice(), up: p.faceUp.slice() };
      if (a && p.played.includes(a.keep)) { p.extra = p.played.filter(c => c !== a.keep); p.played = [a.keep]; break; }
    }
  }
  g.revealed = true;
  L(g, 'Астронавти відкривають карти: ' + g.order.map(id => `${nm(room, id)} — ${P[id].played.map(c => g.locs[c][0]).join(' + ')}`).join('; '));
  if(g.hz)yield* HZ.reveal(g);
  if(g.r)yield* R.reveal(room,HZ);
  if(g.over)return;
  if (cnt.prytiah) { // Притягання: відразу після відкриття карт
    const tg = (g.tokens.target || [])[0];
    if (tg) for (const pid of g.order) { const p = P[pid]; for (const c of p.played) if (adj(at(p, c), tg)) { p.at[c] = tg; L(g, `Притягання: ${nm(room, pid)} переміщено в «${g.locs[tg][0]}».`); } }
  }
  for (const id of g.order) P[id].ready = !!P[id].left || g.flags.despair || !P[id].surv.some(c => WIN3.includes(c.k));
  g.cready = !creatureCanAct3(g);
  if (!(g.order.every(id => P[id].ready) && g.cready)) yield { kind: 'window' }; // вікно Фази 3: карти Виживання Астронавтів і Катаклізм / Обхідний шлях Істоти

  const E = [], T = g.tokens, tgt = T.target || [], alarm = g.flags.alarm, cat = g.flags.cataclysm;
  for (const pid of g.order) for (const card of P[pid].played) E.push({ pid, card, loc: at(P[pid], card) });
  const epi = [], epiPairs = [];
  for (const ep of g.flags.epidemic) if (P[ep]) { const ls = E.filter(e => e.pid === ep).map(e => e.loc); epi.push(...ls); epiPairs.push({ ep, ls }); }
  const crLocs = [T.creature,T.second].concat(cnt.klon ? tgt : []); // Клон: жетон Цілі — другий жетон Істоти
  const classify = e => {
    const p = P[e.pid], ign = p.cunning || p.mimic;               // Хитрість / Мімікрія: жетон Істоти не діє
    e.dead = alarm.includes(e.loc)||p.retreat.includes(e.card);                                // Тривога: жетони не діють, ефект локації неактивний
    e.c = !e.dead && crLocs.includes(e.loc) && !ign;
    e.t = !e.dead && !p.ignoreTarget && tgt.includes(e.loc);
    e.a = (e.dead || p.detector) ? 0 : T.artemia.filter(x => x === e.loc).length; // Детектор: Артемія не діє
    e.inact = g.flags.inert||g.ids[e.loc]==='sealed'||(cnt.pereshkody&&['coast','rubble'].includes(g.ids[e.loc]))||cat.includes(e.loc) || epi.includes(e.loc);          // Катаклізм / Епідемія: ефект локації неактивний
  };
  for (const e of E) classify(e);
  if(g.r)yield* R.classify(room,E);
  if(g.over)return;
  g.E = E; g.classify = classify;                                  // Портал додає нові записи під час розплати
  // New safe entries can appear after moving an astronaut or cancelling Artemia.
  function* exploreFree(){
    for(;;){
      const free=E.filter(x=>!x.c&&!x.t&&!x.a&&!x.dead&&!x.inact&&!x.done1);
      if(!free.length||g.over)return;
      let entry=free[0];
      const same=free.filter(x=>x.pid===entry.pid);
      if(same.length>1&&P[entry.pid].mode==='artefact')
        entry=yield* R.ask(g,entry.pid,'Артефакт · яку локацію розвідати першою?',same,x=>g.locs[x.loc][0],false,x=>({slot:x.loc}));
      entry.done1=true;
      yield* choose(g,room,entry);
    }
  }
  yield* exploreFree();
  const seen = {}, once = (key, pid) => { const k = key + pid; if (seen[k]) return false; seen[k] = 1; return true; };
  const blockT = !!(cnt.h6 || cnt.marevo || cnt.toksyn);                    // Марево / Токсин роблять локацію з жетоном Цілі неактивною
  // Recheck the queue after an artefact moves someone onto the target or cancels Artemia.
  if(g.over)return;
  // Результат Часового зсуву визначаємо до активації локацій із Ціллю.
  if (cnt.chasovyi) {
    const count = new Set(E.filter(e => e.t).map(e => e.pid)).size;
    if (count) {
      moveAssim(g, count);
      L(g, 'Часовий зсув · Асиміляція +' + count + (g.over ? '' : ', Порятунок +' + count));
      if (!g.over) yield* rescueSteps(g, count);
      if (g.over) return;
    }
  }
  const targeted=new Set();
  for (;;) {
    const e=E.find(x=>x.t&&(!targeted.has(x)||(!blockT&&!x.c&&!x.a&&!x.inact&&!x.done1)));
    if(!e||g.over)break;
    targeted.add(e);
    const p = P[e.pid];
    if(cnt.sand&&once('sand',e.pid))yield* HZ.sand(g,e.pid);
    if(cnt.h6&&once('pursuit',e.pid))p.saved.splice(0,cnt.h6);
    if (cnt.toksyn && once('t', e.pid)) for (let i = 0; i < cnt.toksyn; i++) yield* toxinPrompt(g, room, e.pid);
    if (cnt.krik && once('k', e.pid)) for (let i = 0; i < cnt.krik; i++) yield* krikPrompt(g, room, e.pid);
    if (cnt.zhaha && once('z', e.pid)) { yield* restoreWill(g,e.pid); L(g, `${nm(room, e.pid)} повертає 1 Волю (Жага крові).`); }
    if (!blockT && !e.c && !e.a && !e.inact && !e.done1) {
      e.done1=true;yield* choose(g,room,e);yield* exploreFree();
    }
  }
  if (cnt.zhaha) for (const e of E) if (!e.t && tgt.some(t => adj(t, e.loc)) && once('zh', e.pid)) { yield* hit(g,e.pid); L(g, `${nm(room, e.pid)} втрачає 1 Волю (Жага крові).`); }
  if(g.over)return;
  for (const { ep, ls } of epiPairs) for (const e of E) if (e.pid !== ep && ls.includes(e.loc) && once('ep' + ep, e.pid)) { yield* hit(g,e.pid); L(g, `${nm(room, e.pid)} втрачає 1 Волю (Епідемія).`); }
  for (const e of E) for (let i = 0; i < e.a; i++) {              // 3. жетон Артемії
    const p = P[e.pid];
    if(g.r)yield* R.artemia(g,e,loseWill);
    if (p.hand.length === 1) p.disc.push(p.hand.pop());
    else if (p.hand.length > 1) for (;;) { const a = yield { kind: 'dloc', pid: e.pid }; if (a && p.hand.includes(a.c)) { p.hand = p.hand.filter(x => x !== a.c); p.disc.push(a.c); break; } }
    L(g, `${nm(room, e.pid)} скидає карту Локації (Артемія).`);
    if (cnt.mutatsiia) { yield* hit(g,e.pid); L(g, `${nm(room, e.pid)} втрачає 1 Волю (Мутація).`); }
  }
  for (const pid of g.order) { const p = P[pid]; if (p.mimic && E.some(e => e.pid === pid && crLocs.includes(e.loc))) { yield* rescueSteps(g, 1); L(g, `${nm(room, pid)} (Мімікрія): Порятунок +1.`); } }
  if(g.over)return;
  let cap = false;                                                 // 4. жетон Істоти
  for (const e of E) if (e.c) {
    const p = P[e.pid]; cap = true;
    let lose = 1 + (g.ids[e.loc] === 'lair' ? 1 : 0) + (cnt.zhorstokist || 0);
    if(g.r)lose=yield* R.capture(g,e,loseWill,lose);else loseWill(p, lose);
    L(g, `Істота схопила ${nm(room, e.pid)} у локації «${g.locs[e.loc][0]}» (−${lose} Волі).`);
  }
  if (cap) moveAssim(g, E.some(e => e.c && g.ids[e.loc] === 'nexus') ? 2 : 1); // Нексус: спіймали тут — Асиміляція на 2 замість 1
  if(g.over)return;
  if (g.flags.premonition && E.some(e => e.c && e.pid === g.flags.premonition)) { moveAssim(g, 1); L(g, 'Передчуття: Асиміляція ще +1.'); }
  if(g.r&&!g.over)yield* R.finish(g,E,cap);
  if(g.over)return;
  if (g.order.some(id => P[id].lost3&&!R.avatar(g,id,13))) { moveAssim(g, 1); L(g, 'Хтось втратив останню Волю — Асиміляція +1.'); }
  if(g.over)return;
  for (const id of g.order) if (P[id].lost3) { const p = P[id]; HZ.release(g,p); p.hand = p.hand.concat(p.disc); p.disc = []; yield* refillWill(g,id,g.expert?2:3); }
}
function autoAns(g, a) { // відповіді за гравця, який вийшов
  const p = g.P[a.pid];
  switch (a.kind) {
    case 'refuge':return {seq:a.seq,i:0};
    case 'river': return { keep: a.cards[0] };
    case 'choose': return { t: 'skip' };
    case 'lair': return a.canAll ? { m: 'all' } : { m: 'copy', loc: a.copyLocs[0] };
    case 'pickret': return { cards: p.disc.slice(0, a.n) };
    case 'rover': return { c: a.opts[0] };
    case 'shelter': return { keep: a.cards[0].id };
    case 'spring': return { skip: 1 };
    case 'dsurv': return { id: a.cards[0].id };
    case 'dloc': return { c: p.hand[0] };
    case 'fjord': return { keep: a.cards[0] };
    case 'nexus': return { loc: a.opts[0] };
    case 'heal': return { skip: 1 };
    case 'myc': return a.canCard ? { m: 'card' } : { skip: 1 };
    case 'portal': return { c: a.opts[0] };
    case 'krik': return p.hand.length >= 2 ? { t: 'discard', cards: p.hand.slice(0, 2) } : { t: 'will' };
  }
}
function run(room, ans) {
  const g = room.g; let r = room.gen.next(ans), guard = 0;
  while (!r.done && !g.over && guard++ < 300 && r.value.pid && g.P[r.value.pid] && g.P[r.value.pid].left) r = room.gen.next(autoAns(g, r.value));
  if (g.over) { room.resume=null;room.gen = null; g.await = null; g.phase = 'over'; L(g, g.over === 'astro' ? 'Астронавти врятовані! Перемога Астронавтів.' : 'Планета асимілювала Астронавтів. Перемога Істоти.'); return; }
  if(r.done&&room.resume){const fn=room.resume;room.resume=null;fn();return}
  if (r.done) { room.gen = null; g.await = null; g.phase = 'end'; g.endReady = []; L(g, 'Фаза 4: Кінець ходу. Перегляньте результат і натисніть «Готовий».'); return; }
  g.await = r.value;
}
function autoSubmit(room, pid) {
  const g = room.g, p = g.P[pid], k = p.mode==='escape'?3:p.mode && p.mode !== 'fjord' ? 2 : 1, lg = legal(g, p.hand);
  if (lg.length) submit(room, pid, { action: 'none', play: lg.slice(0, k) });
  else submit(room, pid, { action: 'surrender', play: legal(g, p.hand.concat(p.disc)).slice(0, k) });
}
function settleOnce(room) { // автопілот для гравців, які вийшли
  const g = room.g; if (!g || g.over) return false;
  const left = id => g.P[id] && g.P[id].left;
  if(room.gen&&left(g.await?.pid)){run(room,autoAns(g,g.await));return true}
  if (g.await && ['phobia', 'prymus', 'zona'].includes(g.await.kind)) { // автопілот для відповідей на карти Полювання
    const a = g.await;
    if (a.kind === 'zona') {
      let ch = false;
      for (const pid of a.pids.slice()) if (left(pid)) { const p = g.P[pid]; if (p.hand.length) p.disc.push(p.hand.shift()); a.pids = a.pids.filter(x => x !== pid); ch = true; }
      if (ch) { if (!a.pids.length) g.await = g.q.length ? g.q.shift() : null; return true; }
    } else if (left(a.pid)) {
      if (a.kind === 'prymus') { const p = g.P[a.pid]; p.disc.push(...p.hand.splice(2)); } else g.clog.push(`Фобія → ${nm(room, a.pid)}: гравець вийшов, карти не показано.`);
      g.await = g.q.length ? g.q.shift() : null; return true;
    }
  }
  if (g.phase === 'recon' && !g.await) { let d = false; for (const id of g.order) if (left(id) && !g.P[id].locked) { autoSubmit(room, id); d = true; } if (d) return true; }
  if (g.await && (g.await.kind === 'window' || g.await.kind === 'window2')) {
    let ch = false; for (const id of g.order) if (left(id) && !g.P[id].ready) { g.P[id].ready = true; ch = true; }
    if (ch && g.order.every(id => g.P[id].ready) && (g.await.kind === 'window2' || g.cready)) { if (g.await.kind === 'window2') beginPayoff(room); else run(room); return true; }
  }
  if (g.phase === 'end'&&!g.await) {
    const need = [g.cid, ...g.order].filter(id => !(room.players.find(p => p.id === id) || {}).left);
    if (need.every(id => g.endReady.includes(id))) { endTurn(room); return true; }
  }
  return false;
}
const settle = room => { for (let i = 0; i < 8 && settleOnce(room); i++); };
function leave(room, pl) {
  const g = room.g;
  for (const c of [...room.clients]) if (c.pid === pl.id) { room.clients.delete(c); try { c.res.end(); } catch (e) { } }
  if (!g) { room.players = room.players.filter(p => p !== pl); if (room.creaturePick === pl.id) room.creaturePick = null; }
  else {
    pl.left = true; if (g.P[pl.id]) g.P[pl.id].left = true; L(g, `${pl.name} вийшов з гри.`);
    if (pl.id === g.cid && !g.over) { room.resume=null;g.over = 'abort'; g.phase = 'over'; room.gen = null; g.await = null; L(g, 'Істота вийшла — гру завершено.'); }
  }
  const alive = room.players.filter(p => !p.left);
  if (!alive.length) { rooms.delete(room.code); return; }
  if (room.hostId === pl.id) room.hostId = alive[0].id;
  if (g && !g.over && !g.order.some(id => !g.P[id].left)) { room.resume=null;g.over = 'abort'; g.phase = 'over'; room.gen = null; g.await = null; L(g, 'Астронавтів не лишилось — гру завершено.'); }
  settle(room); broadcast(room);
}
// ===== Фаза 4: Кінець ходу =====
function endTurn(room) {
  const g = room.g;
  for(const pid of g.order){
    const p=g.P[pid];
    p.hidden=(p.hidden||[]).filter(c=>p.disc.includes(c));
    for(const c of p.played.concat(p.extra||[])){
      if(g.ids[c]==='l10'&&p.removed)continue;
      if(g.ids[c]==='pole')g.reserve[c]++;
      else if(p.ret.includes(c))p.hand.push(c);
      else{
        if(!p.disc.length&&R.avatar(g,pid,12))p.hidden.push(c);
        p.disc.push(c);
      }
    }
    p.played=[];p.extra=[];p.faceUp=[];
  }
  if(g.hz)return interrupt(room,HZ.cleanup(g),()=>finishRound(room));
  finishRound(room);
}
function finishRound(room){
  const g=room.g;
  g.tokensSet=false;
  g.tokens={creature:null,target:null,artemia:[]};
  while (g.hunt.hand.length < (R.active(g,6)?4:3)) { const c = drawHunt(g); if (!c) break; g.hunt.hand.push(c); }
  if (g.flags.cnt.stazys) L(g, 'Стазис: Порятунок цього ходу не посунувся.'); else moveRescue(g, 1);
  if (g.over) { g.phase = 'over'; L(g, 'Астронавти врятовані! Перемога Астронавтів.'); return; }
  if(g.track.includes(g.rescue))return interrupt(room,HZ.willAward(g),()=>afterRescue(room));
  afterRescue(room);
}
function afterRescue(room){
  const g=room.g;
  if(g.r){
    g.phase='evolution';
    interrupt(room,R.evolution(room),()=>{g.r.fresh=[];nextTurn(g)});return;
  }
  nextTurn(g);
}
function nextTurn(g){
  g.turn++; resetTurn(g); L(g, `— Хід ${g.turn} —`);
  if (!g.order.length) { g.over = 'abort'; g.phase = 'over'; L(g, 'Астронавтів не лишилось — гру завершено.'); }
}

// ===== Представлення стану для гравця (приховує чужі секрети) =====
function view(room, pid) {
  const v = { trackSide:room.trackSide||'classic', baseTen:room.baseTen||'artefact',refuge:!!room.refuge,variant:!!room.variant,promos:room.promos||{},room: room.code, me: pid, host: room.hostId, expert: room.expert, hz: room.hz, creaturePick: room.creaturePick, started: !!room.g, players: room.players.map(p => ({ id: p.id, name: p.name, on: p.conn > 0, left: !!p.left })), defs: { LOC: room.g ? room.g.locs : LOC, HUNT, SURV } };
  const g = room.g; if (!g){v.scenario=room.scenario||'custom';v.defs.scenarios=scenarios;v.defs.trackSides=TRACK_SIDES;if(room.refuge)v.defs.R=R.D;if(room.hz?.on)v.defs.HZ=mkLocs(LOC_HZ);return v;}
  const isC = pid === g.cid, show = g.revealed || g.phase === 'over';
  v.g = {
    turn: g.turn, phase: g.phase, rescue: g.rescue, assim: g.assim, star: TRK.STAR, len: TRK.LEN, trackSide:g.trackSide, artemiaSpaces:TRACK_SIDES[g.trackSide], over: g.over, cid: g.cid, order: g.order,
    reserve: g.reserve, copies: g.copies, ids: g.ids, taken: g.taken, track: g.track, hz: g.hz, transmitter: g.transmitter, revealed: g.revealed, despair: g.flags.despair, bonus: inA(g) && !g.hunt.need.artemia, endWait: g.phase === 'end' ? [g.cid, ...g.order].filter(id => !(room.players.find(p => p.id === id) || {}).left && !g.endReady.includes(id)) : [],
    tokens: (g.tokensSet || g.phase === 'payoff' || g.phase === 'end' || g.phase === 'over') ? g.tokens : null,
    fx: { despair: g.flags.despair, noHunt: g.flags.noHunt, smoke: g.flags.smoke, shelter: g.flags.shelter, alarm: g.flags.alarm, forbidden: g.flags.forbidden, cataclysm: g.flags.cataclysm, stasis: !!g.flags.cnt.stazys, chase: !!g.flags.cnt.pereslid, mutation: !!g.flags.cnt.mutatsiia, pereshkody: !!g.flags.cnt.pereshkody, clone: !!g.flags.cnt.klon, cruelty: g.flags.cnt.zhorstokist || 0, epidemic: g.flags.epidemic, premonition: g.flags.premonition, sl: g.flags.sl }, cready: g.cready, huntLimit: g.huntLimit, log: g.log.slice(-60),
    hunt: { count: g.hunt.hand.length, deck: g.hunt.deck.length, played: g.hunt.played, via: g.hunt.via, need: g.hunt.need, top: (g.hunt.disc.length && !HUNT[g.hunt.disc[g.hunt.disc.length - 1].k].copy) ? g.hunt.disc[g.hunt.disc.length - 1].k : null },
    P: Object.fromEntries(g.order.map(id => { const p = g.P[id]; return [id, { left: !!p.left, will: p.will, disc: (isC && g.flags.smoke) ? null : pid===id?p.disc:p.disc.filter(c=>!p.hidden?.includes(c)), hidden:pid!==id&&p.disc.some(c=>p.hidden?.includes(c)), hand: p.hand.length, surv: p.surv.length, locked: p.locked, n: p.played.length, played: show ? p.played : null, where: show ? p.played.map(c => p.at[c] || c) : null, ready: p.ready, action: p.action, exhaustedByResistance: p.exhaustedByResistance, two: p.mode || null, up: p.faceUp || [] }]; }))
  };
  if(g.hz)v.g.horizons=HZ.publicState(g);
  v.g.hunt.used=g.flags.huntPlayed;
  if(g.r){v.g.r=R.view(g,pid);v.defs.R=R.D}
  if (isC) v.my = { hand: g.hunt.hand, clog: g.clog };
  else if (g.P[pid]) { const p = g.P[pid]; v.my = { undoId:undoAvailable(g,p), hand: p.hand, surv: p.surv, played: p.played, mode: p.mode, survPlayed: p.survPlayed, will: p.will, actionDone: p.actionDone, faceUp: p.faceUp || [] }; }
  if(g.phase==='setup'&&g.setupChoices){
    v.g.preparing=[...g.setupChoices.keys()].filter(id=>!g.P[id]?.left);
    v.g.await=g.setupChoices.get(pid)||{kind:'refuge',pid:v.g.preparing[0]};
  }else if (g.await) { const a = g.await, mine = a.pid === pid || (a.pids && a.pids.includes(pid)); v.g.await = mine ? a : { kind: a.kind, pid: a.pid, pids: a.pids }; }
  return v;
}

// ===== API =====
const clean = s => String(s || '').replace(/[<>]/g, '').trim().slice(0, 16);
// Scenario settings are applied together before broadcasting one lobby update.
const scenarios = {
  first: {title:'Перша експедиція',art:'explorer',min:2,max:5,level:1,
    note:'Класичне поле й базові локації. Перехитріть Істоту без додаткових здібностей.'},
  wake: {title:'Пробудження Істоти',art:'lair',min:2,max:4,level:2,
    note:'Аватари проти однієї еволюції. Артефакт копіює ефект зі скиду.',
    alternating:true,variant:true,baseTen:'artefactCopy'},
  unknown: {title:'Невідома планета',art:'maze',min:3,max:7,level:3,
    note:'Аватари та Лабіринт із 10 карт. Досліджуйте приховану половину планети.',
    alternating:true,variant:true,slots:[1,3,4,5],draft:true},
  hunt: {title:'Смертельне полювання',art:'hunter',min:2,max:4,level:5,
    note:'Лабіринт приховує Притулок. У грі є Нексус, Дрон D-1 і Тумани.',
    refuge:true,slots:[1,2,3,4,5],promo:true},
  haven: {title:'Останній притулок',art:'refuge',min:4,max:7,level:4,
    note:'Притулок із чергуванням Артемії. Рятуйте вцілілих разом.',
    alternating:true,refuge:true},
  price: {title:'Ціна порятунку',art:'pole',min:3,max:5,level:4,
    note:'Аватари та «За обріями». Витрачайте Волю на Полюсі й відновлюйте її на Архіпелазі.',
    alternating:true,variant:true,slots:[1,2,6,7,8,9,10]},
  duel: {title:'Дуель на Артемії',art:'rover',min:2,max:2,level:4,
    note:'Притулок для двох. Планетохід відкриває доступ до Дрона D-1 і Туманів без Лабіринту.',
    alternating:true,refuge:true,slots:[2,3,4],promo:true}
};
function applyScenario(room,key){
  if(key==='random'){
    const n=room.players.length;
    const pool=Object.keys(scenarios).filter(k=>k!==room.scenario&&
      (n<2||(scenarios[k].min<=n&&n<=scenarios[k].max)));
    key=pool[rnd(pool.length)]||room.scenario;
  }
  if(key==='custom'){room.scenario=null;return}
  if(typeof key!=='string'||!Object.hasOwn(scenarios,key))return 'Невідомий сценарій';
  const p=scenarios[key];
  Object.assign(room,{scenario:key,trackSide:p.alternating?'alternating':'classic',
    baseTen:p.baseTen||'artefact',expert:false,refuge:!!p.refuge,variant:!!p.variant,
    promos:{drone:!!p.promo,fog:!!p.promo},
    hz:{on:!!p.slots,draft:!!p.draft,slots:(p.slots||SLOTS_HZ).slice()}});
}
function api(m) {
  if (m.a === 'create') {
    const name = clean(m.name); if (!name) return { err: 'Введіть ім\'я' };
    const room = { code: newCode(), players: [], hostId: null, g: null, gen: null, clients: new Set(), last: Date.now(), expert: false, creaturePick: null, hz: { on: false, slots: SLOTS_HZ.slice() } };
    const pl = { id: rid(4), tk: rid(8), name, conn: 0 }; room.players.push(pl); room.hostId = pl.id; rooms.set(room.code, room);
    return { ok: 1, room: room.code, pid: pl.id, tk: pl.tk };
  }
  const room = rooms.get(String(m.room || '').toUpperCase());
  if (!room) return { err: 'Кімнату не знайдено' };
  if (m.a === 'join') {
    const name = clean(m.name); if (!name) return { err: 'Введіть ім\'я' };
    if (room.g) return { err: 'Гра вже почалась. Приєднатись можна між партіями' };
    if (room.players.length >= 7) return { err: 'Кімната заповнена (максимум 7)' };
    const pl = { id: rid(4), tk: rid(8), name, conn: 0 }; room.players.push(pl); broadcast(room);
    return { ok: 1, room: room.code, pid: pl.id, tk: pl.tk };
  }
  const pl = room.players.find(p => p.id === m.pid && p.tk === m.tk && !p.left);
  if (!pl) return { err: 'Недійсний гравець' };
  room.last = Date.now();
  const g = room.g; let err = null; const isHost = pl.id === room.hostId;
  const ast = g && g.P[pl.id], isC = g && pl.id === g.cid;
  if(g?.await&&room.resume&&!['leave','kick','close','answer'].includes(m.a))return {err:'Завершіть поточний вибір'};
  switch (m.a) {
    case 'scenario':
      if(!isHost||g)err='Недоступно';
      else err=applyScenario(room,m.key);
      break;
    case 'trackSide':
      if(!isHost||g||typeof m.key!=='string'||(m.key!=='random'&&!Object.hasOwn(TRACK_SIDES,m.key)))err='Недоступно';
      else room.trackSide=m.key;
      break;
    case 'baseTen':
      if(!isHost||g||(m.key!=='random'&&!artefacts.includes(m.key)))err='Недоступно';
      else room.baseTen=m.key;
      break;
    case 'promos':if(!isHost||g||!room.refuge)err='Недоступно';else room.promos={drone:!!m.drone,fog:!!m.fog};break;
    case 'refuge':case 'variant':
      if(!isHost||g)err='Недоступно';
      else {room[m.a]=!!m.v;if(m.v)room[m.a==='variant'?'refuge':'variant']=false}
      break;
    case 'ability':if(!isC||!g.r||!R.abilities(g).includes(m.n))err='Недоступно';else interrupt(room,R.ability(g,m.n));break;
    case 'setCreature': if (!isHost || g) err = 'Недоступно'; else room.creaturePick = m.pick || null; break;
    case 'expert': if (!isHost || g) err = 'Недоступно'; else room.expert = !!m.v; break;
    case 'hz': if (!isHost || g) err = 'Недоступно'; else room.hz = { on: !!m.on, draft:!!m.draft, slots: (Array.isArray(m.slots) ? m.slots : SLOTS_HZ).map(Number).filter(x => LOC_HZ[x]) }; break;
    case 'start': if (!isHost || g) err = 'Недоступно'; else if (room.players.length < 2) err = 'Потрібно щонайменше 2 гравці'; else startGame(room); break;
    case 'again': if (!isHost || !g || !g.over) err = 'Недоступно'; else { room.g = null; room.gen = null; room.players = room.players.filter(p => !p.left); } break;
    case 'leave': leave(room, pl); return { ok: 1 };
    case 'close':
      if (!isHost) { err = 'Лише господар кімнати може закрити її'; break; }
      for (const c of room.clients) { try { c.res.write('event: closed\ndata: 1\n\n'); c.res.end(); } catch (e) { } }
      rooms.delete(room.code); return { ok: 1 };
    case 'endready':
      if (!g || g.phase !== 'end' || (!ast && !isC)) err = 'Недоступно';
      else if (!g.endReady.includes(pl.id)) g.endReady.push(pl.id); break;
    case 'submit': err = !g || !ast ? 'Лише для Астронавтів' : g.await ? 'Зачекайте' : submit(room, pl.id, m); break;
    case 'undoRecon': err=undoRecon(room,pl.id,m.id); break;
    case 'swap': err = !ast || g.phase !== 'recon' || g.await || !ast.locked ? 'Зараз не можна змінити вибір' : swapPlay(g, ast, m.play); break;
    case 'kick': { const t = room.players.find(p => p.id === m.target); if (!isHost || !t || t === pl || t.left) err = 'Недоступно'; else { leave(room, t); return { ok: 1 }; } break; }
    case 'toHunt':
      if (!isC || g.phase !== 'recon' || g.await) err = 'Недоступно';
      else if (!g.order.every(id => g.P[id].locked)) err = 'Не всі Астронавти обрали локацію';
      else { if(g.r){
        // All sources grant the same physical token. Keep repeat separate in case Symbiosis is removed.
        g.flags.artemiaRepeat=!!g.r.repeat;
        if(R.active(g,22)||g.flags.artemiaRepeat)g.hunt.need.artemia=1;
        g.r.repeat=false;
      } g.phase = 'hunt'; L(g, 'Фаза 2: Полювання.'); } break;
    case 'playHunt': err = !isC || !g || (g.await && g.await.kind !== 'window') ? 'Недоступно' : playHunt(room, m); break;
    case 'tokens': err = !isC || g.phase !== 'hunt' || g.await ? 'Недоступно' : placeTokens(room, m); if (!err){interrupt(room,(function*(){if(g.r)yield* R.beforeTokens(g);yield* HZ.placement(g)})(),()=>startWindow2(room));} break;
    case 'surv': err = !ast ? 'Лише для Астронавтів' : playSurv(room, pl.id, m); break;
    case 'ready': {
      const k = g && g.await && g.await.kind;
      if ((k !== 'window' && k !== 'window2') || (!ast && !(isC && k === 'window'))) err = 'Недоступно';
      else {
        if (ast) ast.ready = true; else g.cready = true;
        if (g.order.every(id => g.P[id].ready) && (k === 'window2' || g.cready)) { if (k === 'window2') beginPayoff(room); else run(room); }
      } break;
    }
    case 'debug': { // лише для автотестів: HP_TEST=1 node server.js
      if (!process.env.HP_TEST || !g) { err = 'Недоступно'; break; }
      const q = m.q || {}, t = g.P[q.pid] || ast;
      if (q.surv) t.surv = q.surv.map(k => ({ id: g.nid++, k }));
      if (q.hunt) g.hunt.hand = q.hunt.map(k => ({ id: g.nid++, k }));
      for (const f of ['will', 'disc', 'hand']) if (q[f] != null) t[f] = q[f];
      for (const f of ['transmitter', 'rescue', 'assim']) if (q[f] != null) g[f] = q[f];
      break;
    }
    case 'answer': {
      const aw = g?.phase==='setup'&&g.setupChoices ? g.setupChoices.get(pl.id) : g?.await;
      if (!aw || !(aw.pid === pl.id || (aw.pids && aw.pids.includes(pl.id)))) { err = 'Зараз не ваша черга'; break; }
      if (['phobia', 'prymus', 'zona'].includes(aw.kind)) err = answerHunt(room, pl, m.v); else if(aw.kind==='refuge'&&(m.v?.seq!==aw.seq||!Number.isInteger(m.v.i)||!aw.options[m.v.i]))err='Застарілий вибір';else run(room, m.v);
      break;
    }
    default: err = 'Невідома дія';
  }
  if(!err&&g){
    if(g.phase!=='recon'||['playHunt','surv','ability'].includes(m.a))g.reconUndo.clear();
    if(g.r)for(const p of Object.values(g.P))if(p.hidden)p.hidden=p.hidden.filter(x=>p.disc.includes(x));
    if(g.over){g.phase='over';room.resume=null;room.gen=null;g.await=null}
  }
  if(!err&&!g&&['trackSide','baseTen','promos','refuge','variant','expert','hz'].includes(m.a))room.scenario=null;
  if (!err) { settle(room); broadcast(room); }
  return err ? { err } : { ok: 1 };
}
function broadcast(room) {
  for (const c of room.clients) { try { c.res.write(`data: ${JSON.stringify(view(room, c.pid))}\n\n`); } catch (e) { } }
}

// ===== HTTP =====
const R=require('./refuge')({shuffle,rnd,L,adj,owns,restoreWill,drawSurv,drawHunt,moveAssim,doEffect,pickRet,useSurv,HUNT,SURV,LOCD,NOCOPY,star:TRK.STAR});
const HZ=require('./horizons')({R,HUNT,SURV,LOCD,LOC_BASE,LOC_HZ,NOCOPY,TRK,shuffle,rnd,L,adj,owns,drawHunt,drawSurv,moveAssim,moveRescue,doEffect,pickRet,effAvail});
const INDEX = path.join(__dirname, 'public', 'index.html');
if(require.main===module){
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/healthz') return res.end('ok');
  if(['/orbit.mp3','/ping.mp3','/slide.mp3','/beast.mp3','/sound.js'].includes(u.pathname)){
    const js=u.pathname.endsWith('.js');
    fs.readFile(path.join(__dirname,'public',u.pathname.slice(1)),(err,data)=>{
      res.writeHead(err?404:200,{'Content-Type':js?'text/javascript; charset=utf-8':'audio/mpeg','Cache-Control':js?'no-cache':'public, max-age=86400'});
      res.end(data);
    });return;
  }
  if(['/artemia.jpg','/terrain.jpg','/worlds.jpg','/rescue.jpg','/assimilation.jpg'].includes(u.pathname)){
    fs.readFile(path.join(__dirname,'public',u.pathname.slice(1)),(err,data)=>{
      res.writeHead(err?404:200,{'Content-Type':'image/jpeg','Cache-Control':'public, max-age=86400'});
      res.end(data);
    });return;
  }
  if (u.pathname === '/events' || u.pathname === '/state') {
    const room = rooms.get((u.searchParams.get('room') || '').toUpperCase()), pid = u.searchParams.get('pid');
    const pl = room && room.players.find(p => p.id === pid && p.tk === u.searchParams.get('tk') && !p.left);
    if (u.pathname === '/state') { res.writeHead(pl ? 200 : 403, { 'Content-Type': 'application/json' }); return res.end(pl ? JSON.stringify(view(room, pid)) : '{}'); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    if (!pl) { res.write('event: bad\ndata: 1\n\n'); return res.end(); }
    const c = { res, pid }; room.clients.add(c); pl.conn++; res.write(`data: ${JSON.stringify(view(room, pid))}\n\n`); broadcast(room);
    const hb = setInterval(() => res.write(': hb\n\n'), 15000);
    req.on('close', () => { clearInterval(hb); room.clients.delete(c); pl.conn--; broadcast(room); });
    return;
  }
  if (req.method === 'POST' && u.pathname === '/api') {
    let b = ''; req.on('data', d => { b += d; if (b.length > 1e5) req.destroy(); });
    req.on('end', () => {
      let out; try { out = api(JSON.parse(b || '{}')); } catch (e) { console.error(e); out = { err: 'Помилка сервера' }; }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
    }); return;
  }
  fs.readFile(INDEX, (e, d) => { res.writeHead(e ? 500 : 200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(d || 'error'); });
}).listen(PORT, '0.0.0.0', () => {
  console.log('Хижа Планета: http://localhost:' + PORT);
  if(process.argv.includes('--open'))openGame();
}).on('error',error=>{
  if(error.code==='EADDRINUSE'&&process.argv.includes('--open'))openGame();
  else throw error;
});
async function openGame(){
  const url='http://127.0.0.1:3000/';
  try{
    const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!res.ok||!(await res.text()).includes('<title>Хижа Планета — онлайн</title>'))throw Error('Порт 3000 зайнятий іншою програмою.');
    console.log('Гра доступна за адресою '+url);
    if(!process.env.HP_NO_BROWSER)require('node:child_process').execFile('rundll32.exe',['url.dll,FileProtocolHandler',url],err=>{
      if(err)console.error('Відкрийте вручну '+url);
    });
  }catch(err){console.error('Не вдалося відкрити гру.',err.message);process.exitCode=1}
}
setInterval(() => { for (const [k, r] of rooms) if (Date.now() - r.last > 12 * 3600e3) rooms.delete(k); }, 600e3).unref();
}else module.exports={api,rooms,view,R,HZ,autoAns,run,endTurn,resetTurn,resolve,doEffect};
