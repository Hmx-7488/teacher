import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
const sharp=createRequire(import.meta.url)('E:/develop/AIGC/VOZEB/VOZEB-PRO/web/node_modules/sharp');
const cfg=JSON.parse(await readFile(process.argv[2],'utf8'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const read=async path=>{const file=await readFile(path);const d=await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});return {...d,file};};
const [bg,source,cutout]=await Promise.all([read(cfg.background),read(cfg.original),read(cfg.cutout)]);
const {width:w,height:h}=bg.info;
if(source.info.width!==w||source.info.height!==h)throw Error('Original or fixed plate dimension mismatch');
if(cutout.info.width!==w||cutout.info.height!==h){
 if(!cfg.allowMatteResize)throw Error('Cutout dimension mismatch; matte alignment must be explicitly specified');
 const aligned=await sharp(cutout.file).resize(w,h,{fit:'fill'}).ensureAlpha().raw().toBuffer({resolveWithObject:true});cutout.data=aligned.data;cutout.info=aligned.info;
}
let mask=new Uint8Array(w*h),repair=Buffer.from(cutout.data);
for(let i=0;i<mask.length;i++)mask[i]=cutout.data[i*4+3];
if(cfg.fatTransform){
 const t=cfg.fatTransform;
 const transformed=await sharp(cutout.file).extract(t.extract).resize(t.width,t.height).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 for(let y=0;y<h;y++)for(let x=0;x<t.clearRight;x++){mask[y*w+x]=0;}
 for(let y=0;y<t.height;y++)for(let x=0;x<t.width;x++){
  const dx=x+t.left,dy=y+t.top;if(dx<0||dy<0||dx>=w||dy>=h)continue;
  const si=(y*t.width+x)*4,di=(dy*w+dx)*4;mask[dy*w+dx]=transformed.data[si+3];
  for(let c=0;c<4;c++)repair[di+c]=transformed.data[si+c];
 }
}
const inside=(x,y,p)=>{let hit=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const[a,b]=p[i],[c,d]=p[j];if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)hit=!hit;}return hit;};
if(cfg.clipPolygons){for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(!cfg.clipPolygons.some(p=>inside(x+.5,y+.5,p)))mask[y*w+x]=0;}
if(cfg.erode){const old=mask.slice(),r=cfg.erode;for(let y=0;y<h;y++)for(let x=0;x<w;x++){let a=255;for(let yy=Math.max(0,y-r);yy<=Math.min(h-1,y+r);yy++)for(let xx=Math.max(0,x-r);xx<=Math.min(w-1,x+r);xx++)a=Math.min(a,old[yy*w+xx]);mask[y*w+x]=a;}}
if(cfg.opaqueThreshold)for(let i=0;i<mask.length;i++)if(mask[i]>=cfg.opaqueThreshold)mask[i]=255;
for(let y=0;y<h;y++)for(let x=0;x<w;x++)if((cfg.restoreForegroundRail||[]).some(p=>inside(x+.5,y+.5,p)))mask[y*w+x]=0;
const output=Buffer.from(bg.data);let bodyPixels=0,repairPixels=0;
const changed=new Uint8Array(w*h);
let shadowPixels=0;const shadowMask=new Uint8Array(w*h);
if(cfg.contactShadow){const s=cfg.contactShadow;for(let y=Math.max(0,Math.floor(s.cy-s.ry));y<=Math.min(h-1,Math.ceil(s.cy+s.ry));y++)for(let x=Math.max(0,Math.floor(s.cx-s.rx));x<=Math.min(w-1,Math.ceil(s.cx+s.rx));x++){
 const radius=((x-s.cx)/s.rx)**2+((y-s.cy)/s.ry)**2;if(radius>=1)continue;
 const opacity=s.opacity*(1-radius)**2,i=y*w+x,p=i*4;
 if(Math.round(opacity*255)<1)continue;
 for(let c=0;c<3;c++)output[p+c]=Math.round(bg.data[p+c]*(1-opacity));
 changed[i]=1;shadowMask[i]=Math.round(opacity*255);shadowPixels++;
}}
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const i=y*w+x,a=mask[i];if(!a)continue;bodyPixels++;
 const p=i*4,isRepair=(cfg.repairPolygons||[]).some(poly=>inside(x+.5,y+.5,poly));
 if(isRepair)repairPixels++;
 for(let c=0;c<3;c++){const s=isRepair?repair[p+c]:source.data[p+c];output[p+c]=Math.round((output[p+c]*(255-a)+s*a)/255);}output[p+3]=255;
 changed[i]=1;
}
await writeFile(cfg.output,await sharp(output,{raw:{width:w,height:h,channels:4}}).png().toBuffer(),{flag:'wx'});
const actual=await read(cfg.output);let outside=0,faceDiffs=0,facePixels=0;
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const i=y*w+x,p=i*4;
 if(!changed[i]&&[0,1,2,3].some(c=>actual.data[p+c]!==bg.data[p+c]))outside++;
 if((cfg.faceRectangles||[]).some(b=>x>=b[0]&&x<b[2]&&y>=b[1]&&y<b[3])){facePixels++;if([0,1,2,3].some(c=>actual.data[p+c]!==source.data[p+c]))faceDiffs++;}
}
const report={version:'fixed-background-composite-v01',name:cfg.name,backgroundSHA256:hash(bg.file),originalSHA256:hash(source.file),cutoutSHA256:hash(cutout.file),outputSHA256:hash(actual.file),width:w,height:h,bodyPixels,repairPixels,shadowPixels,facePixels,facePixelDifferences:faceDiffs,outsideSubjectAndShadowPixelDifferences:outside,maskSHA256:hash(mask),shadowMaskSHA256:hash(shadowMask),pass:outside===0&&faceDiffs===0,configuration:cfg};
await writeFile(cfg.maskOutput,await sharp(mask,{raw:{width:w,height:h,channels:1}}).png().toBuffer(),{flag:'wx'});
await writeFile(cfg.report,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(report));
if(!report.pass)process.exitCode=1;
