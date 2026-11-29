// User-web-only theme; the local console remains unchanged.
const webTheme = `
:root{color-scheme:dark;--line:rgba(255,255,255,.10);--border:rgba(255,255,255,.12);--muted:#9ca3af;--accent:#3b82f6;background:#0b0e14!important;color:#e5e7eb!important;font-family:Arial,"Malgun Gothic",sans-serif}
html,body{background:#0b0e14!important;color:#e5e7eb!important}body{margin:0}
[data-view="chat"],#view-chat{display:none!important}
aside{background:#161a22!important;border-color:var(--line)!important}
main{background:#0b0e14!important;min-height:100vh}
h1,h2,h3,h4,label,.brand{color:#f3f4f6!important}
.brand .mark{background:#2563eb!important;color:white!important}
.brand small,.nav-label,.aside-bottom,.aside-bottom small,small,.muted,#subtitle,.panel>p,.section-head p,.mode-card p,.cards p,footer,.media-basis{color:#9ca3af!important}
.eyebrow,a,.production-title{color:#93c5fd!important}
button{background:#202632!important;color:#d1d5db!important;border-color:rgba(255,255,255,.15)!important;border-radius:8px}
button:hover{background:#2b3545!important;border-color:#475569!important;color:#fff!important}
button:disabled{opacity:.45}
button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid #60a5fa!important;outline-offset:2px}
button.primary,.primary{background:#2563eb!important;border-color:#3b82f6!important;color:#fff!important}
button.primary:hover,.primary:hover{background:#1d4ed8!important}
nav button{background:transparent!important;border-color:transparent!important;color:#9ca3af!important}
nav button:hover{background:#202632!important;color:#e5e7eb!important}
nav button.selected{background:rgba(37,99,235,.18)!important;border-color:rgba(59,130,246,.3)!important;color:#60a5fa!important}
.cards article,.panel,.mode-card,.script-settings-review{background:#161a22!important;border-color:var(--line)!important;color:#e5e7eb!important;box-shadow:none}
.panel,.mode-card{padding:22px}
input:not([type=checkbox]),select,textarea,.settings-review-fields input:not([type=checkbox]),.settings-review-fields select,.settings-review-fields textarea{background:#10141b!important;color:#e5e7eb!important;border-color:rgba(255,255,255,.15)!important}
input::placeholder,textarea::placeholder{color:#6b7280!important}
input[type=checkbox]{accent-color:#3b82f6}option{background:#161a22;color:#e5e7eb}
.script,.document,.history-thumbnail,.thumbnail-caption,.pipeline span,.topic-review-settings>div,.settings-review-actions{background:#10141b!important;color:#d1d5db!important;border-color:var(--line)!important}
.setting-preview,.callout,.storage-bar{background:rgba(59,130,246,.08)!important;border-color:rgba(59,130,246,.25)!important;color:#bfdbfe!important}
.setting-preview strong,.storage-bar span{color:#93c5fd!important}
th,.production-table th,.production-table th:first-child{background:#202632!important;color:#9ca3af!important;border-color:var(--line)!important}
td,.production-table td{border-color:var(--line)!important;color:#d1d5db!important}
.production-table td:first-child{background:#161a22!important}
.tag,.production-badge,.media-badge{background:#202632!important;border-color:var(--line)!important;color:#cbd5e1!important}
.production-badge.ready,.media-badge[data-status=ready]{background:#12352d!important;color:#6ee7b7!important;border-color:#245445!important}
.production-badge.running,.media-badge[data-status=running]{background:#172d4b!important;color:#93c5fd!important;border-color:#29486d!important}
.tag.amber,.production-badge.planned,.media-badge[data-status=partial],#local-pending{background:#342b17!important;color:#fcd34d!important;border-color:#5b4928!important}
#error,.media-badge[data-status=failed]{background:#391e25!important;color:#fda4af!important;border-color:#67313e!important}
#notice{background:#12352d!important;color:#a7f3d0!important;border-color:#245445!important}
.script-settings-review::backdrop{background:rgba(0,0,0,.72)}
.settings-review-fields dt,.settings-review-fields label small,.script-settings-review>p{color:#9ca3af!important}
.scene-reference-item{background:#10141b!important;border-color:var(--line)!important;color:#d1d5db!important}
*{scrollbar-color:#374151 #10141b}
::-webkit-scrollbar{width:8px;height:8px}::-webkit-scrollbar-track{background:#10141b}::-webkit-scrollbar-thumb{background:#374151;border-radius:8px}
`

export function prepareScriptWorkerDocument(html: string): string {
    return html
        .replace(/<button\b[^>]*data-view=["']chat["'][^>]*>[\s\S]*?<\/button>/gi, '')
        .replace('AI LOCAL WORKER', 'SCRIPT WORKSPACE')
        .replace('LOCAL PRODUCTION CONSOLE', 'SCRIPT WORKSPACE')
        .replace('</head>', `<style id="std-script-worker-theme">${webTheme}</style></head>`)
}
