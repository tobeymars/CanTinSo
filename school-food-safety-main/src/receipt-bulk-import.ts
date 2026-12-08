import type { SupplyIngredient } from './lib/supplyApi'
import { preferredReceiptUnit } from './lib/supervisionUnits'

export const MAX_RECEIPT_LINES=200

export type ReceiptLine={
 key:number;ingredientId:string;lotCode:string;manufacturerLotCode:string;quantity:string;
 deliveredQuantity:string;rejectionReason:string;origin:string;producer:string;
 packagingStatus:'PASS'|'PENDING';sensoryStatus:'PASS'|'PENDING';
 unit:string;unitPrice:string;expiryDate:string;storageLocation:string
}
export const blankReceiptLine=(key:number):ReceiptLine=>({
 key,ingredientId:'',lotCode:'',manufacturerLotCode:'',quantity:'',deliveredQuantity:'',
 rejectionReason:'',origin:'',producer:'',packagingStatus:'PENDING',sensoryStatus:'PENDING',
 unit:'',unitPrice:'',expiryDate:'',storageLocation:'',
})

export const CSV_HEADERS=['ma_nguyen_lieu','so_luong_giao','so_luong_nhap','don_vi','don_gia',
 'xuat_xu','don_vi_san_xuat','han_su_dung','vi_tri_luu','ma_lo_nha_san_xuat',
 'ma_lo_noi_bo','bao_goi','cam_quan','ly_do_chenh_lech'] as const

/** Spreadsheet-ready template. No third-party Excel parser or unsafe dynamic code. */
export const CSV_TEMPLATE='\uFEFF'+CSV_HEADERS.join(';')+'\r\n'

export const normalizeIngredient=(value:string)=>value.normalize('NFD')
 .replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').trim().toLocaleLowerCase('vi')

function splitDelimited(text:string,delimiter:string):string[][]{
 const rows:string[][]=[]
 let row:string[]=[],cell='',quoted=false
 for(let i=0;i<text.length;i++){
  const c=text[i]
  if(c==='"'){
   if(quoted&&text[i+1]==='"'){cell+='"';i++}
   else if(!cell.trim()||quoted)quoted=!quoted
   else throw new Error('Dấu ngoặc kép trong file không hợp lệ.')
  }else if(c===delimiter&&!quoted){row.push(cell.trim());cell=''}
  else if((c==='\n'||c==='\r')&&!quoted){
   if(c==='\r'&&text[i+1]==='\n')i++
   row.push(cell.trim());if(row.some(x=>x!==''))rows.push(row)
   row=[];cell=''
  }else cell+=c
 }
 if(quoted)throw new Error('Dữ liệu có dấu ngoặc kép chưa đóng.')
 row.push(cell.trim())
 if(row.some(x=>x!==''))rows.push(row)
 return rows
}

function numberText(raw:string,label:string,row:number):string{
 const v=raw.replace(/\s/g,'')
 // Decimal dot for standard CSV; decimal comma for Vietnamese spreadsheets.
 // Thousands separators are permitted only in validated triplets.
 let result=v
 if(/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(v))result=v.replace(/\./g,'').replace(',','.')
 else if(/^\d+(?:,\d+)?$/.test(v))result=v.replace(',','.')
 else if(!/^\d+(?:\.\d+)?$/.test(v))throw new Error(`Dòng ${row}: ${label} không phải số hợp lệ.`)
 const amount=Number(result)
 if(!Number.isFinite(amount)||amount<=0)throw new Error(`Dòng ${row}: ${label} phải lớn hơn 0.`)
 return result
}

