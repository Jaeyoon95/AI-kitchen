((root)=>{
  "use strict";
  const {stamp}=typeof module==="object"?require("./delivery.js"):root.KitchenDelivery;
  function labels(s){
    return [ "picked_up_at,delivered_at,distance_km,traffic_index,rain,stops_before_dropoff,snow",
      ...s.orders.filter(o=>o.channel==="delivery"&&o.delivered!==null&&o.route&&o.eta).map(o=>[
        stamp(o.handoff),stamp(o.delivered),o.route.km,o.route.traffic,o.route.rain,o.route.stops,o.route.snow??0
      ].join(","))].join("\n")+"\n";
  }
  const api={labels};
  if(typeof module==="object")module.exports=api;else root.KitchenRecords=api;
})(globalThis);
