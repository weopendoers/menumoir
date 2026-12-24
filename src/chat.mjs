import {pausedNotice} from './maximum-privacy.mjs'
import {historyStore} from './chat-history.mjs'
import {chatView as createView} from './chat-view.mjs'

export function chatView(options){
  return createView({...options,historyStore,pausedNotice})
}
