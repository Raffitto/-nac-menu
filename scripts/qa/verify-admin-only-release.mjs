// Offline, deterministic release guard. Never calls Netlify or changes any data.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const ADMIN_ID = 'cfdc09ad-5c90-4725-b2bd-7468d9f3a179';
const protectedIds = [
  '3657c3d9-e0b9-4c71-ba16-7b4497d8a2f4', // canonical guest
  '1e704f45-da06-4054-b378-80c8bba9bc03', // Jeddah
  '87e29759-344f-40bc-ae38-74b9db0c6e76', // Riyadh
  '57d881ae-a8ee-447c-83f7-2b627a9c4950', // reviews
  '9d3695bc-7fd6-44c5-a88f-2278f5d14b1c', // staging
  '37b73609-92bb-497c-aaee-a9cb0599b8fa', // Hettin
];
const requiredJobs = ['no-secrets', 'edge-function-tests', 'D1 acceptance (Oracle T1-T28 + Deno)', 'Full Jest suite', 'Production build'];
const requiredFunctions = ['google-places','ingredient-proposals','pin-pad','recipe-drafts','recipe-review','restaurant','stagingCataloguePath','supernova-review'];
const exact = (left,right) => JSON.stringify(left)===JSON.stringify(right);
const set = value => Array.isArray(value) ? [...value].sort() : null;
const sha256 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const validSite = site => site && 'publishedDeployId' in site && typeof site.locked === 'boolean' && Array.isArray(site.deployIds) && typeof site.sso === 'boolean' && typeof site.buildsStopped === 'boolean';

export function validateAdminOnlyRelease({phase, baseline, observed, candidate, artifact, ci, changes}) {
  const failures = [];
  const check = (condition, label) => { if (!condition) failures.push(label); };
  check(['draft','published'].includes(phase),'phase must be draft or published');
  check(sha(candidate?.head)&&sha(candidate?.tree),'exact candidate head and tree required');
  check(ci?.head===candidate?.head && exact(set(ci?.successfulJobs),set(requiredJobs)),'all five exact-head checks must pass');
  check(candidate?.ownerApproved===true,'explicit owner authorization required');
  check(candidate?.skipNetlify===true,'protected merge marked skip netlify');
  check(candidate?.mergedTree===candidate?.tree,'merged tree must match exact reviewed tree');
  check(Array.isArray(changes)&&changes.length>0,'reviewed changed paths required');
  for (const file of changes || []) {
    check(/^src\/(dashboard|inventory|lib)\//.test(file) || /^docs\/review-release\//.test(file) || /^scripts\/qa\//.test(file),
      'outside admin-only reviewed path scope: '+file);
  }
  for (const id of protectedIds) {
    const prior=baseline?.sites?.[id], current=observed?.sites?.[id];
    check(validSite(prior)&&validSite(current),'missing or incomplete protected site evidence: '+id);
    if (!validSite(prior)||!validSite(current)) continue;
    check(prior.publishedDeployId===current.publishedDeployId,'protected published deploy changed: '+id);
    check(prior.locked===current.locked,'protected lock changed: '+id);
    check(prior.sso===current.sso && prior.buildsStopped===current.buildsStopped,'protected access/build setting changed: '+id);
    check(exact(set(prior.deployIds),set(current.deployIds)),'unexpected protected deploy/build record: '+id);
  }
  check(observed?.sites?.[protectedIds[0]]?.locked===true,'canonical QR deployment must remain locked');
  check(observed?.sites?.[protectedIds[5]]?.publishedDeployId===null,'Hettin guest site must stay unpublished');
  const before=baseline?.sites?.[ADMIN_ID], after=observed?.sites?.[ADMIN_ID];
  check(validSite(before)&&validSite(after),'admin site evidence required');
  check(artifact?.siteId===ADMIN_ID && artifact?.state==='ready' && artifact?.mode==='admin' && artifact?.unifiedOverview===true,'ready exact admin-only artifact required');
  check(artifact?.sourceHead===candidate?.head && sha(artifact?.sourceHead),'artifact source marker must match candidate');
  check(exact(set(artifact?.functions),set(requiredFunctions))&&exact(set(artifact?.edgeFunctions),['pin-pad']),'admin function/edge bundle mismatch');
  check(sha256(artifact?.localAssetSha256) && artifact?.localAssetSha256===artifact?.observedAssetSha256,'actual hosted JS digest must match local build bytes');
  check(sha256(artifact?.localHtmlSha256) && artifact?.localHtmlSha256===artifact?.observedHtmlSha256,'actual hosted HTML digest must match local build bytes');
  check(artifact?.responseStatus===200 && artifact?.observedSourceHead===candidate?.head && artifact?.observedDeployId===artifact?.deployId,'actual hosted source marker/deployment response mismatch');
  check(typeof artifact?.deployId==='string' && artifact.deployId.length>0,'exact deploy ID required');
  if (validSite(before)&&validSite(after)) {
    check(before.sso===after.sso && before.buildsStopped===after.buildsStopped && before.locked===after.locked,'admin site control settings changed');
    const expectedIds=new Set([...before.deployIds,artifact?.deployId]);
    check(exact(set([...expectedIds]),set(after.deployIds)),'unexpected admin deploy/build record');
    check(after.publishedDeployId===(phase==='draft'?before.publishedDeployId:artifact?.deployId),'admin published pointer does not match phase');
  }
  check(exact(baseline?.menuEvidence,observed?.menuEvidence) && baseline?.menuEvidence?.verified===true,'read-only canonical menu evidence changed or absent');
  return {go:failures.length===0,phase,failures};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const result=validateAdminOnlyRelease(JSON.parse(fs.readFileSync(process.argv[2],'utf8')));
    console.log(JSON.stringify(result,null,2));
    if(!result.go) process.exitCode=1;
  } catch (error) {
    console.error('NO GO: unreadable release evidence:',error.message);
    process.exitCode=1;
  }
}
