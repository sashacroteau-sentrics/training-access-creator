import {useMemo,useState,type KeyboardEvent} from "react";
import type {GuideSummary} from "./guide-library";

type Props={
  id:string, value:string, guides:GuideSummary[], disabled:boolean, placeholder:string,
  onChange:(value:string)=>void, onChoose:(name:string)=>void
};

const searchable=(value:string)=>value.normalize("NFKD").replace(/\p{M}/gu,"")
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();

export function CommunitySearchInput({id,value,guides,disabled,placeholder,onChange,onChoose}:Props){
  const [open,setOpen]=useState(false),[active,setActive]=useState(-1);
  const groups=useMemo(()=>guides.map(({gid,name})=>({gid,name,text:searchable(name)})),[guides]);
  const query=searchable(value);
  const suggestions=useMemo(()=>{
    if(query.length<2)return [];
    const terms=query.split(" ");
    return groups.filter(group=>terms.every(term=>group.text.includes(term)))
      .sort((a,b)=>Number(b.text===query)-Number(a.text===query) ||
        Number(b.text.startsWith(query))-Number(a.text.startsWith(query)) || a.name.localeCompare(b.name) || a.gid-b.gid)
      .slice(0,7);
  },[groups,query]);
  const expanded=open && !disabled && suggestions.length>0;
  const choose=(name:string)=>{setOpen(false);setActive(-1);onChoose(name);};
  function keyDown(event:KeyboardEvent<HTMLInputElement>){
    if(event.nativeEvent.isComposing)return;
    if(event.key==="Escape"){setOpen(false);setActive(-1);return;}
    if((event.key==="ArrowDown" || event.key==="ArrowUp") && suggestions.length){
      event.preventDefault();setOpen(true);
      const last=suggestions.length-1;
      setActive(i=>event.key==="ArrowDown"?Math.min(last,i+1):i<0?last:Math.max(0,i-1));
    }else if(event.key==="Enter"){
      if(expanded && suggestions[active]){event.preventDefault();choose(suggestions[active].name);}
      else setOpen(false);
    }
  }
  const listId=id+"-suggestions";
  return <div className="communitySearchField">
    <input id={id} role="combobox" aria-autocomplete="list" aria-expanded={expanded}
      aria-controls={expanded?listId:undefined} aria-activedescendant={expanded&&active>=0?listId+"-"+active:undefined}
      autoComplete="off" disabled={disabled} required minLength={2} maxLength={150} placeholder={placeholder} value={value}
      onFocus={()=>{setOpen(true);setActive(-1);}} onBlur={()=>{setOpen(false);setActive(-1);}}
      onKeyDown={keyDown} onChange={event=>{onChange(event.target.value);setActive(-1);setOpen(true);}}/>
    {expanded&&<ul id={listId} role="listbox" className="communitySuggestions" aria-label="Matching communities">
      {suggestions.map((group,i)=><li key={group.gid} id={listId+"-"+i} role="option" aria-selected={i===active}
        onMouseDown={event=>event.preventDefault()} onClick={()=>choose(group.name)}>{group.name}</li>)}
    </ul>}
  </div>;
}
