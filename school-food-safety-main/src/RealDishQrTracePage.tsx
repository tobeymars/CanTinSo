import { useEffect, useMemo, useState } from 'react';
import {
 AlertCircle, ArrowDown, BadgeCheck, CalendarDays, ChefHat, CheckCircle2,
 ChevronDown, ClipboardCheck, ClipboardList, Clock3, FileText, Info,
 Leaf, Package, Printer, School, ShieldAlert, ShieldCheck,
 Truck, UtensilsCrossed, Wheat
} from 'lucide-react';
import './PortionQr.css';
import './DishTraceDetailed.css';

const BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api/v1';

type Origin = {
 lotCode:string; supplierName:string; supplierAddress:string|null;
 receivedAt:string; expiryDate:string|null;
 receiptNumber:string|null; invoiceNumber:string|null;
 issuedQuantity:number; unit:string; voucherNumbers:string[];
};
type Ingredient = {
 name:string; code?:string; category?:string|null;
 quantity:string|number; unit:string; preparationNote?:string|null;
 origins?:Origin[];
};
type PublicQr = {
 state:'ACTIVE'|'REVOKED'; revokeReason:string|null;
 schoolName:string; kitchenName:string; serviceDate:string; mealType:string;
 dishName:string; ageGroup:string; ageGroupCode?:string;
 recipe:Record<string,unknown>|null;
 nutrition:Record<string,unknown>|null;
 allergen?:unknown;
 recipeVersion?:number;
 traceLevel?:'MEAL_ISSUE';
 safety?:{
  checks:Array<{id:string;label:string;status:'confirmed'|'needs_attention'|'revision_requested'|'not_reported'}>;
  stages:Array<{id:string;label:string;confirmed:boolean}>;
  inspections:Array<{title:string;recordNumber:string|null;authority:string|null;inspectedAt:string;outcome:string|null;summary:string|null}>;
 };
 portionFactor:number|string;
 ingredients:Ingredient[];
 issuedAt:string; note:string;
};
const mealLabels:Record<string,string>={BREAKFAST:'Bữa sáng',LUNCH:'Bữa trưa',DINNER:'Bữa tối',SNACK:'Bữa xế'};
const nutritionLabels:Record<string,string>={
 energy:'Năng lượng',energyKcal:'Năng lượng',calories:'Năng lượng',kcal:'Năng lượng',
 protein:'Chất đạm',proteinG:'Chất đạm',fat:'Chất béo',fatG:'Chất béo',
 carbohydrate:'Chất bột đường',carbohydrateG:'Chất bột đường',carbs:'Chất bột đường',
 fiber:'Chất xơ',fiberG:'Chất xơ',calcium:'Canxi',calciumMg:'Canxi',
 iron:'Sắt',ironMg:'Sắt',zinc:'Kẽm',zincMg:'Kẽm',vitaminA:'Vitamin A',
 vitaminARaeMcg:'Vitamin A',vitaminC:'Vitamin C',sodium:'Natri',
};
const nutritionUnits:Record<string,string>={
 energy:'kcal',energyKcal:'kcal',calories:'kcal',kcal:'kcal',
 protein:'g',proteinG:'g',fat:'g',fatG:'g',
 carbohydrate:'g',carbohydrateG:'g',carbs:'g',fiber:'g',fiberG:'g',
 calcium:'mg',calciumMg:'mg',iron:'mg',ironMg:'mg',
 zinc:'mg',zincMg:'mg',vitaminA:'µg',vitaminARaeMcg:'µg',vitaminC:'mg',sodium:'mg',
};
const formatQuantity=(value:number|string)=>{
 const n=Number(value);
 return Number.isFinite(n)?n.toLocaleString('vi-VN',{maximumFractionDigits:3}):String(value);
};
const formatDate=(value?:string|null)=>{
 if(!value)return 'Chưa ghi nhận';
 const d=new Date(value);
 return Number.isNaN(d.getTime())?'Chưa ghi nhận':d.toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
};
const asObject=(input:unknown):Record<string,unknown>|null=>input!==null&&typeof input==='object'&&!Array.isArray(input)?input as Record<string,unknown>:null;
const visible=(value:unknown):string|null=>{
 if(typeof value==='string')return value.trim()||null;
 if(typeof value==='number'&&Number.isFinite(value))return formatQuantity(value);
 if(Array.isArray(value)&&value.every(x=>typeof x==='string'))return value.join(', ')||null;
 return null;
};
const recipeLabels:Record<string,string>={
 portionWeightGrams:'Khối lượng khẩu phần dự kiến',description:'Mô tả món ăn',
 preparation:'Cách sơ chế',preparationMethod:'Cách sơ chế',cookingMethod:'Phương pháp chế biến',
 instructions:'Hướng dẫn chế biến',cookingInstructions:'Hướng dẫn chế biến',
 notes:'Lưu ý công thức',note:'Lưu ý công thức',servingNote:'Hướng dẫn chia suất',
 cookingTimeMinutes:'Thời gian chế biến (phút)',temperatureC:'Nhiệt độ chế biến (°C)',
};
const infoRows=(raw:Record<string,unknown>|null)=>Object.entries(raw??{})
 .filter(([key,val])=>!!recipeLabels[key]&&visible(val)!==null)
 .map(([key,val])=>({key,label:recipeLabels[key],value:visible(val)!+(key==='portionWeightGrams'?' g':'')}));

