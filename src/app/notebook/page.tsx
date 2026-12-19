import { ManuscriptChecker } from "@/components/ManuscriptChecker";

export default function Page() {
  return (
    <>
      <p>
        <a href="/author-review">
          Review your full manuscript and compare drafts with PubBug Review
        </a>
      </p>
      <ManuscriptChecker />
    </>
  );
}
