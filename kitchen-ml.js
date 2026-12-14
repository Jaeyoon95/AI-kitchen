/* Cooking-completion model. Inference only: coefficients come from kitchen_ml/train.py,
   trained on simulated peaks (not real store data). */
((root)=>{
  "use strict";
  const K=typeof module==="object"?require("./engine.js"):root.Kitchen;
  const artifact=typeof module==="object"?require("./kitchen-ml-model.js"):root.KitchenMLArtifact;
  const NAMES={sched:"화구 배치 계산",tteok:"떡볶이 수",soup:"어묵탕 수",side:"사이드 수",queueBurner:"화구 대기 메뉴",
    activeBurner:"조리 중인 화구",queueWave:"전자레인지 대기",burners:"화구 수",waves:"전자레인지 수",cooks:"조리 직원",
    packers:"포장 직원",recent10:"최근 10분 주문"};
  // Same as derive() in kitchen_ml/train.py.
  function derive(x){
    const burnersPerCook=x.burners/x.cooks,over=Math.max(0,burnersPerCook-2);
    return {...x,burnersPerCook,over,schedOver:x.sched*over,queuePerBurner:x.queueBurner/x.burners,
      queueOver:x.queueBurner*over,activePerCook:x.activeBurner/x.cooks,sched2:x.sched**2/100};
  }
  // Whole minutes, rounded up, like the training script.
  function explain(x){
    const f=derive(x);
    const terms=artifact.features.map((key,i)=>({key,minutes:artifact.coefficients[i]*f[key]}));
    const raw=terms.reduce((sum,term)=>sum+term.minutes,artifact.intercept);
    return {terms,raw,minutes:Math.max(1,Math.ceil(raw))};
  }
  const inRange=x=>Object.entries(artifact.ranges).every(([key,[low,high]])=>x[key]>=low&&x[key]<=high);
  // What was known when order o came in, as in the simulation: the kitchen without o, o's menus,
  // the settings, and sched = minutes from now until the plan has o's food done.
  function inputs(s,o,sched){
    const others=K.all(s).filter(t=>t.order!==o.id);
    return {sched,tteok:o.items.tteok??0,soup:o.items.soup??0,side:o.items.side??0,
      queueBurner:others.filter(t=>t.res==="burner"&&t.started===null).length,
      activeBurner:others.filter(t=>t.res==="burner"&&t.started!==null&&t.finished===null).length,
      queueWave:others.filter(t=>t.res==="wave"&&t.finished===null).length,
      burners:s.cap.burner,waves:s.cap.wave,cooks:s.staff?.cook??1,packers:s.staff?.pack??1,
      recent10:s.orders.filter(x=>x.id!==o.id&&x.accepted>s.now-10).length};
  }
  // Minutes from now until o's food is done. The model may only add time to the plan: the rest
  // of the app (late warnings, 사장님 확인) still reads the plan, so a promise shorter than the
  // plan would show up as late at once. Outside the settings it was trained on, the plan's own
  // minutes are kept (used=false).
  function predict(s,o,sched){
    const x=inputs(s,o,sched);
    if(!inRange(x))return {used:false,sched,model:null,minutes:sched,inputs:x};
    const model=explain(x).minutes;
    return {used:true,sched,model,minutes:Math.max(sched,model),inputs:x};
  }
  const api={predict,explain,inputs,derive,inRange,NAMES,version:artifact.version,source:artifact.source,
    evaluation:artifact.evaluation,ranges:artifact.ranges,fixture:artifact.fixture};
  if(typeof module==="object")module.exports=api;else root.KitchenML=api;
})(globalThis);
