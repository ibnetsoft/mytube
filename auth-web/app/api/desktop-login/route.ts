import {issueMotionPilotSession,PILOT_SESSION_COOKIE} from '@/lib/airMotionPilotSession'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { fetchDesktopProfileSnapshot, signDesktopSessionToken } from '@/lib/desktopSession'
import { ensureStage1WalletForUser, publicStage1Wallet } from '@/lib/walletStage1'

export const dynamic = 'force-dynamic'

// 데스크톱 앱(AIR Studio)의 로그인 검증을 서버에서 대신 수행한다.
// SUPABASE_SERVICE_ROLE_KEY는 이 서버 프로세스 밖으로 절대 나가지 않으며,
// 데스크톱 앱은 email/password만 보내고 검증 결과만 돌려받는다.
export async function POST(req: Request) {
    try {
        const { email, password, lang } = await req.json()

        if (!email || !password) {
            return NextResponse.json({ success: false, error: 'Missing email or password' }, { status: 400 })
        }
        const normalizedEmail = String(email)

        // NOTE: profiles has no 'password' column, only 'pin_code' (confirmed
        // against the live schema) - matches the desktop app's original
        // fallback logic which always ended up on pin_code in practice.
        const { data: pinRow, error } = await supabaseAdmin
            .from('profiles')
            .select('id,pin_code')
            .eq('email', normalizedEmail)
            .maybeSingle()

        if (error) {
            console.error('[DesktopLogin] Profile fetch error:', error.message)
            return NextResponse.json({ success: false, error: '로그인 서버 오류' }, { status: 500 })
        }
        if (!pinRow) {
            return NextResponse.json({ success: false, error: '등록되지 않은 직원 이메일입니다.' }, { status: 404 })
        }

        // [AIR-0227F-0 P0 hotfix] the '1234' default fallback is removed -
        // an account with no pin_code set can no longer be logged into by
        // guessing/knowing that default. A NULL/empty pin_code now means
        // "not configured", a distinct state from "wrong password" so a
        // future client can prompt for setup instead of showing a generic
        // auth-failed message.
        if (!pinRow.pin_code) {
            return NextResponse.json({ success: false, error: 'PIN이 설정되지 않았습니다. 관리자에게 문의하세요.', status: 'pin_not_configured' }, { status: 401 })
        }
        const dbPassword = String(pinRow.pin_code).trim()
        const inputPassword = String(password).trim()
        if (dbPassword !== inputPassword) {
            return NextResponse.json({ success: false, error: '비밀번호가 일치하지 않습니다.' }, { status: 401 })
        }

        // [AIR-0225B Batch A] membership/token_balance/global_settings + the
        // language-save-in-same-request are all handled by the shared helper so
        // /api/desktop-resync (no-password session resume) returns an identical
        // shape from the same source of truth.
        const snapshot = await fetchDesktopProfileSnapshot(normalizedEmail, lang ? String(lang) : undefined)
        if (!snapshot) {
            // Profile disappeared between the pin_code check above and here -
            // vanishingly unlikely, but fail closed rather than 500.
            return NextResponse.json({ success: false, error: '등록되지 않은 직원 이메일입니다.' }, { status: 404 })
        }
        if (!snapshot.isApproved) {
            return NextResponse.json({ success: false, error: '어드민 승인 대기 중이거나 비활성화된 계정입니다.' }, { status: 403 })
        }

        const wallet = await ensureStage1WalletForUser(snapshot.profile.id)

        const primaryToken=signDesktopSessionToken(normalizedEmail)
        const response=NextResponse.json({
            success: true,
            preferred_language: snapshot.profile.preferred_language,
            membership: snapshot.profile.membership,
            token_balance: snapshot.profile.token_balance,
            global_settings: snapshot.profile.global_settings,
            full_name: snapshot.profile.full_name,
            nationality: snapshot.profile.nationality,
            contact: snapshot.profile.contact,
            referral_code: snapshot.profile.referral_code,
            preferred_category_ids: snapshot.profile.preferred_category_ids,
            preferred_video_length: snapshot.profile.preferred_video_length,
            categories: snapshot.profile.categories,
            wallet: publicStage1Wallet(wallet),
            wallet_address: wallet?.address || '',
            // [AIR-0225B Batch A] Opaque, HMAC-signed - lets the desktop app
            // resume a session later (app relaunch, cookie-restored login)
            // without resending the password or the local backend needing
            // SUPABASE_SERVICE_ROLE_KEY. See lib/desktopSession.ts.
            session_token: primaryToken,
        })
        const proof=pinRow.id===snapshot.profile.id?issueMotionPilotSession(snapshot.profile.id,normalizedEmail,primaryToken):null
        if(proof)response.cookies.set(PILOT_SESSION_COOKIE,proof,{httpOnly:true,secure:new URL(req.url).protocol==='https:',sameSite:'strict',path:'/api/std',maxAge:8*60*60})
        return response
    } catch (error: any) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 })
    }
}
