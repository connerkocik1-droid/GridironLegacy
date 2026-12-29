import Nav from "@/components/Nav";
import DraftOrderView from "@/components/DraftOrderView";

export const metadata = { title: "Draft Order · Pylon Fantasy" };

export default function Page() {
  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/draft-order" />
      <DraftOrderView />
    </div>
  );
}