export default function RealDishQrTracePage({token,itemId,ageGroupId}:{token?:string;itemId?:string;ageGroupId?:string}){
 const [data,setData]=useState<PublicQr|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 useEffect(()=>{
  let cancelled=false;
  setLoading(true);setError('');setData(null);
  const url=itemId&&ageGroupId
   ? `${BASE}/public/menu-dish/${encodeURIComponent(itemId)}/${encodeURIComponent(ageGroupId)}`
   : `${BASE}/public/dish-qr/${encodeURIComponent(token??'')}`;
  fetch(url).then(async response=>{
   if(!response.ok)throw new Error('Không tìm thấy hồ sơ truy xuất hoặc phiên bản thực đơn không còn hiệu lực.');
   return response.json() as Promise<PublicQr>;
  }).then(result=>{if(!cancelled)setData(result)})
   .catch(e=>{if(!cancelled)setError(e instanceof Error?e.message:'Không thể tải hồ sơ truy xuất.')})
   .finally(()=>{if(!cancelled)setLoading(false)});
  return ()=>{cancelled=true};
 },[token,itemId,ageGroupId]);

 const ingredients=useMemo(()=>data?.ingredients??[],[data]);
 const snapshot=asObject(data?.nutrition);
 const totals=asObject(snapshot?.totals)??snapshot;
 const nutrition=Object.entries(totals??{})
  .filter(([key,value])=>nutritionLabels[key]&&typeof value!=='object'&&visible(value)!==null)
  .slice(0,16);
 const coverage=asObject(snapshot?.coverage);
 const warnings=Array.isArray(snapshot?.warnings)
  ?snapshot.warnings.filter((v):v is string=>typeof v==='string'):[] as string[];
 const rawAllergen=data?.allergen;
 const allergen=asObject(rawAllergen);
 const allergenRows=Object.entries(allergen??{}).filter(([,value])=>
  (typeof value==='string'&&!!value.trim())||typeof value==='boolean'||
  (Array.isArray(value)&&value.every(v=>typeof v==='string')));
 const allergenNames:Record<string,string>={
  allergens:'Thành phần dị ứng',contains:'Có chứa',mayContain:'Có thể chứa',
  warning:'Cảnh báo',notes:'Lưu ý',milk:'Sữa',eggs:'Trứng',fish:'Cá',
  shellfish:'Giáp xác',peanuts:'Đậu phộng',soy:'Đậu nành',wheat:'Lúa mì',
  sesame:'Mè / vừng',nuts:'Hạt cây'};
 const issuedLots=ingredients.flatMap(i=>i.origins??[]);
 const distinctLots=new Set(issuedLots.map(l=>l.lotCode));
 const factor=Number(data?.portionFactor);
 const portionFactor=Number.isFinite(factor)&&factor>0?factor:1;
 const savedRecipe=asObject(data?.recipe);
 const recipeDetails=infoRows(savedRecipe);
 const confirmed=ingredients.filter(i=>(i.origins?.length??0)>0).length;

 return <main className="dish-trace-page dish-trace-detailed">
  <div className="dish-trace-shell">
   <header className="dish-trace-header">
    <div className="dish-trace-brand"><span className="dish-trace-brand-icon"><UtensilsCrossed size={21}/></span>
     <div><strong>CanTinSo</strong><small>HỒ SƠ TRUY XUẤT BỮA ĂN</small></div>
    </div>
    <button type="button" className="dish-trace-print" onClick={()=>window.print()}><Printer size={15}/> In hồ sơ</button>
   </header>

   {loading&&<section className="dish-trace-panel dish-trace-state" role="status"><span className="dish-trace-spinner"/><h2>Đang tải hồ sơ món ăn…</h2></section>}
   {error&&<section className="dish-trace-panel dish-trace-state" role="alert"><AlertCircle size={30}/><h2>Không thể truy xuất</h2><p>{error}</p></section>}
   {data&&<>
    <section className="dish-trace-detailed-hero">
     <div className="dish-trace-detailed-kicker"><span><Leaf size={14}/> MINH BẠCH NGUỒN GỐC & ĐỊNH LƯỢNG</span>
      <span className={'dish-trace-status '+(data.state==='ACTIVE'?'active':'revoked')}>
       {data.state==='ACTIVE'?<CheckCircle2 size={14}/>:<AlertCircle size={14}/>}
       {data.state==='ACTIVE'?'Thực đơn đã công bố':'Phiên bản đã thu hồi'}
      </span>
     </div>
     <h1>{data.dishName}</h1>
     <p>Hồ sơ công thức, dinh dưỡng và chứng từ nguyên liệu có liên kết với bữa ăn này.</p>
     <div className="dish-trace-detailed-quick">
      <div><School size={17}/><span><small>Trường học</small><strong>{data.schoolName}</strong></span></div>
      <div><ChefHat size={17}/><span><small>Bếp phục vụ</small><strong>{data.kitchenName}</strong></span></div>
      <div><CalendarDays size={17}/><span><small>Ngày / bữa</small><strong>{formatDate(data.serviceDate)} · {mealLabels[data.mealType]??data.mealType}</strong></span></div>
      <div><Clock3 size={17}/><span><small>Nhóm tuổi / lớp</small><strong>{data.ageGroup}</strong></span></div>
     </div>
     {data.state!=='ACTIVE'&&<div className="dish-trace-detailed-alert" role="alert"><ShieldAlert size={18}/> QR này không còn hiệu lực cho thực đơn hiện hành. {data.revokeReason??''}</div>}
    </section>

    <nav className="dish-trace-detailed-nav" aria-label="Nội dung hồ sơ">
     <a href="#trace-ingredients"><Wheat size={15}/> Định lượng</a>
     <a href="#trace-origins"><Truck size={15}/> Nguồn gốc</a>
     <a href="#trace-nutrition"><Leaf size={15}/> Dinh dưỡng</a>
     <a href="#trace-documents"><ClipboardCheck size={15}/> Hồ sơ</a>
    </nav>

    <div className="dish-trace-detailed-metrics">
     <div><span className="dish-trace-detailed-metric-icon"><Wheat size={18}/></span><small>Số nguyên liệu</small><strong>{ingredients.length}</strong></div>
     <div><span className="dish-trace-detailed-metric-icon"><Package size={18}/></span><small>Lô xuất có chứng từ theo bữa</small><strong>{distinctLots.size}</strong></div>
     <div><span className="dish-trace-detailed-metric-icon"><BadgeCheck size={18}/></span><small>Nguyên liệu có thông tin phiếu xuất</small><strong>{confirmed}/{ingredients.length}</strong></div>
     <div><span className="dish-trace-detailed-metric-icon"><FileText size={18}/></span><small>Phiên bản công thức</small><strong>{data.recipeVersion?'v'+data.recipeVersion:'Chưa có'}</strong></div>
    </div>

    <section id="trace-ingredients" className="dish-trace-panel dish-trace-detailed-section">
     <div className="dish-trace-detailed-section-head"><span className="dish-trace-detailed-section-icon"><Wheat size={20}/></span>
      <div><span className="dish-trace-detailed-eyebrow">01 · CÔNG THỨC MÓN ĂN</span><h2>Thành phần và định lượng</h2>
       <p>Định lượng dự kiến cho một suất theo nhóm tuổi {data.ageGroup}. Không phải lượng đã cân thực tế.</p></div>
     </div>
     <div className="dish-trace-detailed-table-wrap"><table className="dish-trace-detailed-table">
      <thead><tr><th>Nguyên liệu</th><th>Định lượng công thức</th><th>Hệ số nhóm tuổi</th><th>Định lượng / suất</th></tr></thead>
      <tbody>{ingredients.map((i,index)=><tr key={i.code??index}>
       <td><strong>{i.name}</strong><small>{i.category||i.code||'Nguyên liệu công thức'}{i.preparationNote?' · '+i.preparationNote:''}</small></td>
       <td>{formatQuantity(i.quantity)} {i.unit}</td><td>× {formatQuantity(portionFactor)}</td>
       <td><strong className="dish-trace-detailed-number">{formatQuantity(Number(i.quantity)*portionFactor)} {i.unit}</strong></td>
      </tr>)}</tbody>
     </table></div>
     {!ingredients.length&&<p className="dish-trace-detailed-empty">Chưa có thành phần nguyên liệu trong phiên bản công thức này.</p>}
     <div className="dish-trace-detailed-note"><Info size={16}/>
      Hệ số khẩu phần: <strong>{formatQuantity(portionFactor)}</strong>. Mỗi đơn vị tính được giữ nguyên từ công thức. Không cộng trực tiếp các nguyên liệu khác đơn vị.
     </div>
    </section>

    <section id="trace-origins" className="dish-trace-panel dish-trace-detailed-section">
     <div className="dish-trace-detailed-section-head"><span className="dish-trace-detailed-section-icon"><Truck size={20}/></span>
      <div><span className="dish-trace-detailed-eyebrow">02 · NGUỒN GỐC NGUYÊN LIỆU</span><h2>Nhà cung cấp, lô hàng và chứng từ</h2>
       <p>Tra cứu theo chứng từ xuất kho của Bếp cho đúng trường, ngày và bữa ăn.</p></div>
     </div>
     <div className="dish-trace-detailed-scope"><ShieldCheck size={18}/><p>
      <strong>Phạm vi xác minh:</strong> Các lô bên dưới được xuất cho <strong>cả bữa ăn</strong>, chưa có đối chiếu chứng minh lô nào đã sử dụng cho riêng món {data.dishName}. Địa chỉ nhà cung cấp không đồng nghĩa với nơi sản xuất.
     </p></div>
     <div className="dish-trace-detailed-origin-list">
      {ingredients.map((ingredient,index)=><div className="dish-trace-detailed-origin" key={ingredient.code??index}>
       <div className="dish-trace-detailed-origin-title"><span className="dish-trace-detailed-ingredient-index">{String(index+1).padStart(2,'0')}</span>
        <div><strong>{ingredient.name}</strong><small>{ingredient.code??'Chưa có mã nguyên liệu'}</small></div>
        <span className={'dish-trace-detailed-origin-state '+((ingredient.origins?.length??0)?'has-source':'no-source')}>
         {(ingredient.origins?.length??0)?(ingredient.origins?.length??0)+' lô theo phiếu xuất':'Chưa có phiếu xuất'}
        </span>
       </div>
       {(ingredient.origins?.length??0)>0?<div className="dish-trace-detailed-lots">
        {(ingredient.origins??[]).map((lot,j)=><details key={lot.lotCode+'-'+j} className="dish-trace-detailed-lot" open={j===0}>
         <summary><Package size={16}/><span><strong>Lô {lot.lotCode}</strong><small>{lot.supplierName}</small></span><ChevronDown size={17}/></summary>
         <div className="dish-trace-detailed-lot-grid">
          <div><small>Nhà cung cấp</small><strong>{lot.supplierName}</strong></div>
          <div><small>Địa chỉ nhà cung cấp</small><strong>{lot.supplierAddress||'Chưa được khai báo'}</strong></div>
          <div><small>Nơi sản xuất / xuất xứ nguyên liệu</small><strong>Chưa có dữ liệu xác minh xuất xứ sản xuất</strong></div>
          <div><small>Ngày nhập kho</small><strong>{formatDate(lot.receivedAt)}</strong></div>
          <div><small>Hạn sử dụng</small><strong>{formatDate(lot.expiryDate)}</strong></div>
          <div><small>Đã xuất ròng cho bữa</small><strong>{formatQuantity(lot.issuedQuantity)} {lot.unit}</strong></div>
          <div><small>Số phiếu nhập</small><strong>{lot.receiptNumber||'Chưa liên kết'}</strong></div>
          <div><small>Số hóa đơn</small><strong>{lot.invoiceNumber||'Chưa khai báo'}</strong></div>
          <div><small>Phiếu xuất bếp</small><strong>{lot.voucherNumbers.join(', ')||'Chưa có'}</strong></div>
         </div>
        </details>)}
       </div>:<p className="dish-trace-detailed-missing"><Info size={15}/> Chưa tìm thấy lô xuất kho phù hợp với trường, ngày và bữa này. Không suy ra nhà cung cấp hoặc xuất xứ từ tên nguyên liệu.</p>}
      </div>)}
     </div>
    </section>

    <section id="trace-nutrition" className="dish-trace-panel dish-trace-detailed-section">
     <div className="dish-trace-detailed-section-head"><span className="dish-trace-detailed-section-icon"><Leaf size={20}/></span>
      <div><span className="dish-trace-detailed-eyebrow">03 · THÔNG TIN DINH DƯỠNG</span><h2>Giá trị dinh dưỡng dự kiến</h2>
       <p>Dữ liệu tính theo công thức gốc{portionFactor!==1?' (chưa hiệu chỉnh các chỉ số theo hệ số nhóm tuổi)':''}; không thay thế kết quả xét nghiệm suất ăn.</p></div>
     </div>
     {snapshot?.reconstructed===true&&<p className="dish-trace-detailed-warning"><Info size={16}/> Số liệu được tính lại từ dữ liệu dinh dưỡng hiện có, không phải bản đã lưu khi công bố.</p>}
     {coverage&&coverage.complete!==true&&<p className="dish-trace-detailed-warning"><Info size={16}/> Chưa đủ dữ liệu dinh dưỡng để khẳng định tổng giá trị đầy đủ của món.</p>}
     {nutrition.length?<div className="dish-trace-detailed-nutrients">{nutrition.map(([key,value])=><div key={key}>
      <small>{nutritionLabels[key]}</small><strong>{formatQuantity(value as number|string)} <span>{nutritionUnits[key]||''}</span></strong>
     </div>)}</div>:<p className="dish-trace-detailed-empty">Chưa có bảng dinh dưỡng đủ dữ liệu để công bố.</p>}
     {warnings.length>0&&<details className="dish-trace-detailed-footnotes"><summary>Ghi chú tính toán ({warnings.length}) <ChevronDown size={16}/></summary><ul>{warnings.map((v,i)=><li key={i}>{v}</li>)}</ul></details>}
    </section>

    <section className="dish-trace-panel dish-trace-detailed-section">
     <div className="dish-trace-detailed-section-head"><span className="dish-trace-detailed-section-icon"><ChefHat size={20}/></span>
      <div><span className="dish-trace-detailed-eyebrow">04 · THÔNG TIN CÔNG THỨC</span><h2>Chế biến và lưu ý thành phần</h2>
       <p>Thông tin đã được nhập trong hồ sơ phiên bản công thức.</p></div>
     </div>
     {recipeDetails.length?<div className="dish-trace-detailed-fields">{recipeDetails.map(row=><div key={row.key}><small>{row.label}</small><strong>{row.value}</strong></div>)}</div>
      :<p className="dish-trace-detailed-empty">Chưa có mô tả chế biến chi tiết được ghi nhận trong công thức.</p>}
     <h3 className="dish-trace-detailed-subheading"><ShieldAlert size={17}/> Thông tin thành phần có thể gây dị ứng</h3>
     {allergenRows.length?<div className="dish-trace-detailed-allergens">{allergenRows.map(([key,value])=><div key={key}>
      <strong>{allergenNames[key]??key}</strong>
      <span>{typeof value==='boolean'?(value?'Có':'Không'):(visible(value)??'Chưa khai báo')}</span>
     </div>)}</div>:<p className="dish-trace-detailed-empty">Chưa có hồ sơ dị ứng được khai báo. Không có dữ liệu không đồng nghĩa với không chứa chất gây dị ứng.</p>}
    </section>

    <section id="trace-documents" className="dish-trace-panel dish-trace-detailed-section">
     <div className="dish-trace-detailed-section-head"><span className="dish-trace-detailed-section-icon"><ClipboardList size={20}/></span>
      <div><span className="dish-trace-detailed-eyebrow">05 · CHỨNG CỨ & TRẠNG THÁI</span><h2>Nhật ký truy xuất và mức độ xác minh</h2>
       <p>Phân biệt hồ sơ công thức với phiếu xuất và việc dùng nguyên liệu thực tế.</p></div>
     </div>
     <div className="dish-trace-detailed-status-list">
      <div><CheckCircle2 size={19}/><span><strong>Thực đơn và công thức</strong><small>Đã có dữ liệu thực đơn công bố và phiên bản công thức.</small></span><b>Có dữ liệu</b></div>
      <div><Package size={19}/><span><strong>Phiếu xuất nguyên liệu theo bữa</strong><small>{distinctLots.size?'Có lô đã xuất được liên kết với bữa ăn.':'Chưa tìm thấy phiếu xuất lô trong kho được phân công.'}</small></span><b>{distinctLots.size?'Có chứng từ':'Chưa ghi nhận'}</b></div>
      <div><ShieldAlert size={19}/><span><strong>Xác nhận nguyên liệu đã dùng cho riêng món</strong><small>Hiện chưa có quan hệ phân bổ lô xuất kho đến từng món thực tế.</small></span><b>Chưa xác minh</b></div>
      <div><ClipboardCheck size={19}/><span><strong>Biên bản kiểm thực và lưu mẫu theo bữa</strong><small>Trạng thái được ghi nhận theo hồ sơ giám sát của đúng trường, ngày và bữa; không phải xác nhận sử dụng lô cho riêng món.</small></span><b>{data.safety?.checks.some(row=>row.status==='confirmed')?'Có hồ sơ':'Chưa ghi nhận'}</b></div>
     </div>
     {data.safety&&<div className="dish-trace-detailed-safety">
      <h3><ClipboardCheck size={17}/> Kiểm thực và lưu mẫu theo bữa</h3>
      <div className="dish-trace-detailed-safety-grid">
       {data.safety.checks.map(check=><div key={check.id}><strong>{check.label}</strong>
        <span className={check.status==='confirmed'?'is-confirmed':check.status==='needs_attention'?'is-attention':''}>
         {check.status==='confirmed'?'Đã ghi nhận đạt':
          check.status==='needs_attention'?'Có vấn đề cần xử lý':
          check.status==='revision_requested'?'Đang điều chỉnh hồ sơ':'Chưa có hồ sơ'}
        </span></div>)}
      </div>
      <h3><Truck size={17}/> Tiến trình phục vụ</h3>
      <div className="dish-trace-detailed-stage-list">{data.safety.stages.map(stage=><span key={stage.id}>
       {stage.confirmed?<CheckCircle2 size={14}/>:<Clock3 size={14}/>}
       {stage.label} · {stage.confirmed?'Đã xác nhận':'Chưa xác nhận'}
      </span>)}</div>
      <h3><FileText size={17}/> Biên bản kiểm tra được công bố</h3>
      {data.safety.inspections.length?<div className="dish-trace-detailed-inspections">
       {data.safety.inspections.map((inspection,index)=><div key={inspection.recordNumber??index}>
        <strong>{inspection.title}</strong><small>{inspection.recordNumber||'Chưa có số biên bản'} · {inspection.authority||'Chưa rõ cơ quan'} · {formatDate(inspection.inspectedAt)}</small>
        {inspection.outcome&&<span>Kết quả: {inspection.outcome}</span>}
        {inspection.summary&&<p>{inspection.summary}</p>}
       </div>)}
      </div>:<p className="dish-trace-detailed-empty">Chưa có biên bản kiểm tra của cơ quan có thẩm quyền được công bố cho bữa ăn này.</p>}
     </div>}
     <div className="dish-trace-detailed-reference"><div><small>Phiên bản công thức</small><strong>{data.recipeVersion?'v'+data.recipeVersion:'Chưa ghi nhận'}</strong></div>
      <div><small>Ngày công bố / phát hành</small><strong>{formatDate(data.issuedAt)}</strong></div>
      <div><small>Trạng thái QR</small><strong>{data.state==='ACTIVE'?'Đang có hiệu lực':'Đã thu hồi'}</strong></div>
     </div>
    </section>

    <aside className="dish-trace-detailed-final-note"><Info size={19}/><div>
     <strong>Giới hạn của thông tin truy xuất</strong>
     <p>{data.note} Hồ sơ này không tự động chứng nhận nơi sản xuất, kiểm nghiệm an toàn hoặc khối lượng nguyên liệu đã dùng trên thực tế.</p>
    </div></aside>

    <footer className="dish-trace-detailed-footer"><span>CanTinSo · Minh bạch bữa ăn học đường</span>
     <a href="#trace-ingredients"><ArrowDown size={15}/> Về định lượng</a></footer>
   </>}
  </div>
 </main>;
}
