"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function RefreshReview() {
  const router=useRouter();
  useEffect(()=>{
    const timer=window.setInterval(()=>{
      if (document.visibilityState==="visible") router.refresh();
    },20000);
    return ()=>window.clearInterval(timer);
  },[router]);
  return <p role="status">PubBug checks for updates every 20 seconds while this page is visible.</p>;
}
