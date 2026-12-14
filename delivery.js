((root)=>{
  "use strict";
  const K=typeof module==="object"?require("./engine.js"):root.Kitchen;
  const E=typeof module==="object"?require("./eta.js"):root.DeliveryETA;
  const DAY=Date.parse("2026-12-04T00:00:00+09:00");
  const stamp=n=>new Date(DAY+n*60000).toISOString();
  const routeDefault=()=>({km:2.5,traffic:1,rain:0,stops:0});
  function validateRoute(s,route){
    if(!route||route.km<0.1||route.km>50)throw Error("배달 거리는 0.1~50km 범위로 입력하세요.");
    E.predict(route,stamp(s.now));
  }
  function estimate(route,pickup){
    const minutes=E.predict(route,stamp(pickup));
    return {pickup,minutes,arrival:pickup+Math.ceil(minutes),version:E.version};
  }
  function quote(s,o,p=K.plan(s)){
    if(o.channel!=="delivery")return null;
    if(o.handoff!==null)return o.eta;
    if(!o.route)return null;
    return estimate(o.route,Math.max(s.now,K.summary(s,o,p).shown));
  }
  function routeUpdate(s,o,route){
    if(o.channel!=="delivery"||o.handoff!==null)throw Error("픽업 전 배달 주문만 변경할 수 있습니다.");
    validateRoute(s,route);
    o.route={...route};
  }
  function pickupQuote(s,o){
    return o.route&&o.channel==="delivery"?estimate(o.route,s.now):null;
  }
  function setArrival(s,o,minutes){
    if(!o||o.channel!=="delivery"||o.delivered!==null)throw Error("진행 중인 배달 주문만 도착 시간을 바꿀 수 있습니다.");
    if(minutes!==null&&(!Number.isInteger(minutes)||minutes<1||minutes>180))throw Error("배달 도착은 1~180분으로 입력하세요.");
    o.arrivalOverride=minutes===null?null:s.now+minutes;
  }
  const api={stamp,routeDefault,validateRoute,quote,routeUpdate,pickupQuote,setArrival};
  if(typeof module==="object")module.exports=api;else root.KitchenDelivery=api;
})(globalThis);
