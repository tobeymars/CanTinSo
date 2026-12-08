import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blankReceiptLine } from '../src/receipt-bulk-import'
import {
  receiptDraftKey,parsePurchaseReceiptDraft,saveReceiptDraft,loadReceiptDraft,deleteReceiptDraft,
} from '../src/receipt-draft-storage'
import type { PurchaseReceiptDraft } from '../src/receipt-draft-storage'
import { emptyInspection } from '../src/StockVoucherEvidenceFields'

const draft=():PurchaseReceiptDraft=>({
  version:1,
  savedAt:'2026-12-08T04:30:00.000Z',
  supplierId:'supplier-1',
  description:'Nhập hàng theo kế hoạch',
  lines:[{...blankReceiptLine(1),ingredientId:'ingredient-1',quantity:'12',deliveredQuantity:'12',
    unit:'kg',unitPrice:'30000',origin:'Tây Ninh',producer:'Cơ sở A'}],
  inspection:{...emptyInspection(),inspector:'Người kiểm'},
  lotCodes:['LO-20261208-ABC'],
})
let data:Map<string,string>
beforeEach(()=>{
  data=new Map()
  vi.stubGlobal('localStorage',{
    getItem:(key:string)=>data.get(key)??null,
    setItem:(key:string,value:string)=>{data.set(key,value)},
    removeItem:(key:string)=>{data.delete(key)},
  })
})
afterEach(()=>vi.unstubAllGlobals())

describe('warehouse purchase receipt draft',()=>{
  it('separates user accounts and kitchens',()=>{
    const first=receiptDraftKey('kitchen-a','user-1')
    expect(first).not.toBe(receiptDraftKey('kitchen-b','user-1'))
    expect(first).not.toBe(receiptDraftKey('kitchen-a','user-2'))
  })
  it('persists all typed lines, inspector and allocated lot codes',()=>{
    const key=receiptDraftKey('kitchen-a','user-1')
    expect(saveReceiptDraft(key,draft())).toBe(true)
    expect(loadReceiptDraft(key)?.lines[0].quantity).toBe('12')
    expect(loadReceiptDraft(key)?.inspection.inspector).toBe('Người kiểm')
    expect(loadReceiptDraft(key)?.lotCodes).toEqual(['LO-20261208-ABC'])
    expect(loadReceiptDraft(receiptDraftKey('kitchen-b','user-1'))).toBeNull()
  })
  it('does not reappear after explicitly discarding or posting successfully',()=>{
    const key=receiptDraftKey('kitchen-a','user-1')
    saveReceiptDraft(key,draft())
    expect(deleteReceiptDraft(key)).toBe(true)
    expect(loadReceiptDraft(key)).toBeNull()
  })
  it('rejects corrupt, old and excessive drafts',()=>{
    expect(parsePurchaseReceiptDraft('{bad json')).toBeNull()
    expect(parsePurchaseReceiptDraft(JSON.stringify({...draft(),version:2}))).toBeNull()
    expect(parsePurchaseReceiptDraft(JSON.stringify({...draft(),lines:[]}))).toBeNull()
    expect(parsePurchaseReceiptDraft(JSON.stringify({...draft(),lines:Array(201).fill(blankReceiptLine(1))}))).toBeNull()
  })
  it('fails visibly when browser storage is unavailable',()=>{
    vi.stubGlobal('localStorage',{setItem:()=>{throw new Error('quota exceeded')},
      getItem:()=>{throw new Error('blocked')},removeItem:()=>{throw new Error('blocked')}})
    const key=receiptDraftKey('kitchen-a','user-1')
    expect(saveReceiptDraft(key,draft())).toBe(false)
    expect(loadReceiptDraft(key)).toBeNull()
    expect(deleteReceiptDraft(key)).toBe(false)
  })
})
