import {useEffect,useState} from "react";
import {LoaderCircle} from "lucide-react";

export type GuideTask = "review" | "apply" | "save";

const messages = {
  review: {title:"Preparing guide review", detail:"Checking the community and selected courses in TalentLMS."},
  apply: {title:"Creating the LMS guide", detail:"Checking group settings in TalentLMS."},
  save: {title:"Saving the LMS guide", detail:"Checking the group key and current course assignments."}
};

export function GuideProgress({task,stage}:{task:GuideTask,stage?:string}) {
  const [elapsed,setElapsed]=useState(0);
  useEffect(()=>{
    const start=performance.now();
    const timer=window.setInterval(()=>setElapsed(Math.floor((performance.now()-start)/1000)),1000);
    return ()=>window.clearInterval(timer);
  },[]);

  const {title,detail}=messages[task];
  const clock=Math.floor(elapsed/60)+":"+String(elapsed%60).padStart(2,"0");
  return <section className="guideProgress" aria-label="Guide progress">
    <LoaderCircle className="guideSpinner" size={24} aria-hidden="true"/>
    <div>
      <div role="status" aria-atomic="true"><strong>{title}</strong><p>{stage||detail}</p></div>
      <p className="guideWait">Please keep this page open.</p>
    </div>
    <div className="guideClock"><span>Elapsed</span><time role="timer" aria-label="Elapsed time" dateTime={"PT"+elapsed+"S"}>{clock}</time></div>
  </section>;
}
