import { useId, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import type { SupplyIngredient } from './lib/supplyApi'
import './IngredientSearchSelect.css'

const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLocaleLowerCase('vi').trim()

export function IngredientSearchSelect({ingredients,value,onChange,lineNumber}:{
  ingredients:SupplyIngredient[]
  value:string
  onChange:(ingredientId:string)=>void
  lineNumber:number
}){
  const listId=useId()
  const [open,setOpen]=useState(false)
  const [term,setTerm]=useState('')
  const [active,setActive]=useState(0)
  const selected=ingredients.find(item=>item.id===value)
  const query=normalize(term)
  const matches=ingredients.filter(item=>normalize(item.name).includes(query)||normalize(item.code).includes(query))
  const visible=matches.slice(0,80)
  const select=(id:string)=>{
    onChange(id)
    setTerm('')
    setOpen(false)
    setActive(0)
  }
  const keyDown=(event:KeyboardEvent<HTMLInputElement>)=>{
    if(event.key==='Escape'){setOpen(false);setTerm('');return}
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault()
      if(!open){setOpen(true);setActive(0)}
      else setActive(index=>Math.max(0,Math.min(visible.length-1,index+(event.key==='ArrowDown'?1:-1))))
    }
    if(event.key==='Enter'&&open&&visible.length){
      event.preventDefault()
      select(visible[Math.min(active,visible.length-1)].id)
    }
  }
  return <div className="ingredient-search-select" onBlur={event=>{
    if(!event.currentTarget.contains(event.relatedTarget)){
      setOpen(false)
      setTerm('')
    }
  }}>
    <div className="ingredient-search-select__field">
      <Search size={17} aria-hidden="true"/>
      <input type="text" role="combobox" aria-label={'Nguyên liệu dòng '+lineNumber}
        aria-autocomplete="list" aria-controls={listId} aria-expanded={open}
        aria-activedescendant={open&&visible.length?listId+'-item-'+active:undefined}
        required autoComplete="off"
        placeholder="Tìm theo tên hoặc mã nguyên liệu..."
        value={open?term:selected?selected.name+' · '+selected.code:''}
        onFocus={()=>{setOpen(true);setTerm('');setActive(0)}}
        onClick={()=>{if(!open){setOpen(true);setTerm('');setActive(0)}}}
        onChange={event=>{setTerm(event.target.value);setActive(0);if(value)onChange('')}}
        onKeyDown={keyDown}/>
      <ChevronDown size={16} aria-hidden="true"/>
    </div>
    {open&&<div className="ingredient-search-select__menu" id={listId} role="listbox" aria-label="Kết quả tìm nguyên liệu">
      <div className="ingredient-search-select__count">{matches.length} nguyên liệu phù hợp{matches.length>80?' · Hiển thị 80 kết quả đầu':''}</div>
      {visible.length?visible.map((item,index)=><button type="button" role="option" key={item.id}
        id={listId+'-item-'+index} aria-selected={item.id===value}
        className={'ingredient-search-select__option'+(active===index?' is-active':'')}
        onMouseDown={event=>event.preventDefault()}
        onMouseEnter={()=>setActive(index)}
        onClick={()=>select(item.id)}>
        <span><strong>{item.name}</strong><small>{item.code} · {item.unit}</small></span>
        {item.id===value&&<Check size={17} aria-hidden="true"/>}
      </button>):<p className="ingredient-search-select__empty">Không tìm thấy nguyên liệu. Thử tên khác hoặc mã nguyên liệu.</p>}
    </div>}
  </div>
}
