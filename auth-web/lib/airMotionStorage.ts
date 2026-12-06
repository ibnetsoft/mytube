/** Existing buckets only. A server deployment chooses the private transport;
 * clients cannot select a bucket or weaken the per-request privacy check. */
export const MOTION_STORAGE_BUCKETS = ['content-assets', 'std-project-assets'] as const
export const PRIVATE_MOTION_TRANSPORT = 'supabase-private-assets/v1'
export function motionStorageBucket(): string {
    const bucket = process.env.AIR_MOTION_STORAGE_BUCKET || 'content-assets'
    if (!(MOTION_STORAGE_BUCKETS as readonly string[]).includes(bucket)) throw Error('Unapproved Motion storage bucket')
    return bucket
}
