import {createHash} from 'node:crypto';
export const canonical=v=>JSON.stringify(v,(_k,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])):item);
export const digest=v=>createHash('sha256').update(canonical(v)).digest('hex');
export const clone=v=>JSON.parse(JSON.stringify(v));
export const assert=(ok,message)=>{if(!ok)throw Error(message);};
export const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]+$/.test(id);
export const counts=s=>({nodes:s.nodes.length,connections:s.connections.length,images:s.nodes.filter(n=>n.type==='image').length,configs:s.nodes.filter(n=>n.type==='config').length,texts:s.nodes.filter(n=>n.type==='text').length,videos:s.nodes.filter(n=>n.type==='video').length,successImages:s.nodes.filter(n=>n.type==='image'&&n.metadata?.status==='success').length,reviewImages:s.nodes.filter(n=>n.type==='image'&&n.metadata?.status==='needs_review').length,errorImages:s.nodes.filter(n=>n.type==='image'&&n.metadata?.status==='error').length,idleConfigs:s.nodes.filter(n=>n.type==='config'&&n.metadata?.status==='idle').length,errorConfigs:s.nodes.filter(n=>n.type==='config'&&n.metadata?.status==='error').length});
const nodeMap=s=>new Map(s.nodes.map(n=>[n.id,n])),edgeMap=s=>new Map(s.connections.map(e=>[e.id,e]));
const position=p=>p&&Object.keys(p).sort().join(',')==='x,y'&&['x','y'].every(k=>typeof p[k]==='number'&&Number.isFinite(p[k]));
const sameCounts=(s,expected)=>Object.entries(expected).every(([k,v])=>counts(s)[k]===v);
export function checkFrozenBaseline(s,p){checkSnapshot(s,p);assert(sameCounts(s,p.initialCounts),'Initial graph must be designated actual79/87');assert(s.nodes.every(n=>p.referenceNodeHashes[n.id]===digest(n))&&s.connections.every(e=>p.referenceEdgeHashes[e.id]===digest(e)),'Live79/87 objects differ from designated actual baseline; stop read-only');}

