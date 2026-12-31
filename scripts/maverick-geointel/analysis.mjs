// Conservative licensing and spatial change analysis. Inputs are already aligned,
// classified WGS84 grids, not raw satellite imagery. Null means unknown/no-data.
import { validateAOI } from './providers.mjs';
import { isDeepStrictEqual } from 'node:util';

export function licensePolicy(uri, { creator, source, attribution } = {}) {
  // Exact canonical CC URLs only. Ported/older versions and provider-specific terms
  // are intentionally routed to human review instead of being silently upgraded.
  const result = (decision, reason) => ({ decision, reason, license:uri ?? null, creator:creator ?? null, source:source ?? null, attribution:attribution ?? null });
  if (typeof uri !== 'string') return result('quarantine','Missing license');
  const normalized=uri.replace(/^http:/,'https:').replace(/\/$/,'');
  if (normalized==='https://creativecommons.org/publicdomain/zero/1.0') return result('review','Independent asset-rights approval required');
  if (normalized==='https://creativecommons.org/publicdomain/mark/1.0') return result('review','Public domain mark is not a grant');
  const match=/^https:\/\/creativecommons\.org\/licenses\/(by|by-sa|by-nd|by-nc|by-nc-sa|by-nc-nd)\/4\.0$/.exec(normalized);
  if(!match) return result('review','Noncanonical, historical or provider-specific terms');
  if(match[1].includes('-nc')) return result('block','Noncommercial restriction');
  if(match[1].includes('-nd')) return result('block','Adaptation restriction');
  if(match[1].includes('-sa')) return result('review','Share-alike compatibility requires review');
  return result('review','Independent asset-rights approval and attribution required');
}
export function bboxFromGeoJSON(data) {
  let west=Infinity,south=Infinity,east=-Infinity,north=-Infinity,count=0;
  const visit = (coords, depth=0) => {
    if(depth>16)throw Error('Coordinate nesting too deep');
    if(!Array.isArray(coords)||!coords.length)throw Error('Invalid coordinates');
    if(typeof coords[0]==='number'){
      const [x,y]=coords;
      if(!Number.isFinite(x)||!Number.isFinite(y)||x < -180||x > 180||y < -90||y > 90)throw Error('Invalid WGS84 position');
      if(++count>100000)throw Error('Too many coordinates');
      west=Math.min(west,x);east=Math.max(east,x);south=Math.min(south,y);north=Math.max(north,y);
    } else coords.forEach(c=>visit(c,depth+1));
  };
  const walk=(obj,depth=0)=>{
    if(!obj||depth>16)throw Error('Invalid or deeply nested geometry');
    if(obj.type==='FeatureCollection')obj.features.forEach(x=>walk(x,depth+1));
    else if(obj.type==='Feature')walk(obj.geometry,depth+1);
    else if(obj.type==='GeometryCollection')obj.geometries.forEach(x=>walk(x,depth+1));
    else if(['Point','MultiPoint','LineString','MultiLineString','Polygon','MultiPolygon'].includes(obj.type))visit(obj.coordinates);
    else throw Error('Unsupported geometry');
  };
  walk(data);
  if(east-west>180)throw Error('Antimeridian/global extent requires split AOIs');
  return validateAOI([west,south,east,north]);
}
export function bboxFromKML(xml) {
  if(typeof xml!=='string'||xml.length>5_000_000||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Unsupported or oversized KML');
  // Extract coordinate tuples from standard KML geometry blocks only;
  // do not resolve NetworkLinks, entities or remote references.
  const points=[];
  for(const match of xml.matchAll(/<(?:\w+:)?coordinates\b[^>]*>([^<]+)<\/(?:\w+:)?coordinates\s*>/gi)){
    for(const raw of match[1].trim().split(/\s+/)){
      const parts=raw.split(',');
      if(parts.length<2||parts.length>3||parts.some(p=>p.trim()===''||!Number.isFinite(Number(p))))throw Error('Invalid KML tuple');
      points.push(parts.map(Number).slice(0,2));if(points.length>100000)throw Error('Too many KML points');
    }
  }
  if(!points.length)throw Error('No inline KML coordinates');
  return bboxFromGeoJSON({type:'MultiPoint',coordinates:points});
}
const R=6371008.8, rad=Math.PI/180;
const cellArea=(w,s,e,n)=>R*R*(e-w)*rad*(Math.sin(n*rad)-Math.sin(s*rad));
function validateGrid(grid) {
  validateAOI(grid.bbox);
  if(grid.crs!=='EPSG:4326'||!Number.isInteger(grid.width)||!Number.isInteger(grid.height)||grid.width<1||grid.height<1||grid.width*grid.height>100000)throw Error('Invalid or oversized WGS84 grid');
  if(!Array.isArray(grid.values)||grid.values.length!==grid.width*grid.height||grid.values.some(v=>v!==null&&(!Number.isInteger(v)||v<0||v>65535)))throw Error('Invalid classified grid samples');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(grid.date)||!Number.isFinite(Date.parse(grid.date))||new Date(grid.date).toISOString().slice(0,10)!==grid.date)throw Error('Invalid observation date');
  if(typeof grid.classification!=='string'||!grid.classification||typeof grid.source!=='string'||!grid.source)throw Error('Classification and source provenance required');
}
// Only the shipped, known synthetic example pair is authorized in this phase.
// These private literals pin the full fixture content, including provenance.
// Caller-provided synthetic/reviewed markers are not proof of authorization.
const approvedSyntheticBefore = {"synthetic":true,"source":"Synthetic example - not satellite observations","classification":"example-water-land-v1","date":"2020-06-01","crs":"EPSG:4326","bbox":[-81.1,35.08,-81.02,35.15],"width":3,"height":2,"values":[1,1,0,1,0,null]};
const approvedSyntheticAfter = {"synthetic":true,"source":"Synthetic example - not satellite observations","classification":"example-water-land-v1","date":"2024-06-01","crs":"EPSG:4326","bbox":[-81.1,35.08,-81.02,35.15],"width":3,"height":2,"values":[1,0,0,1,1,0]};

