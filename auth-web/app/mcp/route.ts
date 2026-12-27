import {WebStandardStreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import {studioMcpServer} from '@/lib/studioMcpServer'
import {issuer,metadata,read,write} from '@/lib/studioMcpOAuth'
export const runtime='nodejs'
export const dynamic='force-dynamic'
function challenge(){
    return new Response(null,{status:401,headers:{'WWW-Authenticate':'Bearer resource_metadata="'+metadata+'", scope="'+read+' '+write+'"','Cache-Control':'no-store'}})
}
export async function POST(req:Request){
    const origin=req.headers.get('origin')
    if(origin&&![issuer,'https://chatgpt.com'].includes(origin))return new Response(null,{status:403})
    const token=/^Bearer ([^\s]+)$/i.exec(req.headers.get('authorization')||'')?.[1]||''
    if(!req.headers.get('content-type')?.toLowerCase().includes('application/json'))return new Response(null,{status:415})
    const body=await req.text()
    if(body.length>65536)return new Response(null,{status:413})
    let parsed
    try{parsed=JSON.parse(body)}catch{return Response.json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},{status:400})}
    if(!token&&parsed?.method==='tools/call')return challenge()
    const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true})
    const server=studioMcpServer(token)
    await server.connect(transport)
    try{
        const res=await transport.handleRequest(req,{parsedBody:parsed})
        res.headers.set('Cache-Control','private, no-store')
        return res
    }finally{await server.close()}
}
export function GET(req:Request){return req.headers.has('authorization')?new Response(null,{status:405,headers:{Allow:'POST'}}):challenge()}
