import {mountSample} from './web/app.mjs'
import {sampleJournal} from './sample-journal.mjs'

// Keep the normal account, unlock, storage and service clients out of this entry.
const open=mountSample(sampleJournal())
await open()
