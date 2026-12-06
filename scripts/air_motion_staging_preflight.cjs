/* Offline configuration check only. Never deploys, contacts a DB, or prints secrets. */
const path=require('node:path'),ROOT=path.resolve(__dirname,'..');process.chdir(path.join(ROOT,'auth-web'))
const {assertMotionStagingEnvironment}=require('../auth-web/tests/load-ts-module.cjs')('lib/airMotionStaging.ts')
const required=['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','DESKTOP_SESSION_SECRET','AIR_MOTION_STAGING_SUPABASE_REF','AIR_MOTION_PRODUCTION_SUPABASE_REF','AIR_MOTION_STAGING_GCS_BUCKET','AIR_MOTION_PRODUCTION_GCS_BUCKET','GCS_BUCKET_NAME','GCS_PROJECT_ID','GCS_CLIENT_EMAIL','GCS_PRIVATE_KEY']
let result
try{
 if(process.env.AIR_MOTION_ENVIRONMENT!=='staging')throw Error('Explicit staging environment required')
 assertMotionStagingEnvironment()
 const missing=required.filter(k=>!process.env[k]);if(missing.length)throw Error('Missing environment variable names: '+missing.join(', '))
 result={state:'CONFIGURATION_VALID_ONLY',credentials_and_iam_verified:false,cloud_execution:'NOT_RUN',deployment_performed:false,production_enabled:false,secret_values_included:false,required_variable_names:required}
}catch(e){result={state:'BLOCKED',reason:e.message,cloud_execution:'NOT_RUN',deployment_performed:false,secret_values_included:false};process.exitCode=1}
console.log(JSON.stringify(result,null,2))
