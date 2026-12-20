export function cancelledShoppingRenderCanResume(run:any,queue:any){
    const after=Date.parse(run.voice_review?.shopping_retry_after||''),changed=Date.parse(queue.updated_at||'')
    return run.state==='running'&&run.stage==='render'&&run.cancel_requested===false&&queue.status==='cancelled'
        &&queue.metadata?.shopping_production_run_id===run.id&&queue.metadata?.std_web_project_id===run.project_id
        &&Number.isFinite(after)&&Number.isFinite(changed)&&after>changed
}
