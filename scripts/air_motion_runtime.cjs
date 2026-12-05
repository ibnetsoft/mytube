/* Same package-relative tool manifest as worker/motion_runtime.py. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
function loadRuntime(root=path.resolve(__dirname,'..')) {
 root=path.resolve(root);const file=path.join(root,'runtime','motion-runtime.json');if(!fs.existsSync(file)){if(fs.existsSync(path.join(root,'isolated-package.json')))throw Error('Bundled runtime manifest missing; host fallback refused');return null}
 const data=JSON.parse(fs.readFileSync(file,'utf8'))
 if(data.contract!=='air_motion_runtime/v1'||data.distribution_allowed!==false)throw Error('Unapproved Motion runtime manifest')
 const tools={}
 for(const name of ['node','chromium','ffmpeg','ffprobe']){
  const item=data.tools?.[name],relative=item?.path
  if(typeof relative!=='string'||!relative||relative.includes('\\')||relative.includes(':'))throw Error('Invalid bundled runtime path: '+name)
  const target=path.resolve(root,relative),actual=fs.realpathSync(target)
  if(!actual.startsWith(root+path.sep)||!fs.statSync(actual).isFile()||!item.version)throw Error('Missing/scoped bundled runtime: '+name)
  if(crypto.createHash('sha256').update(fs.readFileSync(actual)).digest('hex')!==item.sha256)throw Error('Bundled runtime SHA mismatch: '+name)
  tools[name]=actual
 }
 return {root,version:data.version,tools,manifest:data}
}
module.exports={loadRuntime}
