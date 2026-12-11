import { MEME_FPS, MemeProject, MemeScene, memeShotAt, memeTimeline } from './stdMemeAnimation'

type Ctx = CanvasRenderingContext2D
function ellipse(c: Ctx, x: number, y: number, rx: number, ry: number, fill: string) {
    c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); c.stroke()
}
function line(c: Ctx, points: number[][], color = '#27283d', width = 9) {
    c.beginPath(); c.strokeStyle = color; c.lineWidth = width; c.moveTo(points[0][0], points[0][1])
    for (const p of points.slice(1)) c.lineTo(p[0], p[1])
    c.stroke(); c.strokeStyle = '#27283d'; c.lineWidth = 5
}
function arm(c: Ctx, x: number, y: number, angle: number, color: string) {
    const elbow = [x + Math.sin(angle) * 48, y + Math.cos(angle) * 48]
    const hand = [elbow[0] + Math.sin(angle + .3) * 40, elbow[1] + Math.cos(angle + .3) * 40]
    line(c, [[x, y], elbow, hand], '#27283d', 19); line(c, [[x, y], elbow, hand], color, 11)
    ellipse(c, hand[0], hand[1], 12, 13, color)
}
function actor(c: Ctx, s: MemeScene, x: number, y: number, scale: number, phase: number, t: number, mouth: number, partner = false) {
    c.save(); c.translate(x, y); c.scale(scale, scale); c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = '#27283d'; c.lineWidth = 5
    const kind = partner ? s.partner : s.character
    const color = kind === 'cat' ? '#fff0c6' : kind === 'bear' ? '#dba77c' : kind === 'rabbit' ? '#f7efff' : '#99dbdd'
    const swing = Math.sin(phase + (partner ? Math.PI : 0))
    // Feet and body remain planted. Only isolated head/arm shapes move.
    line(c, [[-24, -45], [-24, -10]], '#27283d', 14); line(c, [[24, -45], [24, -10]], '#27283d', 14)
    ellipse(c, -29, -7, 21, 10, color); ellipse(c, 29, -7, 21, 10, color)
    ellipse(c, 0, -89, 57, 66, s.color)
    let left = -.4, right = .4
    if (s.motion === 'wave') right = 2.3 + .45 * swing
    if (s.motion === 'point') right = 1.5 + .13 * swing
    if (s.motion === 'shrug') { left = -1.35 - .15 * swing; right = 1.35 + .15 * swing }
    if (s.motion === 'groove') { left = -1.1 + .55 * swing; right = 1.1 + .55 * swing }
    arm(c, -49, -115, left, color); arm(c, 49, -115, right, color)
    c.save(); c.translate(0, -168)
    if (s.motion === 'nod') c.rotate(.09 * swing)
    if (s.motion === 'groove') c.rotate(.035 * swing)
    if (kind === 'rabbit') { ellipse(c, -27, -71, 15, 45, color); ellipse(c, 27, -71, 15, 45, color) }
    if (kind === 'bear') { ellipse(c, -48, -49, 23, 24, color); ellipse(c, 48, -49, 23, 24, color) }
    if (kind === 'cat') {
        c.beginPath(); c.moveTo(-62, -10); c.lineTo(-58, -76); c.lineTo(-13, -48); c.lineTo(22, -48); c.lineTo(58, -76); c.lineTo(62, -10); c.closePath(); c.fillStyle = color; c.fill(); c.stroke()
    }
    if (kind === 'robot') {
        c.beginPath(); c.roundRect(-65, -58, 130, 112, 22); c.fillStyle = color; c.fill(); c.stroke()
        line(c, [[0, -58], [0, -83]], '#27283d', 5); ellipse(c, 0, -88, 8, 8, s.color)
    } else ellipse(c, 0, -1, 67, 60, color)
    const blink = s.expression === 'sleepy' || (t % 3.7 > 3.51)
    for (const eye of [-24, 24]) {
        if (blink) line(c, [[eye - 8, -7], [eye + 8, -7]], '#27283d', 5)
        else ellipse(c, eye, -10, s.expression === 'surprise' ? 9 : 6, s.expression === 'surprise' ? 14 : 10, '#27283d')
        if (s.expression === 'angry') line(c, [[eye - 11, -30 + (eye < 0 ? -5 : 5)], [eye + 11, -30 + (eye < 0 ? 5 : -5)]], '#27283d', 5)
    }
    if (mouth > .04 || s.expression === 'surprise') ellipse(c, 0, 23, 12 + mouth * 7, 6 + mouth * 16, '#763a52')
    else {
        c.beginPath(); c.moveTo(-12, 21); c.quadraticCurveTo(0, s.expression === 'smile' ? 37 : 22, 12, 21); c.stroke()
    }
    if (kind === 'cat') {
        line(c, [[-45, 13], [-75, 8]], '#27283d', 3); line(c, [[45, 13], [75, 8]], '#27283d', 3)
    }
    c.restore(); c.restore()
}
function caption(c: Ctx, text: string, width: number, height: number) {
    if (!text.trim()) return
    let size = width < height ? 45 : 40, lines: string[] = []
    const split = () => {
        c.font = `800 ${size}px "Arial", "Malgun Gothic", sans-serif`; lines = []; let row = ''
        for (const ch of text) {
            if (ch === '\n') { lines.push(row); row = ''; continue }
            if (c.measureText(row + ch).width > width * .83 && row) { lines.push(row); row = '' }
            row += ch
        }
        if (row) lines.push(row)
    }
    split(); while (lines.length > 3 && size > 18) { size -= 2; split() }
    const h = lines.length * size * 1.3 + 32, bottom = height * .94
    c.fillStyle = '#16192be8'; c.beginPath(); c.roundRect(width * .05, bottom - h, width * .9, h, 20); c.fill()
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'
    lines.forEach((row, i) => c.fillText(row, width / 2, bottom - h + 16 + size * .65 + i * size * 1.3))
}
export function drawMemeFrame(canvas: HTMLCanvasElement, project: MemeProject, seconds: number, voiceLevel = 0) {
    const c = canvas.getContext('2d')!
    const portrait = project.aspect === '9:16', w = portrait ? 720 : 1280, h = portrait ? 1280 : 720
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h)
    const shot = memeShotAt(memeTimeline(project), seconds), s = shot.scene
    const local = Math.max(0, seconds - shot.startFrame / MEME_FPS), phase = seconds * project.bpm / 60 * Math.PI * 2
    c.fillStyle = s.color; c.fillRect(0, 0, w, h)
    c.fillStyle = '#ffffff40'; c.fillRect(0, h * .71, w, h * .29)
    if (s.background === 'room') {
        c.strokeStyle = '#27283d30'; c.lineWidth = 8; c.strokeRect(w * .07, h * .16, w * .22, h * .32); c.beginPath(); c.moveTo(w * .18, h * .16); c.lineTo(w * .18, h * .48); c.stroke()
        c.fillStyle = '#ffffff45'; c.fillRect(w * .75, h * .47, w * .17, h * .24)
    }
    if (s.background === 'stage') {
        c.fillStyle = '#242638'; c.fillRect(0, 0, w, h)
        for (const x of [.17, .5, .83]) {
            c.fillStyle = s.color + '44'; c.beginPath(); c.moveTo(w * x, 0); c.lineTo(w * x - w * .18, h * .78); c.lineTo(w * x + w * .18, h * .78); c.closePath(); c.fill()
        }
        c.fillStyle = '#4a4763'; c.fillRect(0, h * .72, w, h * .28)
    }
    if (s.background === 'sunset') {
        c.fillStyle = '#ffedb0'; c.beginPath(); c.arc(w * .79, h * .32, w * .12, 0, Math.PI * 2); c.fill()
        c.fillStyle = '#bf8ba5'; c.fillRect(0, h * .69, w, h * .31)
    }
    const duet = s.partner !== 'none', scale = (portrait ? 2.55 : 1.7) * (s.camera === 'close' ? 1.22 : s.camera === 'wide' ? .84 : 1) * (duet ? .79 : 1)
    const floor = h * .77
    actor(c, s, w * (duet ? .33 : .5), floor, scale, phase, seconds, voiceLevel)
    if (duet) actor(c, s, w * .71, floor, scale, phase, seconds + 1, 0, true)
    // Short editorial accent. It never translates the character or background.
    if (s.expression === 'surprise' && local < .3) {
        c.fillStyle = '#fff'; c.font = `900 ${portrait ? 88 : 70}px sans-serif`; c.textAlign = 'center'; c.fillText('!', w * .76, h * .3)
    }
    caption(c, s.caption, w, h)
}
