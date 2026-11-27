import { createHash } from 'node:crypto';
export const canonical = (value) => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item);
export const digest = (value) => createHash('sha256').update(canonical(value)).digest('hex');
export const clone = (value) => JSON.parse(JSON.stringify(value));
export const assert = (condition, message) => { if (!condition) throw new Error(message); };
export const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id);
export const counts = (snapshot) => ({ nodes: snapshot.nodes.length, connections: snapshot.connections.length, images: snapshot.nodes.filter(n => n.type === 'image').length, configs: snapshot.nodes.filter(n => n.type === 'config').length, texts: snapshot.nodes.filter(n => n.type === 'text').length, videos: snapshot.nodes.filter(n => n.type === 'video').length });
const nodeMap = s => new Map(s.nodes.map(n => [n.id,n]));
const edgeMap = s => new Map(s.connections.map(n => [n.id,n]));
export function checkSnapshot(snapshot, policy) {
  assert(snapshot?.projectId === policy.projectId, 'Wrong designated canvas');
  assert(Array.isArray(snapshot.nodes) && Array.isArray(snapshot.connections), 'Invalid snapshot graph');
  assert(snapshot.nodes.every(n => validId(n.id)) && snapshot.connections.every(e => validId(e.id)), 'Invalid graph IDs');
  assert(nodeMap(snapshot).size === snapshot.nodes.length && edgeMap(snapshot).size === snapshot.connections.length, 'Duplicate graph IDs');
  const ids = new Set(snapshot.nodes.map(n => n.id));
  assert(snapshot.connections.every(e => ids.has(e.fromNodeId) && ids.has(e.toNodeId)), 'Dangling connection');
  assert(snapshot.nodes.filter(n => n.type === 'config').length === 19 && snapshot.nodes.filter(n => n.type === 'config').every(n => n.metadata?.status === 'idle'), 'All 19 configs must stay idle');
  assert(!snapshot.nodes.some(n => n.type === 'video'), 'Video outputs are outside scope');
}
export function checkFrozenBaseline(snapshot, policy) {
  checkSnapshot(snapshot, policy);
  assert(Object.entries(policy.expectedBaseline).every(([k,v]) => counts(snapshot)[k] === v), 'Freeze actual 62 nodes / 76 edges / 18 images graph before uploads');
  const nodes=nodeMap(snapshot), edges=edgeMap(snapshot);
  assert(policy.referenceNodeIds.every(id => nodes.has(id)) && policy.referenceConnectionIds.every(id => edges.has(id)), 'Designated v09 identity differs');
  assert(nodes.get(policy.approval.noteId)?.type === 'text', 'Approval note missing');
  for (const identity of policy.referenceImages) assert(nodes.get(identity.id)?.type === 'image' && nodes.get(identity.id)?.title === identity.title && nodes.get(identity.id)?.metadata?.storageKey === identity.storageKey, 'Selected v09 image identity changed');
}
export function approvedNode(original, policy) {
  return { ...clone(original), title: policy.approval.title, metadata: { ...clone(original.metadata), content: policy.approval.content } };
}
export function auditApproval(current, baseline, policy, requireApproved=false) {
  checkSnapshot(current, policy);
  const nodes=nodeMap(current), edges=edgeMap(current);
  assert(current.nodes.length === baseline.nodes.length && current.connections.length === baseline.connections.length, 'Approval may not add/delete graph objects');
  for(const node of baseline.nodes) {
    const actual=nodes.get(node.id);
    if(node.id===policy.approval.noteId) {
      const unchanged=canonical(actual)===canonical(node), approved=canonical(actual)===canonical(approvedNode(node,policy));
      assert(approved || (!requireApproved && unchanged), 'Approval permits only exact note title/content update');
    } else assert(canonical(actual)===canonical(node), 'Approval changed protected node '+node.id);
  }
  for(const edge of baseline.connections) assert(canonical(edges.get(edge.id))===canonical(edge), 'Approval changed protected edge '+edge.id);
  return {pass:true,approvalApplied:canonical(nodes.get(policy.approval.noteId))===canonical(approvedNode(nodeMap(baseline).get(policy.approval.noteId),policy)),counts:counts(current),otherNodesUnchanged:61,connectionsUnchanged:76,initialBaselineSHA256:digest(baseline),snapshotSHA256:digest(current)};
}
export function validateApprovalOps(ops, current, baseline, policy) {
  auditApproval(current, baseline, policy);
  assert(Array.isArray(ops)&&ops.length===1,'Approval is exactly one scoped update');
  const op=ops[0];
  assert(Object.keys(op).sort().join(',')==='id,patch,type' && op.type==='update_node' && op.id===policy.approval.noteId,'Only existing v09 note can be approved');
  assert(Object.keys(op.patch||{}).sort().join(',')==='metadata,title' && op.patch.title===policy.approval.title && Object.keys(op.patch.metadata||{}).join(',')==='content' && op.patch.metadata.content===policy.approval.content,'Exact approved title/content required');
  return true;
}
export function checkNewImage(node,shot) {
  const key=node.metadata?.storageKey;
  assert(node.type==='image' && node.metadata?.status==='success' && typeof node.title==='string' && node.title.startsWith(shot+'_') && node.title.toLowerCase().endsWith('.png'),'New image must be genuine successful '+shot+' PNG');
  assert(typeof key==='string' && key.startsWith('permanent/') && !key.includes('..') && !key.includes('\\') && node.metadata?.content==='/api/reference-assets/'+key && node.metadata?.serverUrl==='/api/reference-assets/'+key && node.metadata?.mimeType==='image/png','New media metadata must reference one permanent PNG');
  assert(['naturalWidth','naturalHeight'].every(k=>typeof node.metadata?.[k]==='number' && Number.isFinite(node.metadata[k]) && node.metadata[k]>0),'Actual natural dimensions required');
}
export function auditSnapshot(current,baseline,policy,plan=null,complete=false) {
  checkSnapshot(current,policy);
  const nodes=nodeMap(current),edges=edgeMap(current),oldNodes=nodeMap(baseline),oldEdges=edgeMap(baseline);
  for(const node of baseline.nodes) assert(canonical(nodes.get(node.id))===canonical(node),'Protected live node changed: '+node.id);
  for(const edge of baseline.connections) assert(canonical(edges.get(edge.id))===canonical(edge),'Protected live edge changed: '+edge.id);
  const addedNodes=current.nodes.filter(n=>!oldNodes.has(n.id));
  const addedEdges=current.connections.filter(e=>!oldEdges.has(e.id));
  const allowedIds=new Set(plan?[...Object.values(plan.newImages),plan.noteId]:[]);
  assert(addedNodes.every(n=>allowedIds.has(n.id)),'Register exact K10/K11 uploaded IDs before verification/apply');
  assert(addedEdges.length<=2 && addedEdges.every(e=>Object.entries(plan?.newImages||{}).some(([shot,id])=>e.fromNodeId===policy.newSources[shot] && e.toNodeId===id)),'Only two matching K10/K11 output edges allowed');
  assert(new Set(addedEdges.map(e=>e.fromNodeId+'\n'+e.toNodeId)).size===addedEdges.length,'Duplicate result connection');
  for(const [shot,id] of Object.entries(plan?.newImages||{})) if(nodes.has(id)) checkNewImage(nodes.get(id),shot);
  const note=plan&&nodes.get(plan.noteId);
  if(note) assert(note.type==='text' && typeof note.metadata?.content==='string' && note.metadata.content.includes('待人工确认') && ['K10','K11'].every(s=>note.metadata.content.includes(s)),'New note must name K10/K11 pending review');
  if(complete) {
    assert(plan && Object.values(plan.newImages).every(id=>nodes.has(id)) && note && addedEdges.length===2,'New batch incomplete');
    assert(Object.entries(policy.expectedComplete).every(([k,v])=>counts(current)[k]===v),'Final counts differ from 65 nodes / 78 edges / 20 images');
  }
  return {pass:true,complete,projectId:policy.projectId,baselineSHA256:digest(baseline),snapshotSHA256:digest(current),counts:counts(current),protectedNodesUnchanged:baseline.nodes.length,protectedConnectionsUnchanged:baseline.connections.length,addedNodeIds:addedNodes.map(n=>n.id),addedConnectionIds:addedEdges.map(e=>e.id),deletedNodeIds:[],deletedConnectionIds:[],plan};
}
export function validateOps(ops,current,baseline,policy,plan) {
  assert(Array.isArray(ops)&&ops.length>0,'No operations supplied');
  auditSnapshot(current,baseline,policy,plan);
  const newImages=new Set(Object.values(plan?.newImages||{})),newIds=new Set(plan?[...newImages,plan.noteId]:[]);
  const originals=new Set(baseline.nodes.map(n=>n.id)),edges=new Set(current.connections.map(e=>e.id)),oldEdges=new Set(baseline.connections.map(e=>e.id));
  const proposed=nodeMap(current),pairs=new Set(current.connections.map(e=>e.fromNodeId+'\n'+e.toNodeId));
  for(const op of ops) {
    assert(op&&typeof op==='object','Invalid operation');
    if(op.type==='update_node') {
      assert(plan&&newIds.has(op.id)&&!originals.has(op.id)&&proposed.has(op.id),'Only registered new nodes may be updated');
      assert(Object.keys(op).every(k=>['type','id','patch'].includes(k))&&Object.keys(op.patch||{}).every(k=>['title','position','width','height','metadata'].includes(k)),'Unsupported patch fields');
      assert(!op.patch?.metadata?.agentRunId,'Generation task metadata forbidden');
      const previous=proposed.get(op.id),candidate={...previous,...op.patch,metadata:{...previous.metadata,...op.patch?.metadata}};
      if(newImages.has(op.id))checkNewImage(candidate,Object.entries(plan.newImages).find(([,id])=>id===op.id)[0]);
      else assert(typeof candidate.metadata?.content==='string'&&candidate.metadata.content.includes('待人工确认'),'New note content required');
      proposed.set(op.id,candidate);continue;
    }
    if(op.type==='add_node') {
      assert(plan&&op.id===plan.noteId&&validId(op.id)&&!originals.has(op.id)&&!proposed.has(op.id)&&op.nodeType==='text','Only registered new note may be added; real images require UI upload');
      assert(Object.keys(op).every(k=>['type','id','nodeType','title','position','width','height','metadata'].includes(k))&&!op.metadata?.agentRunId&&typeof op.metadata?.content==='string'&&op.metadata.content.includes('待人工确认')&&['K10','K11'].every(s=>op.metadata.content.includes(s)),'New text note only');
      proposed.set(op.id,{...op,type:'text'});continue;
    }
    if(op.type==='connect_nodes') {
      assert(plan&&validId(op.id)&&!edges.has(op.id)&&!oldEdges.has(op.id),'Result connection ID must be new');
      assert(Object.keys(op).sort().join(',')==='fromNodeId,id,toNodeId,type'&&Object.entries(plan.newImages).some(([shot,id])=>op.fromNodeId===policy.newSources[shot]&&op.toNodeId===id),'Only matching K10/K11 result edges allowed');
      const pair=op.fromNodeId+'\n'+op.toNodeId;
      assert(proposed.has(op.fromNodeId)&&proposed.has(op.toNodeId)&&!pairs.has(pair),'Invalid/duplicate endpoints');
      pairs.add(pair);edges.add(op.id);continue;
    }
    if(op.type==='set_viewport') {
      assert(Object.keys(op).sort().join(',')==='type,viewport'&&op.viewport&&['x','y','k'].every(k=>typeof op.viewport[k]==='number'&&Number.isFinite(op.viewport[k]))&&op.viewport.k>0,'Invalid viewport');continue;
    }
    throw new Error('Operation forbidden: '+op.type);
  }
  return true;
}
