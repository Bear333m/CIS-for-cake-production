export function resizeInterface(){
 const width=window.innerWidth,scale=Math.min(1,width/320),root=document.documentElement;
 document.body.style.zoom=String(scale);document.body.style.width=scale<1?'320px':'';document.body.style.minHeight=`${window.innerHeight/scale}px`;
 root.style.setProperty('--layout-width',scale<1?'320px':'100vw');
 root.style.setProperty('--layout-height',`${window.innerHeight/scale}px`);
}
resizeInterface();window.addEventListener('resize',resizeInterface);
