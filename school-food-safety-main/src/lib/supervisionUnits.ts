/**
 * Units offered for meal-receipt evidence. Inventory remains stored in the original lot unit.
 * Never convert between mass, volume, or count without a verified density/package factor.
 */
const unitFamilies: Record<string,{family:'mass'|'volume';factor:number}>={
  mg:{family:'mass',factor:0.001},g:{family:'mass',factor:1},
  dag:{family:'mass',factor:10},hg:{family:'mass',factor:100},
  kg:{family:'mass',factor:1000},'yến':{family:'mass',factor:10000},
  'tạ':{family:'mass',factor:100000},'tấn':{family:'mass',factor:1000000},
  ml:{family:'volume',factor:1},cl:{family:'volume',factor:10},
  dl:{family:'volume',factor:100},l:{family:'volume',factor:1000},
  'lít':{family:'volume',factor:1000},lit:{family:'volume',factor:1000},
}
const unitKey=(value:string)=>value.trim().toLocaleLowerCase('vi')
/** Only units in the same physical family are interchangeable. */
export function receiptUnitOptions(baseUnit:string):string[]{
  const family=unitFamilies[unitKey(baseUnit)]?.family
  if(family==='mass')return ['mg','g','dag','hg','kg','yến','tạ','tấn']
  if(family==='volume')return ['ml','cl','dl','lít']
  return [baseUnit]
}
function baseFactor(unit:string):number|null{
  return unitFamilies[unitKey(unit)]?.factor??null
}
function group(unit:string):'mass'|'volume'|null{
  return unitFamilies[unitKey(unit)]?.family??null
}

export function convertReceiptQuantity(quantity: number, from: string, to: string): number | null {
  if (!Number.isFinite(quantity) || quantity < 0) return null
  if (from === to) return quantity
  if (!group(from) || group(from) !== group(to)) return null
  const a = baseFactor(from), b = baseFactor(to)
  if (a === null || b === null) return null
  return Number((quantity * a / b).toPrecision(12))
}

export const formatReceiptQuantity = (value: number) =>
  value.toLocaleString('vi-VN', { maximumFractionDigits: 6 })

/** Human-friendly suggestion for warehouse and meal checks; never changes stored lot unit. */
export function preferredReceiptUnit(baseUnit: string, availableCanonical?: number): string {
  const key=baseUnit.trim().toLowerCase()
  if(key==='g' && (availableCanonical===undefined || availableCanonical>=1000))return 'kg'
  if(key==='ml' && (availableCanonical===undefined || availableCanonical>=1000))return 'lít'
  return baseUnit
}

/** Readable stock labels only: conversion is visual, canonical data is never overwritten. */
export function readableStockQuantity(quantity:number,baseUnit:string):string {
  const chosen=preferredReceiptUnit(baseUnit,quantity)
  const converted=convertReceiptQuantity(quantity,baseUnit,chosen)
  return formatReceiptQuantity(converted??quantity)+' '+(converted===null?baseUnit:chosen)
}
