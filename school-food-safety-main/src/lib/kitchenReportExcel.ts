/** Excel OOXML export. Self-contained; no CDN, no additional package. */
export type ReportExcelData = {
 kitchen:string; from:string; to:string; school:string; meal:string; status:string;
 plans:{date:string;school:string;meal:string;revision:string|number;status:string;servings:number|null;issues:number}[];
 ingredients:{name:string;issued:number;returned:number;unit:string}[];
};
type V=string|number|null|undefined;
type R={cells:V[];kind?:number};
const enc=new TextEncoder();
const xml=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const cols=(n:number)=>{let t='';for(let x=n+1;x;x=Math.floor((x-1)/26))t=String.fromCharCode(65+(x-1)%26)+t;return t};
const date=(s:string)=>s.replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1');
const money=(n:number)=>Number.isFinite(n)?n:0;
const css='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+
'<fonts count="5"><font><sz val="11"/><name val="Aptos"/></font>'+
'<font><b/><sz val="18"/><color rgb="FFFFFFFF"/></font>'+
'<font><b/><sz val="11"/><color rgb="FFFFFFFF"/></font>'+
'<font><b/><sz val="11"/><color rgb="FF153960"/></font>'+
'<font><sz val="10"/><color rgb="FF61728A"/></font></fonts>'+
'<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+
'<fill><patternFill patternType="solid"><fgColor rgb="FF112C4D"/></patternFill></fill>'+
'<fill><patternFill patternType="solid"><fgColor rgb="FF1C527F"/></patternFill></fill>'+
'<fill><patternFill patternType="solid"><fgColor rgb="FF135CB8"/></patternFill></fill>'+
'<fill><patternFill patternType="solid"><fgColor rgb="FFF0F5FC"/></patternFill></fill></fills>'+
'<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'+
'<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
'<cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'+
'<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0"/>'+
'<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0"/>'+
'<xf numFmtId="0" fontId="2" fillId="4" borderId="0" xfId="0"/>'+
'<xf numFmtId="0" fontId="3" fillId="5" borderId="0" xfId="0"/>'+
'<xf numFmtId="0" fontId="0" fillId="5" borderId="0" xfId="0"/>'+
'<xf numFmtId="3" fontId="3" fillId="5" borderId="0" xfId="0"/></cellXfs>'+
'<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
type Sheet={name:string;rows:R[];widths:number[];merged:string[];freeze:number};
function sheetXml(sheet:Sheet){
 const body=sheet.rows.map((row,idx)=>'<row r="'+(idx+1)+'"'+(row.kind===1?' ht="39" customHeight="1"':row.kind===3?' ht="34" customHeight="1"':'')+'>'+
 row.cells.map((v,j)=>{
  if(v===null||v===undefined||v==='')return '';
  const ref=cols(j)+(idx+1),style=row.kind??0;
  return typeof v==='number'&&Number.isFinite(v)?'<c r="'+ref+'" s="'+style+'"><v>'+v+'</v></c>':
  '<c r="'+ref+'" s="'+style+'" t="inlineStr"><is><t xml:space="preserve">'+xml(String(v))+'</t></is></c>';
 }).join('')+'</row>').join('');
 return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
 '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+
 '<sheetViews><sheetView workbookViewId="0">'+(sheet.freeze?'<pane ySplit="'+sheet.freeze+'" topLeftCell="A'+(sheet.freeze+1)+'" state="frozen"/>':'')+'</sheetView></sheetViews>'+
 '<sheetFormatPr defaultRowHeight="22"/><cols>'+sheet.widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols>'+
 '<sheetData>'+body+'</sheetData>'+ (sheet.merged.length?'<mergeCells count="'+sheet.merged.length+'">'+sheet.merged.map(r=>'<mergeCell ref="'+r+'"/>').join('')+'</mergeCells>':'')+
 '<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>'+
 '<pageSetup orientation="landscape" paperSize="9" fitToWidth="1"/></worksheet>';
}
const table=new Uint32Array(256);
for(let i=0;i<256;i++){let x=i;for(let j=0;j<8;j++)x=(x&1)?0xEDB88320^(x>>>1):(x>>>1);table[i]=x>>>0;}
function crc(bytes:Uint8Array){let n=0xFFFFFFFF;for(const b of bytes)n=table[(n^b)&255]!^(n>>>8);return(n^0xFFFFFFFF)>>>0;}
const u16=(v:DataView,i:number,n:number)=>v.setUint16(i,n,true);
const u32=(v:DataView,i:number,n:number)=>v.setUint32(i,n,true);
function makeZip(files:[string,string][]):Blob {
 const local:Uint8Array[]=[],central:Uint8Array[]=[];let offset=0;
 for(const [path,content] of files){
  const name=enc.encode(path),body=enc.encode(content),hash=crc(body);
  const l=new Uint8Array(30+name.length+body.length),lv=new DataView(l.buffer);
  u32(lv,0,0x04034b50);u16(lv,4,20);u16(lv,6,0x0800);u32(lv,14,hash);
  u32(lv,18,body.length);u32(lv,22,body.length);u16(lv,26,name.length);
  l.set(name,30);l.set(body,30+name.length);local.push(l);
  const d=new Uint8Array(46+name.length),dv=new DataView(d.buffer);
  u32(dv,0,0x02014b50);u16(dv,4,20);u16(dv,6,20);u16(dv,8,0x0800);
  u32(dv,16,hash);u32(dv,20,body.length);u32(dv,24,body.length);
  u16(dv,28,name.length);u32(dv,42,offset);d.set(name,46);central.push(d);
  offset+=l.length;
 }
 const ending=new Uint8Array(22),v=new DataView(ending.buffer);
 u32(v,0,0x06054b50);u16(v,8,files.length);u16(v,10,files.length);
 u32(v,12,central.reduce((sum,x)=>sum+x.length,0));u32(v,16,offset);
 return new Blob([...local,...central,ending] as BlobPart[],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
export function downloadKitchenReportExcel(data:ReportExcelData){
 const approved=data.plans.filter(p=>p.status==='APPROVED');
 const servings=approved.reduce((n,p)=>n+(p.servings??0),0);
 const labels:Sheet={
  name:'Tổng quan',widths:[27,27,27,27,26,25,24],freeze:3,
  merged:['A1:G1','A2:G2','A3:G3','A5:G5','A13:G13','A14:G14','A15:G15'],
  rows:[
   {cells:['BÁO CÁO TỔNG HỢP BẾP TRUNG TÂM'],kind:1},
   {cells:[data.kitchen],kind:2},
   {cells:['TỪ '+date(data.from)+'  ĐẾN '+date(data.to)],kind:2},
   {cells:[]},
   {cells:['01  |  CHỈ SỐ CHÍNH'],kind:3},
   {cells:['Thực đơn đã duyệt',approved.length,'Suất dự kiến',servings,'Phiếu xuất',data.plans.reduce((n,p)=>n+p.issues,0)],kind:4},
   {cells:['Bữa chưa có phiếu',approved.filter(p=>p.issues===0).length,'Trường',data.school],kind:5},
   {cells:[]},
   {cells:['Trường',data.school,'Bữa ăn',data.meal],kind:5},
   {cells:['Trạng thái',data.status,'Từ ngày',date(data.from)],kind:5},
   {cells:['Đến ngày',date(data.to)],kind:5},
   {cells:[]},
   {cells:['02  |  LƯU Ý SỬ DỤNG'],kind:3},
   {cells:['Số suất là dự kiến từ thực đơn đã duyệt, không phải suất thực tế phục vụ.'],kind:5},
   {cells:['Xuất ròng = Đã xuất − Nhập hoàn. Phiếu xuất không chứng minh nguyên liệu được dùng trong món.'],kind:5}
  ]
 };
 const menu:Sheet={name:'Thực đơn và phiếu xuất',widths:[19,31,18,16,25,19,18],merged:['A1:G1','A2:G2'],freeze:5,rows:[
  {cells:['THỰC ĐƠN & PHIẾU XUẤT'],kind:1},
  {cells:[data.kitchen+' · '+date(data.from)+' – '+date(data.to)],kind:2},
  {cells:[]},{cells:[]},
  {cells:['Ngày phục vụ','Trường','Bữa ăn','Phiên bản','Trạng thái duyệt','Suất dự kiến','Phiếu xuất'],kind:3},
  ...data.plans.map((p,i)=>({cells:[date(p.date),p.school,p.meal,p.revision,p.status,p.servings,p.issues],kind:i%2?5:0})),
  {cells:[]},
  {cells:['TỔNG CỘNG',null,null,null,null,servings,data.plans.reduce((n,p)=>n+p.issues,0)],kind:6}
 ]};
 const stock:Sheet={name:'Xuất và nhập hoàn',widths:[35,22,22,22,17],merged:['A1:E1','A2:E2'],freeze:5,rows:[
  {cells:['XUẤT KHO – NHẬP HOÀN'],kind:1},
  {cells:[data.kitchen+' · '+date(data.from)+' – '+date(data.to)],kind:2},
  {cells:[]},{cells:[]},
  {cells:['Nguyên liệu','Đã xuất','Nhập hoàn','Xuất ròng','Đơn vị'],kind:3},
  ...data.ingredients.map((p,i)=>({cells:[p.name,money(p.issued),money(p.returned),money(p.issued-p.returned),p.unit],kind:i%2?5:0}))
 ]};
 const sheets=[labels,menu,stock];
 const files:[string,string][]=[
  ['[Content_Types].xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>'],
  ['_rels/.rels','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
  ['xl/workbook.xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>'],
  ['xl/_rels/workbook.xml.rels','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId'+(sheets.length+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
  ['xl/styles.xml',css],
  ...sheets.map((s,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',sheetXml(s)] as [string,string])
 ];
 const url=URL.createObjectURL(makeZip(files));
 const link=document.createElement('a');
 link.href=url;link.download='Bao-cao-bep-trung-tam-'+data.from+'_'+data.to+'.xlsx';
 link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
