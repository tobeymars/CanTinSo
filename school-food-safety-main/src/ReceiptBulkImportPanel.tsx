import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { ClipboardPaste, Download, FileUp } from 'lucide-react'
import type { SupplyIngredient } from './lib/supplyApi'
import type { ReceiptLine } from './receipt-bulk-import'
import { CSV_TEMPLATE,MAX_RECEIPT_LINES,parseReceiptSpreadsheet } from './receipt-bulk-import'

export function ReceiptBulkImportPanel({ingredients,count,onImport}:{
 ingredients:SupplyIngredient[];count:number;onImport:(rows:ReceiptLine[])=>void
}){
 const fileRef=useRef<HTMLInputElement>(null)
 const [paste,setPaste]=useState('')
 const [error,setError]=useState('')
 const [info,setInfo]=useState('')
 function importText(text:string){
  setError('');setInfo('')
  try{
   const parsed=parseReceiptSpreadsheet(text,ingredients)
   if(!window.confirm(`Nhập ${parsed.length} dòng sẽ thay thế ${count} dòng chưa lưu trong biểu mẫu. Tiếp tục?`))return
   onImport(parsed)
   setPaste('')
   setInfo(`Đã đưa ${parsed.length} dòng vào bảng. Hãy rà soát số lượng, giá, hạn sử dụng và kết quả kiểm nhận trước khi ghi sổ.`)
  }catch(e){setError(e instanceof Error?e.message:'Dữ liệu không hợp lệ.')}
 }
 async function fileChange(event:ChangeEvent<HTMLInputElement>){
  const file=event.target.files?.[0]
  event.target.value=''
  if(!file)return
  if(!/\.((csv)|(tsv)|(txt))$/i.test(file.name)){setError('Chỉ nhận file CSV, TSV hoặc TXT. Với Excel hãy sao chép bảng và dán vào ô bên dưới.');return}
  if(file.size>1024*1024){setError('File vượt giới hạn 1 MB.');return}
  try{importText(await file.text())}catch{setError('Không thể đọc file đã chọn.')}
 }
 function template(){
  const url=URL.createObjectURL(new Blob([CSV_TEMPLATE],{type:'text/csv;charset=utf-8;'}))
  const link=document.createElement('a')
  link.href=url;link.download='CanTinSo_mau_nhap_kho_hang_loat.csv'
  document.body.appendChild(link);link.click();link.remove()
  URL.revokeObjectURL(url)
 }
 return <section className="receipt-import-panel">
  <div className="receipt-import-panel__heading">
   <div><strong>Nhập nhanh nhiều nguyên liệu</strong>
    <p>Hỗ trợ tối đa {MAX_RECEIPT_LINES} dòng trong một phiếu. Có thể sao chép vùng dữ liệu từ Excel rồi dán trực tiếp, hoặc tải CSV lên. Cột mã nguyên liệu phải khớp danh mục CanTinSo.</p></div>
   <div className="receipt-import-panel__actions">
    <button type="button" className="outline" onClick={template}><Download size={15}/> Tải file mẫu CSV</button>
    <button type="button" className="outline" onClick={()=>fileRef.current?.click()}><FileUp size={15}/> Nhập CSV / TSV</button>
    <input ref={fileRef} hidden type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" onChange={e=>void fileChange(e)}/>
   </div>
  </div>
  <label className="receipt-import-panel__paste"><span><ClipboardPaste size={16}/> Dán dữ liệu từ Excel (bao gồm dòng tiêu đề)</span>
   <textarea rows={4} value={paste} onChange={e=>setPaste(e.target.value)}
     placeholder="ma_nguyen_lieu    so_luong_giao    so_luong_nhap    don_vi    don_gia ..."/>
  </label>
  <div className="receipt-import-panel__actions">
   <button type="button" className="primary" disabled={!paste.trim()} onClick={()=>importText(paste)}>Đưa dữ liệu vào bảng</button>
   <span className="muted">Không tự ghi kho khi nhập file. Cần kiểm tra, bổ sung hồ sơ và xác nhận phiếu.</span>
  </div>
  {error&&<p className="receipt-import-panel__error" role="alert" style={{whiteSpace:'pre-wrap'}}>{error}</p>}
  {info&&<p className="receipt-import-panel__success" role="status">{info}</p>}
 </section>
}
