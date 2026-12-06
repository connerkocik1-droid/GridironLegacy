import Nav from "@/components/Nav";
import FrontOffice from "@/components/front-office/FrontOffice";

export const metadata = { title: "Draft · Front Office · Pylon Fantasy" };

export default function FrontOfficeDraftPage() {
  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/minigames" />
      <FrontOffice tab="draft" />
    </div>
  );
}
