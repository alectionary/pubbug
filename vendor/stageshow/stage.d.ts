import type {ReactNode} from "react";
export type Target = string | {at:string; x?:number; y?:number} | {x:number; y:number};
export type Act<S> = {
  wait(ms:number): Promise<void>;
  move(target:Target, options?:{duration?:number}): Promise<void>;
  click(target?:Target, options?:{double?:boolean}): Promise<void>;
  type(key:keyof S, text:string, options:{interval:number}): Promise<void>;
  set(patch:Partial<S>): Promise<void>;
  mark(name:string): void;
};
export function Stage<S extends object>(props:{
  width:number; height:number; compact:{below:number;width:number;height:number};
  initial:S; poster:S; play:"once" | "loop"; script:(a:Act<S>)=>Promise<void>;
  cursor?:{at:Target;ripple?:boolean}; fidelity:"realistic" | "standard" | "minimal"; greys?:"cool" | "warm";
  className?:string;
  children:(s:S,rect:unknown,layout:"wide"|"compact")=>ReactNode;
}):ReactNode;
