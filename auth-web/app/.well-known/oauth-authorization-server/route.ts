import {issuer,read,write} from '@/lib/studioMcpOAuth'
export function GET(){
    return Response.json({issuer,authorization_endpoint:issuer+'/oauth/authorize',token_endpoint:issuer+'/oauth/token',response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none'],scopes_supported:[read,write],authorization_response_iss_parameter_supported:true,client_id_metadata_document_supported:true})
}
