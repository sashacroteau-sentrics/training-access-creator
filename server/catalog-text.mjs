export function parseTable(source){
  const input=String(source).replace(/^\uFEFF/,"").trim();
  if(!input)return [];
  const separator=input.split(/\r?\n/)[0].includes("\t")?"\t":",";
  const table=[];let row=[],token="",quote=false;
  for(let i=0;i<input.length;i++){
    const c=input[i];
    if(c==='"'){if(quote&&input[i+1]==='"'){token+='"';i++;}else quote=!quote;}
    else if(!quote&&c===separator){row.push(token.trim());token="";}
    else if(!quote&&(c==='\n'||c==='\r')){if(c==='\r'&&input[i+1]==='\n')i++;row.push(token.trim());if(row.some(Boolean))table.push(row);row=[];token="";}
    else token+=c;
  }
  if(quote)throw Error("A quoted field is missing its closing quotation mark.");
  row.push(token.trim());if(row.some(Boolean))table.push(row);
  if(table[0]?.map(x=>x.toLowerCase()).join("|")==="product|course code|course name")table.shift();
  return table.map((r,i)=>{if(r.length!==3||r.some(x=>!x))throw Error("Row "+(i+1)+" needs a product, course code, and course name.");return {product:r[0],code:r[1],name:r[2]};});
}
export function formatTable(rows){return [["Product","Course code","Course name"],...rows.map(r=>[r.product,r.code,r.name])].map(r=>r.map(v=>'"'+v.replaceAll('"','""')+'"').join(",")).join("\n");}
