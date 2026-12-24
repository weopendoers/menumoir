import {chatView} from './chat-view.mjs'

// The composer can preview the fictional journal and hold drafts. There is
// no provider client, account, photo cache or persistent history in the sample.
export function sampleChat(store){
  const {show,reset,manageHistory,privacy}=chatView({
    profile:()=>({sendNotice:'Sending is off in the sample. Nothing was sent.'}),
    provider:()=>({...store.featureModel('chat'),names:{}}),
    read:store.read,
    check(){},
    async historyStore(){
      return {
        initial:{limit:5,chats:[],deviceOnly:true},
        location:'Sample only. Reload to reset your changes.',
        save(_,choice){if(choice!==undefined)this.newChatContext=choice}
      }
    }
  })
  return {show,reset,manageHistory,privacy}
}
