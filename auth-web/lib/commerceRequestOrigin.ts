// Next may construct Request.url with its internal localhost address. Compare
// the browser Origin with the actual HTTP Host as well, retaining scheme/port.
export function commerceSameOrigin(req:Request){
    const value=req.headers.get('origin');if(!value)return true
    try{
        const origin=new URL(value),request=new URL(req.url)
        if(!['http:','https:'].includes(origin.protocol)||origin.origin!==value)return false
        if(origin.origin===request.origin)return true
        const host=req.headers.get('host')
        if(!host||!/^[a-z0-9.\-:\[\]]+$/i.test(host))return false
        return origin.origin===new URL(request.protocol+'//'+host).origin
    }catch{return false}
}
