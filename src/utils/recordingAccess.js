export function authorized(entry,session){
 if(entry.deletedAt||entry.retentionJob)return false
 if(session?.isAdmin)return true
 const email=session?.user?.email
 return Boolean(email && Array.isArray(entry.accessEmails) && entry.accessEmails.includes(email))
}
export function normalizeEmail(value){
 if(typeof value!=='string')return null
 const email=value.trim().toLowerCase()
 return email.length<=254&&/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)?email:null
}
export function escapeRegex(value){return value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}
