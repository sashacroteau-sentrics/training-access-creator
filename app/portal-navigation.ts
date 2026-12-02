import {useState} from "react";

export const newGuideLabel = "New LMS Guide";

type Screen={tutorialId:string|null,tab:string,section:string,guideId:number|null,reportGroup:number|null};
const home:Screen={tutorialId:null,tab:"Home",section:"User access",guideId:null,reportGroup:null};
export function usePortalNavigation(){
  const [path,setPath]=useState<Screen[]>([home]);
  const screen=path[path.length-1];
  const previous=path.at(-2);
  const go=(tab:string,details:Partial<Screen>={})=>{
    const next={...home,tab,...details};
    setPath(screens=>{
      const last=screens[screens.length-1];
      if(last.tutorialId===next.tutorialId && last.tab===next.tab && last.guideId===next.guideId && last.section===next.section && last.reportGroup===next.reportGroup)return screens;
      return [...screens,next];
    });
  };
  const back=()=>setPath(screens=>screens.length>1?screens.slice(0,-1):[home]);
  const openLinkedGuide=(id:number)=>setPath([home,{...home,tab:"Guide Repository"},{...home,tab:"Guide Repository",guideId:id}]);
  return {screen,previous,go,back,openLinkedGuide,reset:()=>setPath([home])};
}

export function screenLabel(screen:Screen|undefined){
  if(!screen)return "home";
  if(screen.guideId)return "community guide";
  if(screen.tab==="Management")return screen.section.toLowerCase();
  if(screen.tab===newGuideLabel)return newGuideLabel;
  return screen.tab.toLowerCase();
}
