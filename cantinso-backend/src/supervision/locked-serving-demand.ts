/** Frozen parent choices are the sole authoritative source of servings
 * after a meal has been locked. Legacy plannedServings is deliberately not
 * used: new menu revisions store zero there.
 */
export type FrozenMealItem={revisionItemId:string;servings:number};
export type FrozenIngredient={ingredientId:string;name:string;unitCode:string;quantity:number};
export type LockedMealDemand={
  locked:boolean;
  servings:number;
  items:FrozenMealItem[];
  ingredients:FrozenIngredient[];
};
export function lockedMealDemand(lock: {snapshot:unknown}|null|undefined):LockedMealDemand {
  if(!lock)return {locked:false,servings:0,items:[],ingredients:[]};
  const value=lock.snapshot;
  if(!value||typeof value!=='object'||Array.isArray(value))
    return {locked:true,servings:0,items:[],ingredients:[]};
  const data=value as Record<string,unknown>;
  const rows=Array.isArray(data.items)?data.items:[];
  const items:FrozenMealItem[]=rows.flatMap((row:unknown)=>{
    if(!row||typeof row!=='object'||Array.isArray(row))return [];
    const item=row as Record<string,unknown>;
    const count=Number(item.servings);
    return typeof item.revisionItemId==='string'&&Number.isSafeInteger(count)&&count>=0
      ?[{revisionItemId:item.revisionItemId,servings:count}]:[];
  });
  // A snapshot counts each choice once, across all age-group revisions.
  // Prefer its immutable headline count, with a fallback for older snapshots.
  const stated=Number(data.totalSelected);
  const servings=Number.isSafeInteger(stated)&&stated>=0
    ?stated:items.reduce((total,item)=>total+item.servings,0);
  const ingredients:FrozenIngredient[]=(Array.isArray(data.ingredients)?data.ingredients:[])
    .flatMap((row:unknown)=>{
      if(!row||typeof row!=='object'||Array.isArray(row))return [];
      const item=row as Record<string,unknown>;
      const quantity=Number(item.quantity);
      if(typeof item.ingredientId!=='string'||typeof item.unitCode!=='string'||
        !Number.isFinite(quantity)||quantity<0)return [];
      return [{ingredientId:item.ingredientId,name:typeof item.name==='string'?item.name:'',
        unitCode:item.unitCode,quantity}];
    });
  return {locked:true,servings,items,ingredients};
}
