// Aggregate operations data, not a measure of organic search clicks or human visitors.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const host='tgtranslate.app';
const day=new Date(Date.now()-86400000).toISOString().slice(0,10);

async function traffic(){
  const token=process.env.CLOUDFLARE_API_TOKEN || JSON.parse(execFileSync('npx',
    ['--offline','wrangler','auth','token','--json'],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:20000})).token;
  if(!token) return {status:'credentials_missing'};
  async function request(path,data){
    const response=await fetch('https://api.cloudflare.com/client/v4/'+path,{
      method:data?'POST':'GET', redirect:'error', signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:data && JSON.stringify(data)
    });
    if(!response.ok) throw Error();
    return response.json();
  }
  const zones=await request('zones?name='+host);
  const zone=zones.result.find(z=>z.name===host)?.id;
  if(!zone) return {status:'zone_unavailable'};
  const aliases=readFileSync(new URL('./public/_redirects',import.meta.url),'utf8')
    .trim().split(/\r?\n/).map(line=>line.split(/\s+/)[0]);
  const filter={datetime_geq:day+'T00:00:00Z',datetime_lt:new Date(Date.parse(day)+86400000).toISOString(),
    clientRequestHTTPHost:host, requestSource:'eyeball'};
  const result=await request('graphql',{
    query:`query Stats($zone:string,$html:filter,$misses:filter,$aliases:filter) {
      viewer { zones(filter:{zoneTag:$zone}) {
        html:httpRequestsAdaptiveGroups(limit:1, filter:$html){count}
        misses:httpRequestsAdaptiveGroups(limit:1, filter:$misses){count}
        aliases:httpRequestsAdaptiveGroups(limit:50, filter:$aliases){dimensions{clientRequestPath} count}
      }}
    }`,
    variables:{zone,html:{...filter,edgeResponseStatus:200,edgeResponseContentTypeName:'html'},
      misses:{...filter,edgeResponseStatus:404},aliases:{...filter,edgeResponseStatus:404,clientRequestPath_in:aliases}}
  });
  if(result.errors?.length) return {status:'analytics_unavailable'};
  const stats=result.data.viewer.zones[0];
  return {status:'ok',host,dayUTC:day,html200Requests:stats.html[0]?.count ?? null,
    all404Requests:stats.misses[0]?.count ?? null,
    alias404s:stats.aliases.map(row=>({path:row.dimensions.clientRequestPath,count:row.count}))};
}

// Never log credentials or raw provider errors.
const report=await traffic().catch(()=>({status:'request_failed'}));
console.log(JSON.stringify(report,null,2));
if(report.status!=='ok') process.exitCode=1;