export function compareGrids(before,after,{allowSynthetic=false}={}) {
  validateGrid(before);validateGrid(after);
  if(before.date>=after.date||before.width!==after.width||before.height!==after.height||before.classification!==after.classification||before.bbox.some((v,i)=>v!==after.bbox[i]))throw Error('Grids must be temporally ordered, aligned and use the same classification');
  if(allowSynthetic!==true||!isDeepStrictEqual(before,approvedSyntheticBefore)||!isDeepStrictEqual(after,approvedSyntheticAfter))throw Error('Only the pinned synthetic fixture pair is authorized; real or unverified data require an independent policy gate');
  const synthetic=true;
  const permissions=[before,after].map(g=>({decision:'synthetic-only',reason:'Pinned test fixture; not asset-rights approval',source:g.source}));
  const [w,s,e,n]=before.bbox; const dx=(e-w)/before.width,dy=(n-s)/before.height;
  let known=0,unknown=0,changed=0,knownArea=0,changedArea=0;const transitions=new Map(),features=[];
  for(let row=0;row<before.height;row++)for(let col=0;col<before.width;col++){
    const i=row*before.width+col,a=before.values[i],b=after.values[i];
    const left=w+col*dx,right=left+dx,top=n-row*dy,bottom=top-dy,area=cellArea(left,bottom,right,top);
    if(a===null||b===null){unknown++;continue;}
    known++;knownArea+=area;if(a===b)continue;
    changed++;changedArea+=area;const key=a+'>'+b;
    const entry=transitions.get(key)??{from:a,to:b,cells:0,areaM2:0};entry.cells++;entry.areaM2+=area;transitions.set(key,entry);
    features.push({type:'Feature',geometry:{type:'Polygon',coordinates:[[[left,bottom],[right,bottom],[right,top],[left,top],[left,bottom]]]},properties:{from:a,to:b,areaM2:area,synthetic}});
  }
  return {type:'FeatureCollection',features,summary:{synthetic,before:before.date,after:after.date,classification:before.classification,knownCells:known,unknownCells:unknown,changedCells:changed,coverage:known/(known+unknown),changedFraction:known?changed/known:null,knownAreaM2:knownArea,changedAreaM2:changedArea,changedAreaFraction:knownArea?changedArea/knownArea:null,transitions:[...transitions.values()],sources:[before.source,after.source],permissions}};
}
export function toKML(result) {
  if(result.type!=='FeatureCollection'||!result.summary)throw Error('Expected comparison output');
  const title=result.summary.synthetic?'SYNTHETIC change assessment':'Classified change assessment';
  const placemarks=result.features.map(f=>{
    const {from,to}=f.properties;
    if(!Number.isInteger(from)||!Number.isInteger(to))throw Error('Invalid change classes');
    const coords=f.geometry.coordinates[0].map(pos=>{if(pos.length!==2||!pos.every(Number.isFinite))throw Error('Invalid coordinates');return pos.join(',')+',0';}).join(' ');
    return '<Placemark><name>'+from+' to '+to+'</name><Polygon><outerBoundaryIs><LinearRing><coordinates>'+coords+'</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>';
  }).join('');
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const provenance=escape(JSON.stringify(result.summary));
  return '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>'+title+'</name><description>'+provenance+'</description>'+placemarks+'</Document></kml>';
}
