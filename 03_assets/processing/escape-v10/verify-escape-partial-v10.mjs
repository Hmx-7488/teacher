import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {canonical,digest,auditApproval,auditSnapshot} from './core-partial.mjs';
const require=createRequire(import.meta.url),{unzipSync}=require('E:/develop/AIGC/VOZEB/VOZEB-PRO/web/node_modules/fflate'),sharp=require('E:/develop/AIGC/VOZEB/VOZEB-PRO/web/node_modules/sharp');
const ROOT=dirname(fileURLToPath(import.meta.url)),PROJECT_ID='canvas-WDJgOmkLjskTb1IL1TzNW';
const decode=b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b).replace(/^\uFEFF/,''));
const readJSON=async p=>decode(await readFile(resolve(p)));
const sha=b=>createHash('sha256').update(b).digest('hex').toUpperCase();
const near=(a,b)=>typeof a==='number'&&Number.isFinite(a)&&Math.abs(a-b)<0.001;
const sorted=items=>[...items].sort((a,b)=>a.id.localeCompare(b.id));
export async function verifyPartial({exportZip,filmRoot,policyFile=join(ROOT,'partial-policy.json'),specFile=join(ROOT,'verification-spec-v10-partial.json'),liveFile}){
 const errors=[],report={version:'assets-v10-partial',partial:true,assetsComplete:false,pass:false,projectId:PROJECT_ID,verifiedAt:new Date().toISOString(),exportZip:resolve(exportZip),errors,media:[],exactMediaHashes:0};
 const check=(ok,message)=>{if(!ok)errors.push(message);return Boolean(ok);};
 let project;
 try{
  const root=resolve(filmRoot);check(relative(root,ROOT).startsWith('..'),'Verifier must run outside the film project');
  const [policy,spec,zipBytes]=await Promise.all([readJSON(policyFile),readJSON(specFile),readFile(resolve(exportZip))]);
  const [baseline,approval,capturedBytes]=await Promise.all([readJSON(policy.resumeBaselineFile),readJSON(policy.resumeApprovalFile),readFile(policy.capturedStateFile)]);
  check(digest(baseline)===policy.resumeBaselineSHA256,'Confirmed baseline SHA changed');
  report.v09Confirmation=auditApproval(baseline,approval,policy,true);
  const captured=decode(capturedBytes);report.partialEvidenceSHA256=sha(capturedBytes);
  report.capturedEvidence=auditSnapshot(captured,baseline,policy);
  report.archiveSHA256=sha(zipBytes);
  const archive=unzipSync(zipBytes,{filter:entry=>entry.name==='projects.json'||entry.name.startsWith('projects/'+PROJECT_ID+'/files/')});
  if(!archive['projects.json'])throw Error('No actual projects.json in ZIP');
  const exported=decode(archive['projects.json']);check(exported.app==='vozeb-pro-canvas'&&exported.version===3,'Unexpected app export version');
  const records=exported.projects?.filter(r=>r.project?.id===PROJECT_ID)||[];check(records.length===1,'Exactly one designated project must be present');
  const record=records[0];project=record?.project;if(!project)throw Error('No designated project');
  report.graphProtection=auditSnapshot({...project,projectId:project.id},baseline,policy,null,true);report.counts=report.graphProtection.counts;
  report.K10=report.graphProtection.K10;report.K11=report.graphProtection.K11;
  const pending=project.nodes.find(n=>n.id===policy.capturedNodeIds.pending);
  check(pending.metadata?.status==='needs_review'&&!pending.metadata.content&&!pending.metadata.storageKey&&!pending.metadata.serverUrl,'Unresolved K10 cannot contain media or success');
  check(!project.connections.some(e=>e.fromNodeId==='config-film-workflow-v01-K10-image'&&e.toNodeId===pending.id),'Unresolved K10 must not be linked as a finished configuration result');
  for(const [name,id] of Object.entries(policy.capturedNodeIds)){
   const n=project.nodes.find(n=>n.id===id),expected=spec.nodes?.[name];
   check(expected&&expected.id===id&&n.position?.x===expected.x&&n.position?.y===expected.y&&near(n.width,expected.width)&&near(n.height,expected.height),'Partial '+name+' geometry differs from selected layout');
  }
  const note=project.nodes.find(n=>n.id===policy.note.id);
  check(spec.note?.id===note.id&&note.position?.x===spec.note.x&&note.position?.y===spec.note.y&&near(note.width,spec.note.width)&&near(note.height,spec.note.height),'Partial note geometry differs from specification');
  report.batchNote={id:note.id,title:note.title,content:note.metadata.content};
  check(Array.isArray(record.files),'Real ZIP media manifest missing');
  const successful=project.nodes.filter(n=>n.type==='image'&&n.metadata?.status==='success');
  check(successful.length===20,'Exactly 20 successful media nodes including raw input must be present');
  for(const n of successful){
   const before=errors.length,key=n.metadata?.storageKey,item={id:n.id,title:n.title,storageKey:key,pass:false};
   const safe=typeof n.title==='string'&&basename(n.title)===n.title&&!/[\\/:]/.test(n.title)&&n.title.toLowerCase().endsWith('.png')&&typeof key==='string'&&key.startsWith('permanent/')&&!key.includes('..')&&!key.includes('\\');
   check(safe,'Unsafe successful image metadata '+n.id);
   if(safe){
    check(n.metadata.content==='/api/reference-assets/'+key&&n.metadata.serverUrl==='/api/reference-assets/'+key&&n.metadata.mimeType==='image/png','Successful image media scope/identity differs '+n.id);
    item.zipEntry='projects/'+PROJECT_ID+'/files/'+key.replaceAll('/','_')+'.png';
    const media=archive[item.zipEntry],entries=(record.files||[]).filter(f=>f.storageKey===key);
    check(entries.length===1&&entries[0].path===item.zipEntry&&entries[0].mimeType==='image/png'&&media&&entries[0].bytes===media.byteLength,'Manifest/media bytes missing or mismatched '+n.id);
    const raw=n.id===policy.capturedNodeIds.raw,k11=n.id===policy.capturedNodeIds.K11;
    item.localFile=raw?resolve(spec.rawInput?.file||''):resolve(root,'03_assets','images',n.title);
    if(raw)check(Boolean(spec.rawInput?.file)&&spec.rawInput.id===n.id&&/^[A-Fa-f0-9]{64}$/.test(spec.rawInput.sha256||''),'Raw input must have an explicit original local file and SHA, and not count as a mother image');
    const local=await readFile(item.localFile);
    item.localSHA256=sha(local);item.localBytes=local.byteLength;
    if(media){item.sha256=sha(media);item.bytes=media.byteLength;check(item.sha256===item.localSHA256,'Actual canvas/local media SHA differs '+n.id);}
    if(raw)check(item.localSHA256===spec.rawInput.sha256?.toUpperCase()&&item.sha256===spec.rawInput.sha256?.toUpperCase(),'Actual raw source bytes differ from selected input');
    if(k11){
     const expected=spec.K11;
     check(expected&&expected.id===n.id&&expected.title===n.title&&item.sha256===expected.sha256?.toUpperCase()&&item.localSHA256===expected.sha256?.toUpperCase(),'Actual K11 output SHA/title differs');
     const metadata=await sharp(Buffer.from(media||local)).metadata();item.originalDimensions={width:metadata.width,height:metadata.height,format:metadata.format};
     check(metadata.format==='png'&&metadata.width===1536&&metadata.height===1024&&n.metadata.naturalWidth===1536&&n.metadata.naturalHeight===1024,'K11 must match its actual 1536x1024 PNG');
    }
   }
   item.pass=errors.length===before;if(item.pass&&item.sha256===item.localSHA256)report.exactMediaHashes++;report.media.push(item);
  }
  check(report.exactMediaHashes===20,'All 20 successful image media, including input, must match original local bytes');
  if(liveFile){const live=await readJSON(liveFile);report.liveGraphMatchesExport=canonical(sorted(live.nodes))===canonical(sorted(project.nodes))&&canonical(sorted(live.connections))===canonical(sorted(project.connections));check(report.liveGraphMatchesExport,'Actual live graph differs from persisted exported graph');}
  report.viewport=project.viewport;report.productionCounts={qualifiedMotherImages:10,approvedMotherImages:8,pendingMotherImages:['K05','K11'],unmadeMotherImages:7,unqualifiedK10DraftsExcluded:true};
  report.original19ConfigsIdle=project.nodes.filter(n=>n.type==='config').length===19&&project.nodes.filter(n=>n.type==='config').every(n=>n.metadata?.status==='idle');check(report.original19ConfigsIdle,'Original 19 configs must stay idle');
 }catch(error){errors.push('Partial verification failed: '+error.message);}
 report.pass=errors.length===0;
 const projectOutput=join(ROOT,'canvas-classroom-escape-v10-partial.json'),verificationOutput=join(ROOT,'canvas-classroom-escape-v10-partial-verification.json');
 if(project)await writeFile(projectOutput,JSON.stringify(project,null,2)+'\n','utf8');await writeFile(verificationOutput,JSON.stringify(report,null,2)+'\n','utf8');
 return{report,projectOutput:project?projectOutput:null,verificationOutput};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args={};for(let i=2;i<process.argv.length;i+=2){if(!process.argv[i].startsWith('--')||!process.argv[i+1])throw Error('Expected --option value pairs');args[process.argv[i].slice(2).replaceAll('-','').toLowerCase()]=process.argv[i+1];}
 const r=await verifyPartial({exportZip:args.exportzip,filmRoot:args.filmroot,policyFile:args.policy,specFile:args.spec,liveFile:args.live});
 console.log(JSON.stringify({pass:r.report.pass,partial:r.report.partial,assetsComplete:false,counts:r.report.counts,exactMediaHashes:r.report.exactMediaHashes,K10:r.report.K10,K11:r.report.K11,errors:r.report.errors,projectOutput:r.projectOutput,verificationOutput:r.verificationOutput}));if(!r.report.pass)process.exitCode=1;
}
