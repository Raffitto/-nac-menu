// Read-only GET verification against exact NAC OS host. Prints hashes and marker only.
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const meta = html => html.match(/<meta\s+name="build-id"\s+content="([a-f0-9]{40})"\s*\/?\s*>/i)?.[1];
const entry = html => html.match(/<script\s+type="module"[^>]*\ssrc="(\/static\/index-[A-Za-z0-9_-]+\.js)"[^>]*>/i)?.[1];
try {
  const [buildDir,deployId,sourceHead,phase] = process.argv.slice(2);
  if (!buildDir||!/^([a-f0-9]{24})$/.test(deployId)||!/^([a-f0-9]{40})$/.test(sourceHead)||!['draft','published'].includes(phase)) throw Error('Usage: <build dir> <exact deploy id> <source sha> <draft|published>');
  const host = phase==='draft'?deployId+'--nac-os.netlify.app':'nac-os.netlify.app';
  const base = 'https://'+host;
  async function get(relative) {
    const response=await fetch(base+relative,{method:'GET',redirect:'error',cache:'no-store',headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(20000)});
    if(response.status!==200||new URL(response.url).host!==host) throw Error('Unexpected host/status: '+response.status);
    return Buffer.from(await response.arrayBuffer());
  }
  const localHtml=await fs.readFile(path.join(buildDir,'index.html'));
  const hostedHtml=await get('/');
  const localMarker=meta(localHtml.toString()),hostedMarker=meta(hostedHtml.toString());
  const localEntry=entry(localHtml.toString()),hostedEntry=entry(hostedHtml.toString());
  if(localMarker!==sourceHead||hostedMarker!==sourceHead||!localEntry||localEntry!==hostedEntry) throw Error('Actual source marker or entry path mismatch');
  const localAsset=await fs.readFile(path.join(buildDir,localEntry.slice(1)));
  const hostedAsset=await get(hostedEntry);
  const evidence={responseStatus:200,observedSourceHead:hostedMarker,localHtmlSha256:digest(localHtml),observedHtmlSha256:digest(hostedHtml),localAssetSha256:digest(localAsset),observedAssetSha256:digest(hostedAsset),host,assetPath:hostedEntry};
  // Exact observedDeployId must be independently read from authenticated Netlify API; this script cannot infer the public site's pointer.
  console.log(JSON.stringify(evidence,null,2));
  if(evidence.localHtmlSha256!==evidence.observedHtmlSha256||evidence.localAssetSha256!==evidence.observedAssetSha256)throw Error('Hosted bytes differ from local exact build');
}catch(error){console.error('NO GO:',error.message);process.exitCode=1;}
