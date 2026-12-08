import Nav from "@/components/Nav";
import FrontOffice from "@/components/front-office/FrontOffice";

export const metadata = { title: "League · Front Office · Pylon Fantasy" };

export default function FrontOfficeLeaguePage() {
  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/minigames" />
      <FrontOffice tab="league" />
    </div>
  );
}
