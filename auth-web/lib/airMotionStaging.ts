/** Guard an explicitly configured Staging deployment before its native admission.
 * No new defaults, DB credentials, resource creation or production activation. */
export function assertMotionStagingEnvironment(env:NodeJS.ProcessEnv=process.env){
 if(env.AIR_MOTION_ENVIRONMENT!=='staging')return
 const ref=env.AIR_MOTION_STAGING_SUPABASE_REF||'',production=env.AIR_MOTION_PRODUCTION_SUPABASE_REF||''
 if(env.VERCEL_ENV==='production'||!(/^[a-z0-9]{20}$/.test(ref)&&/^[a-z0-9]{20}$/.test(production))||ref===production)throw Error('Staging requires a distinct confirmed database and non-production deployment')
 let backend:URL;try{backend=new URL(env.NEXT_PUBLIC_SUPABASE_URL||'')}catch{throw Error('Staging database URL is missing')}
 if(backend.origin!==`https://${ref}.supabase.co`||backend.pathname!=='/'||backend.search||backend.hash||backend.username||backend.password)throw Error('Staging database origin does not match the approved ref')
 const bucket=env.AIR_MOTION_STAGING_GCS_BUCKET||'',prodBucket=env.AIR_MOTION_PRODUCTION_GCS_BUCKET||''
 if(!bucket||!prodBucket||bucket===prodBucket||bucket==='air-studio-prod'||env.GCS_BUCKET_NAME!==bucket)throw Error('Staging archive must be explicitly separated from production')
}

export function assertMotionStagingArchive(bucket:string){
 assertMotionStagingEnvironment()
 if(process.env.AIR_MOTION_ENVIRONMENT==='staging'&&bucket!==process.env.AIR_MOTION_STAGING_GCS_BUCKET)throw Error('Resolved archive configuration is outside Staging')
}
