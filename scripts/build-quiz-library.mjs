import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {recordings,normalize} from "../akb-song-quiz/songs.mjs";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../akb-song-quiz");
const choices=JSON.parse(fs.readFileSync(path.join(root,"audio-map.json"),"utf8"));
const rows=[];
for(const e of fs.readdirSync(path.join(root,"audio"),{withFileTypes:true})){
 if(!e.isFile()||!/.(mp3|m4a|aac|flac|ogg|wav)$/i.test(e.name))continue;
 const candidates=recordings.filter(s=>normalize(s.title)===normalize(path.basename(e.name,path.extname(e.name))));
 const explicit=Object.hasOwn(choices,e.name);
 const id=explicit?choices[e.name]:(candidates.length===1?candidates[0].id:null);
 const song=recordings.find(s=>s.id===id);
 rows.push({file:e.name,id,title:song?.title,status:explicit&&id===null?"ignored":song?"ready":explicit?"invalid":candidates.length>1?"ambiguous":"unknown",candidates:candidates.map(s=>({id:s.id,title:s.title}))});
}
const manifest={};
for(const row of rows){
 if(row.status==="ready"&&rows.filter(r=>r.id===row.id&&r.status!=="ignored").length>1)row.status="duplicate";
 if(!fs.statSync(path.join(root,"audio",row.file)).size)row.status="empty";
 if(row.status==="ready")manifest[row.id]="./audio/"+encodeURIComponent(row.file);
}
fs.writeFileSync(path.join(root,"licensed-audio.json"),JSON.stringify(manifest,null,2)+String.fromCharCode(10));
fs.writeFileSync(path.join(root,"audio-report.json"),JSON.stringify({ready:Object.keys(manifest).length,rows},null,2)+String.fromCharCode(10));
console.log(JSON.stringify({ready:Object.keys(manifest).length,pending:rows.filter(r=>!["ready","ignored"].includes(r.status))}));
