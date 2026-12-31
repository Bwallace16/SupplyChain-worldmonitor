import test from 'node:test';
import assert from 'node:assert/strict';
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
 assert.equal(licensePolicy(license,attribution).decision,'allow');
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
const base={bbox:[-81,35,-80,36],width:2,height:2,crs:'EPSG:4326',classification:'water-land-v1',license,...attribution};
const before={...base,date:'2020-01-01',values:[1,1,0,null]};
const after={...base,date:'2024-01-01',values:[1,0,1,0]};
test('grid change mapping excludes unknowns, records transitions, creates valid closed polygons',()=>{
 const c=compareGrids(before,after);assert.equal(c.summary.changedCells,2);assert.equal(c.summary.knownCells,3);assert.equal(c.summary.unknownCells,1);assert.equal(c.summary.changedFraction,2/3);assert.equal(c.summary.coverage,0.75);assert.equal(c.features.length,2);assert.equal(c.summary.transitions.length,2);assert.ok(c.summary.changedAreaM2>0);
 for(const f of c.features)assert.deepEqual(f.geometry.coordinates[0][0],f.geometry.coordinates[0].at(-1));
 assert.match(toKML(c),/<Placemark>/);assert.match(toKML(c),/source credit/);
});
test('grid mismatches, missing rights and synthetic opt-in',()=>{
 assert.throws(()=>compareGrids(before,{...after,bbox:[-82,35,-80,36]}));
 assert.throws(()=>compareGrids(before,{...after,license:null}));
 assert.throws(()=>compareGrids({...before,synthetic:true},{...after,synthetic:true}));
 assert.equal(compareGrids({...before,synthetic:true},{...after,synthetic:true},{allowSynthetic:true}).summary.synthetic,true);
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