export function parseReceiptSpreadsheet(text:string,ingredients:SupplyIngredient[]):ReceiptLine[]{
 if(text.length>1024*1024)throw new Error('Dữ liệu vượt 1 MB. Hãy chia thành các phiếu nhỏ hơn.')
 const raw=text.replace(/^\uFEFF/,'').trim()
 if(!raw)throw new Error('Chưa có dữ liệu để nhập.')
 const firstLine=raw.split(/\r?\n/,1)[0]
 const delimiter=firstLine.includes('\t')?'\t':firstLine.includes(';')?';':','
 const rows=splitDelimited(raw,delimiter)
 if(rows.length<2)throw new Error('Cần dòng tiêu đề và ít nhất một dòng nguyên liệu.')
 const headers=rows[0].map(v=>normalizeIngredient(v))
 const missing=CSV_HEADERS.filter(h=>!headers.includes(h))
 // Only five essential columns are required; other fields can be completed in the grid.
 const essential=CSV_HEADERS.slice(0,5)
 if(essential.some(h=>!headers.includes(h)))
  throw new Error('Thiếu cột bắt buộc: '+essential.filter(h=>!headers.includes(h)).join(', ')+'. Hãy dùng file mẫu.')
 if(rows.length-1>MAX_RECEIPT_LINES)throw new Error(`Một phiếu chỉ hỗ trợ tối đa ${MAX_RECEIPT_LINES} dòng.`)
 const value=(row:string[],header:string)=>row[headers.indexOf(header)]?.trim()??''
 const byCode=new Map(ingredients.map(item=>[normalizeIngredient(item.code),item]))
 const nameMap=new Map<string,SupplyIngredient[]>()
 for(const ingredient of ingredients){
  const name=normalizeIngredient(ingredient.name)
  nameMap.set(name,[...(nameMap.get(name)??[]),ingredient])
 }
 const errors:string[]=[]
 const parsed:ReceiptLine[]=[]
 rows.slice(1).forEach((row,index)=>{
  const n=index+2
  try{
   if(row.length>headers.length && row.slice(headers.length).some(v=>v.trim()))
    throw new Error('Số cột vượt tiêu đề. Kiểm tra dấu phân cách hoặc dấu phẩy trong dữ liệu.')
   const identity=value(row,'ma_nguyen_lieu')
   const candidate=byCode.get(normalizeIngredient(identity))??(
     nameMap.get(normalizeIngredient(identity))?.length===1?nameMap.get(normalizeIngredient(identity))![0]:null)
   if(!candidate)throw new Error('Không tìm thấy mã nguyên liệu hoặc tên không duy nhất: '+identity)
   const delivered=numberText(value(row,'so_luong_giao'),'Số lượng giao',n)
   const accepted=numberText(value(row,'so_luong_nhap'),'Số lượng nhập',n)
   const price=numberText(value(row,'don_gia'),'Đơn giá',n)
   const unit=value(row,'don_vi')||preferredReceiptUnit(candidate.unit)
   const expiry=value(row,'han_su_dung')
   if(expiry&&!/^\d{4}-\d{2}-\d{2}$/.test(expiry))throw new Error('Hạn sử dụng phải là YYYY-MM-DD')
   const status=(field:string):'PASS'|'PENDING'=>{
     const raw=value(row,field).toLocaleLowerCase('vi')
     return ['pass','đạt','dat','ok','1'].includes(raw)?'PASS':'PENDING'
   }
   parsed.push({...blankReceiptLine(index+1),ingredientId:candidate.id,
    quantity:accepted,deliveredQuantity:delivered,unit,unitPrice:price,
    origin:value(row,'xuat_xu'),producer:value(row,'don_vi_san_xuat'),
    expiryDate:expiry,storageLocation:value(row,'vi_tri_luu'),
    manufacturerLotCode:value(row,'ma_lo_nha_san_xuat'),lotCode:value(row,'ma_lo_noi_bo'),
    packagingStatus:status('bao_goi'),sensoryStatus:status('cam_quan'),
    rejectionReason:value(row,'ly_do_chenh_lech')})
  }catch(error){errors.push(`Dòng ${n}: ${error instanceof Error?error.message:'Dữ liệu không hợp lệ'}`)}
 })
 if(errors.length)throw new Error(errors.slice(0,8).join('\n')+(errors.length>8?`\n... và ${errors.length-8} lỗi khác.`:''))
 return parsed
}
