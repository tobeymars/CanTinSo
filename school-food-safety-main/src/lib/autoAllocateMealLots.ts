/** FEFO suggestions for step-one inspection. This function never posts stock movements. */
export type MealLot = {itemId:string;ingredientId:string;lotCode:string;unit:string;quantityAvailable:number;expiresAt:string|null;receivedAt:string;status:string}
export type MealNeed = {ingredientId:string;name:string;unit:string;required:number}
export type MealLotSuggestion = {itemId:string;ingredientId:string;quantity:number;unit:string}
export type AllocationResult = {rows:MealLotSuggestion[];issues:string[]}

export function autoAllocateMealLots(needs:MealNeed[],lots:MealLot[],serviceDate:string,today:string):AllocationResult {
  const rows:MealLotSuggestion[]=[]
  const issues:string[]=[]
  for(const need of needs){
    if(!Number.isFinite(need.required)||need.required<=0){issues.push('Chưa có định lượng hợp lệ cho '+need.name+'.');continue}
    let remaining=need.required
    const candidates=lots.filter(lot=>lot.ingredientId===need.ingredientId&&lot.unit===need.unit&&lot.status==='AVAILABLE'&&Number.isFinite(lot.quantityAvailable)&&lot.quantityAvailable>0&&(!lot.expiresAt||(lot.expiresAt>=serviceDate&&lot.expiresAt>=today))&&lot.receivedAt.slice(0,10)<=serviceDate)
      .sort((a,b)=>(a.expiresAt??'9999-12-31').localeCompare(b.expiresAt??'9999-12-31')||a.receivedAt.localeCompare(b.receivedAt)||a.lotCode.localeCompare(b.lotCode))
    for(const lot of candidates){
      if(remaining<=0.000000001)break
      const quantity=Math.min(remaining,lot.quantityAvailable)
      if(quantity>0){rows.push({itemId:lot.itemId,ingredientId:need.ingredientId,quantity,unit:need.unit});remaining=Math.max(0,remaining-quantity)}
    }
    if(remaining>0.000000001)issues.push('Thiếu '+need.name+': '+Number(remaining.toFixed(6)).toLocaleString('vi-VN')+' '+need.unit+'.')
  }
  if(rows.length>100)issues.push('Danh sách vượt 100 lô cho một phiếu kiểm thực. Hãy kiểm tra và phân chia nghiệp vụ theo quy định.')
  return {rows,issues}
}
