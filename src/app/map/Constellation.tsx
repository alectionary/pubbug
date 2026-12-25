"use client";
import { useMemo, useRef, useState, type PointerEvent } from "react";
import { Database, Image as Figure, Sigma, Percent, Calculator, Microscope, Plus, Minus, Maximize } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import type { MapCase, Topic } from "./brief";
import s from "./map.module.css";

const groups = [
  ["Data", Database, "#66bcff", 230, 129],
  ["Methods", Microscope, "#fcb969", 510, 129],
  ["Figures", Figure, "#5fe2ce", 600, 300],
  ["Arithmetic", Calculator, "#fa8d88", 510, 471],
  ["Percentages", Percent, "#e5df74", 230, 471],
  ["Statistics", Sigma, "#9faeff", 140, 300],
] as const;

export const colors = Object.fromEntries(groups.map(([key,,color]) => [key,color])) as Record<Topic,string>;

function arrange(rows: MapCase[], index: number) {
  const count = rows.length;
  const radius = Math.min(102, 68 + Math.sqrt(count) * 4);
  return rows.map((row,i) => {
    const angle = i * 2.39996323 + index;
    const r = Math.sqrt((i + 1) / count) * radius;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r * .72;
    return {row, x: +x.toFixed(2), y: +(y + (y < 0 ? -31 : 31)).toFixed(2)};
  });
}

const home = {x: 0, y: 0, z: 1};
function clamp(v: number, bound: number) {
  return Math.max(-bound, Math.min(bound, v));
}
function center(x: number, y: number, z: number) {
  return {x: clamp(x,370*(z-1)), y:clamp(y,300*(z-1)), z};
}

