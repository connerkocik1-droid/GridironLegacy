import Nav from "@/components/Nav";
import FrontOffice from "@/components/front-office/FrontOffice";

export const metadata = { title: "Roster · Front Office · Pylon Fantasy" };

export default function FrontOfficeRosterPage() {
  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/minigames" />
      <FrontOffice tab="roster" />
    </div>
  );
}
