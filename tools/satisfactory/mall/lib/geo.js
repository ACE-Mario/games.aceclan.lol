// small quaternion / vector helpers (Unreal: x forward, y right, z up, cm)
const qmul=(a,b)=>({w:a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z,x:a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y,y:a.w*b.y-a.x*b.z+a.y*b.w+a.z*b.x,z:a.w*b.z+a.x*b.y-a.y*b.x+a.z*b.w});
const qconj=q=>({w:q.w,x:-q.x,y:-q.y,z:-q.z});
const rot=(q,v)=>{const p=qmul(qmul(q,{w:0,...v}),qconj(q));return {x:p.x,y:p.y,z:p.z}};
const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const yawQ=deg=>{const r=deg*Math.PI/360;return {x:0,y:0,z:Math.sin(r),w:Math.cos(r)}};
const yawOf=q=>Math.atan2(2*(q.w*q.z+q.x*q.y),1-2*(q.y*q.y+q.z*q.z))*180/Math.PI;
module.exports={qmul,qconj,rot,add,sub,yawQ,yawOf,
 toWorld:(t,v)=>add(t.translation,rot(t.rotation,v)),
 toLocal:(t,v)=>rot(qconj(t.rotation),sub(v,t.translation)),
 dirLocal:(t,v)=>rot(qconj(t.rotation),v)};
