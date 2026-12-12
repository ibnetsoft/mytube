/* Register only the verified fixed-clock scene. No browser or private app API. */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
async function registerScene(planFile, receiptFile, dependencies) {
    const plan = read(planFile), receipt = read(receiptFile);
    assert(['flow_scene_finish/v1','scene_local_finish/v1','scene_ae_finish/v1'].includes(plan.contract));
    const sceneAe = plan.contract === 'scene_ae_finish/v1';
    const local = plan.contract !== 'flow_scene_finish/v1';
    assert.equal(receipt.contract, plan.contract);
    assert.equal(sha(fs.readFileSync(planFile)), receipt.plan_file_sha256, 'Frozen plan file changed');
    assert.equal(receipt.full_decode_passed, true);
    assert.deepEqual(receipt.clock, plan.clock);
    const bytes = fs.readFileSync(receipt.file);
    assert.equal(sha(bytes), receipt.sha256, 'Finished file changed');
    const { db, gcs } = dependencies;
    async function q(query) { const r = await query.abortSignal(AbortSignal.timeout(20000)); if (r.error) throw Error(r.error.message); return r.data; }
    const project = await q(db.from('std_projects').select('id,employee_email,status').eq('id', plan.project_id).single());
    assert.equal(project.employee_email, plan.owner_email, 'Project owner changed');
    assert(!['canceled', 'cancelled'].includes(project.status), 'Project cancelled');
    async function fence() {
        if (!plan.request) return;
        const r = await q(db.from('std_ai_chat_requests').select('id,state,attempt,attempt_id,lease_token,lease_expires_at,cancel_requested,context,receipt')
            .eq('id', plan.request.id).eq('owner_email', plan.owner_email).single());
        assert(['working', 'checking', 'reviewing', 'awaiting_result'].includes(r.state) && !r.cancel_requested, 'Request stopped');
        assert.equal(r.attempt, plan.request.attempt); assert.equal(r.attempt_id, plan.request.attempt_id);
        assert.equal(r.lease_token, plan.request.lease_token); assert(Date.parse(r.lease_expires_at) > Date.now(), 'Lease expired');
        assert.equal(r.context.project_id, plan.project_id); assert.equal(r.context.scene_number, plan.scene_number);
        assert.equal(r.receipt.draft_revision, plan.direction_revision);
        return r;
    }
    const bound = await fence();
    const s = await q(db.from('std_project_scenes').select('id,scene_number,scene_text,metadata,updated_at')
        .eq('project_id', plan.project_id).eq('scene_number', plan.scene_number).single());
    let consumedDraft = false;
    if (sceneAe) {
        assert(plan.request && plan.producer_job_id && bound, 'AE output requires an owned request and producer');
        const producer = await q(db.from('std_project_assets').select('id,metadata').eq('project_id',plan.project_id)
            .eq('scene_number',plan.scene_number).eq('id',plan.producer_job_id).eq('metadata->>kind','wuxia_scene_ae').single());
        const m=producer.metadata, binding=m.input?.scene_tool_request;
        assert.equal(m.state,'ready','AE producer is not complete');
        assert.equal(binding?.id,plan.request.id);assert.equal(binding?.attempt,plan.request.attempt);
        assert.equal(binding?.attempt_id,plan.request.attempt_id);
        assert.equal(binding?.source_draft_revision,plan.direction_revision,'AE producer draft differs');
        assert.equal(m.result?.sha256,receipt.sha256,'File is not this request actual AE output');
        assert.equal(m.fingerprint,receipt.input_sha256,'AE producer input differs');
        assert.equal(m.direction,bound.receipt.direction,'Original instruction differs');
        const source=m.input.scenes[0].source;
        if(m.input.scenes[0].source_kind==='video'){
            if(plan.source_render_asset_id){
                const native=m.input.scenes[0].native_source_provenance;
                assert.equal(native?.asset_id,plan.source_render_asset_id,'Frozen Native provenance missing');
                assert.equal(native?.sha256,plan.source_render_sha256);
                assert.equal(source?.id,plan.source_render_asset_id,'Frozen Native input changed');
                assert.equal(source?.metadata?.sha256,plan.source_render_sha256);
                assert.equal(s.metadata.air_motion_result?.asset_id,source.id,'Selected Native source changed');
                assert.equal(s.metadata.air_motion_result?.sha256,plan.source_render_sha256);
            }else{
                assert.equal(source?.id,plan.source_prior_asset_id,'Frozen AE video source changed');
                assert.equal(source?.metadata?.sha256,plan.source_prior_sha256,'Frozen AE video source SHA differs');
            }
        }else{
            assert.equal(source?.id,s.metadata.image_asset_id,'Selected AE artwork changed');
            assert.equal(source?.metadata?.sha256,plan.source_image_sha256,'Frozen AE artwork differs');
        }
        assert.equal(s.metadata.source_image_sha256,plan.source_image_sha256,'Selected AE artwork SHA changed');
        assert.equal(m.input.motion.fps,plan.clock.fps);
        assert(Math.abs((m.input.scenes[0].end-m.input.scenes[0].start)-plan.clock.frames/plan.clock.fps)<1/plan.clock.fps,'AE source clock differs');
        assert(plan.review_notes?.trim() && plan.source_review?.actual_frames_reviewed===true && plan.source_review?.actual_audio_reviewed===true,'Actual AE output review is required');
        const latest=await q(db.from('std_project_assets').select('id').eq('project_id',plan.project_id).eq('scene_number',plan.scene_number)
            .eq('metadata->>kind','wuxia_scene_ae').in('status',['uploaded','assigned']).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1).single());
        assert.equal(latest.id,producer.id,'A newer AE request exists');
        // The normal editor queue consumes its own draft atomically. Only the
        // same completed producer can prove that consumption. A newly edited
        // draft or later scene edit must still fail the version checks.
        consumedDraft=!s.metadata.scene_ae_draft;
    }
    if(!consumedDraft)assert.equal(s.metadata.scene_ae_draft?.revision, plan.direction_revision, 'Scene direction changed');
    if(local)assert.equal(s.metadata.cowork_image_asset?.sha256??null,plan.scene_source_image_sha256??null,'Scene source selection changed');
    assert.equal((sceneAe?s.metadata.source_image_sha256:local ? s.metadata.director_visual_preview?.source_image_sha256 : s.metadata.cowork_image_asset?.sha256 || s.metadata.director_visual_preview?.source_image_sha256),
        plan.source_image_sha256, 'Source artwork changed');
    const h = sha(Buffer.from(plan.project_id + ':' + plan.scene_number + ':' + receipt.input_sha256 + ':' + receipt.sha256));
    const id = [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32)].join('-');
    if (s.metadata.video_asset_id === id && s.metadata.director_visual_preview?.sha256 === receipt.sha256) {
        return { asset_id: id, sha256: receipt.sha256, db_readback_verified: true, reused_selection: true };
    }
    assert.equal(s.metadata.video_asset_id??null, plan.source_prior_asset_id??null, 'Selected source changed');
    assert.equal(s.metadata.director_visual_preview?.sha256??null, plan.source_prior_sha256??null, 'Selected source SHA changed');
    const bucket = 'air-studio-prod', objectPath = `std-projects/${plan.project_id}/${sceneAe?'scene-tool-ae-finish':local?'scene-local-finish':'flow-scene-finish'}/${receipt.sha256}.mp4`;
    await gcs.uploadGcsBuffer({ bucket, objectPath, data: bytes, contentType: 'video/mp4' });
    assert.equal(sha(await gcs.downloadGcsObject({ bucket, objectPath })), receipt.sha256, 'Storage SHA mismatch');
    await fence();
    const storage = { storage_provider: 'gcs', gcs_bucket: bucket, gcs_path: objectPath, sha256: receipt.sha256,
        roundtrip_sha256: receipt.sha256, bytes: bytes.length, file_name: path.basename(receipt.file), mime_type: 'video/mp4' };
    const url = `/api/std/projects/${plan.project_id}/assets/file?assetId=${id}`;
    const preview = { ...(local?s.metadata.director_visual_preview:{}), ...storage, ...plan.clock, duration_seconds: plan.clock.frames / plan.clock.fps, asset_id: id,
        contract: 'scene_directed_visual_preview/v1', revision: sceneAe?'scene-tool-ae-finish-v1':local?'scene-local-finish-v1':'flow-scene-finish-v1', stage: sceneAe?'scene_tool_ae_delivery':local?'source_bound_local_patch':'flow_fixed_clock_delivery',
        source_image_sha256: plan.source_image_sha256, baked_spoken_text: sceneAe?Boolean(plan.baked_spoken_text):local?Boolean(s.metadata.director_visual_preview?.baked_spoken_text):(plan.subtitles || []).length > 0,
        generated_audio_used: false, review_status: 'source_bound_review_and_full_decode',
        ...(sceneAe?{renderer:'After Effects / scene_tool_orchestration/v1',producer_job_id:plan.producer_job_id,
            source_draft_revision:plan.direction_revision,source_prior_asset_id:plan.source_prior_asset_id,
            ai_chat_request_id:plan.request.id,ai_chat_attempt_id:plan.request.attempt_id}:{}),
        ...(plan.transition ? { transition: { type: plan.transition.type, start_frame: plan.clock.frames - plan.transition.frames,
            end_frame: plan.clock.frames - 1, baked_in_clip: true } } : {}) };
    const metadata = { ...storage, ...plan.clock, duration_seconds: preview.duration_seconds, kind: 'scene_directed_clip',
        origin: sceneAe?'authorized_scene_tool_ae_render':local?'authorized_source_bound_local_patch':'authorized_Codex_browser_download', [sceneAe?'scene_ae_input_sha256':local?'local_patch_input_sha256':'flow_finish_input_sha256']: receipt.input_sha256,
        ...(sceneAe?{producer_job_id:plan.producer_job_id,...(plan.source_render_asset_id?{source_render_asset_id:plan.source_render_asset_id,source_render_sha256:plan.source_render_sha256}:{} )}:{}),
        source_draft_revision: plan.direction_revision, source_prior_asset_id: plan.source_prior_asset_id,
        source_image_sha256: plan.source_image_sha256, scene_directed_preview: preview, source_review: plan.source_review,
        validation_mode: 'basic_file_checks', ...(local?{review_notes:plan.review_notes,authenticated_playback_verified:false}:{}),
        recordings_preserved: true, ... (plan.request ? { ai_chat_request_id: plan.request.id, ai_chat_attempt_id: plan.request.attempt_id } : {}) };
    const existing = await q(db.from('std_project_assets').select('id,metadata').eq('id', id).maybeSingle());
    if (existing) assert.equal(existing.metadata.sha256, receipt.sha256);
    else await q(db.from('std_project_assets').insert({ id, project_id: plan.project_id, scene_id: s.id,
        scene_number: plan.scene_number, asset_type: 'video', status: 'uploaded', file_name: storage.file_name,
        mime_type: 'video/mp4', file_size: bytes.length, metadata }).select('id'));
    const now = new Date().toISOString();
    const next = { ...s.metadata, video_asset_id: id, video_url: url, director_visual_preview: preview,
        scene_video_version_history: [...(s.metadata.scene_video_version_history || []), { captured_at: now,
            reason: sceneAe?'Scene tool AE fixed-clock delivery':local?'Source-bound local patch delivery':'Flow one-command fixed-clock delivery', previous_video_asset_id: s.metadata.video_asset_id,
            previous_video_url: s.metadata.video_url, previous_director_visual_preview: s.metadata.director_visual_preview, new_asset_id: id }] };
    await fence();
    let update = db.from('std_project_scenes').update({ metadata: next, updated_at: now }).eq('id', s.id)
        .eq('updated_at', s.updated_at)
    update=plan.source_prior_asset_id?update.eq('metadata->>video_asset_id',plan.source_prior_asset_id):update.is('metadata->>video_asset_id',null);
    update=consumedDraft?update.is('metadata->scene_ae_draft',null):update.eq('metadata->scene_ae_draft->>revision',plan.direction_revision);
    const changed = await q(update.select('id'));
    assert.equal(changed.length, 1, 'Concurrent scene edit; existing work preserved');
    const after = await q(db.from('std_project_scenes').select('scene_text,metadata').eq('id', s.id).single());
    assert.equal(after.metadata.video_asset_id, id); assert.equal(after.metadata.director_visual_preview.sha256, receipt.sha256);
    assert.equal(after.scene_text, s.scene_text);
    for (const key of Object.keys(s.metadata).filter(k => !['video_asset_id', 'video_url', 'director_visual_preview', 'scene_video_version_history'].includes(k)))
        assert.deepEqual(after.metadata[key], s.metadata[key], 'Unrelated scene field changed');
    return { asset_id: id, sha256: receipt.sha256, storage_roundtrip_verified: true, db_readback_verified: true,
        authenticated_playback_verified: false, file_url: 'https://studio.airing.work' + url };
}
module.exports = { registerScene };
if (require.main === module) (async () => {
    const [plan, receiptPath] = process.argv.slice(2), rt = require(path.join(process.cwd(), 'scripts/std_web_runtime.cjs'));
    const result = await registerScene(plan, receiptPath, { db: rt.load('supabaseAdmin').supabaseAdmin, gcs: rt.load('gcsStorage') });
    const receipt = read(receiptPath); receipt.registration = result;
    const temp = receiptPath + '.tmp'; fs.writeFileSync(temp, JSON.stringify(receipt, null, 2)); fs.renameSync(temp, receiptPath);
    console.log(JSON.stringify(result));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
