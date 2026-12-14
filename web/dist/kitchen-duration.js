((root)=>{
  "use strict";
  const artifact=typeof module==="object"?require("./kitchen-model.js"):root.KitchenArtifact;
  function explain(menu,{quantity,pending,staff,stations},recipe){
    if(!recipe||![quantity,pending,staff,stations].every(Number.isInteger)||quantity<1||quantity>9||pending<0||staff<1||stations<1)
      throw Error("메뉴, 수량, 대기 주문, 담당 직원과 장비 수를 확인하세요.");
    const capacity=recipe.res==="burner"?stations:Math.min(staff,stations);
    const q=quantity-1,pressure=Math.min(6,pending/capacity);
    const soup=Number(menu==="soup"),side=Number(menu==="side");
    const factors={quantity:q,soup,side,pressure,pressure_sq:pressure**2,batch_load:q*pressure,
      side_load:side*pressure,soup_batch:soup*q,side_batch:side*q};
    const baseline=recipe.base+recipe.extra*q;
    const terms=artifact.features.map((key,i)=>({key,minutes:artifact.coefficients[i]*factors[key]}));
    const raw=terms.reduce((sum,term)=>sum+term.minutes,baseline+artifact.intercept);
    return {baseline,intercept:artifact.intercept,terms,raw,minutes:Math.max(1,Math.ceil(raw))};
  }
  const api={explain,version:artifact.version,evaluation:artifact.evaluation};
  if(typeof module==="object")module.exports=api;else root.KitchenDuration=api;
})(globalThis);
