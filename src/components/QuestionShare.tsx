"use client";
import { useState } from "react";
import { count } from "@/lib/participation";
import { invitationText, type QuestionNote } from "@/lib/domain/question-share";

export function QuestionShare({ note, published }: { note: QuestionNote; published?: number }) {
  const [dialog, open] = useState(false);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState("");
  return <div className="question-invite">
    <button type="button" aria-expanded={dialog} onClick={()=>{
      if (!dialog) setMessage(invitationText(note, window.location.pathname, published));
      setCopied("");
      open(!dialog);
    }}>{dialog ? "Close invitation" : published ? "Share with a colleague" : "Ask a colleague privately"}</button>
    {dialog && <div>
      <p>{published ? "Share a link to this public post." : "Edit the message to send in your own chat. The link opens the public source. Your draft stays off PubBug."}</p>
      <textarea aria-label="Invitation message" rows={5} value={message} onChange={event=>{setMessage(event.target.value); setCopied("");}}/>
      <button type="button" disabled={!message.trim()} onClick={async event=>{
        const area = event.currentTarget.parentElement?.querySelector("textarea");
        try {
          await navigator.clipboard.writeText(message);
          setCopied("Copied. Paste it into your chat.");
          count("share");
        } catch {
          area?.select();
          setCopied("Copy the selected message.");
        }
      }}>Copy invitation</button>
      <small role="status">{copied}</small>
    </div>}
  </div>;
}
