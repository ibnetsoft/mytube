'use strict'
// Chrome publication is driven by the local Codex schedule. Never operate the YouTube queue from this CLI.
const { lib } = require('./travel_longform_content.cjs')
const { TravelPublisher } = require('./travel_longform_publish.cjs')
const { pendingTravel, travelChannel, travelBlogId } = lib('travelLongform')

async function browserStep(pub, action, id, video, observedBlog, post, url) {
  if (action === 'next') {
    for (const marker of await pub.queue.rows(pendingTravel, true)) {
      const key = pub.store.unpack(marker).id
      if (marker.key !== pendingTravel + key) continue
      const { j } = await pub.load(key)
      if (j.delivery.status !== 'public' || !['ready', 'sending'].includes(j.blog?.status)) continue
      const result = await pub.run('blog-next', key, travelChannel)
      if (result.action !== 'idle') return result
    }
    return { action: 'idle' }
  }
  if (!['begin', 'record', 'confirm', 'published', 'hold'].includes(action) || observedBlog !== travelBlogId)
    throw Error('Unexpected browser command')
  return pub.run('blog-' + action, id, travelChannel, video, observedBlog, post, url)
}
module.exports = { browserStep }
if (require.main === module) {
  browserStep(new TravelPublisher(), ...process.argv.slice(2))
    .then((result) => console.log(JSON.stringify(result)))
    .catch(() => {
      console.error('Blogger browser check failed. Do not create or publish another post.')
      process.exitCode = 1
    })
}
