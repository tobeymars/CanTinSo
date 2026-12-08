import type { StockInspection } from './lib/supplyApi'
import type { ReceiptLine } from './receipt-bulk-import'
import { MAX_RECEIPT_LINES } from './receipt-bulk-import'
import { getStoredUser } from './lib/authApi'

const PREFIX='cantinso:warehouse:purchase-draft:v1'
const VERSION=1

export type PurchaseReceiptDraft={
 version:1
 savedAt:string
 supplierId:string
 description:string
 lines:ReceiptLine[]
 inspection:StockInspection
 lotCodes:string[]
}

/** Restrict drafts to the signed-in account AND the active kitchen on this browser. */
export function receiptDraftKey(kitchenId:string,userId:string):string{
 return `${PREFIX}:${encodeURIComponent(userId)}:${encodeURIComponent(kitchenId)}`
}
export function currentReceiptDraftKey(kitchenId:string):string|null{
 const user=getStoredUser()
 return user?.id&&kitchenId?receiptDraftKey(kitchenId,user.id):null
}
export function parsePurchaseReceiptDraft(value:string|null):PurchaseReceiptDraft|null{
 if(!value)return null
 try{
  const raw=JSON.parse(value) as Partial<PurchaseReceiptDraft>
  if(raw.version!==VERSION||typeof raw.savedAt!=='string'||!Number.isFinite(Date.parse(raw.savedAt))
    ||typeof raw.supplierId!=='string'||typeof raw.description!=='string'
    ||!Array.isArray(raw.lines)||raw.lines.length<1||raw.lines.length>MAX_RECEIPT_LINES
    ||!raw.inspection||typeof raw.inspection!=='object'||Array.isArray(raw.inspection)
    ||!Array.isArray(raw.lotCodes)||raw.lotCodes.length>MAX_RECEIPT_LINES)return null
  if(!raw.lines.every(line=>line&&typeof line==='object'&&Number.isInteger(line.key)
     &&line.key>=1&&line.key<=MAX_RECEIPT_LINES&&typeof line.ingredientId==='string'
     &&typeof line.quantity==='string'&&typeof line.unitPrice==='string'))return null
  return raw as PurchaseReceiptDraft
 }catch{return null}
}
export function loadReceiptDraft(key:string|null):PurchaseReceiptDraft|null{
 if(!key)return null
 try{return parsePurchaseReceiptDraft(localStorage.getItem(key))}catch{return null}
}
export function saveReceiptDraft(key:string|null,draft:PurchaseReceiptDraft):boolean{
 if(!key)return false
 try{
  localStorage.setItem(key,JSON.stringify(draft))
  return true
 }catch{return false}
}
export function deleteReceiptDraft(key:string|null):boolean{
 if(!key)return false
 try{localStorage.removeItem(key);return true}catch{return false}
}
/** No evidence file base64 is persisted in localStorage, to avoid quota failures and exposure. */
