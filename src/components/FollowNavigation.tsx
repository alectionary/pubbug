export function FollowNavigation({active}: {active: "topics" | "papers" | "references"}) {
  return <nav className="follow-navigation" aria-label="Your updates">
    <a href="/?following=1" aria-current={active === "topics" ? "page" : undefined}>Findings &amp; topics</a>
    <a href="/me" aria-current={active === "papers" ? "page" : undefined}>Papers &amp; replies</a>
    <a href="/screen" aria-current={active === "references" ? "page" : undefined}>References</a>
  </nav>;
}
