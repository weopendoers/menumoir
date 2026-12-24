import {passwordRecovery} from '../lib/password-recovery.js'

export const onRequest=({request,env})=>passwordRecovery(request,env)
