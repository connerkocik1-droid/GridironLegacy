import Nav from "@/components/Nav";
import FrontOffice from "@/components/front-office/FrontOffice";

export const metadata = { title: "Saves · Front Office · Pylon Fantasy" };

export default function FrontOfficeSavesPage() {
  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/minigames" />
      <FrontOffice tab="saves" />
    </div>
  );
}
