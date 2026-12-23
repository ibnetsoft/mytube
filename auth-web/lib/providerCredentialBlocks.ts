import { createHash } from 'node:crypto'

// Server-side operational record. Keep original credentials in their existing
// settings; a replacement value automatically has a different fingerprint.
export const PROVIDER_CREDENTIAL_BLOCKS_SETTING = 'sys_api_provider_credential_blocks'
export type BlockableProvider = 'claude' | 'elevenlabs'

export function usableProviderCredentials(provider: BlockableProvider, credentials: string[], rawBlocks: unknown): string[] {
    let record: any
    try { record = typeof rawBlocks === 'string' ? JSON.parse(rawBlocks) : rawBlocks } catch { record = null }
    const hashes = new Set<string>((record?.version === 1 && Array.isArray(record.entries) ? record.entries : [])
        .filter((entry: any) => entry?.provider === provider && entry.status === 401 && entry.blocked === true
            && typeof entry.sha256 === 'string' && /^[a-f0-9]{64}$/.test(entry.sha256))
        .map((entry: any) => entry.sha256))
    return credentials.filter(key => !hashes.has(createHash('sha256').update(key).digest('hex')))
}

export class KnownInvalidProviderCredentialError extends Error {
    constructor(provider: BlockableProvider) {
        super(`The configured ${provider} credential is disabled after a verified authentication failure`)
        this.name = 'KnownInvalidProviderCredentialError'
    }
}
