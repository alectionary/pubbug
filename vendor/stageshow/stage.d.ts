import type {ReactNode} from "react";
export type Act<S> = {
  wait(ms:number): Promise<void>;
  move(target:string): Promise<void>;
  click(target?:string, options?:{double:boolean}): Promise<void>;
  type(key:keyof S, text:string, options:{interval:number}): Promise<void>;
  set(patch:Partial<S>): Promise<void>;
};
export function Stage<S extends object>(props:{
  width:number; height:number; compact:{below:number;width:number;height:number};
  initial:S; poster:S; play:"once"; script:(a:Act<S>)=>Promise<void>;
  cursor?:{at:string;ripple:boolean}; fidelity:"realistic"; greys:"cool";
  children:(s:S,rect:unknown,layout:"wide"|"compact")=>ReactNode;
}):ReactNode;
