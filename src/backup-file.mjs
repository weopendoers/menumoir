import {checkEnvelope,journalLimit} from './api.mjs'

export const backupNames={
  journal:'an encrypted journal backup (.enc)',
  chats:'an encrypted chat backup (.chats.enc)',
  transfer:'an encrypted transfer file (.transfer.enc)'
}
// Say what is wrong with the file itself, not how it failed. The outer format
// is the same for every kind, so this can run before asking for a Password.
export function checkBackup(file,kind){
  const limit=kind==='transfer'?2*journalLimit:journalLimit
  try{checkEnvelope(file,limit)}
  catch(error){
    if(file.length>limit)throw error
    throw Error(!file.trim()||/^\s*\{\s*"v"\s*:\s*1\s*,\s*"salt"/.test(file)?
      'This backup file is damaged or incomplete. Try another copy.':'Choose '+backupNames[kind]+'.')
  }
}
