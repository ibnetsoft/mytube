const { createClient } = require('@supabase/supabase-js')


async function createMissingProfile() {
    if (process.env.AIR_STUDIO_OPERATOR_APPLY !== '1') throw new Error('Explicit operator apply approval is required')
    const userId = process.env.AIR_STUDIO_PROFILE_ID
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !key || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(userId || '')) throw new Error('Explicit server configuration and target profile ID are required')
    const origin = new URL(url)
    if (origin.protocol !== 'https:' || origin.username || origin.password || origin.search || origin.hash) throw new Error('Explicit HTTPS server configuration is required')
    const supabase = createClient(url, key)

    const { data, error } = await supabase
        .from('profiles')
        .insert({
            id: userId,
            token_balance: 50000,
            membership_tier: 'pro'
        })
    
    if (error) {
        throw new Error('Profile write rejected; response details omitted')
    } else {
        console.log('Profile created successfully for', userId)
    }
}

module.exports = { createMissingProfile }
if (require.main === module) createMissingProfile().catch(() => { console.error('Profile helper failed; credential details omitted.'); process.exitCode = 1 })
