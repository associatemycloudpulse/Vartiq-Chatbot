const fs=require('fs')
const edit=(f,a,b)=>{let s=fs.readFileSync(f,'utf8');const crlf=s.includes('\r\n');if(crlf)s=s.replace(/\r\n/g,'\n');if(!s.includes(a)){console.error('MISSING in',f,':',a.slice(0,60));process.exit(1)}s=s.replace(a,()=>b);if(crlf)s=s.replace(/\n/g,'\r\n');fs.writeFileSync(f,s)}
module.exports=edit
