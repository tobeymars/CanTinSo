import { describe,expect,it } from 'vitest'
import { CSV_HEADERS,MAX_RECEIPT_LINES,parseReceiptSpreadsheet } from '../src/receipt-bulk-import'
import type { SupplyIngredient } from '../src/lib/supplyApi'

const ingredients:SupplyIngredient[]=[
 {id:'11111111-1111-4111-8111-111111111111',code:'MOH3958-F002',name:'Gạo tẻ máy',unit:'g',category:null},
 {id:'22222222-2222-4222-8222-222222222222',code:'MOH3958-F091',name:'Cá basa, phi lê',unit:'g',category:null},
]
const fields=['MOH3958-F002','10','9','kg','25.000,5','Tây Ninh','NCC A','2027-01-15','Kho A','NCC-LO-1','','Đạt','Đạt','Đã loại bớt hàng lỗi']
const csv=(row:string[],delimiter=';')=>CSV_HEADERS.join(delimiter)+'\n'+row.join(delimiter)

describe('warehouse bulk receipt import',()=>{
 it('matches exact ingredient codes and parses Vietnamese prices and validation flags',()=>{
  const row=parseReceiptSpreadsheet(csv(fields),ingredients)[0]
  expect(row.ingredientId).toBe(ingredients[0].id)
  expect(row.unit).toBe('kg')
  expect(row.unitPrice).toBe('25000.5')
  expect(row.quantity).toBe('9')
  expect(row.deliveredQuantity).toBe('10')
  expect(row.packagingStatus).toBe('PASS')
  expect(row.sensoryStatus).toBe('PASS')
  expect(row.manufacturerLotCode).toBe('NCC-LO-1')
 })
 it('accepts tab-separated Excel paste and accent-insensitive names',()=>{
  const row=parseReceiptSpreadsheet(csv(['Ca basa, phi le','8','8','kg','30000','','','','','','','', '', ''],'\t'),ingredients)[0]
  expect(row.ingredientId).toBe(ingredients[1].id)
  expect(row.packagingStatus).toBe('PENDING')
 })
 it('does not confuse 0.125 kg with 125 kg',()=>{
  const row=parseReceiptSpreadsheet(csv(['MOH3958-F002','0.125','0.100','kg','15000','','','','','','','','','']),ingredients)[0]
  expect(row.deliveredQuantity).toBe('0.125')
  expect(row.quantity).toBe('0.100')
 })
 it('accepts quoted cells containing delimiter',()=>{
  const row=parseReceiptSpreadsheet(csv(fields.map((value,i)=>i===5?'"Tây Ninh; Việt Nam"':value)),ingredients)[0]
  expect(row.origin).toBe('Tây Ninh; Việt Nam')
 })
 it('does not partially accept unresolved ingredients or invalid data',()=>{
  expect(()=>parseReceiptSpreadsheet(CSV_HEADERS.join(';')+'\n'+fields.join(';')+'\n'+'INVALID;5;5;kg;10000',ingredients))
   .toThrow('Dòng 3')
  expect(()=>parseReceiptSpreadsheet(csv(['MOH3958-F002','abc','5','kg','20000']),ingredients))
   .toThrow('Số lượng giao')
 })
 it('blocks over-limit uploads and missing mandatory columns',()=>{
  const rows=Array.from({length:MAX_RECEIPT_LINES+1},()=>fields.join(';')).join('\n')
  expect(()=>parseReceiptSpreadsheet(CSV_HEADERS.join(';')+'\n'+rows,ingredients)).toThrow('tối đa')
  expect(()=>parseReceiptSpreadsheet('ma_nguyen_lieu;so_luong_nhap\nMOH3958-F002;1',ingredients)).toThrow('Thiếu cột')
 })
})
