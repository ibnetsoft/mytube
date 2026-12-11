import type { SupabaseClient } from '@supabase/supabase-js'
import { generateJsonWithModelSetting } from './aiRouter'

// Keep the administrator's configured model first. The general router's older
// Gemini fallback is not available to every account, so title translation gets
// its own currently available fallback when that route also fails.
export async function generateStdTitleTranslation(db: SupabaseClient, prompt: string, geminiKey: string): Promise<string> {
    // Resolve the title-specific credential before either route. Otherwise a stale
    // deployment GEMINI_API_KEY is retried by the general router before this
    // function can reach the working title credential.
    const { data } = await db.from('global_settings').select('value').eq('key', 'sys_api_title_translation_gemini').maybeSingle()
    const titleKey = String(data?.value || '').trim() || String(geminiKey || '').trim()
    try {
        return await generateJsonWithModelSetting(db, prompt, 'sys_api_translation_model', titleKey, 0.2)
    } catch {
        return generateJsonWithModelSetting(db, prompt, 'sys_api_title_translation_fallback_model', titleKey, 0.2,
            { defaultModel: 'gemini-3-flash-preview', disableFallback: true })
    }
}
