import {useEffect,useId,useRef,useState} from 'react'
// Select-only combobox: options stay in the popup, focus stays on the trigger.
export function ObsidianSelect({label,value,options,onChange}) {
  const id=useId(), root=useRef(null), trigger=useRef(null), [open,setOpen]=useState(false),[active,setActive]=useState(0)
  const selected=Math.max(0,options.findIndex(o=>o.value===value))
  const choose=i=>{if(options[i])onChange(options[i].value);setOpen(false)}
  useEffect(()=>{if(!open)return;const close=e=>{if(!root.current?.contains(e.target))setOpen(false)};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close)},[open])
  useEffect(()=>{if(!open)return;const el=document.getElementById(`${id}-${active}`),list=document.getElementById(`${id}-list`);if(!el||!list)return;const top=el.offsetTop,bottom=top+el.offsetHeight;if(top<list.scrollTop)list.scrollTop=top;else if(bottom>list.scrollTop+list.clientHeight)list.scrollTop=bottom-list.clientHeight},[id,active,open])
  function key(e){
    if(!options.length)return
    if(e.key==='Escape'){if(open){e.preventDefault();setOpen(false)};return}
    if(e.key==='Tab'){setOpen(false);return}
    if(['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(e.key)){
      e.preventDefault()
      if(!open){setActive(e.key==='Home'?0:e.key==='End'?options.length-1:selected);setOpen(true);return}
      if(e.key==='Enter'||e.key===' '){choose(active);return}
      setActive(i=>e.key==='Home'?0:e.key==='End'?options.length-1:Math.max(0,Math.min(options.length-1,i+(e.key==='ArrowDown'?1:-1))))
    }else if(e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey){const i=options.findIndex(o=>o.label.toLowerCase().startsWith(e.key.toLowerCase()));if(i>=0){e.preventDefault();setActive(i);setOpen(true)}}
  }
  return <div className="ob-select" ref={root}><span id={`${id}-label`}>{label}</span><button ref={trigger} type="button" className="ob-select-trigger" role="combobox" aria-labelledby={`${id}-label ${id}-value`} aria-expanded={open} aria-controls={`${id}-list`} aria-haspopup="listbox" aria-activedescendant={open?`${id}-${active}`:undefined} disabled={!options.length} onBlur={()=>setOpen(false)} onClick={()=>{setActive(selected);setOpen(v=>!v)}} onKeyDown={key}><span id={`${id}-value`}>{options[selected]?.label??'Unavailable'}</span><span aria-hidden="true">⌄</span></button><div id={`${id}-list`} role="listbox" aria-labelledby={`${id}-label`} hidden={!open} className="ob-select-options">{options.map((o,i)=><div id={`${id}-${i}`} key={o.value} role="option" aria-selected={o.value===value} data-active={i===active} onMouseDown={e=>e.preventDefault()} onClick={()=>{choose(i);trigger.current?.focus()}}>{o.label}{o.value===value&&<span aria-hidden="true">✓</span>}</div>)}</div></div>
}
