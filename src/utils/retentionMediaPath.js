import fs from 'node:fs/promises'
import path from 'node:path'
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
export async function checkedMedia(root,room,name){
 if(!uuid.test(room||'')||typeof name!=='string'||name!==path.basename(name)||!/\.mp4$/i.test(name)||/[\x00-\x1f]/.test(name))throw Error('Invalid recording path')
 const base=await fs.realpath(root),dir=path.join(base,room)
 if((await fs.lstat(dir)).isSymbolicLink()||await fs.realpath(dir)!==dir)throw Error('Unsafe room path')
 const file=path.join(dir,name),s=await fs.lstat(file)
 if(!s.isFile()||s.isSymbolicLink()||await fs.realpath(file)!==file)throw Error('Unsafe recording path')
 return {file,size:s.size,mtimeMs:s.mtimeMs}
}