// The retained drift is evidence from a real callback, not an action performed
// by this helper. Its precise objects are locked once the scoped audit passes.
export function auditDesignatedDrift(original,current,p){
 const beforeNodes=nodeMap(original),afterNodes=nodeMap(current),beforeEdges=edgeMap(original),afterEdges=edgeMap(current);
 assert(original.projectId===p.projectId&&current.projectId===p.projectId&&original.nodes.length===78&&original.connections.length===86&&current.nodes.length===79&&current.connections.length===87,'Drift evidence must be actual78/86 to actual79/87');
 assert(beforeNodes.size===78&&afterNodes.size===79&&beforeEdges.size===86&&afterEdges.size===87,'Duplicate drift evidence IDs');
 const changed=original.nodes.filter(n=>canonical(n)!==canonical(afterNodes.get(n.id))),removed=original.nodes.filter(n=>!afterNodes.has(n.id)),added=current.nodes.filter(n=>!beforeNodes.has(n.id));
 assert(!removed.length&&changed.length===2&&changed.some(n=>n.id===p.driftNoteId)&&changed.some(n=>n.id===p.errorConfigId)&&added.length===1&&added[0].id===p.failedOutputId,'Only designated old Note, K03 config and one existing failed output may differ');
 const oldNote=beforeNodes.get(p.driftNoteId),newNote=afterNodes.get(p.driftNoteId);
 assert(position(newNote.position)&&canonical({...oldNote,position:newNote.position})===canonical(newNote),'Retained old Note may differ only in position');
 const oldConfig=beforeNodes.get(p.errorConfigId),newConfig=afterNodes.get(p.errorConfigId),allowed=['errorDetails','prompt','sourcePrompt','status'];
 const keys=[...new Set([...Object.keys(oldConfig.metadata),...Object.keys(newConfig.metadata)])].filter(k=>canonical(oldConfig.metadata[k])!==canonical(newConfig.metadata[k])).sort();
 assert(canonical(keys)===canonical(allowed)&&canonical({...oldConfig,metadata:newConfig.metadata})===canonical(newConfig)&&newConfig.metadata.status==='error'&&newConfig.metadata.errorDetails==='全部图片生成失败'&&newConfig.metadata.prompt===p.retainedK03Prompt&&newConfig.metadata.sourcePrompt===p.retainedK03Prompt,'Only the four evidenced K03 metadata fields may differ');
 const failed=added[0],addedEdges=current.connections.filter(e=>!beforeEdges.has(e.id));
 assert(failed.type==='image'&&failed.metadata.status==='error'&&!failed.metadata.content&&!failed.metadata.storageKey&&!failed.metadata.serverUrl&&failed.metadata.prompt===p.retainedK03Prompt&&failed.metadata.sourcePrompt===p.retainedK03Prompt&&failed.metadata.errorDetails==='全部图片生成失败','Retained K03 failure has no successful media');
 assert(addedEdges.length===1&&addedEdges[0].id===p.failedOutputEdgeId&&addedEdges[0].fromNodeId===p.errorConfigId&&addedEdges[0].toNodeId===p.failedOutputId&&original.connections.every(e=>canonical(afterEdges.get(e.id))===canonical(e)),'All original86 edges must match and only the evidenced failure edge may be added');
 assert(current.nodes.every(n=>p.referenceNodeHashes[n.id]===digest(n))&&current.connections.every(e=>p.referenceEdgeHashes[e.id]===digest(e)),'Current drift source changed after its exact hashes were bound');
 const pendingBefore=beforeNodes.get(p.pendingId),pendingAfter=afterNodes.get(p.pendingId);assert(canonical(pendingBefore)===canonical(pendingAfter),'Original unresolved task changed in drift evidence');
 return{pass:true,evidenceKind:'real-callback-retained-drift',authorization:'Retain actual changes; no restore/delete/status reset/retry',originalFile:p.originalReferenceFile,currentFile:p.referenceFile,originalSHA256:digest(original),currentSHA256:digest(current),originalCounts:counts(original),currentCounts:counts(current),unchangedOriginalNodes:76,unchangedOriginalEdges:86,changedNodes:changed.map(n=>({id:n.id,oldSHA256:digest(n),currentSHA256:digest(afterNodes.get(n.id)),changedFields:n.id===p.driftNoteId?['position']:allowed.map(k=>'metadata.'+k),before:n,after:afterNodes.get(n.id)})),addedNodes:[{id:failed.id,SHA256:digest(failed),object:failed}],addedEdges:[{id:addedEdges[0].id,SHA256:digest(addedEdges[0]),object:addedEdges[0]}],originalPendingUnchanged:true,K03FailedNoMedia:true,noHelperGeneration:true,noHelperRestoreOrDelete:true};
}
export function buildConfirmations(live,p){assert(nodeMap(live).get(p.confirmationNoteId)?.type==='text','Exact K17 note missing');return{[p.confirmationNoteId]:{title:p.confirmationTitle,content:p.confirmationContent}};}
export function auditAdoption(current,initial,p,requireConfirmed=false){
 checkSnapshot(current,p);const nodes=nodeMap(current),edges=edgeMap(current);assert(current.nodes.length===initial.nodes.length&&current.connections.length===initial.connections.length,'K17 approval cannot add/delete graph objects');let done=false;
 for(const n of initial.nodes){const actual=nodes.get(n.id);if(n.id===p.confirmationNoteId){const expected={...clone(n),title:p.confirmationTitle,metadata:{...clone(n.metadata),content:p.confirmationContent}};done=canonical(actual)===canonical(expected);assert(done||(!requireConfirmed&&canonical(actual)===canonical(n)),'Only exact K17 note title/content can change');}else assert(canonical(actual)===canonical(n),'Protected existing node changed '+n.id);}
 for(const e of initial.connections)assert(canonical(edges.get(e.id))===canonical(e),'Protected existing edge changed '+e.id);if(requireConfirmed)assert(done&&sameCounts(current,p.adoptedCounts),'K17 exact confirmation incomplete');return{pass:true,K17Confirmed:done,K11Confirmed:false,protectedOtherNodesUnchanged:initial.nodes.length-1,protectedEdgesUnchanged:initial.connections.length,initialSHA256:digest(initial),snapshotSHA256:digest(current),counts:counts(current)};
}
export function validateAdoptionOps(ops,current,initial,p){assert(Array.isArray(ops)&&ops.length===1,'Only one exact K17 confirmation note update');auditAdoption(current,initial,p);const op=ops[0];assert(Object.keys(op).sort().join(',')==='id,patch,type'&&op.type==='update_node'&&op.id===p.confirmationNoteId&&Object.keys(op.patch||{}).sort().join(',')==='metadata,title'&&op.patch.title===p.confirmationTitle&&Object.keys(op.patch.metadata||{}).join(',')==='content'&&op.patch.metadata.content===p.confirmationContent,'Only exact K17 confirmation title/content; all other fields forbidden');return true;}
export function validateNoteFile(note,p){assert(note&&Object.keys(note).sort().join(',')==='content,id,title'&&note.id===p.newNoteId&&note.title===p.newNoteTitle&&typeof note.content==='string'&&note.content.trim(),'Await root exact text-note.json with the prescribed id/title/content');return true;}
export function auditSnapshot(current,adopted,p,plan=null,complete=false){
 checkSnapshot(current,p);const nodes=nodeMap(current),edges=edgeMap(current),oldNodes=nodeMap(adopted),oldEdges=edgeMap(adopted);
 for(const n of adopted.nodes)assert(canonical(nodes.get(n.id))===canonical(n),'Protected adopted node changed '+n.id);for(const e of adopted.connections)assert(canonical(edges.get(e.id))===canonical(e),'Protected adopted edge changed '+e.id);
 const addedNodes=current.nodes.filter(n=>!oldNodes.has(n.id)),addedEdges=current.connections.filter(e=>!oldEdges.has(e.id));
 assert(addedNodes.length<=1&&addedNodes.every(n=>plan&&n.id===plan.noteId&&n.type==='text'),'Only registered exact acting note may be added; no images');
 const note=plan&&nodes.get(plan.noteId);if(note)assert(note.title===plan.title&&note.metadata?.content===plan.content&&note.metadata.status==='success'&&position(note.position)&&note.width>0&&note.height>0,'Acting note exact registered title/content/status must remain unchanged');
 assert(addedEdges.length<=2&&addedEdges.every(e=>plan&&Object.values(p.inputs).some(input=>e.id===input.id&&e.fromNodeId===input.fromNodeId&&e.toNodeId===plan.noteId))&&new Set(addedEdges.map(e=>e.fromNodeId+'\n'+e.toNodeId)).size===addedEdges.length,'Only exact K16/K17-to-acting-note input edges');
 if(complete)assert(plan&&note&&addedEdges.length===2&&sameCounts(current,p.expectedComplete),'Acting note layout incomplete');
 return{pass:true,actingLayoutComplete:complete,actingReviewStatus:'待确认',stage:'07-acting',videoOutputs:0,projectId:p.projectId,baselineSHA256:digest(adopted),snapshotSHA256:digest(current),counts:counts(current),protectedNodesUnchanged:adopted.nodes.length,protectedEdgesUnchanged:adopted.connections.length,K17Confirmed:true,K11Confirmed:false,oldEditTaskStatus:'needs_review',retainedK03ConfigStatus:'error',retainedK03FailedOutputId:p.failedOutputId,addedNodeIds:addedNodes.map(n=>n.id),addedEdgeIds:addedEdges.map(e=>e.id),plan};
}
export function validateOps(ops,current,adopted,p,plan){
 assert(Array.isArray(ops)&&ops.length>0,'No acting layout operations');auditSnapshot(current,adopted,p,plan);
 let notePresent=current.nodes.some(n=>n.id===p.newNoteId);const oldIDs=new Set(adopted.nodes.map(n=>n.id)),edgeIDs=new Set(current.connections.map(e=>e.id));
 for(const op of ops){
  if(op.type==='add_node'){
   assert(plan&&!notePresent&&!oldIDs.has(op.id)&&op.id===plan.noteId&&op.nodeType==='text'&&op.title===plan.title&&op.metadata?.content===plan.content&&op.metadata.status==='success','Only root exact registered text note can be created');
   assert(Object.keys(op).every(k=>['type','id','nodeType','title','position','width','height','metadata'].includes(k))&&Object.keys(op.metadata).every(k=>['content','status','fontSize'].includes(k))&&position(op.position)&&Number.isFinite(op.width)&&Number.isFinite(op.height)&&op.width>0&&op.height>0,'Unsupported new note fields');notePresent=true;continue;
  }
  if(op.type==='update_node'){
   assert(plan&&notePresent&&op.id===plan.noteId&&Object.keys(op).sort().join(',')==='id,patch,type'&&Object.keys(op.patch||{}).every(k=>['position','width','height'].includes(k)),'Only new note layout can be updated; content locked');if(op.patch.position)assert(position(op.patch.position),'Invalid note position');for(const k of ['width','height'])if(k in op.patch)assert(Number.isFinite(op.patch[k])&&op.patch[k]>0,'Invalid note size');continue;
  }
  if(op.type==='connect_nodes'){
   assert(plan&&notePresent&&Object.keys(op).sort().join(',')==='fromNodeId,id,toNodeId,type'&&Object.values(p.inputs).some(input=>input.id===op.id&&input.fromNodeId===op.fromNodeId&&op.toNodeId===plan.noteId)&&!edgeIDs.has(op.id),'Only two registered image-to-note edges');edgeIDs.add(op.id);continue;
  }
  if(op.type==='set_viewport'){validViewport(op);continue;}
  throw Error('Acting operation forbidden '+op.type);
 }
 return true;
}
function validViewport(op){assert(Object.keys(op).sort().join(',')==='type,viewport'&&op.viewport&&['x','y','k'].every(k=>typeof op.viewport[k]==='number'&&Number.isFinite(op.viewport[k]))&&op.viewport.k>0,'Invalid viewport');}

