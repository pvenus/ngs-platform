/** Local service proxy. Nothing in this relay interprets or submits generation requests. */
export const recommendationBodyLimit=6*1024*1024;
const base='/api/design-recommendation/';
export function recommendationRoute(path,method,search){
 if(search||!path.startsWith(base))return null;
 const name=path.slice(base.length);
 return (name==='status'&&method==='GET'||['recommend','recommend-progress','recommend-cancel','selection'].includes(name)&&method==='POST')?name:null;
}
export async function relayDesignRecommendation(route,body,call=fetch){
 try{
  const result=await call('http://127.0.0.1:5292/api/'+route,{
   method:body===undefined?'GET':'POST',redirect:'error',
   headers:body===undefined?{}:{'Content-Type':'application/json'},
   body:body===undefined?undefined:JSON.stringify(body),
   signal:AbortSignal.timeout(route==='recommend'?240_000:5000),
  });
  const data=await result.json();
  return {status:result.status,data};
 }catch{
  return route==='status'?{status:200,data:{connected:false}}:
   {status:503,data:{error:'DESIGN_RECOMMENDER_UNAVAILABLE'}};
 }
}
