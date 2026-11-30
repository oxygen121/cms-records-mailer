document.addEventListener('click',e=>{const b=e.target.closest('[data-seek]');if(!b)return;const video=document.querySelector('video');const t=Number(b.dataset.seek);if(video&&Number.isFinite(t)&&t>=0)video.currentTime=t})

{const video=document.querySelector('video');const error=document.getElementById('media-error');video?.addEventListener('error',()=>{if(error)error.hidden=false});video?.addEventListener('playing',()=>{if(error)error.hidden=true})}
