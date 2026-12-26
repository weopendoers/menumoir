// Name the check a person will see on this device. The browser never says
// which one it will use, so other systems get a neutral name.
export function deviceCheck({userAgent='',maxTouchPoints=0}={}){
  if(/iPhone|iPod/.test(userAgent))return 'Face ID'
  if(/iPad/.test(userAgent)||/Macintosh/.test(userAgent)&&maxTouchPoints>1)return 'Face ID or Touch ID'
  if(/Macintosh/.test(userAgent))return 'Touch ID'
  if(/Windows/.test(userAgent))return 'Windows Hello'
  return 'Device Unlock'
}
export const deviceName=deviceCheck(globalThis.navigator)
// The page is written for iPhone. Rename it once at startup.
export function nameDevice(root,name=deviceName){
  if(name==='Face ID')return
  const texts=root.ownerDocument.createTreeWalker(root,4)
  while(texts.nextNode()){
    const node=texts.currentNode
    if(node.data.includes('Face ID'))node.data=node.data.replaceAll('Face ID',name)
  }
}
