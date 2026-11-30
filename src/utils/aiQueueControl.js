// SPDX-License-Identifier: Apache-2.0
export function requestedState(action){
 if(action==='pause')return 'paused'
 if(action==='cancel')return 'cancelled'
 return null
}
export function isControlledState(state){return state==='paused'||state==='cancelled'}
export class AiControlError extends Error{
 constructor(state){super('AI '+state);this.state=state}
}
