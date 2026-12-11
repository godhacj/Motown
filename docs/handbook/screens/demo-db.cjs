const path = require('path')
const B = path.resolve(__dirname, '../../../backend')
const { MongoMemoryServer } = require(path.join(B, 'node_modules/mongodb-memory-server'))
;(async () => {
  const m = await MongoMemoryServer.create({ instance: { port: 27999 } })
  console.log('READY', m.getUri())
})()
