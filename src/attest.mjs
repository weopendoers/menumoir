import {digestHex,sha256,signedDigest} from './attest-sigstore.mjs'

// Public SPKIs from Sigstore's trusted_root.json. See docs/verify-in-app.md.
const anchors={
  fulcio:'MHYwEAYHKoZIzj0CAQYFK4EEACIDYgAE8RVS/ysH+NOvuDZyPIZtilgUF9NlarYpAd9HP1vBBH1U5CV77LSS7s0ZiH4nE7Hv7ptS6LvvR/STk798LVgMzLlJ4HeIfF3tHSaexLcYpSASr1kS0N/RgBJz/9jWCiXn',
  rekor:'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE2G2Y+2tabdTV5BcGiBIx0a9fAFwrkBbmLSGtks4L3qX6yYY0zufBnhC8Ur/iy55GhWP/9A/bY2LhC30M9+RYtw=='
}
export async function verifyProof(raw,commit){
  try{return await signedDigest(raw,commit,anchors)}
  catch{throw Error('Could not verify the GitHub signature, signer or source commit. Use the matching public Sigstore bundle or check independently with GitHub CLI.')}
}
export async function verifyManifest(raw,digest,current){
  if(await sha256(raw)!==digest)throw Error('The signature covers a different checksums.txt. Select the original file for this release.')
  const mismatch='The signed files differ from this saved release. Check the build and source commit.'
  const lines=new TextDecoder().decode(raw).split('\n'),hashes=new Map()
  if(lines.pop()!=='')throw Error(mismatch)
  for(const line of lines){
    const match=/^([0-9a-f]{64})  ([\w./-]+)$/.exec(line)
    if(!match||hashes.has(match[2]))throw Error(mismatch)
    hashes.set(match[2],match[1])
  }
  const {hash,...manifest}=current
  if(hashes.get('release.txt')!==hash||await sha256(new TextEncoder().encode(JSON.stringify(manifest)))!==hash)
    throw Error(mismatch)
  for(const [name,item] of Object.entries(current.resources)){
    if(hashes.get(name)!==digestHex(item.sha256))throw Error(mismatch)
  }
}
export async function verifyRelease(proof,list,current){
  if(!current.commit)throw Error('This build has no source commit. Use a release from a clean checkout.')
  if(!proof||!list)throw Error('Choose both the GitHub attestation and checksums.txt.')
  if(!globalThis.crypto?.subtle)throw Error('This browser cannot check signatures. Use GitHub CLI for independent verification.')
  if(!proof.size||!list.size||proof.size>131072||list.size>131072)throw Error('Choose two nonempty release files up to 128 KiB each.')
  let raw,checksums
  try{[raw,checksums]=await Promise.all([proof.arrayBuffer(),list.arrayBuffer()])}
  catch{throw Error('Could not read the selected files. Choose them again.')}
  await verifyManifest(checksums,await verifyProof(raw,current.commit),current)
}
