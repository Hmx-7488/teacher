import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {canonical,auditAdoption,auditSnapshot} from './core.mjs';
const require=createRequire(import.meta.url),{unzipSync}=require('E:/develop/AIGC/VOZEB/VOZEB-PRO/web/node_modules/fflate'),sharp=require('E:/develop/AIGC/VOZEB/VOZEB-PRO/web/node_modules/sharp');
const ROOT=dirname(fileURLToPath(import.meta.url)),ID='canvas-WDJgOmkLjskTb1IL1TzNW';
const parse=b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b).replace(/^\uFEFF/,'')),readJSON=async p=>parse(await readFile(resolve(p)));
const sha=b=>createHash('sha256').update(b).digest('hex').toUpperCase(),near=(a,b)=>typeof a==='number'&&Number.isFinite(a)&&Math.abs(a-b)<0.001,sorted=v=>[...v].sort((a,b)=>a.id.localeCompare(b.id));
export async function verifyAftermath({exportZip,filmRoot,specFile,liveFile,policyFile=join(ROOT,'policy.json'),initialFile=join(ROOT,'initial-baseline-live.json'),adoptedFile=join(ROOT,'adopted-baseline-live.json'),planFile=join(ROOT,'plan.json')}){
 const errors=[],report={version:'assets-v11',projectId:ID,pass:false,assetsStageComplete:false,verifiedAt:new Date().toISOString(),errors,media:[],exactMediaHashes:0};let project;
 const check=(ok,message)=>{if(!ok)errors.push(message);return Boolean(ok);};
 try{
  const [policy,initial,adopted,plan,spec,bytes]=await Promise.all([readJSON(policyFile),readJSON(initialFile),readJSON(adoptedFile),readJSON(planFile),readJSON(specFile),readFile(resolve(exportZip))]);
  report.K10Adoption=auditAdoption(adopted,initial,policy,true);report.archiveSHA256=sha(bytes);report.exportZip=resolve(exportZip);
  const archive=unzipSync(bytes,{filter:e=>e.name==='projects.json'||e.name.startsWith('projects/'+ID+'/files/')});if(!archive['projects.json'])throw Error('Actual projects.json missing');
  const exported=parse(archive['projects.json']);check(exported.app==='vozeb-pro-canvas'&&exported.version===3,'Wrong actual app export format');
  const records=exported.projects?.filter(r=>r.project?.id===ID)||[];check(records.length===1,'Exactly one designated canvas project required');const record=records[0];project=record?.project;if(!project)throw Error('Designated project missing');
  report.graphProtection=auditSnapshot({...project,projectId:project.id},adopted,policy,plan,true);report.counts=report.graphProtection.counts;
  check(Object.keys(plan.newImages).sort().join(',')==='K12,K13'&&plan.noteId===policy.defaultNewNoteId,'Only registered K12/K13 and v11 note allowed');
  for(const [shot,id]of Object.entries(plan.newImages)){
   const n=project.nodes.find(n=>n.id===id),s=spec.images?.[shot];
   check(s&&s.id===id&&n.title===s.title&&n.metadata?.naturalWidth===s.naturalWidth&&n.metadata?.naturalHeight===s.naturalHeight&&n.position.x===s.x&&n.position.y===s.y&&near(n.width,s.width)&&near(n.height,s.width*s.naturalHeight/s.naturalWidth),'Actual '+shot+' identity/dimensions/layout mismatch');
   const edges=project.connections.filter(e=>!adopted.connections.some(old=>old.id===e.id)&&e.fromNodeId===policy.newSources[shot]&&e.toNodeId===id);check(edges.length===1&&edges[0].id==='conn-aftermath-v11-'+shot+'-result','Actual '+shot+' result edge mismatch');
  }
  const note=project.nodes.find(n=>n.id===plan.noteId);check(spec.note?.id===note.id&&note.position.x===spec.note.x&&note.position.y===spec.note.y&&near(note.width,spec.note.width)&&near(note.height,spec.note.height),'v11 note geometry mismatch');
  report.batchNote={id:note.id,title:note.title,content:note.metadata.content};
  const success=project.nodes.filter(n=>n.type==='image'&&n.metadata?.status==='success');check(success.length===22&&Array.isArray(record.files),'22 successful media and real manifest required');
  for(const n of success){
   const before=errors.length,key=n.metadata.storageKey,item={id:n.id,title:n.title,pass:false};
   const safe=typeof n.title==='string'&&basename(n.title)===n.title&&!/[\\/:]/.test(n.title)&&n.title.endsWith('.png')&&typeof key==='string'&&key.startsWith('permanent/')&&!key.includes('..')&&!key.includes('\\');check(safe,'Unsafe image identity '+n.id);
   if(safe){
    check(n.metadata.serverUrl==='/api/reference-assets/'+key&&n.metadata.content==='/api/reference-assets/'+key&&n.metadata.mimeType==='image/png','Media scope/preview differs '+n.id);
    item.localFile=resolve(filmRoot,'03_assets','images',n.title);item.zipEntry='projects/'+ID+'/files/'+key.replaceAll('/','_')+'.png';
    const local=await readFile(item.localFile),zipped=archive[item.zipEntry],entries=record.files.filter(f=>f.storageKey===key);
    check(zipped&&entries.length===1&&entries[0].path===item.zipEntry&&entries[0].bytes===zipped.byteLength&&entries[0].mimeType==='image/png','Actual ZIP manifest/bytes mismatch '+n.id);
    item.localSHA256=sha(local);item.localBytes=local.byteLength;
    if(zipped){item.sha256=sha(zipped);item.bytes=zipped.byteLength;check(item.sha256===item.localSHA256,'Canvas/local media SHA mismatch '+n.id);}
    const shot=Object.entries(plan.newImages).find(([,id])=>id===n.id)?.[0];
    if(shot){const s=spec.images[shot];check(item.sha256===s.sha256?.toUpperCase()&&item.localSHA256===s.sha256?.toUpperCase(),'Selected '+shot+' SHA mismatch');const meta=await sharp(Buffer.from(zipped||local)).metadata();item.originalDimensions={width:meta.width,height:meta.height,format:meta.format};check(meta.format==='png'&&meta.width===s.naturalWidth&&meta.height===s.naturalHeight,'Actual '+shot+' PNG dimensions mismatch');}
    if(n.id===policy.rawId){const original=await readFile(policy.adoptedOriginalFile),meta=await sharp(Buffer.from(zipped||local)).metadata();report.acceptedK10Media={id:n.id,title:n.title,sha256:item.sha256,originalSHA256:sha(original),sameMediaKey:n.metadata.storageKey===initial.nodes.find(old=>old.id===n.id).metadata.storageKey,naturalWidth:meta.width,naturalHeight:meta.height};check(item.sha256===policy.adoptedImageSHA256&&item.localSHA256===policy.adoptedImageSHA256&&sha(original)===policy.adoptedImageSHA256&&report.acceptedK10Media.sameMediaKey&&meta.format==='png'&&meta.width===1672&&meta.height===941,'Adopted K10 must reuse the exact original accepted 1672x941 PNG bytes/key');}
   }
   item.pass=errors.length===before;if(item.pass&&item.sha256===item.localSHA256)report.exactMediaHashes++;report.media.push(item);
  }
  check(report.exactMediaHashes===22,'All 22 real successful media must match local original bytes');
  if(liveFile){const live=await readJSON(liveFile);report.liveGraphMatchesExport=canonical(sorted(live.nodes))===canonical(sorted(project.nodes))&&canonical(sorted(live.connections))===canonical(sorted(project.connections));check(report.liveGraphMatchesExport,'Actual live graph differs from persistent UI export');}
  const pending=project.nodes.find(n=>n.id===policy.pendingId);report.unresolvedOldEdit={status:pending.metadata.status,content:pending.metadata.content||null,task:pending.metadata.imageTask,errorDetails:pending.metadata.errorDetails,notQualifiedMotherImage:true};
  report.productionCounts={qualifiedMotherImages:13,approvedMotherImages:9,pendingMotherImages:['K05','K11','K12','K13'],unmadeMotherImages:4};report.viewport=project.viewport;
 }catch(e){errors.push('Actual v11 verification failed: '+e.message);}
 report.pass=errors.length===0;const projectOutput=join(ROOT,'canvas-aftermath-v11.json'),verificationOutput=join(ROOT,'canvas-aftermath-v11-verification.json');if(project)await writeFile(projectOutput,JSON.stringify(project,null,2)+'\n','utf8');await writeFile(verificationOutput,JSON.stringify(report,null,2)+'\n','utf8');return{report,projectOutput:project?projectOutput:null,verificationOutput};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args={};for(let i=2;i<process.argv.length;i+=2){if(!process.argv[i].startsWith('--')||!process.argv[i+1])throw Error('Expected --option value pairs');args[process.argv[i].slice(2).replaceAll('-','').toLowerCase()]=process.argv[i+1];}
 const r=await verifyAftermath({exportZip:args.exportzip,filmRoot:args.filmroot,specFile:args.spec,liveFile:args.live});console.log(JSON.stringify({pass:r.report.pass,counts:r.report.counts,exactMediaHashes:r.report.exactMediaHashes,assetsStageComplete:false,acceptedK10Media:r.report.acceptedK10Media,unresolvedOldEdit:r.report.unresolvedOldEdit,errors:r.report.errors,projectOutput:r.projectOutput,verificationOutput:r.verificationOutput}));if(!r.report.pass)process.exitCode=1;
}
