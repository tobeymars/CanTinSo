import { useState } from 'react'
import { ArrowRight, Boxes, ClipboardList, Clock3, PackageCheck, ShieldAlert, Truck, Wallet } from 'lucide-react'
import type { SupplyFinance,SupplyLot,SupplyMovement,SupplyMinimum,StockVoucher,SupplyIngredient } from './lib/supplyApi'
import { convertReceiptQuantity, readableStockQuantity } from './lib/supervisionUnits'

const currency=(n:number)=>n.toLocaleString('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0})
const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)
export default function RealWarehouseOverview({lots,movements,vouchers,ingredients,finance,minimums,onOpen}:{
 lots:SupplyLot[];movements:SupplyMovement[];vouchers:StockVoucher[];ingredients:SupplyIngredient[];finance?:SupplyFinance;minimums:SupplyMinimum[];onOpen:(tab:'stock'|'receipts'|'issues'|'lots'|'trace')=>void
}){
 const now=today(),soon=new Date(now+'T00:00:00Z');soon.setUTCDate(soon.getUTCDate()+7)
 const week=soon.toISOString().slice(0,10)
 const expired=lots.filter(lot=>lot.remainingQty>0&&lot.expiryDate&&lot.expiryDate.slice(0,10)<now)
 const expiring=lots.filter(lot=>lot.remainingQty>0&&lot.expiryDate&&lot.expiryDate.slice(0,10)>=now&&lot.expiryDate.slice(0,10)<=week)
 const available=lots.filter(lot=>lot.status==='AVAILABLE'&&lot.remainingQty>0&&!expired.includes(lot))
 const receiptEvents=movements.filter(event=>event.eventType==='RECEIVED')
 const issueEvents=movements.filter(event=>event.eventType==='ISSUED')
 const purchaseByLot=new Map<string,{quantity:number;amount:number}>()
 for(const receipt of finance?.receipts??[]){
   for(const line of receipt.lines){
     const prev=purchaseByLot.get(line.lot.id)??{quantity:0,amount:0}
     purchaseByLot.set(line.lot.id,{quantity:prev.quantity+line.quantity,amount:prev.amount+line.amount})
   }
 }
 // Tính đơn giá bình quân có trọng số khi một lô được bổ sung qua nhiều phiếu nhập.
 const priced=new Map([...purchaseByLot.entries()].filter(([,v])=>v.quantity>0).map(([id,v])=>[id,v.amount/v.quantity]))
 const valued=lots.filter(lot=>priced.has(lot.id))
 const stockValue=valued.reduce((sum,lot)=>sum+Math.round(lot.remainingQty*(priced.get(lot.id)??0)),0)
 const unpriced=lots.filter(lot=>!priced.has(lot.id))
 const stockByIngredient=new Map<string,number>()
 const incompatibleUnits=new Set<string>()
 for(const lot of lots){
   if(lot.status!=='AVAILABLE'||lot.remainingQty<=0||lot.expiryDate&&lot.expiryDate.slice(0,10)<now)continue
   const target=minimums.find(min=>min.ingredientId===lot.ingredientId)?.ingredient.unit??lot.unit
   const normalized=convertReceiptQuantity(lot.remainingQty,lot.unit,target)
   if(normalized===null){incompatibleUnits.add(lot.ingredientId);continue}
   stockByIngredient.set(lot.ingredientId,(stockByIngredient.get(lot.ingredientId)??0)+normalized)
 }
 const low=minimums.filter(row=>Number(row.minimumQty)>0&&!incompatibleUnits.has(row.ingredientId)&&(stockByIngredient.get(row.ingredientId)??0)<Number(row.minimumQty))
 const stats=[
  {Icon:Boxes,title:'Lô trong kho',value:String(lots.length),detail:'Toàn bộ lô của bếp',target:'lots' as const},
  {Icon:PackageCheck,title:'Lô có thể xuất',value:String(available.length),detail:'Chưa hết hạn và còn tồn',target:'stock' as const},
  {Icon:Wallet,title:'Giá trị tồn đã định giá',value:finance?currency(stockValue):'Giới hạn quyền xem',detail:finance?unpriced.length+' lô chưa có giá':'Chỉ tài khoản bếp xem giá trị kho',target:'stock' as const},
  {Icon:Clock3,title:'Lô hết hạn trong 7 ngày',value:String(expiring.length),detail:'Cần ưu tiên kiểm tra / FEFO',target:'lots' as const},
  {Icon:ShieldAlert,title:'Nguyên liệu dưới định mức',value:String(low.length),detail:'Theo ngưỡng của từng bếp',target:'stock' as const},
  {Icon:ShieldAlert,title:'Lô quá hạn',value:String(expired.length),detail:'Không được xuất sử dụng',target:'lots' as const},
  {Icon:Truck,title:'Phiếu nhập có giá',value:String(finance?.receipts.length??0),detail:'Phiếu nhập đã ghi nhận',target:'receipts' as const},
  {Icon:ClipboardList,title:'Nhật ký nhập / xuất',value:String(receiptEvents.length+issueEvents.length),detail:'200 sự kiện gần nhất',target:'trace' as const},
 ];
 const totals=new Map<string,{unit:string;name:string;quantity:number;available:number;unavailable:number;lotCount:number}>()
 for(const lot of lots){
   const key=lot.ingredientId+'|'+lot.unit
   const current=totals.get(key)??{name:lot.ingredient.name,unit:lot.unit,quantity:0,available:0,unavailable:0,lotCount:0}
   const quantity=Math.max(0,lot.remainingQty)
   const canIssue=lot.status==='AVAILABLE'&&quantity>0&&(!lot.expiryDate||lot.expiryDate.slice(0,10)>=now)
   current.quantity+=quantity
   if(canIssue)current.available+=quantity
   else current.unavailable+=quantity
   current.lotCount++
   totals.set(key,current)
 }
 const totalsRows=[...totals.values()].sort((a,b)=>a.name.localeCompare(b.name,'vi'))
 const [ingredientPage,setIngredientPage]=useState(1)
 const [ingredientPageSize,setIngredientPageSize]=useState(10)
 const ingredientPageCount=Math.max(1,Math.ceil(totalsRows.length/ingredientPageSize))
 const currentIngredientPage=Math.min(ingredientPage,ingredientPageCount)
 const visibleIngredients=totalsRows.slice((currentIngredientPage-1)*ingredientPageSize,currentIngredientPage*ingredientPageSize)

 const quantityLabel=(value:number,unit:string)=>readableStockQuantity(value,unit)
 const [chartDays,setChartDays]=useState(7)
 const dayKeys=Array.from({length:chartDays},(_,index)=>{
   const day=new Date(now+'T00:00:00Z');day.setUTCDate(day.getUTCDate()-(chartDays-1-index))
   return day.toISOString().slice(0,10)
 })
 const dayLabel=(date:string)=>date.slice(8,10)+'/'+date.slice(5,7)
 const receiptsPerDay=new Map<string,Set<string>>()
 const issuesPerDay=new Map<string,Set<string>>()
 for(const voucher of vouchers){
   const day=voucher.postedAt.slice(0,10)
   if(!dayKeys.includes(day))continue
   const destination=voucher.kind==='RECEIPT'?receiptsPerDay:voucher.kind==='ISSUE'?issuesPerDay:null
   if(!destination)continue
   if(!destination.has(day))destination.set(day,new Set())
   // Multiple lot rows may share one printed number: count a voucher only once.
   destination.get(day)!.add(voucher.number)
 }
 const dailyDocuments=dayKeys.map(date=>({date,inbound:receiptsPerDay.get(date)?.size??0,outbound:issuesPerDay.get(date)?.size??0}))
 const largestDaily=Math.max(1,...dailyDocuments.map(day=>Math.max(day.inbound,day.outbound)))
 const ingredientCategory=new Map(ingredients.map(ingredient=>[ingredient.id,ingredient.category?.trim()||'Chưa phân nhóm']))
 const categoryValues=new Map<string,number>()
 for(const lot of lots){
   const price=priced.get(lot.id)
   if(price===undefined||lot.remainingQty<=0)continue
   const category=ingredientCategory.get(lot.ingredientId)??'Chưa phân nhóm'
   categoryValues.set(category,(categoryValues.get(category)??0)+lot.remainingQty*price)
 }
 const categoryRows=[...categoryValues].filter(([,value])=>value>0).sort((a,b)=>b[1]-a[1])
 const chartColors=['#1758ae','#4388dd','#eab447','#8674bf','#d27867','#6e96ba','#508f87']
 const totalCategoryValue=categoryRows.reduce((sum,[,value])=>sum+value,0)
 const donutGradient=categoryRows.length?categoryRows.map(([,value],index)=>{
   const previous=categoryRows.slice(0,index).reduce((sum,[,amount])=>sum+amount,0)/totalCategoryValue*100
   return chartColors[index%chartColors.length]+' '+previous+'% '+(previous+value/totalCategoryValue*100)+'%'
 }).join(','):'var(--surface-alt) 0% 100%'
 // Reconstruct an indicative valuation from current priced stock and visible receipt/issue
 // documents. Other adjustments and unpriced lots are not represented.
 const receiptValueByDate=new Map<string,number>()
 for(const receipt of finance?.receipts??[]){
   const day=receipt.createdAt.slice(0,10)
   receiptValueByDate.set(day,(receiptValueByDate.get(day)??0)+receipt.lines.reduce((sum,line)=>sum+line.amount,0))
 }
 const issueValueByDate=new Map<string,number>()
 for(const voucher of vouchers){
   if(voucher.kind!=='ISSUE'||!voucher.lotId||!voucher.quantity)continue
   const price=priced.get(voucher.lotId)
   if(price===undefined)continue
   const day=voucher.postedAt.slice(0,10)
   issueValueByDate.set(day,(issueValueByDate.get(day)??0)+Number(voucher.quantity)*price)
 }
 let estimate=stockValue
 const valueReversed=[...dayKeys].reverse().map(date=>{
   const result={date,value:Math.max(0,estimate)}
   estimate+=issueValueByDate.get(date)??0
   estimate-=receiptValueByDate.get(date)??0
   return result
 })
 const valueSeries=valueReversed.reverse()
 const valueMin=Math.min(...valueSeries.map(point=>point.value),0)
 const valueMax=Math.max(1,...valueSeries.map(point=>point.value))
 const linePoints=valueSeries.map((point,index)=>(chartDays===1?50:index/(chartDays-1)*100)+','+(90-((point.value-valueMin)/(valueMax-valueMin||1))*72)).join(' ')
 const consumption=new Map<string,{name:string;quantityKg:number}>()
 for(const voucher of vouchers){
   if(voucher.kind!=='ISSUE'||!voucher.lot||!voucher.quantity)continue
   const unit=(voucher.unit||voucher.lot.ingredient.unit).trim().toLowerCase()
   const kg=unit==='kg'?Number(voucher.quantity):unit==='g'?Number(voucher.quantity)/1000:null
   if(kg===null||!Number.isFinite(kg)||kg<=0)continue
   const id=voucher.lot.ingredientId
   const previous=consumption.get(id)
   consumption.set(id,{name:voucher.lot.ingredient.name,quantityKg:(previous?.quantityKg??0)+kg})
 }
 const consumedTop=[...consumption.values()].sort((a,b)=>b.quantityKg-a.quantityKg).slice(0,5)
 const maxConsumed=Math.max(1,...consumedTop.map(row=>row.quantityKg))
 return <div className="supply-overview">
  <div className="warehouse-kpis supply-overview-kpis">
   {stats.map(({Icon,title,value,detail,target})=><button type="button" className="card supply-overview-kpi" key={title} onClick={()=>onOpen(target)}>
     <Icon size={20}/><span>{title}</span><strong style={{fontSize:'1.35rem'}}>{value}</strong><small>{detail}</small>
   </button>)}
  </div>
  <div className="supply-dashboard-charts" aria-label="Biểu đồ dữ liệu kho thực tế">
    <section className="card supply-dashboard-chart">
      <header className="supply-dashboard-chart__header"><div><span className="section-kicker">NHẬP / XUẤT KHO</span><h3>Phiếu theo ngày</h3></div>
        <label className="supply-chart-period">Khoảng thời gian<select aria-label="Chọn số ngày xem phiếu nhập xuất" value={chartDays} onChange={event=>setChartDays(Number(event.target.value))}>
          <option value={7}>7 ngày</option><option value={14}>14 ngày</option><option value={30}>30 ngày</option>
        </select></label>
      </header>
      <div className="supply-chart-bars" role="img" aria-label="Số phiếu nhập và xuất theo ngày">
        {dailyDocuments.map(day=><div className="supply-chart-bars__day" key={day.date} title={dayLabel(day.date)+': '+day.inbound+' phiếu nhập, '+day.outbound+' phiếu xuất'}>
          <div className="supply-chart-bars__pair">
            <span className="is-in" style={{height:(day.inbound/largestDaily*100)+'%'}}/>
            <span className="is-out" style={{height:(day.outbound/largestDaily*100)+'%'}}/>
          </div>
          <small>{dayLabel(day.date)}</small>
        </div>)}
      </div>
      <div className="supply-chart-legend"><span><i className="is-in"/> Phiếu nhập</span><span><i className="is-out"/> Phiếu xuất</span></div>
      <p className="supply-chart-caption">Đếm chứng từ theo số phiếu trong {chartDays} ngày; không đếm từng nguyên liệu thành phiếu riêng.</p>
    </section>
    <section className="card supply-dashboard-chart">
      <header className="supply-dashboard-chart__header"><div><span className="section-kicker">GIÁ TRỊ TỒN KHO</span><h3>Biến động theo thời gian</h3></div></header>
      {finance?<>
        <div className="supply-chart-value"><strong>{currency(stockValue)}</strong><small>Giá trị tồn hiện tại của các lô có đơn giá</small></div>
        <svg className="supply-chart-line" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Giá trị tồn kho ước tính theo chứng từ hiện có">
          <defs><linearGradient id="supply-value-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#4388dd" stopOpacity=".20"/><stop offset="100%" stopColor="#4388dd" stopOpacity="0"/></linearGradient></defs>
          <polygon points={`0,95 ${linePoints} 100,95`} fill="url(#supply-value-fill)"/>
          <polyline points={linePoints} fill="none" stroke="#1758ae" strokeWidth="1.7" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        <div className="supply-chart-range"><span>{dayLabel(dayKeys[0])}</span><span>{dayLabel(dayKeys[dayKeys.length-1])}</span></div>
        <p className="supply-chart-caption">Đường ước tính từ giá trị tồn hiện tại và chứng từ hiện có; không bao gồm lô chưa có giá và các điều chỉnh ngoài chứng từ.</p>
      </>:<div className="supply-chart-empty">Tài khoản hiện tại không có quyền xem giá trị tiền của kho.</div>}
    </section>
    <section className="card supply-dashboard-chart">
      <header className="supply-dashboard-chart__header"><div><span className="section-kicker">NHÓM NGUYÊN LIỆU</span><h3>Tỷ trọng giá trị tồn kho</h3></div></header>
      {finance&&categoryRows.length? <div className="supply-chart-category">
        <div className="supply-chart-donut" role="img" aria-label="Cơ cấu giá trị tồn theo nhóm nguyên liệu" style={{background:'conic-gradient('+donutGradient+')'}}>
          <span><strong>{categoryRows.length}</strong><small>nhóm</small></span>
        </div>
        <div className="supply-chart-category__legend">{categoryRows.map(([name,value],index)=><div key={name}><i style={{background:chartColors[index%chartColors.length]}}/><span>{name}</span><strong>{currency(value)}</strong></div>)}</div>
      </div>:<div className="supply-chart-empty">{finance?'Chưa có lô tồn kho được định giá để phân nhóm.':'Không có quyền xem giá trị tồn kho.'}</div>}
      <p className="supply-chart-caption">Phân nhóm theo danh mục nguyên liệu; chỉ tính phần tồn có đơn giá.</p>
    </section>
    <section className="card supply-dashboard-chart">
      <header className="supply-dashboard-chart__header"><div><span className="section-kicker">TIÊU THỤ · KG</span><h3>Top nguyên liệu xuất kho</h3></div></header>
      {consumedTop.length?<div className="supply-chart-consumption">{consumedTop.map(item=><div className="supply-chart-consumption__item" key={item.name}>
        <div><strong>{item.name}</strong><span>{item.quantityKg.toLocaleString('vi-VN',{maximumFractionDigits:2})} kg</span></div>
        <div className="supply-chart-consumption__track"><span style={{width:(item.quantityKg/maxConsumed*100)+'%'}}/></div>
      </div>)}</div>:<div className="supply-chart-empty">Chưa có phiếu xuất nguyên liệu tính bằng kg trong dữ liệu hiện có.</div>}
      <p className="supply-chart-caption">Cộng khối lượng từ các phiếu xuất đã tải, quy đổi g → kg; không cộng nguyên liệu có đơn vị không tương thích.</p>
    </section>
  </div>
  {incompatibleUnits.size>0&&<p role="alert" className="error">Có {incompatibleUnits.size} nguyên liệu chứa lô với đơn vị không thể quy đổi. Cần đối chiếu dữ liệu kho trước khi kết luận tồn tối thiểu.</p>}
  {low.length>0&&<section className="card supply-panel supply-warning-panel">
    <strong>Nguyên liệu cần bổ sung</strong>
    {low.map(row=><p key={row.ingredientId} className="muted">{row.ingredient.name}: còn {readableStockQuantity(stockByIngredient.get(row.ingredientId)??0,row.ingredient.unit)}, định mức {readableStockQuantity(Number(row.minimumQty),row.ingredient.unit)}</p>)}
    <button type="button" className="outline" onClick={()=>onOpen('stock')}>Kiểm tra tồn kho</button>
  </section>}
  {expired.length>0&&<section className="card supply-expired-alert" role="alert" aria-label="Cảnh báo lô nguyên liệu quá hạn">
    <span className="supply-expired-alert__icon"><ShieldAlert size={21}/></span>
    <div className="supply-expired-alert__content">
      <div className="supply-expired-alert__heading"><strong>{expired.length} lô nguyên liệu đã quá hạn</strong><span>Cần xử lý</span></div>
      <p>Không được xuất sử dụng. Kiểm tra hạn dùng và xử lý theo quy trình cách ly.</p>
      <div className="supply-expired-alert__lots">
        {expired.slice(0,3).map(lot=><span key={lot.id} title={lot.ingredient.name+' · '+lot.lotCode}>
          {lot.lotCode} · {lot.ingredient.name}
        </span>)}
        {expired.length>3&&<span>+{expired.length-3} lô khác</span>}
      </div>
    </div>
    <button type="button" className="supply-expired-alert__action" onClick={()=>onOpen('lots')}>Xem lô cần xử lý <ArrowRight size={16}/></button>
  </section>}
  <section className="card supply-panel supply-ingredient-summary">
   <header className="card-header"><div><div className="section-kicker">TỒN KHO THEO NGUYÊN LIỆU</div><h3>Tổng hợp tồn kho</h3><p className="muted">Số lượng theo từng nguyên liệu, chỉ cộng các lô cùng đơn vị. Hàng cách ly, quá hạn không tính vào lượng có thể xuất.</p></div>
    <span className="supply-ingredient-summary__count">{totalsRows.length} nguyên liệu</span>
   </header>
   <div className="supply-table-scroll"><table className="management-table supply-table supply-ingredient-summary__table">
    <thead><tr><th scope="col">Nguyên liệu</th><th scope="col">Đơn vị kho</th><th scope="col">Tổng tồn thực tế</th><th scope="col">Có thể xuất</th><th scope="col">Chưa thể xuất</th></tr></thead>
    <tbody>{visibleIngredients.map(row=><tr key={row.name+'|'+row.unit}>
      <td><strong className="supply-ingredient-summary__name">{row.name}</strong><small>{row.lotCount} lô hàng</small></td>
      <td><span className="supply-ingredient-summary__unit">{row.unit}</span></td>
      <td className="supply-ingredient-summary__number"><strong>{quantityLabel(row.quantity,row.unit)}</strong>{row.quantity===0&&<small>Đã hết tồn</small>}</td>
      <td className="supply-ingredient-summary__number"><span className={row.available>0?'supply-ingredient-summary__available':''}>{quantityLabel(row.available,row.unit)}</span></td>
      <td className="supply-ingredient-summary__number">{row.unavailable>0?<span className="supply-ingredient-summary__blocked">{quantityLabel(row.unavailable,row.unit)}</span>:<span className="supply-ingredient-summary__zero">—</span>}</td>
    </tr>)}</tbody>
   </table></div>
   {totalsRows.length>0&&<nav className="supply-list-pagination" aria-label="Phân trang nguyên liệu tồn kho">
     <span>Hiển thị <strong>{(currentIngredientPage-1)*ingredientPageSize+1}–{Math.min(currentIngredientPage*ingredientPageSize,totalsRows.length)}</strong> / <strong>{totalsRows.length}</strong> nguyên liệu</span>
     <label>Số dòng/trang <select aria-label="Số nguyên liệu mỗi trang" value={ingredientPageSize}
       onChange={event=>{setIngredientPageSize(Number(event.target.value));setIngredientPage(1)}}>
       <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option>
     </select></label>
     <div className="supply-list-pagination__controls">
       <button type="button" disabled={currentIngredientPage<=1} onClick={()=>setIngredientPage(p=>Math.max(1,p-1))}>Trước</button>
       <span>Trang {currentIngredientPage}/{ingredientPageCount}</span>
       <button type="button" disabled={currentIngredientPage>=ingredientPageCount} onClick={()=>setIngredientPage(p=>Math.min(ingredientPageCount,p+1))}>Sau</button>
     </div>
   </nav>}
   {!totalsRows.length&&<p className="muted">Chưa có nguyên liệu nào được nhập vào bếp.</p>}
   {totalsRows.length>0&&<p className="supply-ingredient-summary__note">Tổng tồn là số lượng vật lý còn trong kho. “Chưa thể xuất” bao gồm hàng đang cách ly, tạm ngưng hoặc quá hạn; xem mục Lô hàng để biết nguyên nhân cụ thể.</p>}
  </section>
 </div>
}
