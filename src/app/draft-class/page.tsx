import Nav from "@/components/Nav";
import DraftClassView from "@/components/DraftClassView";

export const metadata = { title: "Draft · Pylon Fantasy" };

export default function Page() {
  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/draft-class" />
      <DraftClassView />
    </div>
  );
}
