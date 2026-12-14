/* Inference only. Coefficients are trained offline. */
((root)=>{
  "use strict";
  const artifact=typeof module==="object"?require("./eta-model.js"):root.ETAArtifact;
  function explain(route, stamp) {
    const {km,traffic,rain,snow=0,stops}=route??{};
    if(!Number.isFinite(km)||km<=0||![0,1,2].includes(traffic)||![0,1].includes(rain)||![0,1].includes(snow)||rain+snow>1||!Number.isInteger(stops)||stops<0||stops>20)
      throw Error("거리, 교통, 강수, 경유 정보를 확인하세요.");
    if(typeof stamp!=="string"||!/(?:Z|[+-]\d\d:\d\d)$/.test(stamp)||!Number.isFinite(Date.parse(stamp))) throw Error("픽업 시각이 올바르지 않습니다.");
    const kst=new Date(Date.parse(stamp)+9*3600000);
    const peak=Number([11,12,17,18,19,20].includes(kst.getUTCHours())),weekend=Number([0,6].includes(kst.getUTCDay()));
    const factors={distance_km:km,traffic_index:traffic,rain,snow,stops_before_dropoff:stops,peak,weekend,
      distance_traffic:km*traffic,traffic_peak:traffic*peak,distance_rain:km*rain,distance_snow:km*snow,distance_sq:km**2};
    const terms=artifact.features.map((key,i)=>({key,minutes:artifact.coefficients[i]*factors[key]}));
    const raw=terms.reduce((sum,term)=>sum+term.minutes,artifact.intercept);
    return {factors,intercept:artifact.intercept,terms,raw,minutes:Math.round(100*Math.max(1,raw))/100};
  }
  const predict=(route,stamp)=>explain(route,stamp).minutes;
  const api={predict,explain,source:artifact.source,version:artifact.version,evaluation:artifact.evaluation};
  if(typeof module==="object") module.exports=api;else root.DeliveryETA=api;
})(globalThis);
