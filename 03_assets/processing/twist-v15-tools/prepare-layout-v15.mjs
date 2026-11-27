import fs from 'node:fs/promises';
const root='E:/develop/AIGC/VOZEB/.tmp-film-twist-v15';
const result=JSON.parse(await fs.readFile(root+'/observed-result-cbb8c2ff-b0fa-4aa9-b3aa-951ed3439757.json','utf8')).result;
const policy=JSON.parse(await fs.readFile(root+'/policy.json','utf8'));
const selected=JSON.parse(await fs.readFile(root+'/selected-asset-v15.json','utf8'));
const added=result.nodes.filter(n=>n.title===selected.file);
if(added.length!==1||added[0].metadata.status!=='success')throw Error('Expected actual uploaded K17');
const image=added[0],height=960*selected.height/selected.width;
const plan={newImages:{K17:image.id},noteId:policy.defaultNewNoteId};
const spec={images:{K17:{id:image.id,title:image.title,sha256:selected.sha256,naturalWidth:selected.width,naturalHeight:selected.height,width:960,height,x:3200,y:12400}},note:{id:plan.noteId,x:3200,y:12100,width:960,height:280}};
const ops={name:'canvas_apply_ops',input:{ops:[
 {type:'update_node',id:image.id,patch:{position:{x:3200,y:12400},width:960,height,metadata:{naturalWidth:selected.width,naturalHeight:selected.height}}},
 {type:'add_node',id:plan.noteId,nodeType:'text',title:policy.newNote.title,position:{x:3200,y:12100},width:960,height:280,metadata:{content:policy.newNote.content,fontSize:20,status:'success'}},
 {type:'connect_nodes',id:'conn-twist-v15-K17-result',fromNodeId:policy.newSources.K17,toNodeId:image.id},
 {type:'set_viewport',viewport:{x:-1870,y:-7200,k:0.6}}
]}};
for(const [file,body] of Object.entries({'plan-input-v15.json':plan,'verification-spec-v15.json':spec,'layout-v15-ops.json':ops}))await fs.writeFile(root+'/'+file,JSON.stringify(body,null,2)+'\n');
console.log(JSON.stringify({imageId:image.id,naturalWidth:selected.width,naturalHeight:selected.height,ops:4}));
