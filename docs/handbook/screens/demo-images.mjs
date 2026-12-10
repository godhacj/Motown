import { createRequire } from 'module'
const require = createRequire(new URL('../../../backend/x.js', import.meta.url))
const mongoose = require('mongoose')
const { galleryImages } = await import('../../../src/routes/galleryImages.js')
await mongoose.connect('mongodb://127.0.0.1:27999/motown')
const col = mongoose.connection.db.collection('galleryitems')
const docs = await col.find({}).toArray()
let i = 0
for (const d of docs) { await col.updateOne({ _id: d._id }, { $set: { src: galleryImages[i++ % galleryImages.length].src } }) }
console.log('updated', docs.length, (await mongoose.connection.db.listCollections().toArray()).map(c => c.name).filter(n => /gall|post/.test(n)))
await mongoose.disconnect()
