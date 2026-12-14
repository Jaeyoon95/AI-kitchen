/* Stable POS interface for the browser and Node tests. Feature logic lives in the files below. */
((root)=>{
  "use strict";
  const node=typeof module==="object";
  const O=node?require("./orders.js"):root.KitchenOrders;
  const D=node?require("./delivery.js"):root.KitchenDelivery;
  const R=node?require("./records.js"):root.KitchenRecords;
  const Demo=node?require("./demo.js"):root.KitchenDemo;
  const api={...O,quote:D.quote,routeUpdate:D.routeUpdate,routeDefault:D.routeDefault,setArrival:D.setArrival,stamp:D.stamp,...R,...Demo};
  if(node)module.exports=api;else root.POS=api;
})(globalThis);
