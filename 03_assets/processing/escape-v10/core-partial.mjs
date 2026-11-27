import {canonical,digest,clone,assert,validId,checkSnapshot,auditApproval,counts as basicCounts} from './core.mjs';
export {canonical,digest,clone,assert,validId,checkSnapshot,auditApproval};
export const counts=s=>({...basicCounts(s),successfulImageNodes:s.nodes.filter(n=>n.type==='image'&&n.metadata?.status==='success').length,needsReviewImageNodes:s.nodes.filter(n=>n.type==='image'&&n.metadata?.status==='needs_review').length});
const finitePosition=p=>p&&Object.keys(p).sort().join(',')==='x,y'&&['x','y'].every(k=>typeof p[k]==='number'&&Number.isFinite(p[k]));
function validateCaptured(actual,original,policy){
 assert(actual?.type==='image'&&finitePosition(actual.position)&&actual.width>0&&actual.height>0&&Number.isFinite(actual.width)&&Number.isFinite(actual.height),'Captured node needs unchanged identity and valid geometry');
 const normalized=clone(actual);normalized.position=clone(original.position);
 if(actual.id===policy.capturedNodeIds.pending)assert(actual.width===original.width&&actual.height===original.height,'Pending task may only move, not resize');
 else{normalized.width=original.width;normalized.height=original.height;}
 if(actual.id===policy.capturedNodeIds.K11){
  const dims=[actual.metadata?.naturalWidth,actual.metadata?.naturalHeight];
  assert(canonical(dims)===canonical([original.metadata.naturalWidth,original.metadata.naturalHeight])||canonical(dims)===canonical([policy.K11Natural.width,policy.K11Natural.height]),'Only actual K11 dimensions can be corrected');
  normalized.metadata.naturalWidth=original.metadata.naturalWidth;normalized.metadata.naturalHeight=original.metadata.naturalHeight;
 }
 assert(canonical(normalized)===canonical(original),'Captured source/task/media metadata or identity changed: '+actual.id);
}
export function auditSnapshot(current,baseline,policy,_plan=null,requireLayout=false){
 checkSnapshot(current,policy);
 const nodes=new Map(current.nodes.map(n=>[n.id,n])),edges=new Map(current.connections.map(e=>[e.id,e]));
 for(const n of baseline.nodes)assert(canonical(nodes.get(n.id))===canonical(n),'Protected live node changed: '+n.id);
 for(const e of baseline.connections)assert(canonical(edges.get(e.id))===canonical(e),'Protected live edge changed: '+e.id);
 for(const n of policy.capturedNodes)validateCaptured(nodes.get(n.id),n,policy);
 for(const e of policy.capturedEdges)assert(canonical(edges.get(e.id))===canonical(e),'Recorded raw-to-pending edge must remain unchanged');
 const oldIDs=new Set(baseline.nodes.map(n=>n.id)),oldEdgeIDs=new Set(baseline.connections.map(e=>e.id));
 const added=current.nodes.filter(n=>!oldIDs.has(n.id)),addedEdges=current.connections.filter(e=>!oldEdgeIDs.has(e.id));
 const allowed=new Set([...Object.values(policy.capturedNodeIds),policy.note.id]);
 assert(added.every(n=>allowed.has(n.id)),'Any fourth new image or extra note is forbidden');
 const outputEdges=addedEdges.filter(e=>!policy.capturedEdges.some(old=>old.id===e.id));
 assert(outputEdges.length<=1&&outputEdges.every(e=>e.id==='conn-escape-v10-K11-result'&&e.fromNodeId===policy.newSources.K11&&e.toNodeId===policy.capturedNodeIds.K11),'Only the K11 config-to-result connection may be added');
 const note=nodes.get(policy.note.id);
 if(note)assert(note.type==='text'&&note.title===policy.note.title&&note.metadata?.content===policy.note.content&&note.metadata?.status==='success','Partial note must state exact K11 pending review and K10 unknown outcome');
 const task=nodes.get(policy.capturedNodeIds.pending);
 assert(task.metadata.status==='needs_review'&&!task.metadata.content&&!task.metadata.storageKey&&!task.metadata.serverUrl&&task.metadata.imageTask.id==='a0ec4490-1800-48c0-aef6-768b804a837c','K10 remains the known review task with no media output');
 if(requireLayout){
  assert(Object.entries(policy.expectedPartial).every(([k,v])=>counts(current)[k]===v)&&note&&outputEdges.length===1,'Partial layout counts or K11 note/edge incomplete');
  const k11=nodes.get(policy.capturedNodeIds.K11);assert(k11.metadata.naturalWidth===1536&&k11.metadata.naturalHeight===1024&&Math.abs(k11.height-k11.width*1024/1536)<0.001,'K11 actual dimensions/ratio not corrected');
 }
 return{pass:true,partial:true,assetsComplete:false,layoutVerified:requireLayout,projectId:policy.projectId,baselineSHA256:digest(baseline),snapshotSHA256:digest(current),counts:counts(current),protectedNodesUnchanged:62,protectedConnectionsUnchanged:76,addedNodeIds:added.map(n=>n.id),addedConnectionIds:addedEdges.map(e=>e.id),deletedNodeIds:[],deletedConnectionIds:[],K10:{status:'needs_review',qualifiedMotherImage:false,content:null,taskId:task.metadata.imageTask.id,model:task.metadata.model,errorDetails:task.metadata.errorDetails},K11:{id:policy.capturedNodeIds.K11,status:'success',reviewStatus:'待人工确认'},originalConfigsRun:0,videoOutputs:0};
}
export function validateOps(ops,current,baseline,policy,plan){
 assert(Array.isArray(ops)&&ops.length>0,'No partial layout operations supplied');auditSnapshot(current,baseline,policy,plan);
 const currentIDs=new Set(current.nodes.map(n=>n.id)),newIDs=new Set(Object.values(policy.capturedNodeIds));
 const proposed=new Map(current.nodes.map(n=>[n.id,n]));
 let noteAdded=currentIDs.has(policy.note.id),edgeAdded=current.connections.some(e=>e.id==='conn-escape-v10-K11-result');
 for(const op of ops){
  if(op.type==='update_node'){
   assert(Object.keys(op).sort().join(',')==='id,patch,type'&&newIDs.has(op.id),'Only three known new image nodes may move/resize');
   const pending=op.id===policy.capturedNodeIds.pending,k11=op.id===policy.capturedNodeIds.K11;
   const allowed=pending?['position']:k11?['position','width','height','metadata']:['position','width','height'];
   assert(Object.keys(op.patch||{}).every(k=>allowed.includes(k)),'Patch may only adjust permitted layout/dimension fields');
   if(op.patch.metadata)assert(k11&&Object.keys(op.patch.metadata).every(k=>['naturalWidth','naturalHeight'].includes(k)),'Task/raw metadata and all media identity must remain unchanged');
   const prev=proposed.get(op.id),candidate={...prev,...op.patch,metadata:{...prev.metadata,...op.patch.metadata}};
   validateCaptured(candidate,policy.capturedNodes.find(n=>n.id===op.id),policy);proposed.set(op.id,candidate);continue;
  }
  if(op.type==='add_node'){
   assert(!noteAdded&&op.id===policy.note.id&&op.nodeType==='text'&&op.title===policy.note.title&&op.metadata?.content===policy.note.content&&op.metadata.status==='success','Only exact partial note may be added');
   assert(Object.keys(op).every(k=>['type','id','nodeType','title','position','width','height','metadata'].includes(k))&&Object.keys(op.metadata).every(k=>['content','status','fontSize'].includes(k))&&finitePosition(op.position)&&op.width>0&&op.height>0,'Unsupported partial note fields');
   noteAdded=true;continue;
  }
  if(op.type==='connect_nodes'){
   assert(!edgeAdded&&Object.keys(op).sort().join(',')==='fromNodeId,id,toNodeId,type'&&op.id==='conn-escape-v10-K11-result'&&op.fromNodeId===policy.newSources.K11&&op.toNodeId===policy.capturedNodeIds.K11,'Only one exact K11 output edge may be added');edgeAdded=true;continue;
  }
  if(op.type==='set_viewport'){
   assert(Object.keys(op).sort().join(',')==='type,viewport'&&op.viewport&&['x','y','k'].every(k=>typeof op.viewport[k]==='number'&&Number.isFinite(op.viewport[k]))&&op.viewport.k>0,'Invalid viewport');continue;
  }
  throw Error('Partial workflow operation forbidden: '+op.type);
 }
 return true;
}
