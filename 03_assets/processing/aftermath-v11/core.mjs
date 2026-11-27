import {createHash} from 'node:crypto';
export const canonical=v=>JSON.stringify(v,(_k,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])):item);
export const digest=v=>createHash('sha256').update(canonical(v)).digest('hex');
export const clone=v=>JSON.parse(JSON.stringify(v));
export const assert=(ok,message)=>{if(!ok)throw Error(message);};
export const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]+$/.test(id);
export const counts=s=>({nodes:s.nodes.length,connections:s.connections.length,images:s.nodes.filter(n=>n.type==='image').length,configs:s.nodes.filter(n=>n.type==='config').length,texts:s.nodes.filter(n=>n.type==='text').length,videos:s.nodes.filter(n=>n.type==='video').length,successImages:s.nodes.filter(n=>n.type==='image'&&n.metadata?.status==='success').length,reviewImages:s.nodes.filter(n=>n.type==='image'&&n.metadata?.status==='needs_review').length});
const nodeMap=s=>new Map(s.nodes.map(n=>[n.id,n])),edgeMap=s=>new Map(s.connections.map(e=>[e.id,e]));
const position=p=>p&&Object.keys(p).sort().join(',')==='x,y'&&['x','y'].every(k=>typeof p[k]==='number'&&Number.isFinite(p[k]));
const sameCounts=(s,expected)=>Object.entries(expected).every(([k,v])=>counts(s)[k]===v);
export function checkSnapshot(s,p){
 assert(s?.projectId===p.projectId&&Array.isArray(s.nodes)&&Array.isArray(s.connections),'Wrong or invalid designated snapshot');
 assert(s.nodes.every(n=>validId(n.id))&&s.connections.every(e=>validId(e.id))&&nodeMap(s).size===s.nodes.length&&edgeMap(s).size===s.connections.length,'Invalid/duplicate graph IDs');
 const ids=new Set(s.nodes.map(n=>n.id));assert(s.connections.every(e=>ids.has(e.fromNodeId)&&ids.has(e.toNodeId)),'Dangling edge');
 assert(s.nodes.filter(n=>n.type==='config').length===19&&s.nodes.filter(n=>n.type==='config').every(n=>n.metadata?.status==='idle')&&!s.nodes.some(n=>n.type==='video'),'Original 19 configs must stay idle and zero videos');
 const task=nodeMap(s).get(p.pendingId);assert(task?.metadata?.status==='needs_review'&&!task.metadata.content&&!task.metadata.storageKey,'Unresolved original edit task must stay needs_review without media');
}
export function checkFrozenBaseline(s,p){
 checkSnapshot(s,p);assert(sameCounts(s,p.initialCounts),'Initial graph must be actual 66/78');
 assert(s.nodes.every(n=>p.referenceNodeHashes[n.id]===digest(n))&&s.connections.every(e=>p.referenceEdgeHashes[e.id]===digest(e)),'Live graph differs from the designated genuine partial export');
}
function rawState(actual,old,p){
 assert(actual&&position(actual.position)&&actual.width>0&&actual.height>0&&Number.isFinite(actual.width)&&Number.isFinite(actual.height),'Invalid adopted K10 geometry');
 const adopted=actual.title===p.title&&actual.metadata?.naturalWidth===p.natural.width&&actual.metadata?.naturalHeight===p.natural.height&&Math.abs(actual.height-actual.width*p.natural.height/p.natural.width)<0.001;
 const normal=clone(actual);normal.position=clone(old.position);normal.width=old.width;normal.height=old.height;
 if(adopted){normal.title=old.title;normal.metadata.naturalWidth=old.metadata.naturalWidth;normal.metadata.naturalHeight=old.metadata.naturalHeight;}
 assert(canonical(normal)===canonical(old),'K10 media/status/prompt/key or unapproved fields changed');
 return adopted;
}
export function auditAdoption(current,initial,p,requireAdopted=false){
 checkSnapshot(current,p);const nodes=nodeMap(current),edges=edgeMap(current),old=nodeMap(initial);
 assert(current.nodes.length===initial.nodes.length,'Adoption may not add/delete nodes');
 let rawAdopted=false,noteAdopted=false;
 for(const n of initial.nodes){
  const actual=nodes.get(n.id);
  if(n.id===p.rawId)rawAdopted=rawState(actual,n,p);
  else if(n.id===p.pendingId){assert(actual&&position(actual.position),'Pending task position invalid');const normal=clone(actual);normal.position=clone(n.position);assert(canonical(normal)===canonical(n),'Pending task may only move');}
  else if(n.id===p.note.id){const approved={...clone(n),title:p.note.title,metadata:{...clone(n.metadata),content:p.note.content}};noteAdopted=canonical(actual)===canonical(approved);assert(noteAdopted||canonical(actual)===canonical(n),'v10 note permits only exact K10 adoption title/content update');}
  else assert(canonical(actual)===canonical(n),'Protected initial node changed '+n.id);
 }
 for(const e of initial.connections)assert(canonical(edges.get(e.id))===canonical(e),'Protected initial edge changed '+e.id);
 const extras=current.connections.filter(e=>!initial.connections.some(o=>o.id===e.id));
 assert(extras.length<=1&&extras.every(e=>e.id===p.adoptionEdgeId&&e.fromNodeId===p.adoptionSource&&e.toNodeId===p.rawId),'Only one accepted K10 config-result edge may be added');
 if(requireAdopted)assert(rawAdopted&&noteAdopted&&extras.length===1&&sameCounts(current,p.adoptedCounts),'K10 adoption is incomplete');
 return{pass:true,requireAdopted,K10Adopted:rawAdopted&&noteAdopted&&extras.length===1,pendingTaskUnchangedExceptPosition:true,protectedOtherNodesUnchanged:63,protectedInitialEdgesUnchanged:78,baselineSHA256:digest(initial),snapshotSHA256:digest(current),counts:counts(current)};
}
export function validateAdoptionOps(ops,current,initial,p){
 assert(Array.isArray(ops)&&ops.length>0,'No adoption ops');auditAdoption(current,initial,p);
 const proposed=nodeMap(current);let newEdge=current.connections.some(e=>e.id===p.adoptionEdgeId);
 for(const op of ops){
  if(op.type==='update_node'){
   assert(Object.keys(op).sort().join(',')==='id,patch,type','Unsupported update fields');
   if(op.id===p.rawId){assert(Object.keys(op.patch||{}).every(k=>['title','position','width','height','metadata'].includes(k))&&Object.keys(op.patch.metadata||{}).every(k=>['naturalWidth','naturalHeight'].includes(k)),'K10 may only receive approved title/natural sizes/layout');const old=proposed.get(op.id),candidate={...old,...op.patch,metadata:{...old.metadata,...op.patch.metadata}};assert(rawState(candidate,nodeMap(initial).get(op.id),p),'K10 final adopted title/dimensions required');proposed.set(op.id,candidate);}
   else if(op.id===p.pendingId)assert(Object.keys(op.patch||{}).join(',')==='position'&&position(op.patch.position),'Pending task may only move');
   else if(op.id===p.note.id)assert(Object.keys(op.patch||{}).sort().join(',')==='metadata,title'&&op.patch.title===p.note.title&&Object.keys(op.patch.metadata||{}).join(',')==='content'&&op.patch.metadata.content===p.note.content,'Only exact K10 adoption note update');
   else throw Error('Existing node update outside adoption scope');continue;
  }
  if(op.type==='connect_nodes'){assert(!newEdge&&Object.keys(op).sort().join(',')==='fromNodeId,id,toNodeId,type'&&op.id===p.adoptionEdgeId&&op.fromNodeId===p.adoptionSource&&op.toNodeId===p.rawId,'Only exact accepted K10 output edge');newEdge=true;continue;}
  if(op.type==='set_viewport'){validViewport(op);continue;}
  throw Error('Adoption operation forbidden '+op.type);
 }
 return true;
}
function validViewport(op){assert(Object.keys(op).sort().join(',')==='type,viewport'&&op.viewport&&['x','y','k'].every(k=>typeof op.viewport[k]==='number'&&Number.isFinite(op.viewport[k]))&&op.viewport.k>0,'Invalid viewport');}
function image(node,shot){const key=node.metadata?.storageKey;assert(node.type==='image'&&node.metadata.status==='success'&&typeof node.title==='string'&&node.title.startsWith(shot+'_')&&node.title.endsWith('.png')&&typeof key==='string'&&key.startsWith('permanent/')&&!key.includes('..')&&!key.includes('\\')&&node.metadata.content==='/api/reference-assets/'+key&&node.metadata.serverUrl==='/api/reference-assets/'+key&&node.metadata.mimeType==='image/png'&&['naturalWidth','naturalHeight'].every(k=>node.metadata[k]>0&&Number.isFinite(node.metadata[k])),'Only real successful UI-uploaded '+shot+' PNG accepted');}
export function auditSnapshot(current,adopted,p,plan=null,complete=false){
 checkSnapshot(current,p);const nodes=nodeMap(current),edges=edgeMap(current),oldNodes=nodeMap(adopted),oldEdges=edgeMap(adopted);
 for(const n of adopted.nodes)assert(canonical(nodes.get(n.id))===canonical(n),'Protected adopted node changed '+n.id);
 for(const e of adopted.connections)assert(canonical(edges.get(e.id))===canonical(e),'Protected adopted edge changed '+e.id);
 const addedNodes=current.nodes.filter(n=>!oldNodes.has(n.id)),addedEdges=current.connections.filter(e=>!oldEdges.has(e.id)),allowed=new Set(plan?[...Object.values(plan.newImages),plan.noteId]:[]);
 assert(addedNodes.every(n=>allowed.has(n.id)),'Register exact K12/K13 real uploaded IDs first');
 assert(addedEdges.length<=2&&addedEdges.every(e=>Object.entries(plan?.newImages||{}).some(([shot,id])=>e.fromNodeId===p.newSources[shot]&&e.toNodeId===id))&&new Set(addedEdges.map(e=>e.fromNodeId+'\n'+e.toNodeId)).size===addedEdges.length,'Only two distinct K12/K13 config-result edges');
 for(const [shot,id] of Object.entries(plan?.newImages||{}))if(nodes.has(id))image(nodes.get(id),shot);
 const note=plan&&nodes.get(plan.noteId);if(note)assert(note.type==='text'&&note.title===p.newNote.title&&note.metadata?.content===p.newNote.content&&note.metadata.status==='success','Exact v11 pending review note required');
 if(complete)assert(plan&&Object.values(plan.newImages).every(id=>nodes.has(id))&&note&&addedEdges.length===2&&sameCounts(current,p.expectedComplete),'v11 batch incomplete');
 return{pass:true,batchLayoutComplete:complete,assetsStageComplete:false,projectId:p.projectId,baselineSHA256:digest(adopted),snapshotSHA256:digest(current),counts:counts(current),protectedNodesUnchanged:66,protectedEdgesUnchanged:79,K10Adopted:true,K11Confirmed:false,oldEditTaskStatus:'needs_review',newImageReviewStatus:'待人工确认',addedNodeIds:addedNodes.map(n=>n.id),addedEdgeIds:addedEdges.map(e=>e.id),plan};
}
export function validateOps(ops,current,adopted,p,plan){
 assert(Array.isArray(ops)&&ops.length>0,'No batch layout ops');auditSnapshot(current,adopted,p,plan);
 const newIDs=new Set(Object.values(plan?.newImages||{})),oldIDs=new Set(adopted.nodes.map(n=>n.id)),present=nodeMap(current),edgeIDs=new Set(current.connections.map(e=>e.id)),oldEdgeIDs=new Set(adopted.connections.map(e=>e.id)),pairs=new Set(current.connections.map(e=>e.fromNodeId+'\n'+e.toNodeId));
 for(const op of ops){
  if(op.type==='update_node'){
   assert(plan&&newIDs.has(op.id)&&!oldIDs.has(op.id)&&present.has(op.id)&&Object.keys(op).sort().join(',')==='id,patch,type'&&Object.keys(op.patch||{}).every(k=>['position','width','height','metadata'].includes(k))&&Object.keys(op.patch.metadata||{}).every(k=>['naturalWidth','naturalHeight'].includes(k)),'Only registered new image layout/natural size correction');
   const previous=present.get(op.id),candidate={...previous,...op.patch,metadata:{...previous.metadata,...op.patch.metadata}};image(candidate,Object.entries(plan.newImages).find(([,id])=>id===op.id)[0]);assert(position(candidate.position)&&candidate.width>0&&candidate.height>0,'Invalid new image geometry');present.set(op.id,candidate);continue;
  }
  if(op.type==='add_node'){
   assert(plan&&op.id===plan.noteId&&!present.has(op.id)&&!oldIDs.has(op.id)&&op.nodeType==='text'&&op.title===p.newNote.title&&op.metadata?.content===p.newNote.content&&op.metadata.status==='success','Only exact registered v11 note can be added');
   assert(Object.keys(op).every(k=>['type','id','nodeType','title','position','width','height','metadata'].includes(k))&&Object.keys(op.metadata).every(k=>['content','status','fontSize'].includes(k))&&position(op.position)&&op.width>0&&op.height>0,'Unsupported note fields');present.set(op.id,{...op,type:'text'});continue;
  }
  if(op.type==='connect_nodes'){
   assert(plan&&validId(op.id)&&!edgeIDs.has(op.id)&&!oldEdgeIDs.has(op.id)&&Object.keys(op).sort().join(',')==='fromNodeId,id,toNodeId,type'&&Object.entries(plan.newImages).some(([shot,id])=>op.fromNodeId===p.newSources[shot]&&op.toNodeId===id),'Only matching new result edges');const pair=op.fromNodeId+'\n'+op.toNodeId;assert(!pairs.has(pair)&&present.has(op.fromNodeId)&&present.has(op.toNodeId),'Duplicate or missing connection endpoints');pairs.add(pair);edgeIDs.add(op.id);continue;
  }
  if(op.type==='set_viewport'){validViewport(op);continue;}
  throw Error('Batch operation forbidden '+op.type);
 }
 return true;
}
