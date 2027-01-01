import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PROVIDERS,requestFor,parseResponse,discover,validateAOI} from '../scripts/maverick-geointel/providers.mjs';
import {licensePolicy,bboxFromGeoJSON,bboxFromKML,compareGrids,toKML} from '../scripts/maverick-geointel/analysis.mjs';
const fixtures={
 cc:'<rdf:RDF><a href="https://creativecommons.org/licenses/by/4.0/"/></rdf:RDF>',
 landsat:{features:[{id:'one',collection:'test',properties:{datetime:'2024-06-01T00:00:00Z'},assets:{red:{href:'https://example.test/red.tif'}},links:[]}],links:[]},
 cmr:{id:'root',links:[{rel:'child',href:'test'}]},gibs:'<WMS_Capabilities><Layer><Dimension name="time"/></Layer></WMS_Capabilities>',
 osm:{elements:[{type:'node',id:1,lat:35,lon:-81,tags:{man_made:'pier'}}]},
 worldpop:{data:[{alias:'pop'}]},openverse:{results:[{id:'x',license:'by',license_version:'4.0'}]},commons:{query:{pages:[{pageid:1,imageinfo:[{extmetadata:{LicenseShortName:{value:'CC BY 4.0'}}}]}]}},noaa:[{DATE:'2024-06-01',PRCP:'0'}],gfw:{data:[{dataset:'forest'}]},earthengine:{name:'projects/example/assets/test',type:'IMAGE'},
};
const fixture=(id)=>fixtures[id]??fixtures[PROVIDERS[id].kind==='stac'?'landsat':PROVIDERS[id].kind==='catalog'?'cmr':'earthengine'];
const credentials={MAVERICK_EE_TOKEN:'synthetic-secret',MAVERICK_GFW_API_KEY:'synthetic-key'};
for(const id of Object.keys(PROVIDERS)) test(id+' request and successful normalization',async()=>{
 const req=requestFor(id,{},credentials);assert.equal(new URL(req.url).protocol,'https:');assert.ok(req.headers['User-Agent']);assert.ok(!req.url.includes('synthetic-secret'));assert.ok(!req.url.includes('synthetic-key'));
 const data=fixture(id);const raw=typeof data==='string'?data:JSON.stringify(data);
 const result=await discover(id,{}, {env:credentials,fetcher:async(url,opts)=>{assert.equal(url,req.url);assert.equal(opts.redirect,'error');return new Response(raw);}});
 assert.equal(result.status,'ok');assert.equal(result.count,1);assert.equal(result.provider,id);assert.ok(!JSON.stringify(result).includes('synthetic-secret'));
});
test('STAC request bbox, temporal range, limit and truncation',()=>{
 const q=new URL(requestFor('sentinel',{bbox:[1,2,3,4],from:'2023-01-01',to:'2023-01-31',limit:2}).url).searchParams;
 assert.equal(q.get('bbox'),'1,2,3,4');assert.equal(q.get('limit'),'2');assert.equal(q.get('datetime'),'2023-01-01T00:00:00Z/2023-01-31T23:59:59Z');
 assert.equal(parseResponse('sentinel',JSON.stringify({features:[],links:[{rel:'next'}]})).truncated,true);
});
test('bounds, dates, provider and limits fail closed',()=>{
 for(const b of [[0,0,0,2],[0,0,181,2],[170,0,-170,2],[0,0,Infinity,2]])assert.throws(()=>validateAOI(b));
 assert.throws(()=>requestFor('osm',{bbox:[0,0,5,5]}));assert.throws(()=>requestFor('landsat',{from:'2024-02-31'}));assert.throws(()=>requestFor('landsat',{limit:26}));assert.throws(()=>requestFor('toString'));
});
test('credential-required is not a successful live test',async()=>{
 const r=await discover('dynamic',{}, {env:{},fetcher:()=>assert.fail('must not fetch')});assert.equal(r.status,'credential-required');
});
test('HTTP failure, invalid JSON and response caps',async()=>{
 const call=(r,o={})=>discover('landsat',{}, {fetcher:async()=>r,...o});
 assert.equal((await call(new Response('no',{status:429}))).status,'rate-limited');
 assert.equal((await call(new Response('no',{status:403}))).status,'access-denied');
 assert.equal((await call(new Response('<html>'))).error,'malformed-json');
 assert.equal((await call(new Response('x'.repeat(50)),{maxBytes:20})).error,'response-too-large');
});
const license='https://creativecommons.org/licenses/by/4.0/',attribution={creator:'Synthetic',source:'https://example.test/source',attribution:'source credit',reviewed:true};
test('licenses are conservative, historical/ported not upgraded',()=>{
 assert.equal(licensePolicy(license,attribution).decision,'review');
 assert.equal(licensePolicy('https://creativecommons.org/publicdomain/zero/1.0/',attribution).decision,'review');
 assert.equal(licensePolicy(license,{}).decision,'review');
 assert.equal(licensePolicy(null).decision,'quarantine');
 for(const l of ['by-nc','by-nd','by-nc-sa','by-nc-nd'])assert.equal(licensePolicy('https://creativecommons.org/licenses/'+l+'/4.0/',attribution).decision,'block');
 assert.equal(licensePolicy('https://creativecommons.org/licenses/by-sa/4.0/',attribution).decision,'review');
 assert.equal(licensePolicy('https://creativecommons.org/licenses/by/3.0/us/',attribution).decision,'review');
 assert.equal(licensePolicy('https://evil.test/licenses/by/4.0/',attribution).decision,'review');
});
test('KML and GeoJSON AOIs; no entity resolution',()=>{
 assert.deepEqual(bboxFromKML('<kml><coordinates>-81,35,0 -80,36,0</coordinates></kml>'),[-81,35,-80,36]);
 assert.deepEqual(bboxFromGeoJSON({type:'Polygon',coordinates:[[[-81,35],[-80,36],[-81,35]]]}),[-81,35,-80,36]);
 assert.throws(()=>bboxFromKML('<!DOCTYPE kml><kml/>'));assert.throws(()=>bboxFromGeoJSON({type:'LineString',coordinates:[[179,0],[-179,1]]}));
});
const before=JSON.parse(readFileSync(new URL('../scripts/maverick-geointel/fixtures/before.json',import.meta.url),'utf8'));
const after=JSON.parse(readFileSync(new URL('../scripts/maverick-geointel/fixtures/after.json',import.meta.url),'utf8'));
const synthetic={allowSynthetic:true};
test('pinned synthetic grid excludes unknowns and labels all outputs',()=>{
 const c=compareGrids(before,after,synthetic);
 assert.equal(c.summary.changedCells,2);assert.equal(c.summary.knownCells,5);assert.equal(c.summary.unknownCells,1);assert.equal(c.summary.changedFraction,2/5);assert.equal(c.features.length,2);assert.equal(c.summary.transitions.length,2);assert.ok(c.summary.changedAreaM2>0);
 assert.equal(c.summary.synthetic,true);assert.ok(c.summary.permissions.every(p=>p.decision==='synthetic-only'));
 for(const f of c.features){assert.equal(f.properties.synthetic,true);assert.deepEqual(f.geometry.coordinates[0][0],f.geometry.coordinates[0].at(-1));}
 assert.match(toKML(c),/SYNTHETIC change assessment/);
});
test('grid mismatches, missing opt-in and mixed fixtures fail closed',()=>{
 assert.throws(()=>compareGrids(before,{...after,bbox:[-82,35,-80,36]},synthetic));
 assert.throws(()=>compareGrids(before,after));
 assert.throws(()=>compareGrids(before,{...after,synthetic:false},synthetic));
});
test('caller-supplied license approval and synthetic flag cannot authorize other content',()=>{
 const realBefore={...before,...attribution,synthetic:false,license};
 const realAfter={...after,...attribution,synthetic:false,license};
 assert.throws(()=>compareGrids(realBefore,realAfter),/Only the pinned synthetic fixture/);
 assert.throws(()=>compareGrids(realBefore,realAfter,synthetic),/Only the pinned synthetic fixture/);
 assert.throws(()=>compareGrids({...realBefore,synthetic:true},{...realAfter,synthetic:true},synthetic),/Only the pinned synthetic fixture/);
 assert.throws(()=>compareGrids({...before,values:[0,0,0,0,0,null]},after,synthetic),/Only the pinned synthetic fixture/);
});
test('CLI rejects forged fixture and leaves no output files',()=>{
 const dir=mkdtempSync(join(tmpdir(),'maverick-synthetic-'));
 try {
  const a=join(dir,'before.json'),b=join(dir,'after.json'),output=join(dir,'change.geojson'),kml=join(dir,'change.kml');
  writeFileSync(a,JSON.stringify({...before,source:'Unverified input'}));writeFileSync(b,JSON.stringify(after));
  const r=spawnSync(process.execPath,['scripts/maverick-geointel/cli.mjs','compare','--before',a,'--after',b,'--synthetic','--output',output,'--kml',kml],{encoding:'utf8'});
  assert.equal(r.status,2);assert.match(r.stderr,/Only the pinned synthetic fixture/);assert.equal(existsSync(output),false);assert.equal(existsSync(kml),false);
 } finally {rmSync(dir,{recursive:true,force:true});}
});
test('GIBS snapshots use explicit time and validate actual JPEG bytes',async()=>{
 const {gibsSnapshotRequest,fetchGibsSnapshot}=await import('../scripts/maverick-geointel/providers.mjs');
 const url=new URL(gibsSnapshotRequest({day:'2020-01-01',bbox:[1,2,3,4]}));
 assert.equal(url.searchParams.get('time'),'2020-01-01');
 assert.equal(url.searchParams.get('bbox'),'1,2,3,4');
 const jpeg=Uint8Array.from([0xff,0xd8,0xff,0xd9]);
 const out=await fetchGibsSnapshot({day:'2020-01-01'},{fetcher:async()=>new Response(jpeg,{headers:{'content-type':'image/jpeg'}})});
 assert.equal(out.metadata.usage,'visual-comparison-only');
 assert.equal(out.bytes.length,4);
 await assert.rejects(()=>fetchGibsSnapshot({}, {fetcher:async()=>new Response('bad',{headers:{'content-type':'image/jpeg'}})}));
});
