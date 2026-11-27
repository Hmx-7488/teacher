import fs from 'node:fs/promises';
const root='E:/develop/AIGC/VOZEB/.tmp-film-handhold-v13';
const result=JSON.parse(await fs.readFile(root+'/observed-result-5fb86d2e-22db-4edf-9acc-328b3eaedf61.json','utf8')).result;
const policy=JSON.parse(await fs.readFile(root+'/policy.json','utf8'));
const added=result.nodes.filter(n=>n.title==='K15_第二次牵手_master_v01.png');
if(added.length!==1||added[0].metadata.status!=='success')throw Error('Expected one actual uploaded K15');
const image=added[0], imageHeight=960*971/1619;
const plan={newImages:{K15:image.id},noteId:policy.defaultNewNoteId};
const spec={images:{K15:{id:image.id,title:image.title,sha256:'0FBA1D57FD84D599C5366137EC613D8BF07309B983B2436AE9B8F4E06862E9BD',naturalWidth:1619,naturalHeight:971,width:960,height:imageHeight,x:3200,y:10200}},note:{id:plan.noteId,x:3200,y:9900,width:960,height:240}};
const ops={name:'canvas_apply_ops',input:{ops:[
 {type:'update_node',id:image.id,patch:{position:{x:3200,y:10200},width:960,height:imageHeight,metadata:{naturalWidth:1619,naturalHeight:971}}},
 {type:'add_node',id:plan.noteId,nodeType:'text',title:policy.newNote.title,position:{x:3200,y:9900},width:960,height:240,metadata:{content:policy.newNote.content,fontSize:20,status:'success'}},
 {type:'connect_nodes',id:'conn-handhold-v13-K15-result',fromNodeId:policy.newSources.K15,toNodeId:image.id},
 {type:'set_viewport',viewport:{x:-1870,y:-5880,k:0.6}}
]}};
for(const [file,body] of Object.entries({'plan-input-v13.json':plan,'verification-spec-v13.json':spec,'layout-v13-ops.json':ops}))await fs.writeFile(root+'/'+file,JSON.stringify(body,null,2)+'\n');
console.log(JSON.stringify({imageId:image.id,plan,dimensions:{width:1619,height:971},ops:ops.input.ops.length}));
