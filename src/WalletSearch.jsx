import {useId,useRef,useState} from 'react';
import {filterWalletSearches} from './localWalletCache.js';

// Local suggestions only: typing never triggers network lookups.
export function WalletSearch({value,recent,ready,loading,onChange,onSelect,onRemove,onClear}) {
  const [open,setOpen]=useState(false);
  const input=useRef(null);
  const menu=useRef(null);
  const id=useId();
  const matches=filterWalletSearches(recent,value);
  const visible=open&&recent.length>0&&!loading;
  function choose(entry){setOpen(false);onSelect(entry)}
  function focusInput(){input.current?.focus()}
  return <div className="wallet-input-wrap vp-wallet-search" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false)}} onKeyDown={e=>{
    if(e.key==='Escape'&&visible){e.preventDefault();focusInput();setOpen(false)}
  }}>
    <input ref={input} aria-label="Wallet address, ENS or TNS name" aria-controls={visible?id:undefined}
      aria-describedby={visible?`${id}-label`:undefined} autoComplete="off" spellCheck={false} type="text"
      placeholder="0x... / name.eth / name.trust" value={value}
      onFocus={()=>setOpen(true)} onClick={()=>setOpen(true)} onChange={e=>{onChange(e.target.value);setOpen(true)}}
      onKeyDown={e=>{
        if(e.key==='Enter'&&ready&&!loading){e.preventDefault();choose(value)}
        if(e.key==='ArrowDown'&&visible){e.preventDefault();menu.current?.querySelector('button:not(:disabled)')?.focus()}
      }}/>
    {visible&&<div className="vp-wallet-dropdown" id={id} ref={menu} role="region" aria-labelledby={`${id}-label`}>
      <div className="vp-wallet-dropdown-label" id={`${id}-label`}>Recent searches · On this device</div>
      <div className="vp-wallet-dropdown-list">
        {matches.length===0&&<p className="vp-wallet-no-match">No matching recent searches</p>}
        {matches.map(entry=><div className="vp-wallet-option" key={entry}>
          <button type="button" className="vp-wallet-choice" disabled={!ready} title={entry} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(entry)}>{entry}</button>
          <button type="button" className="vp-wallet-remove" aria-label={`Remove ${entry} from recent searches`} onMouseDown={e=>e.preventDefault()} onClick={()=>{focusInput();onRemove(entry)}}>×</button>
        </div>)}
      </div>
      <button type="button" className="vp-wallet-clear-history" title="Remove saved searches, name resolutions and personal history from this device" onMouseDown={e=>e.preventDefault()} onClick={()=>{focusInput();setOpen(false);onClear()}}>Clear history</button>
    </div>}
  </div>
}
