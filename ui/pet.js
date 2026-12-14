((root)=>{
"use strict";
// The AI pet: a small helper in the corner of AI mode. It watches the plan every store minute
// and speaks up only when something needs a person: a 완료 that was probably forgotten, an
// order about to miss its promise, food waiting to be handed over, or more orders than the
// burners can take. Each message comes with the one or two taps that deal with it.
// Everything here is rules over the kitchen plan and the learned times; no outside AI service.
const UI=root.KitchenUI;
const {K,P,esc}=UI;
const PET_NAME="AI 도우미";
// Minutes past the predicted end before asking whether 완료 was forgotten.
const FORGOT_MIN=3;
// Minutes food may wait, ready, before the pet reminds staff to hand it over.
const HANDOFF_WAIT=6;
// A delivery order taken now would be ready this many minutes from now or later: too busy.
const OVERLOAD_MIN=40;
// Minutes staff can choose to stop taking delivery orders when it gets too busy.
const PAUSE_CHOICES=[5,10,15,20,30,45,60],PAUSE_MINUTES=10;

const where=t=>t.res==="burner"?"화구 "+(t.station??""):t.res==="wave"?"전자레인지":"포장대";
const handTo=o=>o.channel==="hall"?"테이블 "+o.table+"번 서빙":o.channel==="takeout"?"포장 손님 전달":"기사님께 전달";

// Every message the pet has right now, most important first. owner: a decision for the owner
// (stop delivery, a new promise, which order first), kept off the kitchen strip and gathered
// behind 사장님 확인; the rest is kitchen work (a 완료 or a hand-over that was missed). snoozed: key -> store minute
// until which the staff asked it to stay quiet about that message.
function advice(s,plan,policy,snoozed={}){
  const out=[];
  for(const o of s.orders){
    if(o.handoff!==null||o.tasks.every(t=>t.finished!==null))continue;
    const sum=K.summary(s,o,plan);
    if(sum.late<=0)continue;
    // Moving it up only helps while some of its cooking has not started.
    const canRush=!o.priority&&o.tasks.some(t=>t.res!=="bench"&&t.started===null);
    const next=Math.max(o.promise,P.promiseFor(s.now,sum.ready));
    out.push({key:"late-"+o.id,level:3,weight:sum.late,mood:"worry",owner:true,
      say:"#"+o.id+" 주문("+UI.menuNames(o)+")이 약속 "+K.clock(o.promise)+"보다 "+sum.late+"분 늦어질 것 같아요. "+
        (canRush?"이 주문을 먼저 할까요, 아니면 손님께 새 시간을 알릴까요?":
          o.priority&&o.tasks.some(t=>t.res!=="bench"&&t.started===null)?"맨 앞으로 옮겼지만 화구가 비어야 시작할 수 있어요. 손님께 새 시간을 알려 주세요.":
          "이미 조리 중이라 앞당기긴 어려워요. 손님께 새 시간을 알려 주세요."),
      voice:o.id+"번 주문이 늦어질 것 같아요",
      actions:[canRush&&["먼저 하기","petPriority",o.id],["약속 "+K.clock(next)+"로 안내","petExtend",o.id]].filter(Boolean)});
  }
  for(const t of K.all(s)){
    if(t.started===null||t.finished!==null)continue;
    const over=s.now-(t.started+K.taskDuration(s,t));
    if(over<FORGOT_MIN)continue;
    const o=K.findOrder(s,t.order);
    // A missed 완료 makes every prediction after it wrong. The late card on the AI screen asks
    // it (조리 완료 / 아까 끝났어요), so onCard keeps it out of the strip; it is still spoken.
    out.push({key:"forgot-"+t.id,level:4,weight:over,mood:"worry",onCard:true,
      say:where(t)+" #"+o.id+" "+(UI.taskName(o,t)??t.label)+", 예상보다 "+over+"분 지났어요. 다 됐는데 완료 누르는 걸 잊으셨나요?",
      voice:where(t)+" 완료 확인해 주세요",
      actions:[["아까 끝났어요","petLateTap",t.id],["아직 하는 중","petSnooze","forgot-"+t.id]]});
  }
  for(const o of s.orders){
    if(P.phase(o)!=="ready")continue;
    const wait=s.now-Math.max(...o.tasks.map(t=>t.finished));
    if(wait<HANDOFF_WAIT)continue;
    out.push({key:"handoff-"+o.id,level:2,mood:"worry",
      say:"#"+o.id+" 준비 끝난 지 "+wait+"분이에요. "+handTo(o)+" 됐나요?",voice:o.id+"번 "+handTo(o)+" 확인해 주세요",
      actions:[[o.channel==="hall"?"서빙했어요":"전달했어요","handoff",o.id],["아직이에요","petSnooze","handoff-"+o.id]]});
  }
  const wait=P.deliveryWait(s,policy);
  if(P.deliveryPaused(s)){
    out.push({key:"paused",level:1,mood:"busy",owner:true,
      say:"배달 주문을 잠시 멈춰 뒀어요 · "+(s.pause.until-s.now)+"분 남음"+(s.pause.blocked?" · 그동안 "+s.pause.blocked+"건 안 받음":"")+
        ". 지금 받으면 준비까지 "+wait+"분이에요.",
      actions:[["지금 다시 받기","petResume",""]]});
  }else if(wait>=OVERLOAD_MIN){
    out.push({key:"overload",level:2,mood:"busy",owner:true,
      say:"주문이 몰리고 있어요. 지금 배달 주문을 받으면 준비까지 "+wait+"분 걸려요. 배달앱 준비시간을 "+wait+"분으로 올리거나, 배달 주문을 잠시 멈출까요?",
      voice:"주문이 몰리고 있어요",pause:true,
      actions:[["배달 주문 멈추기","petPause",""],["괜찮아요","petSnooze","overload"]]});
  }
  // Most important kind first; among late orders, the latest first.
  return out.filter(x=>!(snoozed[x.key]>s.now)).sort((a,b)=>b.level-a.level||(b.weight??0)-(a.weight??0));
}
// With nothing to fix, the pet says what comes next.
function calm(s){
  const running=K.all(s).filter(t=>t.started!==null&&t.finished===null&&t.res!=="bench")
    .map(t=>({t,end:t.started+K.taskDuration(s,t)})).sort((a,b)=>a.end-b.end);
  if(!running.length)return s.orders.some(o=>o.handoff===null)?"계획대로 가고 있어요.":"주문을 기다리고 있어요. 들어오면 바로 배정할게요.";
  const {t,end}=running[0],o=K.findOrder(s,t.order),left=end-s.now;
  return "계획대로 잘 가고 있어요. 다음은 "+where(t)+" #"+o.id+" "+(UI.taskName(o,t)??t.label)+(left>0?", "+left+"분 뒤 완료예요.":", 지금 완료예요.");
}

// The pet's face: a rice cake in 떡볶이 sauce. mood: calm, busy, worry.
function face(mood){
  const mouth=mood==="worry"?'<path d="M25 41q7-4 14 0" stroke="#3a1d14" stroke-width="2.6" fill="none" stroke-linecap="round"/>':
    mood==="busy"?'<ellipse cx="32" cy="41" rx="4" ry="3.2" fill="#3a1d14"/>':
    '<path d="M25 39q7 6 14 0" stroke="#3a1d14" stroke-width="2.6" fill="none" stroke-linecap="round"/>';
  return '<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="8" y="12" width="48" height="42" rx="20" fill="#f6efe6" stroke="#d9472b" stroke-width="3"/>'+
    '<path d="M10 22q22-14 44 0" stroke="#d9472b" stroke-width="5" fill="none" stroke-linecap="round"/>'+
    '<circle cx="23" cy="31" r="3.4" fill="#3a1d14"/><circle cx="41" cy="31" r="3.4" fill="#3a1d14"/>'+
    '<circle cx="17" cy="38" r="3.4" fill="#f3a38f" opacity=".75"/><circle cx="47" cy="38" r="3.4" fill="#f3a38f" opacity=".75"/>'+mouth+
    (mood==="worry"?'<path d="M50 14q3 5 0 8q-3-3 0-8z" fill="#7cc4ef"/>':'')+'</svg>';
}
const action=([text,act,v],first)=>'<button type="button" class="btn '+(first?"primary":"subtle")+' pet-act" data-do="'+act+'" data-v="'+esc(String(v))+'">'+esc(text)+'</button>';
// How long to stop delivery orders: staff pick it before tapping 배달 주문 멈추기.
const pauseControl=minutes=>'<label class="pet-pause">멈출 시간 <select id="pet-pause-min" aria-label="배달 주문을 멈출 시간">'+
  PAUSE_CHOICES.map(n=>'<option value="'+n+'"'+(n===minutes?' selected':'')+'>'+n+'분</option>').join("")+'</select></label>';
// The pet is a fixed-height strip above the AI screens, never floating over the work cards:
// face · the last exchange and the most important kitchen message · its buttons, 사장님 확인
// and the voice toggle. It keeps the same height whether it talks or not, so cards never move.
// tips: kitchen messages for the strip. owner: decisions for the owner, listed in a panel that
// opens only when someone taps 사장님 확인 (ownerOpen) and stays open while they decide.
// open=false: folded to the face and a count; it opens again by itself for a new message.
function ownerPanel(owner,pauseMinutes){
  const item=x=>'<li class="pet-item '+x.mood+'"><p class="pet-item-say">'+esc(x.say)+'</p>'+(x.pause?pauseControl(pauseMinutes):'')+
    '<div class="pet-actions">'+x.actions.map((a,i)=>action(a,i===0)).join("")+'</div></li>';
  return '<section class="pet-tray" id="pet-tray" aria-labelledby="pet-tray-title"><div class="pet-tray-head"><h2 id="pet-tray-title">사장님이 정할 일 '+owner.length+'건</h2>'+
    '<button type="button" class="btn subtle" data-do="petOwner" data-v="">닫기</button></div>'+
    (owner.length?'<ol class="pet-items">'+owner.map(item).join("")+'</ol>':'<p class="pet-tray-empty">지금 정할 일이 없어요.</p>')+
    '<p class="pet-tray-note">늦어질 주문을 앞당길지, 약속을 미룰지, 배달을 멈출지는 AI가 정하지 않아요.</p></section>';
}
UI.pet=({s,tips,owner=[],log,voice,open,ownerOpen=false,pauseMinutes=PAUSE_MINUTES})=>{
  const top=tips[0],mood=top?.mood??"calm";
  const faceBtn='<button type="button" class="pet-face '+mood+(top?" talk":"")+'" data-do="petOpen" aria-label="'+PET_NAME+' '+(open?"접기":"열기")+'" aria-expanded="'+open+'">'+face(mood)+
    (tips.length&&!open?'<b class="pet-count">'+tips.length+'</b>':'')+'</button>';
  const voiceBtn='<button type="button" class="pet-voice" data-do="petVoice" aria-pressed="'+voice+'">'+(voice?"🔊 음성 켬":"🔈 음성 끔")+'</button>';
  const ownerBtn=owner.length||ownerOpen?'<button type="button" class="pet-owner'+(owner.some(x=>x.mood==="worry")?" worry":"")+'" data-do="petOwner" data-v="" aria-expanded="'+ownerOpen+'" aria-controls="pet-tray">사장님 확인 <b>'+owner.length+'</b></button>':'';
  const tray=ownerOpen?ownerPanel(owner,pauseMinutes):'';
  if(!open)return '<div class="pet-strip folded '+mood+'">'+faceBtn+'<p class="pet-folded"><b>'+PET_NAME+'</b> 접어 뒀어요'+
    (tips.length?' · 할 말 '+tips.length+'개 · 얼굴을 누르면 열려요':'')+'</p><div class="pet-side">'+ownerBtn+voiceBtn+'</div></div>'+tray;
  const said=log.slice(-2).map(x=>'<p class="pet-line from-'+x.who+'">'+esc(x.text)+'</p>').join("");
  return '<div class="pet-strip '+mood+'">'+faceBtn+'<div class="pet-bubble" role="status">'+
    '<div class="pet-log"><b class="pet-name">'+PET_NAME+'</b>'+said+'</div>'+
    '<p class="pet-say">'+esc(top?top.say:calm(s))+'</p>'+
    (tips.length>1?'<p class="pet-more">그다음 할 말 '+(tips.length-1)+'개 · '+esc(tips[1].say.split(/[.?]/)[0])+'…</p>':'')+
    '</div><div class="pet-side">'+
    (top?'<div class="pet-actions">'+top.actions.map((a,i)=>action(a,i===0)).join("")+'</div>':'')+ownerBtn+voiceBtn+'</div></div>'+tray;
};
UI.petAdvice=advice;

// Spoken announcements: each due job and each new pet message once. Kitchen staff do not
// watch the screen, so the next step is said out loud (browser speech, Korean voice).
function events(s,plan,tips){
  const out=[];
  for(const t of K.all(s)){
    const o=K.findOrder(s,t.order);
    if(t.started!==null&&t.finished===null&&t.res!=="bench"&&t.started+K.taskDuration(s,t)<=s.now)
      out.push(["done-"+t.id,where(t)+", "+(UI.taskName(o,t)??t.label).replace(/ \d+\/\d+$/,"")+" 완료"]);
    else if(t.started===null&&t.res==="wave"&&plan.timeline[t.id]?.start===s.now)out.push(["start-"+t.id,"전자레인지에 사이드 넣으세요"]);
    else if(t.started!==null&&t.finished===null&&t.res==="bench")out.push(["pack-"+t.id,o.channel==="hall"?"테이블 "+o.table+"번 상차림":o.id+"번 포장하세요"]);
  }
  for(const o of s.orders)if(P.phase(o)==="ready")out.push(["ready-"+o.id,o.id+"번 "+handTo(o)]);
  for(const tip of tips)if(tip.voice)out.push(["tip-"+tip.key,tip.voice]);
  return out;
}
UI.createPetVoice=()=>{
  const heard=new Set();
  const synth=root.speechSynthesis,Utter=root.SpeechSynthesisUtterance;
  let audio=null;
  function beep(){
    try{
      const Ctx=root.AudioContext??root.webkitAudioContext;if(!Ctx)return;
      audio??=new Ctx();
      const osc=audio.createOscillator(),gain=audio.createGain();
      osc.frequency.value=880;gain.gain.setValueAtTime(.12,audio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.25);
      osc.connect(gain).connect(audio.destination);osc.start();osc.stop(audio.currentTime+.25);
    }catch{}
  }
  function say(text){
    if(!synth||!Utter)return;
    const u=new Utter(text);u.lang="ko-KR";u.rate=1.05;synth.speak(u);
  }
  return {
    say,
    // Mark what is due now as already heard, so turning the voice on does not read a backlog.
    reset(s,plan,tips){heard.clear();for(const [key] of events(s,plan,tips))heard.add(key);},
    announce(s,plan,tips,on){
      const fresh=events(s,plan,tips).filter(([key])=>!heard.has(key));
      for(const [key] of fresh)heard.add(key);
      if(!on||!fresh.length)return [];
      beep();
      const lines=fresh.slice(0,3).map(([,text])=>text);
      if(fresh.length>3)lines.push("그 밖에 "+(fresh.length-3)+"건 더 있어요");
      lines.forEach(say);
      return lines;
    }
  };
};
UI.PET={NAME:PET_NAME,FORGOT_MIN,HANDOFF_WAIT,OVERLOAD_MIN,PAUSE_MINUTES,PAUSE_CHOICES};
})(globalThis);
