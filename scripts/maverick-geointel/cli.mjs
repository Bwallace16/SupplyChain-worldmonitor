import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { PROVIDERS, discover, discoverAll, validateAOI, fetchGibsSnapshot } from './providers.mjs';
import { bboxFromKML,bboxFromGeoJSON,compareGrids,toKML } from './analysis.mjs';
const usage='Usage: node scripts/maverick-geointel/cli.mjs list | probe [--provider ID] [--bbox W,S,E,N | --aoi file.kml|file.geojson] [--from YYYY-MM-DD --to YYYY-MM-DD] | timeline --provider ID --from YYYY-MM-DD --to YYYY-MM-DD [--aoi FILE] | snapshot --from YYYY-MM-DD --output image.jpg [--bbox W,S,E,N | --aoi FILE] | compare --before file.json --after file.json [--synthetic] [--kml FILE] [--output FILE]';
try {
  const {positionals,values:v}=parseArgs({allowPositionals:true,options:{provider:{type:'string'},bbox:{type:'string'},aoi:{type:'string'},from:{type:'string'},to:{type:'string'},before:{type:'string'},after:{type:'string'},synthetic:{type:'boolean'},kml:{type:'string'},output:{type:'string'}}});
  const [cmd]=positionals;let result;
  if(cmd==='list')result=PROVIDERS;
  else if(cmd==='probe'||cmd==='timeline'||cmd==='snapshot'){
    if(v.bbox&&v.aoi)throw Error('Choose bbox or AOI file, not both');
    const bbox=v.bbox?validateAOI(v.bbox.split(',').map(Number)):v.aoi?await readFile(v.aoi,'utf8').then(s=>v.aoi.toLowerCase().endsWith('.kml')?bboxFromKML(s):bboxFromGeoJSON(JSON.parse(s))):undefined;
    const options={bbox,from:v.from,to:v.to};
    if(cmd==='snapshot'){
      if(!v.output||!v.from)throw Error('Snapshot requires --output and --from');
      const image=await fetchGibsSnapshot({bbox,day:v.from});
      await writeFile(v.output,image.bytes,{flag:'wx'});
      process.stdout.write(JSON.stringify(image.metadata,null,2)+'\n');
    } else if(cmd==='timeline'){
      if(!v.provider||PROVIDERS[v.provider]?.kind!=='stac')throw Error('Timeline requires a STAC provider');
      const response=await discover(v.provider,{...options,limit:25});
      if(response.status!=='ok') { result=response;process.exitCode=1; }
      else result={...response,items:response.items.sort((a,b)=>String(a.datetime).localeCompare(String(b.datetime))),note:'Scene metadata only; not verified pixel changes. A truncated result is incomplete.'};
    } else {
      result=v.provider?await discover(v.provider,options):await discoverAll(options);
      if((Array.isArray(result)?result:[result]).some(r=>r.status!=='ok'))process.exitCode=1;
    }
  } else if(cmd==='compare') {
    if(!v.before||!v.after)throw Error('Both grid files required');
    const [before,after]=await Promise.all([v.before,v.after].map(f=>readFile(f,'utf8').then(JSON.parse)));
    result=compareGrids(before,after,{allowSynthetic:v.synthetic});
    if(v.kml)await writeFile(v.kml,toKML(result),{flag:'wx'});
  } else throw Error(usage);
  const json=JSON.stringify(result,null,2)+'\n';
  if(cmd==='snapshot'){} else if(v.output)await writeFile(v.output,json,{flag:'wx'});else process.stdout.write(json);
} catch(e){console.error(e.message);process.exitCode=2;}
