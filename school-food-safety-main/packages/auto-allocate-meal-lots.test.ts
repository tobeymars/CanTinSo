import assert from 'node:assert/strict'
import test from 'node:test'
import { autoAllocateMealLots } from '../src/lib/autoAllocateMealLots'

const lots=[
 {itemId:'late',ingredientId:'rice',lotCode:'R2',unit:'g',quantityAvailable:2000,expiresAt:'2027-02-01',receivedAt:'2026-12-01T00:00:00Z',status:'AVAILABLE'},
 {itemId:'early',ingredientId:'rice',lotCode:'R1',unit:'g',quantityAvailable:800,expiresAt:'2026-12-28',receivedAt:'2026-12-02T00:00:00Z',status:'AVAILABLE'},
 {itemId:'expired',ingredientId:'rice',lotCode:'R0',unit:'g',quantityAvailable:300,expiresAt:'2026-12-20',receivedAt:'2026-12-01T00:00:00Z',status:'AVAILABLE'},
 {itemId:'isolated',ingredientId:'rice',lotCode:'RX',unit:'g',quantityAvailable:500,expiresAt:'2026-12-25',receivedAt:'2026-12-01T00:00:00Z',status:'QUARANTINED'},
 {itemId:'other',ingredientId:'salt',lotCode:'S1',unit:'g',quantityAvailable:50,expiresAt:null,receivedAt:'2026-12-01T00:00:00Z',status:'AVAILABLE'},
]
test('FEFO proposes eligible lots, combining partial quantities without posting stock',()=>{
 const result=autoAllocateMealLots([{ingredientId:'rice',name:'Gạo',unit:'g',required:1500}],lots,'2026-12-23','2026-12-21')
 assert.deepEqual(result.issues,[])
 assert.deepEqual(result.rows.map(x=>[x.itemId,x.quantity]),[['early',800],['late',700]])
 assert.equal(lots[0]!.quantityAvailable,2000)
})
test('shortage does not silently substitute another ingredient',()=>{
 const result=autoAllocateMealLots([{ingredientId:'salt',name:'Muối',unit:'g',required:70}],lots,'2026-12-23','2026-12-21')
 assert.equal(result.rows[0]?.itemId,'other')
 assert.match(result.issues[0]??'',/Thiếu Muối: 20 g/)
})
test('future deliveries and invalid quantities are not eligible',()=>{
 const result=autoAllocateMealLots([{ingredientId:'rice',name:'Gạo',unit:'g',required:100}], [{...lots[0]!,receivedAt:'2026-12-26T00:00:00Z'}], '2026-12-23','2026-12-21')
 assert.equal(result.rows.length,0)
 assert.equal(result.issues.length,1)
})
