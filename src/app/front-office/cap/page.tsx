import Nav from "@/components/Nav";
import FrontOffice from "@/components/front-office/FrontOffice";

export const metadata = { title: "Cap · Front Office · Pylon Fantasy" };

export default function FrontOfficeCapPage() {
  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/minigames" />
      <FrontOffice tab="cap" />
    </div>
  );
}
