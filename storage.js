((root)=>{
  "use strict";
  const K=typeof module==="object"?require("./engine.js"):root.Kitchen;
  const P=typeof module==="object"?require("./pos.js"):root.POS;
  // Keep existing keys and the serialized shape for existing POS browsers.
  const KEY="ai-kitchen-pos-v2",LEGACY="ai-kitchen-shift-lab-v1";
  function storedRush(value){
    if(!value||!["ticks","received","submitted","waiting"].every(key=>Number.isSafeInteger(value[key])&&value[key]>=0)||
      value.received!==value.submitted+value.waiting||!Array.isArray(value.lastIds)||!value.lastIds.every(Number.isSafeInteger))return P.newRush();
    return {ticks:value.ticks,received:value.received,submitted:value.submitted,waiting:value.waiting,lastIds:value.lastIds.slice(-5)};
  }
  function load(getStorage){
    for(const key of [KEY,LEGACY]){
      try{
        const x=JSON.parse(getStorage().getItem(key));
        if(x?.state?.orders){
          const state=P.migrate(x.state);
          K.dropPrepSteps(state);
          K.splitPortions(state);
          K.plan(state);
          K.assignStations(state);
          return {state,policy:x.policy==="fifo"?"fifo":"pickup",
            operator:K.workers(state).includes(x.operator)?x.operator:"all",boardStyle:x.boardStyle==="list"?"list":"cards",
            rush:storedRush(x.rush),aiMode:x.aiMode===true,voice:x.voice===true,ticketsFolded:x.ticketsFolded===true};
        }
      }catch{}
    }
    return {state:P.seed(true),policy:"pickup",operator:"all",boardStyle:"cards",rush:P.newRush(),aiMode:false,voice:false,ticketsFolded:false};
  }
  function save(getStorage,state,policy,{operator="all",boardStyle="cards",rush=P.newRush(),aiMode=false,voice=false,ticketsFolded=false}={}){
    try{getStorage().setItem(KEY,JSON.stringify({state,policy,operator,boardStyle,rush,aiMode,voice,ticketsFolded}));return true;}catch{return false;}
  }
  const api={load,save};
  if(typeof module==="object")module.exports=api;else root.KitchenStorage=api;
})(globalThis);