export function checkSnapshot(s,p){
 assert(s?.projectId===p.projectId&&Array.isArray(s.nodes)&&Array.isArray(s.connections),'Wrong or invalid designated snapshot');
 assert(s.nodes.every(n=>validId(n.id))&&s.connections.every(e=>validId(e.id))&&nodeMap(s).size===s.nodes.length&&edgeMap(s).size===s.connections.length,'Invalid/duplicate graph IDs');
 const ids=new Set(s.nodes.map(n=>n.id));assert(s.connections.every(e=>ids.has(e.fromNodeId)&&ids.has(e.toNodeId)),'Dangling edge');
 const nodes=nodeMap(s),configs=s.nodes.filter(n=>n.type==='config');
 assert(configs.length===19&&configs.filter(n=>n.id!==p.errorConfigId).every(n=>n.metadata?.status==='idle')&&configs.filter(n=>n.id!==p.errorConfigId).length===18&&!s.nodes.some(n=>n.type==='video'),'Exactly18 original configs idle, one bound K03error config, and zero videos required');
 const config=nodes.get(p.errorConfigId);assert(config?.type==='config'&&config.metadata?.status==='error'&&digest(config)===p.referenceNodeHashes[p.errorConfigId],'Retained K03error config must remain byte-for-byte unchanged');
 const failed=nodes.get(p.failedOutputId);assert(failed?.type==='image'&&failed.metadata?.status==='error'&&!failed.metadata.content&&!failed.metadata.storageKey&&!failed.metadata.serverUrl&&digest(failed)===p.referenceNodeHashes[p.failedOutputId],'Exact retained K03failed output must stay error without media');
 const task=nodes.get(p.pendingId);assert(task?.metadata?.status==='needs_review'&&!task.metadata.content&&!task.metadata.storageKey&&!task.metadata.serverUrl&&digest(task)===p.referenceNodeHashes[p.pendingId],'Unresolved original edit task must remain unchanged needs_review without media');
 assert(s.nodes.filter(n=>n.type==='image'&&n.metadata?.status==='error').length===1&&s.nodes.filter(n=>n.type==='image'&&n.metadata?.status==='needs_review').length===1,'No additional error/review image states are allowed');
}
