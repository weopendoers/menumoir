import {mount} from './web/app.mjs'
import {sampleJournal} from './sample-journal.mjs'
import {sampleChat} from './sample-chat.mjs'
import {sampleSettings} from './sample-settings.mjs'

// Use the same views with no account, persistent storage or service clients.
const store=sampleJournal()
const chat=sampleChat(store)
const preferences=sampleSettings(store,chat)
const backups=()=>preferences('backups')
const open=mount({...store,chat,preferences,aiEnabled:()=>false,
  download:backups,exportReadable:backups,lock:()=>location.replace('./')})
await open()
