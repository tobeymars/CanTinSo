import { useEffect, useRef, useState } from 'react';
import { Calculator, Delete, X } from 'lucide-react';
import './MiniCalculator.css';

type Operator = '+' | '-' | '×' | '÷';
type CalcState = {
  entry: string;
  left: number | null;
  operator: Operator | null;
  fresh: boolean;
  error: string;
  expression: string;
};
const initial = (): CalcState => ({entry:'0',left:null,operator:null,fresh:false,error:'',expression:''});
const pretty = (text:string) => {
  if(text==='Lỗi') return text;
  const [integer,decimal] = text.split('.');
  const sign = integer?.startsWith('-') ? '-' : '';
  const digits = sign ? integer!.slice(1) : integer!;
  return sign+digits.replace(/\B(?=(\d{3})+(?!\d))/g,'.')+(decimal!==undefined?','+decimal:'');
};
const calculate = (a:number,b:number,op:Operator):number => {
  if(op==='+') return a+b;
  if(op==='-') return a-b;
  if(op==='×') return a*b;
  return a/b;
};
const compact = (n:number):string|null => {
  if(!Number.isFinite(n)) return null;
  const rounded = Number(n.toPrecision(12));
  if(!Number.isFinite(rounded)||Math.abs(rounded)>=1e15) return null;
  return String(Object.is(rounded,-0)?0:rounded);
};
function press(state:CalcState,key:string):CalcState {
  if(key==='C')return initial();
  if(state.error && !/^\d$|^\.$/.test(key))return state;
  const current = state.error ? initial() : state;
  if(/^\d$/.test(key)){
    const entry = current.fresh ? key : current.entry==='0'?key:current.entry+key;
    if(entry.replace(/[^\d]/g,'').length>14)return current;
    return {...current,entry,fresh:false,error:'',expression:current.fresh && !current.operator?'':current.expression};
  }
  if(key==='.'){
    if(current.fresh)return {...current,entry:'0.',fresh:false,expression:current.operator?current.expression:''};
    if(current.entry.includes('.'))return current;
    return {...current,entry:current.entry+'.'};
  }
  if(key==='⌫'){
    if(current.fresh)return {...current,entry:'0',fresh:false};
    const next=current.entry.slice(0,-1);
    return {...current,entry:next===''||next==='-'?'0':next};
  }
  if(key==='±')return {...current,entry:current.entry==='0'?'0':current.entry.startsWith('-')?current.entry.slice(1):'-'+current.entry};
  if(key==='%')return {...current,entry:compact(Number(current.entry)/100)??current.entry};
  if(['+','-','×','÷'].includes(key)){
    const op=key as Operator;
    const n=Number(current.entry);
    if(current.operator && current.left!==null && !current.fresh){
      const result=compact(calculate(current.left,n,current.operator));
      if(result===null) return {...current,error:'Không thể tính',entry:'Lỗi'};
      return {...current,left:Number(result),operator:op,entry:result,fresh:true,expression:pretty(result)+' '+op};
    }
    return {...current,left:n,operator:op,fresh:true,expression:pretty(current.entry)+' '+op};
  }
  if(key==='=' && current.operator && current.left!==null){
    const result=compact(calculate(current.left,Number(current.entry),current.operator));
    if(result===null)return {...current,error:current.operator==='÷'&&Number(current.entry)===0?'Không thể chia cho 0':'Kết quả không hợp lệ',entry:'Lỗi'};
    return {entry:result,left:null,operator:null,fresh:true,error:'',expression:pretty(String(current.left))+' '+current.operator+' '+pretty(current.entry)+' ='};
  }
  return current;
}

const keys=['C','±','%','÷','7','8','9','×','4','5','6','-','1','2','3','+','⌫','0','.','='];
export default function MiniCalculator(){
  const [open,setOpen]=useState(false);
  const [state,setState]=useState<CalcState>(initial);
  const container=useRef<HTMLDivElement>(null);
  const display=useRef<HTMLDivElement>(null);
  const apply=(key:string)=>setState(value=>press(value,key));
  useEffect(()=>{
    if(!open)return;
    display.current?.focus();
    const outside=(event:PointerEvent)=>{
      if(container.current && !container.current.contains(event.target as Node))setOpen(false);
    };
    const keyboard=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){setOpen(false);return;}
      // Avoid typing into forms in the underlying page.
      const target=event.target as HTMLElement|null;
      if(target?.closest('input,textarea,select,[contenteditable="true"]'))return;
      const translated=event.key==='*'?'×':event.key==='/'?'÷':event.key==='Enter'?'=':event.key==='Backspace'?'⌫':event.key===','?'.':event.key==='Delete'?'C':event.key;
      if(/^\d$/.test(translated) || ['+','-','×','÷','.','=','⌫','C','%'].includes(translated)){
        event.preventDefault();apply(translated);
      }
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',keyboard);
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',keyboard);};
  },[open]);
  return <div className="mini-calculator-root" ref={container}>
    <button type="button" className="icon-button mini-calculator-toggle" title="Máy tính nhanh" aria-label="Mở máy tính nhanh"
      aria-haspopup="true" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>
      <Calculator size={19}/>
    </button>
    {open&&<section className="mini-calculator" aria-label="Máy tính mini">
      <header><span><Calculator size={16}/> Máy tính nhanh</span><button type="button" aria-label="Đóng máy tính" onClick={()=>setOpen(false)}><X size={16}/></button></header>
      <div className="mini-calculator-display" ref={display} tabIndex={-1} aria-live="polite">
        <small>{state.error||state.expression||'Nhập phép tính'}</small>
        <strong title={pretty(state.entry)}>{pretty(state.entry)}</strong>
      </div>
      <div className="mini-calculator-keys">
        {keys.map((key,index)=><button type="button" key={index} onClick={()=>apply(key)}
          className={key==='='?'is-equals':['÷','×','-','+'].includes(key)?'is-operator':['C','±','%','⌫'].includes(key)?'is-secondary':''}
          aria-label={key==='⌫'?'Xóa một chữ số':key==='C'?'Xóa tất cả':key==='±'?'Đổi dấu':key==='÷'?'Chia':key==='×'?'Nhân':key==='='?'Bằng':key}
        >{key==='⌫'?<Delete size={18}/>:key}</button>)}
      </div>
      <p className="mini-calculator-help">Hỗ trợ bàn phím · Esc để đóng</p>
    </section>}
  </div>;
}
