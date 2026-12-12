// Vercel documents the beforeSend event as {type,url,route}. Do not include search terms or identifiers.
export function sanitizeVital(event){
  if(event?.type!=='vital'||typeof event.url!=='string')return null
  try{
    const url=new URL(event.url)
    if(!['https:','http:'].includes(url.protocol)||url.username||url.password)return null
    // Refuse unknown origin, including subdomains that are not this deployment.
    if(typeof globalThis.location!=='undefined'&&url.origin!==globalThis.location.origin)return null
    return {type:'vital',url:url.origin+'/',route:'/'}
  }catch{return null}
}
