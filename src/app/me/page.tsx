import { Account } from "@/components/Account";

export const metadata = {
  title: "My contributions",
};

export default function Page() {
  return (
    <div className="narrow">
      <h1>My contributions</h1>
      <p className="page-lead">
        Track private submission receipts, moderation outcomes, watched papers,
        and replies to your published work.
      </p>
      <Account />
    </div>
  );
}
