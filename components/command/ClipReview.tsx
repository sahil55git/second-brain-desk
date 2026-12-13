"use client";
import {useEffect,useRef,useState} from "react";
import {frameDelta} from "@/lib/ownerTools";

type Sample={time:number;score:number};
export default function ClipReview({clip}:{clip:string}){
 const video=useRef<HTMLVideoElement>(null);
 const prior=useRef<Uint8ClampedArray|null>(null);
 const [scores,set]=useState<Sample[]>([]);
 const [failed,fail]=useState(false);
 useEffect(()=>{
   const canvas=document.createElement("canvas");
   canvas.width=96;canvas.height=54;
   const ctx=canvas.getContext("2d",{willReadFrequently:true});
   const timer=window.setInterval(()=>{
    const v=video.current;
    if(!ctx||!v||v.paused||v.seeking||v.readyState<2)return;
    try{
     ctx.drawImage(v,0,0,96,54);
     const pixels=ctx.getImageData(0,0,96,54).data;
     const score=prior.current?frameDelta(prior.current,pixels):null;
     prior.current=pixels;
     const time=Math.floor(v.currentTime);
     if(score!==null&&score>0)set(old=>[...old.filter(x=>x.time!==time),{time,score}].sort((a,b)=>b.score-a.score).slice(0,5));
    }catch{fail(true);clearInterval(timer)}
   },1000);
   return ()=>clearInterval(timer);
 },[]);
 return <div>
 <video ref={video} style={{width:"100%"}} onSeeking={()=>{prior.current=null}} onError={()=>fail(true)} controls src={clip} muted/>
 <small>Play the clip to rank visible changes once per second. Only played segments are compared. Lighting changes can also rank highly.</small>
 {failed&&<p>Sampling unavailable. Try a supported local MP4.</p>}
 {scores.map(x=><button key={x.time} onClick={()=>{const v=video.current;if(v){v.pause();v.currentTime=Math.max(0,x.time-1)}}}>{x.time}s · {x.score}% pixel change</button>)}
 </div>;
}