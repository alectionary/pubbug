import type {CSSProperties, ReactNode} from "react";
export function Window(props:{
  title?:string;
  url?:string;
  urlShape?:"pill";
  toolbar?:ReactNode;
  className?:string;
  lights?:"grey" | "color" | "white";
  children:ReactNode;
}):ReactNode;
export function Bar(props:{
  w:number | string;
  h?:number;
  tone?:1 | 2 | 3 | 4 | 5;
  r?:number;
  shrink?:boolean;
  className?:string;
  style?:CSSProperties;
}):ReactNode;
