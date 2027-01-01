import { fetchReviewEventsSummary } from "./intelligenceQueryApi";
function deferred() {
  let resolve;
  const promise=new Promise(r=>{resolve=r;});
  return {promise,resolve};
}
async function flush() {
  for(let i=0;i<12;i++) await Promise.resolve();
}

test("review summary coalesces only same Supabase session; equal branch/hours do not cross accounts",async()=>{
  const first=deferred(),second=deferred();
  let session={user:{id:"a"},access_token:"test-session-a"};
  const client={
    auth:{getSession:jest.fn(async()=>({data:{session},error:null}))},
    rpc:jest.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
  };
  const scope={branch:"khobar",hours:168};
  const one=fetchReviewEventsSummary(client,scope);
  const same=fetchReviewEventsSummary(client,scope);
  await flush();
  expect(client.rpc).toHaveBeenCalledTimes(1);
  session={user:{id:"b"},access_token:"test-session-b"};
  const other=fetchReviewEventsSummary(client,scope);
  await flush();
  expect(client.rpc).toHaveBeenCalledTimes(2);
  second.resolve({data:{count:2},error:null});
  expect(await other).toEqual({count:2});
  first.resolve({data:{count:1},error:null});
  expect(await one).toEqual({count:1});
  expect(await same).toEqual({count:1});
});

test("session lookup failure does not join an earlier authenticated request",async()=>{
  const first=deferred(),second=deferred();
  let fail=false;
  const client={
    auth:{getSession:jest.fn(async()=>fail ? {error:new Error("session unavailable")} : {data:{session:{user:{id:"a"},access_token:"test-session"}}})},
    rpc:jest.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
  };
  const old=fetchReviewEventsSummary(client,{branch:"khobar",hours:24});
  await flush();
  fail=true;
  const next=fetchReviewEventsSummary(client,{branch:"khobar",hours:24});
  await flush();
  expect(client.rpc).toHaveBeenCalledTimes(2);
  second.resolve({data:{count:2},error:null});
  first.resolve({data:{count:1},error:null});
  expect(await next).toEqual({count:2});
  expect(await old).toEqual({count:1});
});

