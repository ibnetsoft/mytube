import {toonActorAt,toonMouthLevel,type FrozenToon} from './stdVideoToon'
export type ToonImages=Map<string,CanvasImageSource&{width:number;height:number}>
export function drawVideoToon(ctx:CanvasRenderingContext2D,f:FrozenToon,images:ToonImages,t:number,pcm?:Float32Array,rate=16000,audioStart=0){
    const w=ctx.canvas.width,h=ctx.canvas.height
    ctx.fillStyle='#101722';ctx.fillRect(0,0,w,h)
    const draw=(id:string,rect:number[],angle=0,pivot=[.5,.5])=>{const im=images.get(id);if(!im)return;const scale=Math.min(rect[2]*w/im.width,rect[3]*h/im.height),dw=im.width*scale,dh=im.height*scale,x=rect[0]*w+(rect[2]*w-dw)/2,y=rect[1]*h+(rect[3]*h-dh)/2;ctx.save();ctx.translate(x+pivot[0]*dw,y+pivot[1]*dh);ctx.rotate(angle*Math.PI/180);ctx.drawImage(im,-pivot[0]*dw,-pivot[1]*dh,dw,dh);ctx.restore()}
    if(f.scene.kind==='messenger'){
        const cards=(f as any).cards||[],card=cards.filter((c:any)=>c.at<=t).at(-1)
        if(card)draw(card.sha256,[0,0,1,1]);return
    }
    if(f.scene.background_asset_id)draw(f.scene.background_asset_id,[0,0,1,1])
    for(const actor of f.scene.actors){
        const a=toonActorAt(actor,f,t)
        if(a.hidden)continue
        draw(a.poseId,actor.rect)
        if(a.closed&&a.open){const level=a.speaking&&pcm?toonMouthLevel(pcm,rate,audioStart+t):0;draw([a.closed,a.half??a.open,a.open][level].id,actor.rect)}
        if(a.blink&&a.blinking)draw(a.blink.id,actor.rect)
        for(const part of f.assets.filter(p=>p.role==='part'&&p.pose_asset_id===a.poseId))draw(part.id,actor.rect,part.id===a.cue?.gesture_asset_id?a.angle:0,part.pivot)
    }
}
