import {clean,fail,idOf} from "./lms.mjs";

const learnersPerPage=7;

// Membership defines the roster. Only training assigned to this group appears in the report.
export async function communityProgress(lms,gid,page){
  if(!Number.isSafeInteger(page) || page<1)fail("Choose a valid report page.");
  const [group,roster,assigned]=await Promise.all([
    lms.one("groups/"+gid),lms.list("groups/"+gid+"/users"),lms.list("groups/"+gid+"/courses")
  ]);
  const members=roster.map(row=>{
    const id=idOf(row,"user");
    const user=row.user??row;
    return {id,name:clean([user.name,user.surname].filter(Boolean).join(" ")) || "User "+id};
  }).sort((a,b)=>a.name.localeCompare(b.name)||a.id-b.id);
  const courses=assigned.map(row=>({id:idOf(row,"course"),name:row.name??row.course?.name??row.course_name??"Unnamed course"}));
  // Exports span multiple authorized pages. Detect roster or course changes between reads.
  const snapshot=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([group.name,members,courses])));
  const rosterVersion=Array.from(new Uint8Array(snapshot),byte=>byte.toString(16).padStart(2,"0")).join("");
  const pages=Math.max(1,Math.ceil(members.length/learnersPerPage));
  const current=Math.min(page,pages);
  const visible=members.slice((current-1)*learnersPerPage,current*learnersPerPage);
  const learners=[];
  for(let i=0;i<visible.length;i+=3){
    const batch=await Promise.all(visible.slice(i,i+3).map(async member=>{
      const data=courses.length?await lms.one("users/"+member.id+"/courses"):{courses:[]};
      const enrollments=Array.isArray(data)?data:data?.courses;
      if(!Array.isArray(enrollments))fail("TalentLMS returned an unreadable learner report. Refresh to try again.",502);
      const byCourse=new Map(enrollments.map(row=>[idOf(row,"course"),row]));
      const progress=courses.map(course=>{
        const row=byCourse.get(course.id);
        const percentage=row?.completion_percentage;
        const numeric=percentage==null||percentage===""?NaN:Number(percentage);
        return {courseId:course.id,status:row?clean(row.completion_status)||"unavailable":"not_enrolled",
          percent:Number.isFinite(numeric)&&numeric>=0&&numeric<=100?numeric:null};
      });
      return {...member,progress};
    }));
    learners.push(...batch);
  }
  return {name:group.name,rosterVersion,total:members.length,page:current,pages,courses,learners,checkedAt:Date.now()};
}
