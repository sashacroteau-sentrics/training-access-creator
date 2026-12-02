let libraryPromise;
export function pdfLibrary() {
  if (!libraryPromise) libraryPromise=new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.src="/assets/pdf-lib.min.js";
    script.onload=()=>resolve(window.PDFLib);
    script.onerror=()=>{libraryPromise=null;reject(Error("The PDF library could not load. Try again."));};
    document.head.appendChild(script);
  });
  return libraryPromise;
}

function fitField(value,measure,width) {
  const letters=Array.from(value);
  for(let size=16;size>=8;size-=0.5) {
    if(measure(value,size)<=width)return {size,lines:[value]};
  }
  // Long fields can use both lines. Split characters only for an unbroken value.
  let cut=1, best=Infinity;
  const hasSpaces=letters.slice(0,-1).some(letter=>/\s/.test(letter));
  for(let i=1;i<letters.length;i++){
    if(hasSpaces && !/\s/.test(letters[i-1]))continue;
    const first=letters.slice(0,i).join(""),second=letters.slice(i).join("");
    const widest=Math.max(measure(first,9),measure(second,9));
    if(widest<best){best=widest;cut=i;}
  }
  return {size:Math.min(9,9*width/best),lines:[letters.slice(0,cut).join(""),letters.slice(cut).join("")]};
}

async function drawField(doc,page,bold,value,x,y,width,color) {
  try {
    const {size,lines}=fitField(value,(s,n)=>bold.widthOfTextAtSize(s,n),width);
    lines.forEach((text,i)=>page.drawText(text,{x,y:y+(lines.length-1)*4-i*10,size,font:bold,color}));
  } catch {
    // Standard PDF fonts cover Latin text. Use local system fonts for other scripts.
    const canvas=document.createElement("canvas"),scale=3;
    canvas.width=width*scale;canvas.height=22*scale;
    const ctx=canvas.getContext("2d");
    ctx.scale(scale,scale);
    const measure=(text,size)=>{ctx.font="bold "+size+"px sans-serif";return ctx.measureText(text).width;};
    const {size,lines}=fitField(value,measure,width);
    ctx.font="bold "+size+"px sans-serif";ctx.fillStyle="#133954";
    lines.forEach((text,i)=>ctx.fillText(text,0,lines.length===1?17:9+10*i));
    page.drawImage(await doc.embedPng(canvas.toDataURL("image/png")),{x,y:y-5,width,height:22});
  }
}

export async function createGuide(library,template,name,key,sample=false) {
  const {PDFDocument,StandardFonts,rgb,PDFName}=library;
  const doc=await PDFDocument.load(template);
  doc.setTitle((sample?"Sample · ":"")+"Community Portal Access Guide | "+name);
  const page=doc.getPages()[0];
  const regular=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const navy=rgb(.065,.20,.31),blue=rgb(.025,.32,.52);
  function text(value,x,y,size,font=regular,color=navy){page.drawText(value,{x,y,size,font,color});}
  text("New users: select REGISTER HERE at training.sentrics.com. Validate your account by email.",23,621,12);
  text("Check spam if needed, then select LOGIN. Existing users sign in with their current account.",23,605,12);
  text("Open the menu beside your name. Select My groups, then Join group. Enter your group key.",23,583,12);
  page.drawRectangle({x:16,y:513,width:580,height:56,color:rgb(.92,.96,.98)});
  text(sample?"SAMPLE COMMUNITY":"COMMUNITY",26,549,10,bold,blue);
  text(sample?"EXAMPLE GROUP KEY":"GROUP KEY",26,524,10,bold,blue);
  await drawField(doc,page,bold,name,154,547,430,navy);
  await drawField(doc,page,bold,key,154,522,430,navy);
  // Keep the printed URL and make its first-step label clickable in PDF readers.
  const link=doc.context.obj({Type:"Annot",Subtype:"Link",Rect:[12,331,208,348],Border:[0,0,0],
    A:{Type:"Action",S:"URI",URI:library.PDFString.of("https://training.sentrics.com")}});
  page.node.set(PDFName.of("Annots"),doc.context.obj([doc.context.register(link)]));
  return doc.save();
}

export async function downloadGuide(name,key,sample=false) {
  const [library,response]=await Promise.all([pdfLibrary(),fetch("/assets/community-guide-template.pdf")]);
  if(!response.ok)throw Error("The access guide template could not load. Try again.");
  const bytes=await createGuide(library,await response.arrayBuffer(),name,key,sample);
  const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
  const link=document.createElement("a");
  link.href=url;link.download=(sample?"Sample - ":"")+(name.replace(/[^\p{L}\p{N} -]/gu,"").trim()||"Community")+" - Sentrics LMS Access Guide.pdf";
  link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
