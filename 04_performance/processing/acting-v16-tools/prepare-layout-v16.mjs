import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
const work='E:/develop/AIGC/VOZEB/.tmp-film-acting-v16';
const bytes=await fs.readFile(work+'/text-note.json');
const note=JSON.parse(bytes);
const plan={expectedFileSHA256:createHash('sha256').update(bytes).digest('hex').toUpperCase()};
const spec={note:{id:note.id,x:4270,y:12400,width:900,height:740}};
const ops={name:'canvas_apply_ops',input:{ops:[
 {type:'add_node',id:note.id,nodeType:'text',title:note.title,position:{x:4270,y:12400},width:900,height:740,metadata:{content:note.content,fontSize:24,status:'success'}},
 {type:'connect_nodes',id:'conn-acting-v16-K16-input',fromNodeId:'image-pKmbKXQUcHMCl8zL1bEA0',toNodeId:note.id},
 {type:'connect_nodes',id:'conn-acting-v16-K17-input',fromNodeId:'image-KgWryDUCYZ71ZWT7kB9gV',toNodeId:note.id},
 {type:'set_viewport',viewport:{x:-1230,y:-4840,k:0.4}}
]}};
for(const [file,body] of Object.entries({'plan-input-v16.json':plan,'verification-spec-v16.json':spec,'layout-v16-ops.json':ops}))await fs.writeFile(work+'/'+file,JSON.stringify(body,null,2)+'\n');
console.log(JSON.stringify({noteId:note.id,exactFileSHA256:plan.expectedFileSHA256,operations:4,connections:2}));
