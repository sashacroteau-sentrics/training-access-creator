import {pdfLibrary} from "./guide.mjs";
import {copyright,reportDate,reportRows} from "./progress-report.mjs";

// Normal report text stays selectable. The browser shapes names outside the PDF font's alphabet.
function textTools(doc){
  let context;
  function canvasContext(){
    if(!context)context=document.createElement("canvas").getContext("2d");
    return context;
  }
  function width(value,size,font){
    try{return font.widthOfTextAtSize(value,size);}
    catch{const ctx=canvasContext();ctx.font=size+"px sans-serif";return ctx.measureText(value).width;}
  }
  function wrap(value,size,font,limit){
    const lines=[];let line="";
    for(const token of String(value??"").trim().split(/\s+/u)){
      const extended=line?line+" "+token:token;
      if(width(extended,size,font)<=limit){line=extended;continue;}
      if(line)lines.push(line);
      line="";
      for(const letter of token){
        if(line&&width(line+letter,size,font)>limit){lines.push(line);line="";}
        line+=letter;
      }
    }
    lines.push(line);return lines;
  }
  async function draw(page,value,x,y,size,font,color){
    if(!value)return;
    try{font.encodeText(value);page.drawText(value,{x,y,size,font,color});}
    catch{
      const ctx=canvasContext(),scale=3,w=Math.ceil(width(value,size,font))+2,h=Math.ceil(size*1.7);
      ctx.canvas.width=w*scale;ctx.canvas.height=h*scale;ctx.scale(scale,scale);
      ctx.font=size+"px sans-serif";ctx.fillStyle="#16374a";ctx.fillText(value,0,size*1.15);
      const bitmap=await doc.embedPng(ctx.canvas.toDataURL("image/png"));
      page.drawImage(bitmap,{x,y:y-h+size*1.15,width:w,height:h});
    }
  }
  return {draw,wrap};
}

export async function createProgressPdf(library,logo,report){
  const {PDFDocument,StandardFonts,rgb}=library;
  const doc=await PDFDocument.create(),normal=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(report.name+" | Learner progress");doc.setAuthor("Sentrics");
  const {draw,wrap}=textTools(doc);
  const navy=rgb(.055,.19,.28),blue=rgb(0,.35,.53),quiet=rgb(.27,.36,.42),line=rgb(.79,.85,.88),tint=rgb(.94,.97,.98),white=rgb(1,1,1);
  const rows=reportRows(report),completed=rows.filter(row=>row.status.toLowerCase()==="completed").length;
  const columns=[{key:"learner",label:"Learner",x:44,w:126},{key:"course",label:"Assigned course",x:180,w:201},{key:"status",label:"Status",x:393,w:97},{key:"progress",label:"Progress",x:501,w:67}];
  let page,y;
  const words=(value,x,y,size,font=normal,color=navy)=>draw(page,value,x,y,size,font,color);
  function rule(y){page.drawLine({start:{x:38,y},end:{x:574,y},thickness:.65,color:line});}
  async function startPage(first){
    page=doc.addPage([612,792]);
    for(const path of logo)page.drawSvgPath(path.d,{x:38,y:757,scale:144/175,color:rgb(...path.color)});
    await words("TRAINING ACCESS",486,741,9,bold,blue);rule(724);
    y=first?687:695;
    await words("Learner progress",38,y,first?28:19,bold);y-=first?29:22;
    for(const text of wrap(report.name,first?16:12,bold,530)){await words(text,38,y,first?16:12,bold,blue);y-=first?19:15;}
    if(first){
      await words((report.sample?"Sample data · ":"")+"Prepared "+reportDate(report.checkedAt),38,y-4,10,normal,quiet);y-=20;
      page.drawRectangle({x:38,y:y-47,width:536,height:47,color:tint});
      const metrics=[["GROUP MEMBERS",report.total],["ASSIGNED COURSES",report.courses.length],["COURSE COMPLETIONS",completed]];
      for(const [i,[label,value]] of metrics.entries()){
        const x=50+i*177;await words(label,x,y-15,8,bold,quiet);await words(String(value),x,y-36,17,bold);
      }
      y-=62;
    }else y-=8;
    page.drawRectangle({x:38,y:y-23,width:536,height:23,color:blue});
    for(const col of columns)await words(col.label,col.x,y-15,10,bold,white);
    y-=23;
  }
  await startPage(true);
  if(!rows.length)await words("This group has no members.",44,y-25,11,normal,quiet);
  for(const [index,row] of rows.entries()){
    const cells=columns.map(col=>wrap(row[col.key]||(col.key==="progress"?"N/A":""),10,normal,col.w));
    const length=Math.max(...cells.map(cell=>cell.length));
    let offset=0;
    while(offset<length){
      let capacity=Math.floor((y-56-11)/13);
      if(capacity<1 || (offset===0&&length>capacity&&length<=38)){await startPage(false);capacity=Math.floor((y-56-11)/13);}
      const take=Math.min(length-offset,capacity),height=take*13+11;
      if(index%2===1)page.drawRectangle({x:38,y:y-height,width:536,height,color:tint});
      for(const [c,col] of columns.entries())for(let i=0;i<take;i++)await words(cells[c][offset+i],col.x,y-14-i*13,10);
      y-=height;rule(y);offset+=take;
    }
  }
  const pages=doc.getPages();
  for(const [index,p] of pages.entries()){
    page=p;rule(43);
    await words(copyright,38,28,8,normal,quiet);
    const count="Page "+(index+1)+" of "+pages.length;
    await words(count,574-normal.widthOfTextAtSize(count,8),28,8,normal,quiet);
  }
  return doc.save();
}

export async function progressPdf(report){
  const [lib,logo]=await Promise.all([pdfLibrary(),fetch("/assets/sentrics-logo.svg")]);
  if(!logo.ok)throw Error("The report logo could not load. Try again.");
  const svg=new DOMParser().parseFromString(await logo.text(),"image/svg+xml");
  const paths=Array.from(svg.querySelectorAll("path")).map(path=>{
    const fill=path.getAttribute("fill");
    return {d:path.getAttribute("d"),color:[1,3,5].map(i=>parseInt(fill.slice(i,i+2),16)/255)};
  });
  if(!paths.length)throw Error("The report logo could not load. Try again.");
  return new Blob([await createProgressPdf(lib,paths,report)],{type:"application/pdf"});
}