export default function Constellation({items, active, select, focus, topic}: {
  items: MapCase[], active: MapCase, select: (row:MapCase)=>void,
  focus: (group:Topic|null)=>void, topic: Topic|null
}) {
  const [view,setView] = useState(home);
  const [over,setOver] = useState<MapCase|null>(null);
  const drag = useRef<{x:number,y:number,start:typeof home,moved:boolean}|null>(null);
  const clusters = useMemo(() => groups.map(([key,Icon,color,x,y],i) =>
    ({key, Icon, color, x, y, points:arrange(items.filter(row => row.topic===key), i)})),[items]);
  function zoom(delta:number) {
    const z = Math.max(1, Math.min(4, view.z + delta));
    const at = clusters.find(g=>g.key===active.topic);
    const x = view.z===1 && at ? 370-at.x : view.x/view.z;
    const y = view.z===1 && at ? 300-at.y : view.y/view.z;
    setView(center(x*z,y*z,z));
  }
  function pan(e:PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d || e.buttons===0) return;
    const dx=e.clientX-d.x, dy=e.clientY-d.y;
    if (!d.moved && Math.abs(dx)+Math.abs(dy)<5) return;
    d.moved=true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const scale=e.currentTarget.getScreenCTM()?.a || 1;
    setView(center(d.start.x+dx/scale,d.start.y+dy/scale,view.z));
    setOver(null);
  }
  return <div className={s.sky}>
    <svg viewBox="0 0 740 600" className={s.graph} aria-label="Questions grouped by the kind of evidence to check. Use the list to browse by keyboard."
      style={{touchAction:view.z>1?"none":"pan-y",cursor:view.z>1?"grab":"default"}}
      onPointerDown={e=>{drag.current=view.z===1?null:{x:e.clientX,y:e.clientY,start:view,moved:false};}}
      onPointerMove={pan} onPointerCancel={()=>{drag.current=null;}}
      onPointerUp={()=>{drag.current=null;}} onPointerLeave={()=>setOver(null)}>
      <defs>
        {clusters.map(({key,color})=><radialGradient id={key} key={key}>
          <stop stopColor={color} stopOpacity=".17"/><stop offset="1" stopColor={color} stopOpacity="0"/>
        </radialGradient>)}
      </defs>
      <g transform={`translate(${370+view.x} ${300+view.y}) scale(${view.z}) translate(-370 -300)`}>
        {[72,98,216,265].map(r=><circle key={r} cx="370" cy="300" r={r} stroke="#8195b4" strokeOpacity=".35" strokeDasharray={r===216?"2 7":"1 4"} fill="none"/>)}
        {clusters.map(({key,x,y,color,points}) => {
          const lit=active.topic===key;
          return <g key={key} opacity={points.length&&(!topic||topic===key)?1:.23}>
            <path d={`M370 300 Q${(370+x)/2+(300-y)*.16} ${(300+y)/2+(x-370)*.16} ${x} ${y}`}
              fill="none" stroke={color} strokeWidth={lit?2:1.2} strokeOpacity={lit ? .8 : .45} />
            <circle cx={x} cy={y} r={133} fill={`url(#${key})`}/>
          </g>;
        })}
        <g transform="translate(370 300)" color="#f0f8ff">
          <circle r="49" fill="#162233" stroke="#718aa9" strokeDasharray="1 5"/>
          <circle r="36" fill="#101d2e" stroke="#6086ac" strokeWidth="1.5"/>
          <g transform="translate(-19 -19)"><BrandMark size={38}/></g>
        </g>
        {clusters.map(({key,Icon,color,x,y,points}) => {
          const lit=active.topic===key;
          const width = 129 + key.length * 6;
          return <g key={key} transform={`translate(${x} ${y})`} color={color} opacity={points.length&&(!topic||topic===key)?1:.38}>
            <ellipse rx="113" ry="107" fill="none" stroke={color} strokeOpacity=".24" strokeDasharray="1 5"/>
            <g stroke={color} strokeOpacity=".42" strokeWidth=".8">
              {points.map((p,i)=>{
                const parent=i>0 && points[i-1]?.row.doi===p.row.doi && p.row.doi ? points[i-1] : null;
                return <path key={p.row.slug} fill="none" strokeOpacity={parent ? .85 : points.length>100 ? .52 : .9} d={`M${parent?.x||0} ${parent?.y||0}Q${p.x*.6-p.y*.16} ${p.y*.6+p.x*.16} ${p.x} ${p.y}`}/>;
              })}
            </g>
            {points.map(({row,x:cx,y:cy})=>{
              const chosen=active.slug===row.slug, hot=over===row;
              return <g key={row.slug} transform={`translate(${cx} ${cy})`} className={s.dot}
                onPointerEnter={e=>{if(e.pointerType==="mouse") setOver(row);}}
                onPointerLeave={()=>setOver(null)} onClick={()=>{select(row);setOver(null);}}>
                <circle r={points.length>105?6:9} fill="transparent"/>
                {(chosen || hot) && <circle r={10} stroke={color} strokeWidth="1.6" fill={color} fillOpacity=".25"/>}
                <circle r={chosen||hot?5:points.length>110?2.7:4} fill={chosen||hot?"white":color}
                  fillOpacity={row.reviews?0.45:1} stroke={color} strokeWidth=".7"/>
              </g>;
            })}
            <g className={s.label} role="button" aria-label={key+", "+points.length+" questions"} tabIndex={points.length?0:-1}
              aria-pressed={topic===key} aria-disabled={!points.length}
              onClick={()=>{if(points.length){focus(topic===key?null:key);setView(home);}}}
              onKeyDown={e=>{if(points.length && (e.key==="Enter"||e.key===" ")){e.preventDefault();focus(topic===key?null:key);setView(home);}}}>
              <rect x={-width/2} y="-20" width={width} height="40" rx="10" stroke={color} strokeWidth={lit?2:1} fill={lit?"#25364a":"#101d2c"}/>
              <Icon x={-width/2+10} y={-9} width={18} height={18}/>
              <text x={-width/2+32} y="6" fill="#f3f7fd" fontSize="16" fontWeight="550">{key}</text>
              <text x={width/2-10} y="6" textAnchor="end" fill={color} fontSize="15">{points.length}</text>
            </g>
          </g>;
        })}
      </g>
    </svg>
    <div className={s.zoom}>
      <button onClick={()=>zoom(1)} aria-label="Zoom in" disabled={view.z===4}><Plus size={16}/></button>
      <button onClick={()=>zoom(-1)} aria-label="Zoom out" disabled={view.z===1}><Minus size={16}/></button>
      <button aria-label="Fit map" onClick={()=>{setView(home);focus(null);}}><Maximize size={15}/></button>
    </div>
    {over && <div className={s.tip} style={{borderColor:colors[over.topic]}}>{over.question}</div>}
  </div>;
}
