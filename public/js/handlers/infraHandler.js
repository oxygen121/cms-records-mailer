// SPDX-License-Identifier: Apache-2.0
import {renderCmsTopology} from '../cmsTopologyView.js'
export function handleServersUpdate(servers){
 const el=document.getElementById('servers-container')
 if(el)el.innerHTML=renderCmsTopology(servers,{mongo:true})
}
