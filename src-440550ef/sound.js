// «Большой улов». Банк моно-тембров синтезируется порциями. Контекст — только по жесту.
const CFG = {
  rate: 24000, slice: 2, seed: 0xA110F, variants: 8,
  voices: 40, ceiling: .855, ahead: .115, bpm: 104, score: .115,
};
const SR = CFG.rate, TAU = 2 * Math.PI, beat = 60 / CFG.bpm;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ratio = n => 2 ** (n / 12);
function mulberry32(a) {
  return () => {
    let t = a += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const flows = { sea:.16, wind:.09, rain:.10, creak:.15, winch:.18, deckwater:.17, squirm:.19, slide:.18 };
const reserve=Object.keys(flows).length;
const gain = {
  grab:.42, throw:.23, splash:.38, slap:.34, wrong:.32, denied:.24, slots_full:.25,
  bin_full:.32, slot_new:.31, pick:.22, step:.24, flop:.34, pop:.33, click:.28,
  puff:.30, ink:.36, squeak:.24, gull:.28, horn:.44, rope_creak:.36, rope_snap:.60,
  chain:.37, net_thud:.82, wave_hit:.62, thunder:.59, giant_groan:.43, giant_splash:.74,
  sonar:.29, button:.20, win:.39, glass_tap:.23,
};
const kinds=['fish','octo','shell','squid','flat','star','shrimp','jelly','puffer','eel','turtle','big','junk','glass','tin'];
const weight={big:.77,flat:.9,turtle:.87,shrimp:1.26,star:1.14,octo:.91,jelly:1.09};
const bank = new Map(), curve = new Float32Array(4097), safety = new Float32Array(4097);
const trim = new Map();
let ready;
function prepare() {
  if (!ready) ready = new Promise(resolve => {
    const it = build(), queue=new MessageChannel();
    queue.port1.onmessage=slice;
    function slice() {
      const until = performance.now() + CFG.slice;
      do {
        if (it.next().done) {
          queue.port1.close(); queue.port2.close();
          return resolve();
        }
      } while (performance.now() < until);
      queue.port2.postMessage(0);
    }
    slice();
  });
  return ready;
}
function* build() {
  const rand = mulberry32(CFG.seed);
  for (let i=0; i<curve.length; i++) {
    const z=i/2048-1;
    curve[i] = .83*Math.tanh(z*3/.83);
    safety[i] = clamp(z,-CFG.ceiling,CFG.ceiling);
  }
  let x;
  function begin(sec) { x = new Float32Array(Math.ceil(sec * SR)); }
  function* finish(key, loop = false) {
    let peak = 1e-6, dc = 0, rain = 0;
    for (let i=0; i<x.length; i++) {
      // Приглушить постоянное шипение дождя над голосами животных.
      if (key==='loop_rain') x[i]=rain+=.48*(x[i]-rain);
      dc += .011 * (x[i]-dc);
      x[i] = (x[i]-dc) * Math.min(1, i/24, (x.length-i-1)/360);
      peak = Math.max(peak, Math.abs(x[i]));
      if (i%8192 === 8191) yield;
    }
    const cut = loop ? SR/4 : 0;
    const b = new AudioBuffer({ length:x.length-cut, sampleRate:SR, numberOfChannels:1 });
    const data = b.getChannelData(0);
    let energy=0;
    for (let i=0; i<data.length; i++) {
      const u = cut && clamp(i/cut);
      data[i] = (i<cut ? x[i]*u + x[data.length+i]*(1-u) : x[i])/peak;
      energy+=data[i]*data[i];
      if (i%8192 === 8191) yield;
    }
    // Короткий щелчок и протяжный голос при том же пике различаются по громкости.
    if (key.startsWith('grab_')) trim.set(key,clamp((.010*SR/energy)**.36,.54,1.43));
    bank.set(key,b);
    yield;
  }
  function* layer(t,d,fn) {
    const start = Math.round(t*SR), n = Math.round(d*SR);
    for (let i=0; i<n && start+i<x.length; i++) {
      x[start+i] += fn(i/SR,i/n)*Math.min(1,i/18,(n-i)/130);
      if (i%2048 === 2047) yield;
    }
  }
  function* tone(t,d,f,g,v,fall=4,attack=.002) {
    let p=0;
    yield* layer(t,d,(s,u)=>{
      p += TAU/SR*(g+(f-g)*(1-u)**3);
      return v*Math.min(1,s/attack)*Math.exp(-u*fall)*(Math.sin(p)+.22*Math.sin(2*p));
    });
  }
  function* hiss(t,d,lo,hi,v,fall=4,attack=.002) {
    let a=0,b=0;
    const l=1-Math.exp(-TAU*lo/SR), h=1-Math.exp(-TAU*hi/SR);
    yield* layer(t,d,(s,u)=>{
      const m=rand()*2-1;
      a+=(m-a)*l; b+=(m-b)*h;
      return (b-a)*v*Math.min(1,s/attack)*Math.exp(-u*fall);
    });
  }
  // Шероховатый язычок, натянутый трос или голос. Медленный формантный сдвиг,
  // отдельно атака, вибрато и непериодическое трение.
  function* voice(t,d,f,g,v,partials,wobble=.01,speed=5,rasp=.02,attack=.045) {
    let p=0, r=0;
    yield* layer(t,d,(s,u)=>{
      r += .052*(rand()*2-1-r);
      const w=Math.sin(TAU*s*speed);
      p += TAU/SR*(f+(g-f)*u)*(1+wobble*w+rasp*r);
      let a=0;
      for (let j=0;j<partials.length;j++) a+=partials[j]*Math.sin(p*(j+1));
      return a*v*(1+.07*w+rasp*r)*Math.min(1,s/attack,(1-u)*3.7);
    });
  }
  function* bell(t,f,v,d=.68) {
    yield* tone(t,d,f,f,v,4,.005);
    yield* tone(t,d,.997*f,.997*f,.22*v,3,.008);
    yield* tone(t,d*.42,f*3.97,f*3.97,.23*v,5);
    yield* tone(t,d*.25,f*5.31,f*5.31,.08*v,5);
    yield* hiss(t,.04,460,2600,.17*v);
  }
  function* deck(t,v=1,k=1) {
    yield* tone(t,.19,280*k,103*k,v*.85,5);
    yield* tone(t,.33,188*k,178*k,v*.5);
    yield* tone(t,.23,313*k,309*k,v*.26);
    yield* hiss(t,.10,170,1740,v*1.6);
  }
  function* drops(t,d,n,v) {
    for (let i=0;i<n;i++) {
      const u=rand(), a=v*(1-u*.8)*(.3+rand()*.7), f=350+rand()**2*1330;
      yield* tone(t+d*u,.024+rand()*.05,f,f*(1.17+rand()*.72),a);
      yield* hiss(t+d*u,.024,1400,5400,a*.6);
    }
  }
  function* pop(t,f,v) {
    yield* tone(t,.065,f*.52,f*1.6,v,3);
    yield* hiss(t,.025,740,4200,v*.83);
  }
  function* snap(t,v,f=810) {
    yield* hiss(t,.038,630,5900,v*1.8);
    yield* tone(t,.052,f,f*.9,v);
    yield* tone(t,.037,f*2.32,f*2.32,v*.48);
  }
  function* wet(t,v,k=1) {
    yield* hiss(t,.104,170,2450,1.34*v);
    yield* tone(t,.117,445*k,134*k,.71*v,4.5);
    yield* hiss(t+.012,.082,1600,5600,.7*v);
    yield* drops(t+.012,.072,8,.35*v);
  }
  function* squeal(t,d,f,v) {
    yield* voice(t,d,f,f*1.46,v,[1,.43,.18],.075,13,.4,.017);
    yield* hiss(t,d,700,3900,.7*v,1,.031);
  }
  function* grip(kind,i) {
    const k=.82+rand()*.38, t=.034+rand()*.038;
    const hard=['shell','glass','turtle','junk','tin'].includes(kind);
    begin(kind==='big'?.57:.38);
    yield* wet(0,hard?.36:.87,k);
    // Влажная перчатка стягивается в ладони.
    yield* hiss(.01,.17,240,1550,.91,2.4,.046);
    yield* tone(.016,.099,179*k,395*k,.32,1.9,.038);
    switch (kind) {
      case 'octo':
        yield* tone(.016,.15,112,372*k,.63,2,.037);
        for (let j=0;j<3+i%3;j++) yield* pop(t+j*.037,230+rand()*480,.86-j*.106);
        break;
      case 'shell': case 'shrimp':
        yield* snap(.002,1.1,k*(kind==='shell'?603:1210));
        yield* snap(t+.023,.7,1080*k);
        yield* snap(t+.041,.51,1490*k);
        break;
      case 'jelly': case 'star':
        yield* voice(t,.27,319*k,154*k,.76,[1,.24],.26,16,.07,.009);
        yield* pop(.108,438*k,.48);
        if (kind==='star') yield* snap(.012,.43);
        break;
      case 'puffer':
        yield* squeal(t,.096,622*k,.39);
        yield* hiss(t+.064,.22,480,4500,1.23,3,.028);
        break;
      case 'squid':
        yield* tone(t,.16,202,773*k,.61,2,.028);
        yield* hiss(t,.14,410,3300,1.6,2,.076);
        yield* drops(t+.059,.12,18,.29);
        break;
      case 'eel':
        yield* voice(t,.23,510*k,201*k,.5,[1,.39,.2],.14,9,.48);
        yield* wet(t+.119,.59);
        break;
      case 'big':
        yield* deck(.005,1.2,.82);
        yield* voice(.035,.46,132*k,83*k,.52,[.65,1,.68,.26],.03,8,.31);
        break;
      case 'turtle':
        yield* deck(0,.82,1.51);
        yield* snap(t,.67,490*k);
        break;
      case 'glass': case 'tin':
        yield* snap(.004,.63);
        yield* bell(.012,kind==='glass'?869*k:481*k,.69,.34);
        yield* tone(t,.27,kind==='glass'?1332:765,kind==='glass'?1332:686,.31);
        break;
      case 'junk':
        yield* deck(0,.61);
        yield* squeal(t,.19,247*k,.57);
        break;
      case 'flat':
        yield* wet(.026,.9,.72);
        yield* hiss(t,.19,180,3250,1.07,3,.02);
        break;
      default:
        yield* squeal(t,.063+.052*rand(),346*k,.32);
        yield* pop(t+.043,311*k,.41);
    }
    yield* finish('grab_'+kind+i);
  }
  function* water(i) {
    begin(.77);
    const k=.8+.36*rand();
    yield* wet(0,1.1,k);
    yield* tone(.006,.22,226*k,79*k,.84);
    yield* hiss(.006,.36,185,3050,1.76,4,.029);
    yield* tone(.032,.15,124*k,421*k,.45,3,.014);
    yield* drops(.034,.18,25,.31);
    yield* hiss(.067,.51,690,4600,.91,5,.051);
    yield* drops(.14,.55,22,.20);
    yield* finish('splash'+i);
  }
  function* instrument(name) {
    const d={bell:1.04,bass:.69,reed:1.27,harp:.86,boot:.30,brush:.21,drone:4.7,chop:.285}[name];
    begin(d);
    if (name==='bell') yield* bell(0,220,1,d);
    if (name==='boot') { yield* deck(0,1,.87); yield* snap(.021,.17,522); }
    if (name==='brush') { yield* hiss(0,d,830,4600,1,4,.024); yield* snap(.016,.24); }
    if (name==='bass') {
      for (let j=1;j<=6;j++) yield* tone(0,d,113*j,110*j,1/j,4+j*.79,.004);
      yield* hiss(0,.083,180,1600,.83);
    }
    if (name==='drone') {
      yield* voice(0,d,110,110,.76,[.53,.81,.38,.16],.003,.8,.03,.24);
      yield* voice(.07,d-.07,165.1,164.7,.64,[1,.33],.003,1.7,.015,.29);
    }
    if (name==='reed'||name==='harp'||name==='chop') {
      const harp=name==='harp', a=harp?.071:name==='chop'?.023:.108;
      yield* voice(0,d,harp?214:220,220,1,harp?[1,.19,.61,.13,.29,.12,.08]:[1,.61,.34,.22,.21,.115,.07,.06],harp?.021:.005,5.6,.044,a);
      if (!harp) yield* voice(.013,d-.013,221.7,221.2,.56,[1,.36,.19,.13],.003,4,.032,a);
      yield* hiss(0,d,620,3400,harp?.24:.12,1.7,a);
      yield* snap(.002,.063,620);
    }
    yield* finish(name);
  }
  function* event(name) {
    const length={horn:3.3,rope_creak:1.55,rope_snap:1.53,net_thud:1.96,wave_hit:2.55,thunder:3.31,
      giant_splash:3.2,giant_groan:2.45,gull:1.06,sonar:1.9,bin_full:1.32,slot_new:1,win:1.93};
    begin(length[name]||.55);
    switch(name) {
      case 'throw':
        yield* hiss(0,.19,164,1880,1.4,1.6,.083);
        yield* tone(.026,.16,347,148,.22,1.8,.051);
        yield* drops(.063,.093,5,.12);
        break;
      case 'flop':
        yield* wet(0,.77,1.5); yield* wet(.075,.48,.93); break;
      case 'slap':
        yield* wet(.003,1.2); yield* deck(0,.83); break;
      case 'pop': yield* pop(0,395,1); break;
      case 'click': yield* snap(0,1); yield* snap(.029,.69,1235); break;
      case 'puff':
        yield* hiss(0,.39,270,4400,1,2.2,.056); yield* tone(.03,.24,221,497,.19,2,.056); break;
      case 'ink':
        yield* hiss(0,.31,550,4500,1.4,4,.015); yield* drops(.035,.31,53,.42); yield* wet(.108,.71); break;
      case 'squeak': yield* squeal(0,.135,520,1); break;
      case 'step': yield* deck(0,1,.85); yield* hiss(.067,.18,450,1800,.9); break;
      case 'chain':
        for(let i=0;i<6;i++) {
          const t=i*.044, f=525+rand()*380;
          yield* snap(t,.67,f); yield* tone(t,.24,f*1.72,f*1.72,.59);
        }
        break;
      case 'gull':
        for(const [t,d,f,g] of [[0,.23,723,1225],[.22,.31,1230,649],[.69,.13,829,603],[.849,.16,931,621]]) {
          yield* voice(t,d,f,g,.78,[1,.48,.32,.13],.033,24,.25,.033);
          yield* hiss(t,d,880,3300,.46,1,.015);
        }
        break;
      case 'horn':
        for (const [t,v] of [[0,1],[.46,.21],[1.02,.12],[1.61,.062]]) {
          yield* voice(t,1.54,107,110,v,[.68,1,.52,.34,.17,.13],.007,3,.038,.12);
          yield* voice(t+.049,1.43,163,165.2,v*.69,[.86,.68,.38,.16],.005,4,.028,.14);
          yield* hiss(t,1.5,160,1690,v*.36,1,.09);
        }
        break;
      case 'rope_creak':
        yield* voice(0,1.54,186,487,.38,[1,.58,.34,.14],.09,13,.83,1.24);
        for(let i=0;i<29;i++) {
          const u=i/29;
          yield* snap(1.48*(1-(1-u)**1.5),.09+.33*u,257+u*521);
        }
        break;
      case 'rope_snap':
        yield* hiss(0,.136,450,6000,2.7,6);
        yield* tone(.002,.103,1540,119,.94,5);
        yield* deck(.018,1.28);
        for(const f of [96,196,263,422,977]) yield* tone(.032,1.46,f*1.04,f,.73*(192/(f+105)),5);
        yield* snap(.13,.5,532);
        break;
      case 'net_thud':
        yield* wet(0,1.77,.76); yield* deck(.006,2.68,.95);
        yield* tone(.009,1.83,91,67,1.66,6);
        yield* tone(.018,1.47,179,164,1.23,5);
        yield* hiss(.01,1.49,80,2240,4.6,5,.04);
        for(let i=0;i<100;i++) {
          const u=rand()**1.5;
          yield* wet(.034+u*1.19,(1-u*.83)*(.35+rand()*.63),.64+rand());
        }
        break;
      case 'wave_hit': case 'giant_splash': {
        const giant=name==='giant_splash';
        yield* deck(.012,1.63,.88);
        yield* hiss(0,2.42,49,537,6,3,.08);
        yield* hiss(.041,2.26,220,3230,2.95,4,.185);
        yield* hiss(.21,2.1,770,5410,1.31,4,.31);
        yield* drops(.12,2.15,143,.51);
        if (giant) {
          yield* tone(.05,.87,181,64,1.51);
          yield* hiss(.56,2.62,125,1550,3.8,4,.12);
          yield* drops(.73,2.38,88,.43);
        }
        break;
      }
      case 'thunder':
        yield* hiss(0,.37,235,3700,1.72,6);
        for(let i=0;i<9;i++) {
          const t=.029+i*i*.023;
          yield* hiss(t,1.49,39,429-i*24,5.7-i*.49,4,.018+i*.009);
          yield* tone(t,.89,97+rand()*91,62,1.13-i*.086);
        }
        break;
      case 'giant_groan':
        yield* voice(0,.88,76,121,1,[.72,.93,1,.39,.18],.025,4,.13,.23);
        yield* voice(.71,1.61,122,82,1,[.76,1,.86,.27,.12],.021,3,.12,.19);
        yield* hiss(.16,2.26,95,990,.89,1,.35);
        yield* drops(1.57,.79,15,.24);
        break;
      case 'sonar':
        for(let j=0;j<4;j++) yield* tone(j*.345,.84,888,880,.4**j,6,.009);
        break;
      case 'button': case 'pick': case 'glass_tap':
        yield* snap(0,.49,596);
        yield* bell(.003,name==='glass_tap'?880:name==='button'?370:554,1,name==='glass_tap'?.54:.17);
        break;
      case 'wrong': case 'denied': case 'slots_full':
        yield* tone(0,.158,389,295,.81);
        yield* tone(.103,.246,294,186,.81);
        if (name==='wrong') yield* wet(.139,1.22);
        if (name==='slots_full') yield* deck(.128,.6,1.28);
        break;
      case 'win': case 'slot_new': case 'bin_full': {
        const notes=name==='win'?[0,7,9,16,14,19,24]:name==='slot_new'?[12,16,21]:[4,7,12,16,19];
        // Звон в той же тональности, что и бак.
        for (let j=0;j<notes.length;j++) yield* bell(.112*j,220*ratio(notes[j]),1-j*.06,j===notes.length-1?1.12:.45);
        break;
      }
    }
    yield* finish(name);
  }
  function* ambience(name) {
    const d={sea:10.7,wind:7.3,rain:5.63,creak:4.9,winch:3.72,deckwater:6.11,squirm:7.06,slide:4.71}[name];
    begin(d);
    switch(name) {
      case 'sea':
        yield* hiss(0,d,48,327,2.4,0);
        for (const t of [.14,3.8,7.97]) {
          yield* hiss(t,3.82,91,970,1.77,2.3,1.13);
          yield* hiss(t+.63,2.93,491,3340,1.03,2,1.15);
        }
        break;
      case 'rain':
        yield* hiss(0,d,910,6200,.85,0);
        for(let i=0;i<580;i++) yield* hiss(rand()*d,.014,600,4900,.37+.68*rand());
        yield* drops(0,d,69,.31);
        break;
      case 'wind':
        yield* hiss(0,d,218,1560,1.51,0);
        yield* hiss(.87,d-1,145,730,2.93,1,2.4);
        yield* voice(.71,4.7,314,418,.081,[1,.29],.047,.62,.65,1.77);
        break;
      case 'creak':
        for (const t of [0,.45,1.91,3.33,4.02]) {
          const f=125+rand()*120;
          yield* voice(t,.82,f,f*.78,.41,[1,.54,.27,.15],.064,17,.67,.26);
          yield* tone(t+.21,.81,f*3.1,f*3.05,.26,4,.034);
          for(let i=0;i<13;i++) yield* snap(t+.18+i*.033,.13+rand()*.16,f+rand()*277);
        }
        break;
      case 'winch':
        yield* voice(0,d,56,56,.48,[.81,1,.43,.85,.39,.61,.13],.009,11,.17);
        yield* hiss(0,d,86,890,1.05,0);
        for(let i=0;i<d*17;i++) {
          yield* snap(i/17,i%4?.27:.62,506+rand()*119);
          yield* tone(i/17,.118,196,85,.84);
        }
        break;
      case 'deckwater':
        yield* hiss(0,d,225,2490,1,0);
        for(let i=0;i<19;i++) yield* drops(rand()*d,.44,21,.24);
        break;
      case 'slide':
        yield* hiss(0,d,110,1200,1.94,0);
        yield* hiss(0,d,750,4500,.6,0);
        for(let i=0;i<53;i++) yield* wet(rand()*d,.38,.53+rand()*.51);
        break;
      case 'squirm':
        yield* hiss(0,d,160,1690,.57,0);
        for(let i=0;i<106;i++) {
          const t=rand()*d;
          yield* wet(t,.21+rand()*.54,.64+rand());
          if(i%6===0) yield* pop(t+.068,217+rand()*374,.29);
        }
        break;
    }
    yield* finish('loop_'+name,true);
  }
  // Сначала по одному экземпляру для быстрого старта, потом разложить варианты.
  yield* event('button');
  for(const name of ['bell','bass','reed','harp','drone','chop','brush','boot']) yield* instrument(name);
  for(const name of ['sonar','horn','chain','gull']) yield* event(name);
  yield* grip('fish',0);
  yield* water(0);
  for(const name in gain) if (!bank.has(name) && name!=='grab' && name!=='splash') yield* event(name);
  for(const name in flows) yield* ambience(name);
  for(let i=0;i<CFG.variants;i++) {
    if (i) yield* water(i);
    for(const kind of kinds) if(i || kind!=='fish') yield* grip(kind,i);
  }
}

// «Три узла», ля мажор. Восьмые, с небольшим запаздыванием слабой.
// Точки в партии — воздух между движениями мехов. Интервалы в полутонах от A3.
const lines=[
  [4,null,7,9,null,7,2,null],  [0,null,null,null,null,null,2,4],
  [9,null,7,null,4,2,null,4],  [7,null,null,null,null,null,null,null],
  [12,null,null,9,7,null,4,7], [9,null,4,null,2,null,null,null],
  [2,4,7,null,null,4,2,null],  [0,null,null,null,null,null,null,null],
  [null,4,2,null,7,null,4,null],[9,null,null,12,null,9,null,null],
  [14,null,12,9,null,null,7,4],[2,null,null,null,7,null,null,null],
  [null,null,4,7,9,null,12,null],[7,null,null,4,null,null,2,null],
  [4,null,2,null,null,7,9,7],  [4,null,null,null,null,null,null,null],
];
const changes=[
  [0,0,5,-5,-3,5,-5,0], [0,-3,5,-5,5,0,-5,0],
  [-3,5,0,-5,-3,0,-5,0],[0,0,5,0,-3,5,-5,0],
];
function arrange(state,q,emit) {
  const k=q%4, bar=Math.floor(q/4), b=bar%8;
  if (state==='off') return;
  if (state==='title') {
    if (!(q%8)) emit('drone',0,.49);
    if (bar%16<6 || bar%16===9 || bar%16===11 || bar%16===12) {
      const n=lines[bar%16][k*2];
      if(n!==null) emit('reed',n,.63,0,-.17);
      if(k===0 && b%2===0) emit('reed',-5,.24,.046,.16);
    }
    return;
  }
  if (state==='cinema') {
    // К 13-й секунде трос натянут. Чайке и удару отдана пауза до 16,7 с.
    if(q===0 || q===8) emit('drone',-2,.67);
    if(q<22) {
      if(q>5) {
        const rise=[0,2,3,7][Math.floor((q-6)/4)];
        emit('bass',rise,.48+.025*q);
        emit('boot',0,.34+.024*q);
        if(q>11) emit('chop',rise+7,.31+.014*q,.51,.19);
        if(q>15) emit('brush',3,.59,.56,-.22);
        if(q>18) emit('bell',rise+12,.58,.73);
      }
    } else if (q===29) {
      emit('reed',0,.52); emit('reed',7,.38,.09); emit('bass',0,.7);
    } else if(q===31 || q===33) emit('harp',q===31?4:2,.49);
    return;
  }
  if (state==='win') {
    if(q>9) return;
    if(q%2===0) emit('bass',[0,5,-3,-5,0][q/2],.91);
    if(q<8) {
      emit('reed',[4,7,9,12,9,4,2,7][q],.67);
      emit('bell',[7,9,12,16,12,9,7,14][q],.48,.54,.24);
      emit('boot',0,.52);
    } else if(q===8) {
      for(const [i,n] of [0,4,7,12].entries()) emit('reed',n,.47,i*.046);
      emit('bell',12,.7,.25);
    }
    return;
  }

  // 64 такта. В каждом новом круге меняются ответы, октавы и солист.
  const hot=state==='play_hot', cycle=Math.floor(bar/64), section=Math.floor(bar/8)%8;
  const root=changes[(section+cycle)%4][b], bare=section===3 || section===7;
  const rest=bare && (b<4 || !hot);
  const pulse=k%2===0;
  if(pulse || hot || section===5) emit('boot',k===0?0:1,pulse?.69:.36,0,-.06);
  if(!pulse && (!rest || b%2)) emit('brush',k,.40,.036,.21);
  if(rest) return;
  if(pulse) emit('bass',root+(k===2 && b%3?7:0),k===0?.88:.67);
  if((hot || section===2 || section===6) && !pulse) {
    emit('chop',root,.30,.034,-.24);
    emit('chop',root+7,.26,.055,-.15);
  }
  if(hot && k===3) emit('bass',changes[(section+cycle)%4][(b+1)%8]-1,.47,.54);
  const line=lines[b+8*((section+cycle)%2)];
  const solo=['reed','bell','harp','bell','harp','reed','bell','harp'][(section+cycle)%8];
  for(let i=0;i<2;i++) {
    const n=line[k*2+i], delay=i?.554:0;
    if(n===null) {
      if((hot || section===5) && i && k%2 && b%2) emit('bell',k===1?9:7,.35,delay,.27);
    } else if(hot || b!==7 || k===0) {
      const key=i && solo==='reed'?'chop':solo;
      emit(key,n+(key==='bell' && cycle%2?12:0),i?.41:.565,delay,solo==='harp'?.18:-.14);
      if(hot && !i && pulse) emit('bell',n+12,.34,.026,.29);
    }
  }
}

export function createSound(offline = null) {
  const loaded=prepare(), rand=mulberry32(CFG.seed+1);
  const levels={}, loops={}, voices=[], recent={};
  for(const key of ['splash',...kinds.map(k=>'grab_'+k)]) recent[key]={i:0,n:0,step:1};
  let ctx, master, muted=false, ducked=0, state='off', wanted='off', next=0, q=0, clock=0;
  const now=()=>offline ? clock : ctx.currentTime;
  function volume() {
    if (ctx) master.gain.setTargetAtTime(muted ? 0 : (1-.84*ducked)/3,now(),.016);
  }
  function prune(t) {
    for (let i=voices.length-1;i>=0;i--) if (voices[i].end<=t) voices.splice(i,1);
  }
  function fade(o,t) {
    o.g.gain.cancelScheduledValues(t);
    o.g.gain.setTargetAtTime(0,t,.006);
    o.src.stop(t+.045);
  }
  function start(key, v, rate=1, pan=0, at=now(), track=false, loop=false) {
    const b=bank.get(key);
    if (!b || v<=0) return;
    const t=now();
    prune(t);
    if (voices.length>=CFG.voices-reserve && !loop) {
      let min=v, victim=-1;
      for (let i=0;i<voices.length;i++) {
        const o=voices[i], weight=o.v*clamp((o.end-t)/(o.end-o.at));
        if (weight<min) { victim=i; min=weight; }
      }
      if (victim<0) return;
      fade(voices.splice(victim,1)[0],t);
    }
    const src=ctx.createBufferSource(), g=ctx.createGain();
    src.buffer=b; src.playbackRate.value=rate; src.loop=loop;
    src.connect(g); g.gain.value=loop?0:v;
    if (pan && ctx.createStereoPanner) {
      const p=ctx.createStereoPanner();
      p.pan.value=clamp(pan,-1,1); g.connect(p); p.connect(master);
    } else g.connect(master);
    src.start(at);
    const o={src,g,at,v,end:at+b.duration/rate,track};
    if (track && (key==='reed'||key==='harp') && state.startsWith('play')) {
      // Ослабляем мехи перед следующей атакой, сохраняя легато в титрах.
      g.gain.setTargetAtTime(0,at+beat*.76,.066);
    }
    if (!loop) voices.push(o);
    return o;
  }
  function variant(key) {
    const bag=recent[key];
    if (!bag) return 'grab_fish0';
    // Нечётный шаг обходит все восемь, с новым порядком в следующей восьмёрке.
    if (!(bag.n++%CFG.variants)) bag.step=1+2*Math.floor(rand()*4);
    const i=bag.i=(bag.i+bag.step)%CFG.variants;
    return bank.has(key+i)?key+i:key+0;
  }
  function play(name,{v=1,pitch=0,pan=0,kind='fish'}={}) {
    if (!ctx || muted || !Object.hasOwn(gain,name) || v<=0) return;
    const t=now();
    if (name==='slap' && t-recent.slap<.024) return;
    if (name==='slap') recent.slap=t;
    const size=Object.hasOwn(weight,kind)?weight[kind]:1;
    let key=name, rate=.935+rand()*.13;
    if (name==='grab') {
      key=variant('grab_'+kind);
      if (!bank.has(key)) key='grab_fish0';
    } else if (name==='splash') {
      key=variant(name);
      // main.js передаёт уже выбранный интервал пентатоники в полутонах.
      const n=clamp(pitch,0,28);
      start('bell',(.24-.003*n)*v,ratio(n),pan,t+.032);
      rate*=size;
    } else if (name==='slap'||name==='flop') {
      rate*=size;
      if (['glass','shell','junk','tin','turtle'].includes(kind)) start(variant('grab_'+kind),.21*v,.93,pan,t+.012);
    } else if (name==='step' && kind==='wet') start('slap',.16*v,1.23,pan,t+.019);
    else if (['button','pick','bin_full','slot_new','win','horn','sonar'].includes(name)) rate=1;
    start(key,gain[name]*(trim.get(key)||1)*clamp(v,0,1.5),rate,pan,t);
  }
  function flow(name,level) {
    if (Object.hasOwn(flows,name)) levels[name]=clamp(level);
  }
  // dt передаёт игра. Источник времени здесь — сам аудиоконтекст.
  function update(dt) {
    if (!ctx) return;
    const t=now();
    prune(t);
    for (const name in levels) {
      const v=levels[name], key='loop_'+name;
      if (v && !loops[name] && bank.has(key)) {
        const pan={creak:-.28,winch:.21,wind:-.17,rain:.11,squirm:.13};
        loops[name]=start(key,1,1,pan[name]||0,t,false,true);
      }
      const o=loops[name];
      if (!o) continue;
      if (!v && t>o.sleep) {
        o.src.stop(t);
        delete loops[name];
        continue;
      }
      if (o.level===v) continue;
      o.sleep=v?Infinity:t+.72;
      o.level=v;
      o.g.gain.setTargetAtTime(flows[name]*v,t,.08);
      if (name==='winch') o.src.playbackRate.setTargetAtTime(.74+.32*v,t,.15);
    }
    if (!bank.has('boot') || (state==='off' && wanted==='off')) { next=t; return; }
    if (next<t-.08) {
      // Длинный кадр не должен растягивать кино или сдвигать сетку долей.
      const missed=Math.ceil((t-next-.08)/beat);
      q+=missed;
      next+=missed*beat;
    }
    while (next<t+CFG.ahead) {
      if (wanted!==state) {
        if (!(state.startsWith('play') && wanted.startsWith('play'))) {
          for (const o of voices) if (o.track && o.end>next) { fade(o,next); o.end=next+.045; }
          q=0;
        }
        state=wanted;
      }
      const at=Math.max(t,next);
      arrange(state,q++,(key,n,v,delay=0,pan=0)=>start(key,v*CFG.score,ratio(n),pan,at+delay*beat,true));
      next+=beat;
    }
  }
  function resume() {
    if (!document.hidden && ctx.state!=='running' && ctx.state!=='closed') ctx.resume().catch(()=>{});
  }
  function unlock() {
    if (ctx) { if (!offline) resume(); return; }
    const AC=globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC && !offline) return;
    ctx=offline || new AC();
    master=ctx.createGain();
    const limiter=ctx.createWaveShaper(), hp=ctx.createBiquadFilter();
    hp.type='highpass'; hp.frequency.value=50;
    limiter.curve=curve;
    // На сильно несимметричных волнах насыщение само создаёт постоянную составляющую.
    const dc=ctx.createBiquadFilter(), ceiling=ctx.createWaveShaper();
    dc.type='highpass'; dc.frequency.value=18;
    ceiling.curve=safety;
    master.connect(hp); hp.connect(limiter); limiter.connect(dc);
    dc.connect(ceiling); ceiling.connect(ctx.destination);
    master.gain.value=muted?0:(1-.84*ducked)/3;
    if (!offline) {
      resume();
      const prime=ctx.createBufferSource();
      prime.buffer=ctx.createBuffer(1,1,ctx.sampleRate);
      prime.connect(master); prime.start();
      document.addEventListener('visibilitychange',()=>{
        if (document.hidden) ctx.suspend().catch(()=>{});
        else resume();
      });
      window.addEventListener('pageshow',resume);
      // На сенсорном Safari разрешение иногда приходит лишь в конце жеста.
      window.addEventListener('pointerup',resume,true);
      ctx.onstatechange=()=>{ if (ctx.state==='interrupted') resume(); };
      setInterval(update,50);
    }
    update();
  }
  return {
    unlock, play, flow, update, ready:loaded,
    setMuted(b) { muted=!!b; volume(); }, get muted() { return muted; },
    duck(k) { ducked=clamp(k); volume(); },
    music(s) { if (['off','title','cinema','play','play_hot','win'].includes(s)) wanted=s; },
    get voices() { return voices.length+Object.keys(loops).length; },
    ...(offline && { advance(t) { clock=t; update(); } }),
  };
}
