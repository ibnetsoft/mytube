import {issuer,resource,read,write} from '@/lib/studioMcpOAuth'
export function GET(){return Response.json({resource,resource_name:'AIR Studio',authorization_servers:[issuer],scopes_supported:[read,write],bearer_methods_supported:['header']})}
