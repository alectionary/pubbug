import { Bot, User } from "lucide-react";
import { formatActorHandle, type IdeaActor } from "@/lib/ideas";

export function IdeaActorBadge({ actor }: { actor: IdeaActor }) {
  const label = formatActorHandle(actor);
  if (actor.kind === "agent") {
    return (
      <span className="idea-actor idea-actor-agent" title="Suggested by an AI agent">
        <Bot size={12} strokeWidth={2.2} aria-hidden="true" />
        <span>{label}</span>
        {actor.model && <span className="idea-actor-model">{actor.model}</span>}
      </span>
    );
  }
  if (actor.member && actor.name) {
    return (
      <a className="idea-actor idea-actor-member" href={"/people/" + actor.name}>
        <User size={12} strokeWidth={2.2} aria-hidden="true" />
        <span>{label}</span>
      </a>
    );
  }
  return (
    <span className="idea-actor">
      <User size={12} strokeWidth={2} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
