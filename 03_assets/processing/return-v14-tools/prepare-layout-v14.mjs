import fs from 'node:fs/promises';
const root='E:/develop/AIGC/VOZEB/.tmp-film-return-v14';
const result=JSON.parse(await fs.readFile(root+'/observed-result-9b4d4897-aaa4-4ce3-9495-83d852c4f31a.json','utf8')).result;
const policy=JSON.parse(await fs.readFile(root+'/policy.json','utf8'));
const selected=JSON.parse(await fs.readFile(root+'/selected-asset-v14.json','utf8'));
const added=result.nodes.filter(n=>n.title===selected.file);
if(added.length!==1||added[0].metadata.status!=='success')throw Error('Expected one actual uploaded K16');
const image=added[0], height=960*selected.height/selected.width;
const plan={newImages:{K16:image.id},noteId:policy.defaultNewNoteId};
const spec={images:{K16:{id:image.id,title:image.title,sha256:selected.sha256,naturalWidth:selected.width,naturalHeight:selected.height,width:960,height,x:3200,y:11300}},note:{id:plan.noteId,x:3200,y:11000,width:960,height:240}};
const ops={name:'canvas_apply_ops',input:{ops:[
 {type:'update_node',id:image.id,patch:{position:{x:3200,y:11300},width:960,height,metadata:{naturalWidth:selected.width,naturalHeight:selected.height}}},
 {type:'add_node',id:plan.noteId,nodeType:'text',title:policy.newNote.title,position:{x:3200,y:11000},width:960,height:240,metadata:{content:policy.newNote.content,fontSize:20,status:'success'}},
 {type:'connect_nodes',id:'conn-return-v14-K16-result',fromNodeId:policy.newSources.K16,toNodeId:image.id},
 {type:'set_viewport',viewport:{x:-1870,y:-6540,k:0.6}}
]}};
for(const [file,body] of Object.entries({'plan-input-v14.json':plan,'verification-spec-v14.json':spec,'layout-v14-ops.json':ops}))await fs.writeFile(root+'/'+file,JSON.stringify(body,null,2)+'\n');
console.log(JSON.stringify({imageId:image.id,naturalWidth:selected.width,naturalHeight:selected.height,ops:4}));
