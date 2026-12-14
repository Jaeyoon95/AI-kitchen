(()=>{
"use strict";
const UI=window.KitchenUI,Store=window.KitchenStorage;
const {K,P,$,svg,esc,btn,readRoute}=UI;
const V=$("#view"),M=$("#modal"),N=$("#nav"),T=$("#toast"),time=$("#time"),rushToggle=$("#rush-toggle");
const aiToggle=$("#ai-toggle");
$("#brandIcon").innerHTML=svg("brand");
const NAV={board:["주문 보드","board"],kitchen:["주방 배치","stove"],hall:["홀 테이블","hall"],delivery:["배달 관리","truck"],models:["시간 예측","model"],history:["완료 내역","hist"],settings:["설정","gear"]};
const storage=()=>localStorage;
let {state:s,policy,operator,boardStyle,rush,aiMode,voice,ticketsFolded}=Store.load(storage);
let view=aiMode?"ai":"board",filter="all",focusStage="",renderedView,toastTimer,openAction=null;
let previousView="board",aiActivity="주문 대기열을 확인했습니다.";
let modelTab="delivery";
const modelCases={};
let rushTimer=null;
const context=()=>({s,policy,filter,focusStage,operator,boardStyle,rush,running:rushTimer!==null,modelTab,modelCases,aiActivity,aiMode,ticketsFolded});
const {newOrder,changeCart,toggleChannel,submitOrder}=UI.createOrderEntry({modal:M,popup});
const showDetail=UI.createOrderDetail({modal:M,popup});
const detail=(id,options)=>showDetail(context(),id,options);
const toast=msg=>{T.textContent=msg;clearTimeout(toastTimer);toastTimer=setTimeout(()=>T.textContent="",4200);};
const save=()=>Store.save(storage,s,policy,{operator,boardStyle,rush,aiMode,voice,ticketsFolded});
// AI pet (ui/pet.js). petLog is the short conversation shown in its bubble; petSnooze holds
// messages staff asked it to hold back (key -> store minute); petFolded holds the messages
// that were showing when staff folded it, so only a new one opens it again.
const PetBox=$("#pet"),petVoice=UI.createPetVoice();
// petOwnerOpen: the 사장님 확인 panel is open (only by a tap; it never opens by itself).
let petOwnerOpen=false,petLog=[],petSnooze={},petOpen=true,petFolded=new Set(),petHtml="",petSpoken=[],petPauseMinutes=UI.PET.PAUSE_MINUTES;
const talk=(staff,pet)=>{if(staff)petLog.push({who:"staff",text:staff});petLog.push({who:"pet",text:pet});petLog=petLog.slice(-6);};
const shownTips=tips=>tips.filter(t=>!t.onCard&&!t.owner);
function renderPet(background){
  if(!aiMode){if(petHtml){PetBox.innerHTML="";petHtml="";}PetBox.hidden=true;return;}
  PetBox.hidden=false;
  // Every message is spoken. The strip leaves out what a work card already asks (onCard) and
  // the owner's decisions, which wait behind 사장님 확인.
  const p=K.plan(s,policy),all=UI.petAdvice(s,p,policy,petSnooze),tips=shownTips(all),owner=all.filter(t=>t.owner);
  petSpoken=petVoice.announce(s,p,all,voice);
  if(!petOpen&&tips.some(t=>t.level>=2&&!petFolded.has(t.key)))petOpen=true;
  // Do not swap the buttons out from under a finger or the keyboard.
  if(background&&(PetBox.matches?.(":hover")||PetBox.contains?.(document.activeElement)))return;
  const html=UI.pet({s,tips,owner,log:petLog,voice,open:petOpen,ownerOpen:petOwnerOpen,pauseMinutes:petPauseMinutes});
  if(html!==petHtml){PetBox.innerHTML=html;petHtml=html;}
}
function commit(msg){const saved=save();render();if(msg||!saved)toast(saved?msg:(msg?msg+" ":"")+"브라우저에 저장하지 못했습니다.");}
// AI mode starts burners and packing for the staff. A side is not: staff tap 조리 시작 when they
// put it in the microwave, so its 3 minutes count from then.
// With AI mode off nothing starts by itself: staff tap 시작 and 완료 on every task.
const autoStart=t=>t.res!=="wave";
function dispatchCooking(){
  if(!aiMode)return 0;
  const count=K.startAvailable(s,policy,autoStart);
  if(count)aiActivity="AI가 작업 "+count+"건을 배정했습니다.";
  return count;
}
function render(background=false){
  if(renderedView!==view){
    N.innerHTML=Object.entries(NAV).map(([k,[name,i]])=>'<button type="button" class="nav-btn" data-do="nav" data-v="'+k+'" aria-label="'+name+'" '+(k===view?'aria-current="page"':'')+'>'+svg(i)+'<span>'+name+'</span></button>').join("");
    renderedView=view;
  }
  time.textContent=K.clock(s.now);
  aiToggle.textContent=aiMode?"AI 모드 끄기":"AI 모드 켜기";
  aiToggle.setAttribute?.("aria-pressed",String(aiMode));
  document.body?.classList.toggle("ai-mode",aiMode);
  renderPet(background);
  const running=rushTimer!==null;
  rushToggle.textContent=running?"피크타임 중지":"피크타임 시작";
  rushToggle.dataset.live=String(running);
  rushToggle.setAttribute?.("aria-pressed",String(running));
  const focused=document.activeElement;
  if(background&&view==="settings"){
    $("#resource-usage",V).textContent=UI.resourceUsage(s);
    return;
  }
  if(background&&view==="models")return;
  const action=focused?.closest?.("#view [data-do]")?.dataset;
  const operatorFocused=focused?.id==="operator";
  const scroll=Object.fromEntries([...V.querySelectorAll("[data-scroll-key]")].map(el=>[el.dataset.scrollKey,el.scrollTop]));
  const p=K.plan(s,policy);
  const html=UI[view](context(),p);
  if(background&&view==="board"&&operatorFocused){
    // Keep the native dropdown mounted while it has focus.
    const next=document.createElement("div");
    next.innerHTML=html;
    for(const selector of [".rush-bar",".kpis",".orders-workspace",".work-section"]){
      const updated=next.querySelectorAll(selector);
      [...V.querySelectorAll(selector)].forEach((el,i)=>{if(updated[i])el.replaceWith(updated[i]);});
    }
  }else if(view==="ai"&&UI.patchAI(V,html)){
    // Updated in place; buttons that did not change stay the same elements.
  }else{
    V.innerHTML=html;
    if(operatorFocused)$("#operator")?.focus({preventScroll:true});
  }
  for(const el of V.querySelectorAll("[data-scroll-key]"))el.scrollTop=scroll[el.dataset.scrollKey]??0;
  if(action)[...V.querySelectorAll("[data-do]")].find(el=>el.dataset.do===action.do&&el.dataset.v===action.v)?.focus({preventScroll:true});
}
function stopRush(){
  if(rushTimer===null)return;
  clearInterval(rushTimer);
  rushTimer=null;
}
function focusPage(){
  window.scrollTo?.(0,0);
  $("#content").focus({preventScroll:true});
}
function advanceRush(minutes=1){
  try{
    const received=rush.received,asked=requestIds();
    let assigned=0;
    for(let i=0;i<minutes;i++){
      P.stepRush(s,rush,{operator,policy,confirmInStore:true,accept:aiMode});
      assigned+=dispatchCooking();
      if(s.pause&&!P.deliveryPaused(s)){
        const blocked=s.pause.blocked;P.resumeDelivery(s);
        talk(null,"멈춘 시간이 끝나서 배달 주문을 다시 받아요."+(blocked?" 멈춘 동안 "+blocked+"건을 받지 않았어요.":"")+" 배달앱도 다시 열어 주세요.");
      }
    }
    if(aiMode&&rush.received>received)aiActivity="주문 "+(rush.received-received)+"건 자동 수락"+(assigned?" · 작업 "+assigned+"건 배정":"");
    const arrived=requestIds().filter(id=>!asked.includes(id)).length;
    if(!save())toast("브라우저에 저장하지 못했습니다.");
    else if(arrived)toast("새 주문 요청 "+arrived+"건 · 주문 보드에서 수락하세요.");
    render(true);
  }catch(err){
    stopRush();
    render();
    toast(err.message);
  }
}
const requestIds=()=>(s.requests??[]).map(r=>r.id);
// AI mode takes every waiting request into the kitchen by itself.
function acceptWaiting(){
  const accepted=P.acceptAll(s,policy);
  if(accepted.length)aiActivity="주문 요청 "+accepted.length+"건을 자동 수락했습니다.";
  return accepted.length;
}
function toggleRush(){
  if(rushTimer!==null){
    stopRush();
    commit("피크타임을 중지했어요.");
    return;
  }
  if(!rush.received){P.stepRush(s,rush,{initial:true,accept:aiMode});if(aiMode)aiActivity="새 주문을 자동 수락했습니다.";}
  dispatchCooking();
  rushTimer=setInterval(advanceRush,P.RUSH_TICK_MS);
  commit("피크타임을 시작했어요.");
}
function popup(title,body){
  if(!M.open){const b=document.activeElement;openAction=b?.dataset?.do?[b.dataset.do,b.dataset.v]:null;}
  M.innerHTML='<div class="modalhead"><h2 id="modalTitle">'+esc(title)+'</h2><button type="button" class="btn icon" data-do="close" aria-label="닫기">'+svg("x")+'</button></div><div class="modalbody">'+body+'</div>';
  if(!M.open)M.showModal();else $(".modalhead button",M).focus();
}
M.addEventListener("close",()=>{if(openAction){[...document.querySelectorAll("[data-do]")].find(el=>el.dataset.do===openAction[0]&&el.dataset.v===openAction[1])?.focus();}openAction=null;});
function click(e){
  const el=e.target.closest("[data-do]");if(!el)return;
  if(view==="ai"&&["start","finish","handoff","petLateTap"].includes(el.dataset.do)&&UI.aiTapBlocked(el)){
    toast("방금 바뀐 작업이에요. 확인한 뒤 다시 눌러주세요.");
    return;
  }
  const a=el.dataset.do,v=el.dataset.v,id=Number(v),o=K.findOrder(s,id);
  const refresh=()=>{if(M.open&&M.dataset.order){
    const y=M.scrollTop,exception=$("#exception-panel",M)?.open;
    detail(Number(M.dataset.order),{exception});
    M.scrollTop=y;
  }};
  try{
  if(a==="nav"){view=v;filter="all";focusStage="";render();focusPage();}
  // AI mode: the order-ticket bar at the bottom folds down to one line and opens again.
  else if(a==="ticketsFold"){ticketsFolded=!ticketsFolded;save();render();}
  else if(a==="petOpen"){
    petOpen=!petOpen;
    if(!petOpen)petFolded=new Set(shownTips(UI.petAdvice(s,K.plan(s,policy),policy,petSnooze)).map(t=>t.key));
    render();
  }
  else if(a==="petOwner"){petOwnerOpen=!petOwnerOpen;render();}
  else if(a==="petVoice"){
    voice=!voice;
    if(voice){const p=K.plan(s,policy);petVoice.reset(s,p,UI.petAdvice(s,p,policy,petSnooze));talk(null,"음성 안내를 켰어요. 할 일이 생기면 말로 알려 드릴게요.");petVoice.say("음성 안내를 켰어요");}
    else talk(null,"음성 안내를 껐어요.");
    commit();
  }
  else if(a==="petPriority"){
    o.priority=true;dispatchCooking();
    talk("먼저 해 주세요","좋아요. #"+id+"을 맨 앞으로 옮겼어요. 화구가 비면 이 주문부터 올릴게요.");
    aiActivity="#"+id+" 주문을 먼저 하도록 바꿨습니다.";
    commit("#"+id+" 주문을 먼저 해요.");
  }
  else if(a==="petExtend"){
    const promise=P.extendPromise(s,id,policy);
    talk("새 시간으로 안내할게요","#"+id+" 약속을 "+K.clock(promise)+"로 바꿨어요. "+(o.channel==="delivery"?"배달앱 손님과 기사님께도 새 시간을 알려 주세요.":"손님께 "+K.clock(promise)+"에 준비된다고 알려 주세요."));
    commit("#"+id+" 약속을 "+K.clock(promise)+"로 바꿨어요.");
  }
  else if(a==="petLateTap"){
    K.finish(s,v,"all",false,false);dispatchCooking();
    talk("아까 끝났어요","알겠어요, 완료로 바꿨어요. 늦게 누른 기록이라 조리시간 학습에는 넣지 않을게요.");
    commit("완료로 바꿨어요.");
  }
  else if(a==="petSnooze"){
    petSnooze[v]=s.now+3;
    talk("아직이에요","알겠어요. 3분 뒤에 다시 확인할게요.");
    render();
  }
  else if(a==="petPause"){
    const minutes=Number(v)||petPauseMinutes;
    const until=P.pauseDelivery(s,minutes);
    talk("배달 "+minutes+"분 멈춰 주세요","배달 주문을 "+K.clock(until)+"까지 멈췄어요. 배달앱에서도 ‘영업 일시중지’를 "+minutes+"분으로 눌러 주세요. 홀과 포장은 계속 받아요.");
    commit("배달 주문을 "+minutes+"분 멈췄어요.");
  }
  else if(a==="petResume"){
    P.resumeDelivery(s);
    talk("다시 받을게요","배달 주문을 다시 받아요. 배달앱 준비시간은 "+P.deliveryWait(s,policy)+"분으로 맞춰 주세요.");
    commit("배달 주문을 다시 받아요.");
  }
  else if(a==="aiMode"){
    aiMode=!aiMode;petOwnerOpen=false;
    if(aiMode){
      previousView=view;
      view="ai";
      aiActivity="주문 대기열을 확인했습니다.";
      acceptWaiting();
      dispatchCooking();
    }else view=previousView;
    commit();focusPage();
  }
  else if(a==="modelTab"&&v==="delivery"){modelTab=v;render();}
  else if(a==="modelReset"){delete modelCases[modelTab];render();}
  else if(a==="learnReset"){K.forget(s);commit("조리시간 학습 기록을 지웠어요. 다시 기본값으로 예측해요.");}
  else if(a==="modelOrder"){
    const model=UI.modelContext(s,Number(M.dataset.order),v,K.plan(s,policy));
    if(!model)throw Error("이 주문의 예측 조건을 확인할 수 없습니다.");
    modelCases[model.kind]=model;modelTab=model.kind;view="models";M.close();delete M.dataset.order;
    render();focusPage();
  }
  else if(a==="filter"){filter=v;focusStage="";render();}
  else if(a==="kpi"){filter=v==="late"?"all":v;focusStage=v==="late"?"late":"";render();}
  else if(a==="boardStyle"){boardStyle=v==="list"?"list":"cards";commit();}
  else if(a==="rush"){toggleRush();}
  else if(a==="tick"){
    if(rushTimer===null){s.now+=5;dispatchCooking();commit("매장 시각이 5분 진행됐어요.");}
    else advanceRush(5);
  }
  else if(a==="new"){delete M.dataset.order;newOrder(v||(view==="hall"||filter==="hall"?"hall":filter==="takeout"?"takeout":"delivery"));}
  else if(a==="detail"){detail(id);}
  else if(a==="exception"){detail(id,{exception:true});$("#exception-panel",M)?.scrollIntoView?.({block:"nearest"});}
  else if(a==="close"){M.close();delete M.dataset.order;}
  else if(a==="table"){
    delete M.dataset.order;
    if(!P.tableOrders(s,id).length)newOrder("hall",id);
    else popup("테이블 "+id+" · 결제",UI.tableCheckout(s,id,K.plan(s,policy)));
  }
  else if(a==="payTable"){
    const paid=P.payTable(s,id);
    M.close();delete M.dataset.order;
    // In AI mode, go straight back to 지금 할 일 once no other table is waiting to pay.
    const back=aiMode&&view==="hall"&&!UI.eatingTables(s);
    if(back)view="ai";
    commit("테이블 "+id+" 결제 완료 · "+UI.money(paid)+" · 빈 자리로 바꿨어요."+(back?" AI 화면으로 돌아왔어요.":""));
    if(back)focusPage();
  }
  else if(a==="accept"){
    const accepted=P.acceptRequest(s,id,policy);
    dispatchCooking();
    commit("주문 #"+accepted.id+"을 수락했어요. 약속 "+K.clock(accepted.promise)+"로 주방에 보냈어요.");
  }
  else if(a==="requestSooner"||a==="requestLater"){
    const minutes=P.changeRequestMinutes(s,id,a==="requestSooner"?-1:1,policy);
    commit("#"+id+" 준비 목표를 "+minutes+"분으로 바꿨어요.");
  }
  else if(a==="reject"){
    P.rejectRequest(s,id);
    commit("주문 요청 #"+id+"을 거절했어요.");
  }
  else if(a==="tableNew"){delete M.dataset.order;newOrder("hall",id);}
  else if(a==="cart+"||a==="cart-"){changeCart(a,v,el);}
  else if(a==="complete"){
    K.complete(s,v,policy,aiMode?"all":operator);
    dispatchCooking();
    commit("작업을 완료했어요.");
    refresh();
  }
  else if(a==="start"||a==="finish"){
    if(a==="start"){
      K.start(s,v,policy,aiMode?"all":operator);
      if(aiMode)aiActivity="사이드 조리를 시작했습니다.";
    }
    else{
      K.finish(s,v,aiMode?"all":operator);
      if(aiMode)aiActivity="작업 완료를 기록했습니다.";
      dispatchCooking();
    }
    commit(a==="start"?"조리를 시작했어요.":"작업을 완료했어요.");
    refresh();
  }
  // 주방 배치 is the screen at the stove, shared by everyone: its buttons are not limited to the
  // worker chosen on this POS. 시작 keeps the burner or microwave that was tapped.
  else if(a==="eqStart"){
    const [id,slot]=v.split("|");
    K.start(s,id,policy,"all",Number(slot));
    commit("조리를 시작했어요.");
  }
  else if(a==="eqFinish"){
    K.finish(s,v,"all");
    if(aiMode)aiActivity="작업 완료를 기록했습니다.";
    dispatchCooking();
    commit("작업을 완료했어요.");
  }
  else if(a==="handoff"||a==="closeOrder"||a==="delivered"){
    if(!o)throw Error("주문을 찾을 수 없습니다.");
    if(a==="handoff"&&!aiMode&&operator!=="all"&&K.handoffWorker(s,o)!==operator)throw Error("이 주문의 인계를 맡은 직원만 처리할 수 있습니다.");
    P.action(s,o,a==="closeOrder"?"close":a);
    const message=a==="handoff"?(o.channel==="hall"?"서빙을 기록했어요.":o.channel==="takeout"?"손님에게 전달했어요. 포장 주문을 마쳤어요.":"기사 픽업을 기록했어요."):"주문을 완료했어요.";
    if(aiMode){aiActivity=message;dispatchCooking();}
    commit(message);refresh();
  }
  else if(a==="priority"){o.priority=!o.priority;dispatchCooking();commit(o.priority?"긴급 주문으로 표시했어요.":"긴급 표시를 해제했어요.");refresh();}
  else if(a==="auto"){o.override=null;commit("자동 준비시간으로 바꿨어요.");refresh();}
  else if(a==="autoArrival"){P.setArrival(s,o,null);commit("자동 도착 예측으로 바꿨어요.");refresh();}
  else if(a==="policy"){policy=v;dispatchCooking();commit("작업 우선순위를 변경했어요.");}
  else if(a==="export"){const url=URL.createObjectURL(new Blob([P.labels(s)],{type:"text/csv;charset=utf-8"}));const link=document.createElement("a");link.href=url;link.download="ai-kitchen-demo-delivery-log.csv";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  else if(a==="reset"){delete M.dataset.order;popup("데모 주문 초기화",'<div class="stack"><p>이 브라우저에 저장한 주문과 도착 기록, 장비 설정이 지워집니다. 데모 시작 상태로 돌아갈까요?</p><div class="options">'+btn("돌아가기","close")+btn("초기화 확인","confirmReset","","danger")+'</div></div>');}
  else if(a==="confirmReset"){stopRush();rush=P.newRush();aiMode=false;s=P.seed(true);policy="pickup";filter="all";operator="all";focusStage="";view="board";modelTab="delivery";delete modelCases.delivery;M.close();commit("데모 상태로 초기화했어요.");}
  }catch(err){const line=M.open?$(".formmsg",M):null;if(line)line.textContent=err.message;else toast(err.message);}
}
document.addEventListener("click",click);
M.addEventListener("change",toggleChannel);
document.addEventListener("change",e=>{
  // The pause length chosen in the AI helper's bubble; kept across its refreshes.
  if(e.target.id==="pet-pause-min"){const n=Number(e.target.value);if(UI.PET.PAUSE_CHOICES.includes(n))petPauseMinutes=n;return;}
  if(e.target.id!=="operator")return;
  const id=e.target.value;
  if(id==="all"||K.workers(s).includes(id)){operator=id;dispatchCooking();commit();}
});
document.addEventListener("submit",e=>{
  const f=e.target; if(!["newOrder","config","duties","routeEdit","override","arrivalOverride","modelEstimate","routeChat"].includes(f.id))return;
  e.preventDefault();const values=new FormData(f);
  try{
    if(f.id==="routeChat"){
      const form=$("#modelEstimate");
      const message=values.get("message").trim();
      const {inputs,summary}=UI.extractRoute(message,UI.modelValues("delivery",new FormData(form)));
      window.KitchenDelivery.validateRoute(s,inputs);
      const minutes=window.DeliveryETA.predict(inputs,inputs.when+"+09:00");
      const messages=[...(modelCases.delivery?.messages??[]),{message,reply:summary+" → 픽업 후 "+minutes.toFixed(1)+"분 예상"}].slice(-4);
      modelCases.delivery={inputs,messages};
      render();$("#route-message").focus({preventScroll:true});
    }else if(f.id==="modelEstimate"){
      const previous=modelCases[modelTab];
      modelCases[modelTab]={inputs:UI.modelValues(modelTab,values)};
      try{render();}catch(err){modelCases[modelTab]=previous;throw err;}
      const result=$(".model-result",V);
      result?.focus({preventScroll:true});
      result?.scrollIntoView?.({block:"nearest"});
    }else if(f.id==="newOrder"){
      const o=submitOrder(s,values,policy);
      dispatchCooking();
      M.close();filter="all";focusStage="";commit("주문 #"+o.id+"을 주방으로 보냈어요.");
    }else if(f.id==="config"){
      const get=o=>Object.fromEntries(Object.keys(o).map(k=>[k,Number(values.get(k))]));
      K.configure(s,get(s.cap),get(s.staff));
      if(operator!=="all"&&!K.workers(s).includes(operator))operator="all";
      const assigned=dispatchCooking();
      commit(assigned?"주방 자원을 저장하고 메뉴 "+assigned+"개를 화구에 배정했어요.":"주방 자원을 저장했어요.");
    }else if(f.id==="duties"){
      K.configureDuties(s,values.get("worker"),values.getAll("duty"));
      dispatchCooking();
      commit("직원 담당 업무를 저장했어요.");
    }else{
      const o=K.findOrder(s,Number(f.dataset.id));
      if(!o)throw Error("주문을 찾을 수 없습니다.");
      if(f.id==="routeEdit"){P.routeUpdate(s,o,readRoute(values));commit("배달 조건을 저장했어요.");}
      else if(f.id==="arrivalOverride"){
        P.setArrival(s,o,Number(values.get("minutes")));
        commit("이 주문의 고객 도착 시간을 적용했어요.");
      }else{
        const minutes=Number(values.get("minutes"));
        if(!Number.isInteger(minutes)||minutes<1||minutes>120||P.phase(o)==="ready"||o.handoff!==null)
          throw Error("준비 중인 주문의 시간을 1~120분으로 입력하세요.");
        o.override=s.now+minutes;
        commit("수동 준비시간을 적용했어요.");
      }
      detail(o.id,{exception:f.id!=="routeEdit"});
    }
  }catch(err){$(".formmsg",f).textContent=err.message;}
});
if(aiMode){acceptWaiting();dispatchCooking();save();}
render();
})();
