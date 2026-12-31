// Maverick Global Intelligence Engine - read-only, opt-in provider adapters.
// Provider discovery is not a grant of redistribution rights. No raw imagery is downloaded.
const def = (name, url, kind, doc, extra = {}) => Object.freeze({ name, url, kind, doc, ...extra });
export const PROVIDERS = Object.freeze({
  cc: def('Creative Commons ccREL', 'https://creativecommons.org/rdf/index.rdf', 'rdf', 'https://opensource.creativecommons.org/blog/entries/2026-05-06-sunsetting-api/'),
  landsat: def('USGS LandsatLook', 'https://landsatlook.usgs.gov/stac-server', 'stac', 'https://www.usgs.gov/landsat-missions/spatiotemporal-asset-catalog-stac', { collection: 'landsat-c2l2-sr' }),
  sentinel: def('Copernicus Sentinel-2', 'https://stac.dataspace.copernicus.eu/v1', 'stac', 'https://documentation.dataspace.copernicus.eu/APIs/STAC.html', { collection: 'sentinel-2-l2a' }),
  planetary: def('Microsoft Planetary Computer', 'https://planetarycomputer.microsoft.com/api/stac/v1', 'stac', 'https://planetarycomputer.microsoft.com/api/stac/v1/docs', { collection: 'landsat-c2-l2' }),
  cmr: def('NASA Earthdata CMR', 'https://cmr.earthdata.nasa.gov/stac', 'catalog', 'https://cmr.earthdata.nasa.gov/search/site/docs/search/api.html'),
  gibs: def('NASA GIBS', 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi', 'wms', 'https://nasa-gibs.github.io/gibs-api-docs/access-basics/'),
  osm: def('OpenStreetMap Overpass', 'https://overpass-api.de/api/interpreter', 'overpass', 'https://wiki.openstreetmap.org/wiki/Overpass_API'),
  jrc: def('JRC Global Surface Water', 'https://earthengine.googleapis.com/v1/projects/global-surface-water/assets/GSW1_5/Occurrence', 'earthengine', 'https://global-surface-water.appspot.com/download', { credential: 'MAVERICK_EE_TOKEN' }),
  dynamic: def('Dynamic World', 'https://earthengine.googleapis.com/v1/projects/earthengine-public/assets/GOOGLE/DYNAMICWORLD/V1', 'earthengine', 'https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_DYNAMICWORLD_V1', { credential: 'MAVERICK_EE_TOKEN' }),
  worldpop: def('WorldPop data catalog', 'https://hub.worldpop.org/rest/data', 'worldpop', 'https://www.worldpop.org/sdi/introapi/'),
  openverse: def('Openverse image search', 'https://api.openverse.org/v1/images/', 'openverse', 'https://api.openverse.org/v1/'),
  commons: def('Wikimedia Commons', 'https://commons.wikimedia.org/w/api.php', 'commons', 'https://commons.wikimedia.org/wiki/Commons:API/MediaWiki'),
  noaa: def('NOAA NCEI daily summaries', 'https://www.ncei.noaa.gov/access/services/data/v1', 'noaa', 'https://www.ncei.noaa.gov/support/access-data-service-api-user-documentation'),
  gfw: def('Global Forest Watch', 'https://data-api.globalforestwatch.org/dataset', 'gfw', 'https://data-api.globalforestwatch.org/', { credential: 'MAVERICK_GFW_API_KEY' }),
  overture: def('Overture Maps', 'https://stac.overturemaps.org/catalog.json', 'catalog', 'https://docs.overturemaps.org/blog/2026/02/11/stac/'),
  earthengine: def('Google Earth Engine', 'https://earthengine.googleapis.com/v1/projects/earthengine-public/assets/LANDSAT', 'earthengine', 'https://developers.google.com/earth-engine/reference/rest/v1/projects.assets/get', { credential: 'MAVERICK_EE_TOKEN' }),
});
export const DEFAULT_AOI = Object.freeze([-81.10, 35.08, -81.02, 35.15]);
const date = (v) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) throw Error('Invalid ISO calendar date');
  return v;
};
export function validateAOI(b) {
  if (!Array.isArray(b) || b.length !== 4 || !b.every(Number.isFinite) || b[0] < -180 || b[2] > 180 || b[1] < -90 || b[3] > 90 || b[0] >= b[2] || b[1] >= b[3]) throw Error('AOI must be [west,south,east,north], non-antimeridian WGS84 bbox');
  return b;
}
export function requestFor(id, options = {}, env = {}) {
  const p = PROVIDERS[id];
  if (!Object.hasOwn(PROVIDERS, id)) throw Error('Unknown provider');
  const bbox = validateAOI(options.bbox ?? DEFAULT_AOI);
  const from = date(options.from ?? '2024-06-01'), to = date(options.to ?? '2024-06-30');
  if (from > to) throw Error('Date range reversed');
  if (p.kind === 'noaa' && Date.parse(to)-Date.parse(from)>366*86400000) throw Error('NOAA probe range must be at most 366 days');
  const limit = options.limit ?? 5;
  if (!Number.isInteger(limit) || limit < 1 || limit > 25) throw Error('Limit must be 1..25');
  const url = new URL(p.url);
  const headers = { 'User-Agent': 'WorldMonitor-Maverick/0.1 (read-only catalog discovery)', Accept: 'application/json' };
  if (p.credential && !env[p.credential]) return { blocked: 'credential-required', credential: p.credential };
  if (p.kind === 'earthengine') headers.Authorization = 'Bearer ' + env[p.credential];
  if (p.kind === 'gfw') headers['x-api-key'] = env[p.credential];
  const set = (obj) => { for (const [key, value] of Object.entries(obj)) url.searchParams.set(key, String(value)); };
  switch (p.kind) {
    case 'rdf': headers.Accept = 'application/rdf+xml'; break;
    case 'stac':
      url.pathname += '/search';
      set({ collections: p.collection, bbox: bbox.join(','), datetime: from + 'T00:00:00Z/' + to + 'T23:59:59Z', limit });
      break;
    case 'wms': set({ service: 'WMS', request: 'GetCapabilities', version: '1.3.0' }); headers.Accept = 'application/xml,text/xml'; break;
    case 'overpass': {
      if (bbox[2] - bbox[0] > 0.5 || bbox[3] - bbox[1] > 0.5) throw Error('Overpass AOI must be at most 0.5 degrees per axis');
      const area = [bbox[1],bbox[0],bbox[3],bbox[2]].join(',');
      set({ data: '[out:json][timeout:10];(nwr["man_made"="pier"](' + area + ');nwr["harbour"](' + area + '););out center ' + limit + ';' });
      break;
    }
    case 'openverse': set({ q: 'harbor', license: 'cc0,pdm,by', page_size: limit }); break;
    case 'commons': set({ action:'query', generator:'categorymembers', gcmtitle:'Category:Port of Rotterdam', gcmtype:'file', gcmlimit:limit, prop:'imageinfo', iiprop:'url|extmetadata', format:'json', formatversion:2 }); break;
    case 'noaa': set({ dataset:'daily-summaries', stations:'USW00013881', startDate:from, endDate:to, dataTypes:'PRCP,TMAX,TMIN', format:'json', units:'metric' }); break;
  }
  return { url: url.toString(), headers, kind:p.kind };
}
export function parseResponse(id, raw) {
  const { kind } = PROVIDERS[id];
  if (kind === 'rdf') {
    if (!/<rdf:RDF\b/i.test(raw) || !/creativecommons\.org\/licenses\//i.test(raw)) throw Error('Unexpected license RDF');
    const licenses = [...new Set(raw.match(/https?:\/\/creativecommons\.org\/(?:licenses|publicdomain)\/[a-z-]+\/[\d.]+\/(?:[a-z-]+\/)?/gi) ?? [])];
    return { count: licenses.length, licenses };
  }
  if (kind === 'wms') {
    if (!/<(?:WMS_Capabilities|WMT_MS_Capabilities)\b/.test(raw)) throw Error('Unexpected WMS capabilities');
    return { count: (raw.match(/<Layer(?:\s|>)/g) ?? []).length, service: 'WMS', supportsTime: /name="time"/i.test(raw) };
  }
  const data = JSON.parse(raw);
  const array = (value) => { if (!Array.isArray(value)) throw Error('Unexpected provider payload'); return value; };
  switch (kind) {
    case 'stac': return { count: array(data.features).length, items: data.features.map(f => ({ id:f.id, collection:f.collection, datetime:f.properties?.datetime ?? f.properties?.start_datetime, bbox:f.bbox, geometry:f.geometry, cloudCover:f.properties?.['eo:cloud_cover'], license:f.properties?.license ?? f.license ?? null, assetKeys:Object.keys(f.assets ?? {}), source:f.links?.find(l=>l.rel==='self')?.href ?? null })), truncated: !!data.links?.some(l=>l.rel==='next') };
    case 'catalog': return { count:array(data.links).length, catalog:data.id ?? data.title ?? null, links:data.links.filter(l=>['child','collection'].includes(l.rel)).map(l=>({rel:l.rel,href:l.href,title:l.title ?? null})) };
    case 'overpass': return { count:array(data.elements).length, features:data.elements.map(e=>({id:e.type+'/'+e.id, type:e.type, lon:e.lon ?? e.center?.lon, lat:e.lat ?? e.center?.lat, tags:e.tags})), license:'ODbL-1.0', attribution:'© OpenStreetMap contributors' };
    case 'worldpop': return { count:array(data.data).length, datasets:data.data.map(d=>({alias:d.alias,name:d.name,title:d.title})) };
    case 'openverse': return { count:array(data.results).length, images:data.results.map(i=>({id:i.id,title:i.title,creator:i.creator,source:i.foreign_landing_url,license:i.license,licenseVersion:i.license_version,licenseUrl:i.license_url,attribution:i.attribution})) };
    case 'commons': {
      if (data.error) throw Error('Wikimedia API error');
      const pages = array(data.query?.pages ?? []);
      return { count:pages.length, images:pages.map(p=>({id:p.pageid,title:p.title,source:p.imageinfo?.[0]?.descriptionurl,license:p.imageinfo?.[0]?.extmetadata?.LicenseShortName?.value ?? null,licenseUrl:p.imageinfo?.[0]?.extmetadata?.LicenseUrl?.value ?? null,creatorHtml:p.imageinfo?.[0]?.extmetadata?.Artist?.value ?? null})) };
    }
    case 'noaa': return { count:array(data).length, observations:data };
    case 'earthengine': if (typeof data.name !== 'string') throw Error('Unexpected Earth Engine asset'); return { count:1, name:data.name, type:data.type ?? null };
    case 'gfw': { const datasets=array(data.data); return { count:datasets.length, datasets:datasets.slice(0,25).map(d=>({dataset:d.dataset ?? d.name,versions:d.versions ?? null})) }; }
    default: throw Error('Unimplemented provider kind');
  }
}
async function boundedText(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'));
  if (declared > maxBytes) { await response.body?.cancel(); throw Error('Response too large'); }
  if (!response.body) throw Error('Missing response body');
  const reader=response.body.getReader(), chunks=[]; let size=0;
  try { while(true) { const {done,value}=await reader.read(); if(done)break; size+=value.byteLength; if(size>maxBytes) throw Error('Response too large'); chunks.push(value); } }
  finally { await reader.cancel().catch(()=>{}); reader.releaseLock(); }
  return Buffer.concat(chunks).toString('utf8');
}
export async function discover(id, options={}, { fetcher=globalThis.fetch, env=process.env, timeoutMs=20000, maxBytes=12*1024*1024 }={}) {
  const retrievedAt = new Date().toISOString();
  const request=requestFor(id,options,env);
  if(request.blocked) return { provider:id,status:request.blocked,credential:request.credential,retrievedAt };
  try {
    const response=await fetcher(request.url,{headers:request.headers,signal:AbortSignal.timeout(timeoutMs),redirect:'error'});
    if(!response.ok) {
      await response.body?.cancel();
      return {provider:id,status:response.status===429?'rate-limited':[401,403].includes(response.status)?'access-denied':'http-error',httpStatus:response.status,retrievedAt};
    }
    const result=parseResponse(id,await boundedText(response,maxBytes));
    return {provider:id,status:'ok',httpStatus:response.status,retrievedAt,source:PROVIDERS[id].doc, ...result};
  } catch(e) { return {provider:id,status:'failed',error:e?.name==='TimeoutError'?'timeout':e?.name==='SyntaxError'?'malformed-json':e?.message==='fetch failed'?'network-error':e?.message==='Response too large'?'response-too-large':'invalid-response-or-network-error',retrievedAt}; }
}
export async function discoverAll(options={}, dependencies={}) {
  // Sequential by design: one bounded request per provider, no retry storms.
  const results=[];
  for(const id of Object.keys(PROVIDERS)) results.push(await discover(id,options,dependencies));
  return results;
}

// GIBS browse imagery is for visual comparison, NOT calibrated pixel analysis.
// Fixed public layer and explicit date/CRS; no user-supplied host or layer URL.
export function gibsSnapshotRequest({bbox=DEFAULT_AOI,day='2024-06-01',pixels=256}={}) {
  validateAOI(bbox);date(day);
  if(!Number.isInteger(pixels)||pixels<64||pixels>512)throw Error('Pixels must be 64..512');
  const url=new URL(PROVIDERS.gibs.url);
  const params={service:'WMS',request:'GetMap',version:'1.1.1',layers:'MODIS_Terra_CorrectedReflectance_TrueColor',styles:'',srs:'EPSG:4326',bbox:bbox.join(','),width:pixels,height:pixels,format:'image/jpeg',time:day};
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));
  return url.toString();
}
export async function fetchGibsSnapshot(options={}, {fetcher=globalThis.fetch,timeoutMs=20000}={}) {
  const url=gibsSnapshotRequest(options);
  const r=await fetcher(url,{headers:{'User-Agent':'WorldMonitor-Maverick/0.1 (read-only imagery)',Accept:'image/jpeg'},signal:AbortSignal.timeout(timeoutMs),redirect:'error'});
  if(!r.ok||!r.headers.get('content-type')?.startsWith('image/jpeg')) {await r.body?.cancel();throw Error('GIBS imagery request failed');}
  const max=2*1024*1024,reader=r.body.getReader(),chunks=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max)throw Error('Imagery response too large');chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const bytes=Buffer.concat(chunks);
  if(bytes[0]!==0xff||bytes[1]!==0xd8||bytes.at(-2)!==0xff||bytes.at(-1)!==0xd9)throw Error('Invalid JPEG signature');
  return {bytes,metadata:{source:'NASA GIBS',layer:'MODIS_Terra_CorrectedReflectance_TrueColor',day:options.day??'2024-06-01',bbox:options.bbox??DEFAULT_AOI,licenseReview:'Verify layer-specific terms and attribution before redistribution',usage:'visual-comparison-only',retrievedAt:new Date().toISOString()}};
}
