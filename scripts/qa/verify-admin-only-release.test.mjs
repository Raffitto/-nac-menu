import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_ID,validateAdminOnlyRelease } from './verify-admin-only-release.mjs';
const guest='3657c3d9-e0b9-4c71-ba16-7b4497d8a2f4';
const hettin='37b73609-92bb-497c-aaee-a9cb0599b8fa';
const ids=[ADMIN_ID,guest,'1e704f45-da06-4054-b378-80c8bba9bc03','87e29759-344f-40bc-ae38-74b9db0c6e76','57d881ae-a8ee-447c-83f7-2b627a9c4950','9d3695bc-7fd6-44c5-a88f-2278f5d14b1c',hettin];
const head='a'.repeat(40), tree='b'.repeat(40);
function fixture(phase='draft'){
  const sites=Object.fromEntries(ids.map((id,i)=>[id,{publishedDeployId:id===hettin?null:'deploy-'+i,locked:id===guest,sso:false,buildsStopped:id!==ADMIN_ID,deployIds:id===hettin?[]:['deploy-'+i]}]));
  const baseline={sites,menuEvidence:{verified:true,branchDigests:['fixture'],version:32,privateDraftCount:0}};
  const observed=structuredClone(baseline);
  observed.sites[ADMIN_ID].deployIds.push('draft');
  if(phase==='published')observed.sites[ADMIN_ID].publishedDeployId='draft';
  return {phase,baseline,observed,candidate:{head,tree,mergedTree:tree,ownerApproved:true,skipNetlify:true},artifact:{siteId:ADMIN_ID,state:'ready',mode:'admin',unifiedOverview:true,sourceHead:head,deployId:'draft',responseStatus:200,observedSourceHead:head,observedDeployId:'draft',localAssetSha256:'c'.repeat(64),observedAssetSha256:'c'.repeat(64),localHtmlSha256:'d'.repeat(64),observedHtmlSha256:'d'.repeat(64),functions:['google-places','ingredient-proposals','pin-pad','recipe-drafts','recipe-review','restaurant','stagingCataloguePath','supernova-review'],edgeFunctions:['pin-pad']},ci:{head,successfulJobs:['no-secrets','edge-function-tests','D1 acceptance (Oracle T1-T28 + Deno)','Full Jest suite','Production build']},changes:['src/dashboard/Finance.jsx']};
}
for(const phase of ['draft','published'])test('accept exact '+phase,()=>assert.equal(validateAdminOnlyRelease(fixture(phase)).go,true));
for(const [label,mutate] of [
 ['guest pointer',f=>f.observed.sites[guest].publishedDeployId='new'],
 ['guest unlocked',f=>f.observed.sites[guest].locked=false],
 ['unexpected build',f=>f.observed.sites[guest].deployIds.push('unapproved-build')],
 ['private guest activation',f=>f.observed.sites[hettin].publishedDeployId='unexpected'],
 ['guest source path',f=>f.changes.push('src/App.js')],
 ['migration',f=>f.changes.push('supabase/migrations/evil.sql')],
 ['wrong CI head',f=>f.ci.head='c'.repeat(40)],
 ['missing function',f=>f.artifact.functions.pop()],
 ['bad hosted digest',f=>f.artifact.observedAssetSha256='d'.repeat(64)],
 ['wrong response',f=>f.artifact.responseStatus=503],
 ['wrong site',f=>f.artifact.siteId=guest],
 ['wrong source marker',f=>f.artifact.sourceHead='c'.repeat(40)],
 ['unexpected publish',f=>f.observed.sites[ADMIN_ID].publishedDeployId='draft'],
 ['missing evidence',f=>delete f.observed.sites[guest]],
 ['menu mutation',f=>f.observed.menuEvidence.privateDraftCount=1],
 ['unapproved merge',f=>f.candidate.ownerApproved=false],
])test('reject '+label,()=>{const f=fixture();mutate(f);assert.equal(validateAdminOnlyRelease(f).go,false)});
