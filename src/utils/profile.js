// SPDX-License-Identifier: Apache-2.0
export function profileFromClaims(claims,env=process.env) {
  const claim=env.OIDC_ROLES_CLAIM||'roles'
  const roles=Array.isArray(claims[claim])?claims[claim].filter(v=>typeof v==='string'):[]
  const adminRole=env.OIDC_ADMIN_ROLE||'records-admin'
  const userRole=env.OIDC_USER_ROLE||'records-user'
  if(adminRole===userRole)throw new Error('OIDC roles must differ')
  const isAdmin=roles.includes(adminRole)
  if(!isAdmin&&!roles.includes(userRole))return null
  let picture=''
  try {const u=new URL(claims.picture);if(u.protocol==='https:'&&!u.username&&!u.password)picture=u.href}catch{}
  const email=claims.email.trim().toLowerCase()
  return {isAdmin,user:{sub:claims.sub,email,name:String(claims.name||claims.preferred_username||email).slice(0,200),picture,role:isAdmin?'admin':'user'}}
}
